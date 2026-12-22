/**
 * Add a list of videos to the library, skipping any already in it.
 *
 *   npm run add-videos -- LIST.txt [--category NAME] [--check]
 *
 * LIST.txt holds a title line followed by its link, e.g.
 *   1. Think in JavaScript
 *   https://www.youtube.com/watch?v=x7u2c0DhWEU
 * Lines that are neither (headings, notes) are ignored. --check only shows
 * what was read, without the passphrase.
 */
import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { decryptJson, encryptJson, WrongPassphraseError } from "../src/lib/crypto.ts";
import type { Bytes } from "../src/lib/encoding.ts";
import { applyOps, emptyVideos, parseYouTube, videoIdFor, type Video, type VideosDoc } from "../src/lib/videos.ts";
import { DEFAULT_VAULT, openVault, writeAtomic } from "./vault-cli.ts";

interface Entry {
  title: string;
  url: string;
}

export function parseList(text: string): Entry[] {
  const entries: Entry[] = [];
  let title = "";
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (/^https?:\/\//.test(line)) {
      if (parseYouTube(line)) entries.push({ title: title || line, url: line });
      title = "";
    } else {
      title = line;
    }
  }
  return entries;
}

function git(args: string[], cwd: string) {
  const r = spawnSync("git", args, { cwd, stdio: "inherit" });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")} failed`);
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      category: { type: "string", default: "AI Engineering Path" },
      vault: { type: "string", default: process.env.LH_VAULT_DIR ?? DEFAULT_VAULT },
      check: { type: "boolean", default: false },
    },
  });
  if (positionals.length !== 1) throw new Error("Give one list file: npm run add-videos -- LIST.txt");
  const entries = parseList(await readFile(positionals[0], "utf8"));
  if (values.check) {
    for (const e of entries) console.log(`${videoIdFor(e.url).padEnd(16)} ${e.title}`);
    console.log(`${entries.length} videos read.`);
    return;
  }

  const vault = values.vault!;
  git(["pull", "--rebase", "--quiet"], vault);
  const { key } = await openVault(vault, { allowCreate: false });
  const file = path.join(vault, "videos.bin");
  const doc = await readFile(file)
    .then((b) => decryptJson<VideosDoc>(key, new Uint8Array(b) as Bytes, "videos.bin"))
    .catch((e: NodeJS.ErrnoException) => (e.code === "ENOENT" ? emptyVideos() : Promise.reject(e)));

  const have = new Map(doc.videos.map((v) => [v.id, v]));
  const fresh: Entry[] = [];
  for (const e of entries) {
    const old = have.get(videoIdFor(e.url));
    if (old) console.log(`already there  ${old.title}  [${old.category}]`);
    else if (!fresh.some((f) => videoIdFor(f.url) === videoIdFor(e.url))) fresh.push(e);
  }
  if (!fresh.length) return console.log("Nothing new to add.");

  // New videos go on top; add in reverse so the list keeps the file's order.
  const now = Date.now();
  const ops = fresh
    .map((e, i): Video => {
      const at = new Date(now + (fresh.length - i)).toISOString();
      const url = e.url;
      return { id: videoIdFor(url), url, title: e.title, category: values.category!, status: "unwatched", added: at, updated: at };
    })
    .reverse()
    .map((video) => ({ type: "add" as const, video }));
  await writeAtomic(file, await encryptJson(key, applyOps(doc, ops), "videos.bin"));
  for (const e of fresh) console.log(`added          ${e.title}`);

  git(["add", "videos.bin"], vault);
  git(["commit", "--quiet", "-m", `Add ${fresh.length} videos`], vault);
  git(["push", "--quiet"], vault);
  console.log(`Added ${fresh.length}, skipped ${entries.length - fresh.length}. Pushed; reopen the app to see them.`);
}

main().catch((err) => {
  console.error(err instanceof WrongPassphraseError ? "Wrong passphrase for this vault." : `Error: ${err.message}`);
  process.exit(1);
});
