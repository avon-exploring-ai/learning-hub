/**
 * Encrypt the plain notes folder into the vault folder.
 *
 *   npm run vault -- [--notes DIR] [--out DIR]
 *
 * Defaults: ~/Documents/learning-hub-notes -> ~/Documents/learning-hub-data
 * Asks for the passphrase (or reads LH_PASSPHRASE). The first run creates the
 * vault; later runs must use the same passphrase.
 */
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import {
  createVault,
  encryptJson,
  sha256Hex,
  unlockVault,
  WrongPassphraseError,
  type VaultHeader,
} from "../src/lib/crypto.ts";
import type { NotesBundle } from "../src/lib/content.ts";
import { readNotes } from "./read-notes.ts";

const MIN_PASSPHRASE = 12;

function promptHidden(question: string): Promise<string> {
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
        if (c === "\u007f" || c === "\b") buf = buf.slice(0, -1);
        else buf += c;
      }
    };
    stdin.setRawMode(true);
    stdin.setEncoding("utf8");
    stdin.resume();
    stdin.on("data", onData);
  });
}

async function writeAtomic(file: string, data: string | Uint8Array) {
  const tmp = `${file}.tmp`;
  await writeFile(tmp, data);
  await rename(tmp, file);
}

async function main() {
  const { values } = parseArgs({
    options: {
      notes: { type: "string", default: path.join(os.homedir(), "Documents/learning-hub-notes") },
      out: { type: "string", default: path.join(os.homedir(), "Documents/learning-hub-data") },
    },
  });
  const notesDir = path.resolve(values.notes!);
  const outDir = path.resolve(values.out!);
  if (!existsSync(notesDir)) throw new Error(`Notes folder not found: ${notesDir}`);
  await mkdir(outDir, { recursive: true });

  const headerPath = path.join(outDir, "vault.json");
  const isNew = !existsSync(headerPath);
  let passphrase = process.env.LH_PASSPHRASE;
  if (!passphrase) {
    passphrase = await promptHidden(isNew ? "Choose a vault passphrase: " : "Vault passphrase: ");
    if (isNew && (await promptHidden("Type it again: ")) !== passphrase) throw new Error("Passphrases did not match");
  }
  if (isNew && passphrase.length < MIN_PASSPHRASE)
    throw new Error(`Use at least ${MIN_PASSPHRASE} characters; four random words is a good choice`);

  let header: VaultHeader;
  let key: CryptoKey;
  if (isNew) {
    ({ header, key } = await createVault(passphrase));
  } else {
    header = JSON.parse(await readFile(headerPath, "utf8")) as VaultHeader;
    key = await unlockVault(header, passphrase);
  }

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
