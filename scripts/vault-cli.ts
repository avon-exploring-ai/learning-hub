/** Shared helpers for the Mac-side vault scripts. */
import { existsSync } from "node:fs";
import { readFile, rename, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createVault, unlockVault, type VaultHeader } from "../src/lib/crypto.ts";

export const DEFAULT_NOTES = path.join(os.homedir(), "Documents/learning-hub-notes");
export const DEFAULT_VAULT = path.join(os.homedir(), "Documents/learning-hub-data");
const MIN_PASSPHRASE = 12;

export function promptHidden(question: string): Promise<string> {
  const stdin = process.stdin;
  if (!stdin.isTTY) return Promise.reject(new Error("No terminal to ask for the passphrase; set LH_PASSPHRASE"));
  process.stdout.write(question);
  return new Promise((resolve, reject) => {
    let buf = "";
    const finish = () => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.off("data", onData);
      process.stdout.write("\n");
    };
    const onData = (chunk: string) => {
      for (const c of chunk) {
        if (c === "\r" || c === "\n") return finish(), resolve(buf);
        if (c === "\u0003") return finish(), reject(new Error("Cancelled"));
        if (c === "\u007f" || c === "\b") {
          if (buf) process.stdout.write("\b \b");
          buf = buf.slice(0, -1);
        } else if (c >= " ") {
          buf += c;
          process.stdout.write("•");
        }
      }
    };
    stdin.setRawMode(true);
    stdin.setEncoding("utf8");
    stdin.resume();
    stdin.on("data", onData);
  });
}

export async function writeAtomic(file: string, data: string | Uint8Array) {
  const tmp = `${file}.tmp`;
  await writeFile(tmp, data);
  await rename(tmp, file);
}

/** Unlock the vault in outDir, or create it if allowed and missing. */
export async function openVault(outDir: string, { allowCreate }: { allowCreate: boolean }) {
  const headerPath = path.join(outDir, "vault.json");
  const isNew = !existsSync(headerPath);
  if (isNew && !allowCreate) throw new Error(`No vault in ${outDir}. Run "npm run vault" first.`);
  let passphrase = process.env.LH_PASSPHRASE;
  if (!passphrase) {
    passphrase = await promptHidden(isNew ? "Choose a vault passphrase: " : "Vault passphrase: ");
    if (isNew && (await promptHidden("Type it again: ")) !== passphrase) throw new Error("Passphrases did not match");
  }
  if (isNew && passphrase.length < MIN_PASSPHRASE)
    throw new Error(`Use at least ${MIN_PASSPHRASE} characters; four random words is a good choice`);
  if (isNew) {
    const { header, key } = await createVault(passphrase);
    return { header, key, headerPath, isNew };
  }
  const header = JSON.parse(await readFile(headerPath, "utf8")) as VaultHeader;
  return { header, key: await unlockVault(header, passphrase), headerPath, isNew };
}
