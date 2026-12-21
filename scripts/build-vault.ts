/**
 * Encrypt the plain notes folder into the vault folder.
 *
 *   npm run vault -- [--notes DIR] [--out DIR]
 *
 * Only notes.bin and vault.json are written; videos.bin belongs to the app.
 */
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { encryptJson, sha256Hex, WrongPassphraseError } from "../src/lib/crypto.ts";
import type { NotesBundle } from "../src/lib/content.ts";
import { readNotes } from "./read-notes.ts";
import { DEFAULT_NOTES, DEFAULT_VAULT, openVault, writeAtomic } from "./vault-cli.ts";

async function main() {
  const { values } = parseArgs({
    options: { notes: { type: "string", default: DEFAULT_NOTES }, out: { type: "string", default: DEFAULT_VAULT } },
  });
  const notesDir = path.resolve(values.notes!);
  const outDir = path.resolve(values.out!);
  if (!existsSync(notesDir)) throw new Error(`Notes folder not found: ${notesDir}`);
  await mkdir(outDir, { recursive: true });

  const { header, key, headerPath, isNew } = await openVault(outDir, { allowCreate: true });
  const notes = await readNotes(notesDir);
  const bundle: NotesBundle = { format: 1, builtAt: new Date().toISOString(), notes };
  const blob = await encryptJson(key, bundle, "notes.bin");
  await writeAtomic(path.join(outDir, "notes.bin"), blob);
  header.files["notes.bin"] = { sha256: await sha256Hex(blob), size: blob.length };
  header.updated = bundle.builtAt;
  await writeAtomic(headerPath, JSON.stringify(header, null, 2) + "\n");

  const topics = new Set(notes.map((n) => n.topicPath[0] ?? "(top level)"));
  console.log(`${isNew ? "Created" : "Updated"} vault in ${outDir}`);
  console.log(`${notes.length} notes in ${topics.size} topics, ${(blob.length / 1024).toFixed(0)} KB encrypted`);
}

main().catch((err) => {
  console.error(err instanceof WrongPassphraseError ? "Wrong passphrase for this vault." : `Error: ${err.message}`);
  process.exit(1);
});
