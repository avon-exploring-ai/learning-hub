/**
 * One-off: turn the exported video notes (one Markdown file per video) into
 * the app-owned encrypted videos.bin. Refuses to replace an existing one.
 *
 *   node scripts/import-videos.ts [--from DIR] [--out DIR]
 */
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { parse as parseYaml } from "yaml";
import { encryptJson, WrongPassphraseError } from "../src/lib/crypto.ts";
import { normaliseStatus, videoIdFor, type Video, type VideosDoc } from "../src/lib/videos.ts";
import { DEFAULT_NOTES, DEFAULT_VAULT, openVault, writeAtomic } from "./vault-cli.ts";

async function main() {
  const { values } = parseArgs({
    options: {
      from: { type: "string", default: path.join(DEFAULT_NOTES, "Videos") },
      out: { type: "string", default: DEFAULT_VAULT },
    },
  });
  const outFile = path.join(values.out!, "videos.bin");
  if (existsSync(outFile)) throw new Error(`${outFile} already exists; the app owns it now.`);

  const videos: Video[] = [];
  for (const name of (await readdir(values.from!)).filter((n) => n.endsWith(".md")).sort()) {
    const text = await readFile(path.join(values.from!, name), "utf8");
    const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
    if (!fm) continue;
    const m = parseYaml(fm[1]) as Record<string, unknown>;
    const url = String(m.url ?? "");
    const added = m.added instanceof Date ? m.added.toISOString() : String(m.added ?? new Date().toISOString());
    const id = videoIdFor(url);
    if (videos.some((v) => v.id === id)) continue;
    videos.push({
      id,
      url,
      title: String(m.title ?? name.replace(/\.md$/, "")),
      category: String(m.category ?? "Uncategorised"),
      status: normaliseStatus(String(m.status ?? "")),
      added,
      updated: added,
    });
  }

  const { key } = await openVault(values.out!, { allowCreate: false });
  const doc: VideosDoc = { format: 1, videos };
  await writeAtomic(outFile, await encryptJson(key, doc, "videos.bin"));
  console.log(`Imported ${videos.length} videos into ${outFile}`);
}

main().catch((err) => {
  console.error(err instanceof WrongPassphraseError ? "Wrong passphrase for this vault." : `Error: ${err.message}`);
  process.exit(1);
});
