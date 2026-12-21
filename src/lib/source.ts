import { fromB64, toB64, type Bytes } from "./encoding.ts";

export type SourceErrorKind = "auth" | "missing" | "network" | "conflict" | "other";

export class SourceError extends Error {
  kind: SourceErrorKind;
  constructor(kind: SourceErrorKind, message: string) {
    super(message);
    this.kind = kind;
  }
}

export interface Versioned {
  bytes: Bytes;
  /** Opaque version id; pass it back when writing to detect lost updates. */
  sha: string;
}

export interface VaultSource {
  fetchFile(name: string): Promise<Bytes>;
  /** Read a small file with its version id, or null if it does not exist yet. */
  readVersioned(name: string): Promise<Versioned | null>;
  /** Write only if the file is still at `sha` (null = must not exist). Returns the new sha. */
  writeVersioned(name: string, bytes: Bytes, sha: string | null, message: string): Promise<string>;
}

async function request(url: string, init: RequestInit): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, cache: "no-store" });
  } catch {
    throw new SourceError("network", "Could not reach the vault (offline?)");
  }
  if (res.status === 401 || res.status === 403)
    throw new SourceError("auth", "GitHub refused the access token. It may be wrong, expired or read-only.");
  if (res.status === 409 || res.status === 412 || res.status === 422)
    throw new SourceError("conflict", "Changed on another device");
  if (res.status !== 404 && !res.ok) throw new SourceError("other", `Vault request failed (${res.status})`);
  return res;
}

async function bytesOf(res: Response): Promise<Bytes> {
  if (res.status === 404) throw new SourceError("missing", "Repository or vault file not found.");
  return new Uint8Array(await res.arrayBuffer());
}

/** Dev only: Vite serves the local vault folder (see vite.config.ts). */
export function devSource(): VaultSource {
  const api = (name: string) => `/__vault-api/${encodeURIComponent(name)}`;
  return {
    fetchFile: async (name) => bytesOf(await request(`/__vault/${encodeURIComponent(name)}`, {})),
    async readVersioned(name) {
      const res = await request(api(name), {});
      if (res.status === 404) return null;
      const body = (await res.json()) as { sha: string; content: string };
      return { sha: body.sha, bytes: fromB64(body.content) };
    },
    async writeVersioned(name, bytes, sha) {
      const res = await request(api(name), {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: toB64(bytes), sha }),
      });
      return ((await res.json()) as { sha: string }).sha;
    },
  };
}

/** Private GitHub repo through the REST API with a fine-grained token. */
export function githubSource(owner: string, repo: string, token: string): VaultSource {
  const base = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/`;
  const headers = (accept: string) => ({
    Authorization: `Bearer ${token}`,
    Accept: accept,
    "X-GitHub-Api-Version": "2022-11-28",
  });
  const fetchFile = async (name: string) =>
    bytesOf(await request(base + encodeURIComponent(name), { headers: headers("application/vnd.github.raw") }));
  return {
    fetchFile,
    async readVersioned(name) {
      const res = await request(base + encodeURIComponent(name), { headers: headers("application/vnd.github+json") });
      if (res.status === 404) return null;
      const body = (await res.json()) as { sha: string; content?: string; encoding?: string };
      // Files over 1 MB come back without inline content.
      const bytes =
        body.encoding === "base64" && body.content ? fromB64(body.content.replace(/\s/g, "")) : await fetchFile(name);
      return { sha: body.sha, bytes };
    },
    async writeVersioned(name, bytes, sha, message) {
      const res = await request(base + encodeURIComponent(name), {
        method: "PUT",
        headers: { ...headers("application/vnd.github+json"), "Content-Type": "application/json" },
        body: JSON.stringify(sha ? { message, content: toB64(bytes), sha } : { message, content: toB64(bytes) }),
      });
      if (res.status === 404) throw new SourceError("missing", "Repository not found, or the token cannot write to it.");
      return ((await res.json()) as { content: { sha: string } }).content.sha;
    },
  };
}
