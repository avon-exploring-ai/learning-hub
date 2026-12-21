import type { Bytes } from "./encoding.ts";

export type SourceErrorKind = "auth" | "missing" | "network" | "other";

export class SourceError extends Error {
  kind: SourceErrorKind;
  constructor(kind: SourceErrorKind, message: string) {
    super(message);
    this.kind = kind;
  }
}

export interface VaultSource {
  fetchFile(name: string): Promise<Bytes>;
}

async function get(url: string, init: RequestInit): Promise<Bytes> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, cache: "no-store" });
  } catch {
    throw new SourceError("network", "Could not reach the vault (offline?)");
  }
  if (res.status === 401 || res.status === 403)
    throw new SourceError("auth", "GitHub refused the access token. It may be wrong or expired.");
  if (res.status === 404) throw new SourceError("missing", "Repository or vault file not found.");
  if (!res.ok) throw new SourceError("other", `Vault request failed (${res.status})`);
  return new Uint8Array(await res.arrayBuffer());
}

/** Dev only: Vite serves the local vault folder at /__vault/. */
export function devSource(): VaultSource {
  return { fetchFile: (name) => get(`/__vault/${encodeURIComponent(name)}`, {}) };
}

/** Private GitHub repo, read through the REST API with a fine-grained token. */
export function githubSource(owner: string, repo: string, token: string): VaultSource {
  const base = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/`;
  return {
    fetchFile: (name) =>
      get(base + encodeURIComponent(name), {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/vnd.github.raw",
          "X-GitHub-Api-Version": "2022-11-28",
        },
      }),
  };
}
