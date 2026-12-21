/**
 * The unlock-and-sync flow.
 *
 * Stored on the device (IndexedDB):
 *   source  - which repo to read ({kind:"github", owner, repo} or dev)
 *   token   - GitHub token, encrypted with the vault key
 *   header  - last vault.json seen (lets the app unlock offline)
 *   notes   - last notes.bin (still encrypted)
 *   key     - the vault key, only if "remember on this device" was ticked;
 *             stored non-extractable, so it can be used but never read out
 */
import {
  decryptJson,
  decryptText,
  encryptText,
  sha256Hex,
  unlockVault,
  type VaultHeader,
} from "./crypto.ts";
import type { NotesBundle } from "./content.ts";
import type { Bytes } from "./encoding.ts";
import { idbClear, idbDel, idbGet, idbSet } from "./idb.ts";
import { devSource, githubSource, SourceError, type VaultSource } from "./source.ts";

export type SourceConfig = { kind: "github"; owner: string; repo: string } | { kind: "dev" };

export type Phase =
  | { kind: "loading" }
  | { kind: "setup"; error?: string }
  | { kind: "unlock"; error?: string; notice?: string }
  | { kind: "ready"; bundle: NotesBundle; status: string; offline: boolean; session: Session }
  | { kind: "error"; message: string };

/** What an unlocked app needs to read and write the vault. */
export interface Session {
  key: CryptoKey;
  /** null when this device has no working token. */
  source: VaultSource | null;
}

const td = new TextDecoder();
let pendingToken: string | null = null;

async function config(): Promise<SourceConfig | undefined> {
  return (await idbGet<SourceConfig>("source")) ?? (import.meta.env.DEV ? { kind: "dev" } : undefined);
}

async function sourceFor(cfg: SourceConfig, key: CryptoKey | null): Promise<VaultSource> {
  if (cfg.kind === "dev") return devSource();
  let token = pendingToken;
  if (!token && key) {
    const stored = await idbGet<Bytes>("token");
    if (stored) token = await decryptText(key, stored, "token");
  }
  if (!token) throw new SourceError("auth", "No access token on this device.");
  return githubSource(cfg.owner, cfg.repo, token);
}

async function fetchHeader(source: VaultSource): Promise<VaultHeader> {
  const header = JSON.parse(td.decode(await source.fetchFile("vault.json"))) as VaultHeader;
  if (header.format !== 1) throw new Error("This vault was made by a newer version of the app.");
  return header;
}

export async function start(): Promise<Phase> {
  const cfg = await config();
  if (!cfg) return { kind: "setup" };
  const header = await idbGet<VaultHeader>("header");
  const key = await idbGet<CryptoKey>("key");
  if (key && header) return openWithKey(key);
  if (header) return { kind: "unlock" };
  if (cfg.kind === "dev") {
    try {
      await idbSet("header", await fetchHeader(devSource()));
      return { kind: "unlock" };
    } catch (e) {
      return { kind: "error", message: `Dev vault not found. Run "npm run vault" first. (${(e as Error).message})` };
    }
  }
  return { kind: "setup" };
}

export async function connect(owner: string, repo: string, token: string): Promise<Phase> {
  try {
    const header = await fetchHeader(githubSource(owner, repo, token));
    await idbSet("source", { kind: "github", owner, repo } satisfies SourceConfig);
    await idbSet("header", header);
    pendingToken = token;
    return { kind: "unlock" };
  } catch (e) {
    return { kind: "setup", error: (e as Error).message };
  }
}

export async function unlock(passphrase: string, remember: boolean): Promise<Phase> {
  const header = await idbGet<VaultHeader>("header");
  if (!header) return { kind: "setup" };
  let key: CryptoKey;
  try {
    key = await unlockVault(header, passphrase);
  } catch (e) {
    return { kind: "unlock", error: (e as Error).message };
  }
  if (pendingToken) {
    await idbSet("token", await encryptText(key, pendingToken, "token"));
    pendingToken = null;
  }
  if (remember) await idbSet("key", key);
  return openWithKey(key);
}

async function openWithKey(key: CryptoKey): Promise<Phase> {
  const cfg = await config();
  if (!cfg) return { kind: "setup" };
  let status = "Up to date";
  let offline = false;
  let source: VaultSource | null = null;
  try {
    source = await sourceFor(cfg, key);
    const remote = await fetchHeader(source);
    const cached = await idbGet<VaultHeader>("header");
    if (cached && remote.wrappedKey.data !== cached.wrappedKey.data) {
      // Passphrase was changed on another device: the remembered key is stale.
      await idbSet("header", remote);
      await idbDel("key");
      return { kind: "unlock", notice: "The vault passphrase changed. Enter the new one." };
    }
    await idbSet("header", remote);
    const want = remote.files["notes.bin"]?.sha256;
    if (want && want !== (await idbGet<string>("notesHash"))) {
      const blob = await source.fetchFile("notes.bin");
      if ((await sha256Hex(blob)) !== want) throw new SourceError("other", "Downloaded notes were corrupted.");
      await idbSet("notes", blob);
      await idbSet("notesHash", want);
      status = "Updated just now";
    }
  } catch (e) {
    if (!(e instanceof SourceError)) throw e;
    if (e.kind === "auth" && cfg.kind === "github") {
      status = `${e.message} Showing the copy saved on this device.`;
    } else {
      status = "Offline. Showing the copy saved on this device.";
    }
    offline = true;
  }
  const blob = await idbGet<Bytes>("notes");
  if (!blob) return { kind: "error", message: "No notes on this device yet. Connect to the internet and reopen." };
  try {
    const bundle = await decryptJson<NotesBundle>(key, blob, "notes.bin");
    return { kind: "ready", bundle, status, offline, session: { key, source } };
  } catch {
    await idbDel("key");
    return { kind: "unlock", error: "Could not open the saved notes with that key." };
  }
}

/** Forget the remembered key; the next open asks for the passphrase. */
export async function lock(): Promise<Phase> {
  await idbDel("key");
  return { kind: "unlock" };
}

/** Remove everything this app stored on the device. */
export async function forgetDevice(): Promise<Phase> {
  pendingToken = null;
  await idbClear();
  return start();
}
