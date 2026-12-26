import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { parse as parseYaml } from "yaml";
import { slugify, type Note } from "../src/lib/content.ts";

/** Folders handled by later features, not shown as notes yet. */
const SKIP_DIRS = new Set(["Videos"]);

function asDate(value: unknown): string | undefined {
  if (value instanceof Date) return value.toISOString();
  return typeof value === "string" ? value : undefined;
}

/** Parse one Markdown file. relPath uses "/" separators, e.g. "Gen AI/rag.md". */
/** The text of a "# Heading" on the note's first non-blank line, without emphasis marks. */
export function leadingH1(body: string): string | undefined {
  const m = /^\s*#\s+(.+?)\s*#*\s*$/m.exec(body.trimStart().split("\n", 1)[0]);
  const text = m?.[1].replace(/[*_]{1,3}(.+?)[*_]{1,3}/g, "$1").trim();
  return text || undefined;
}

export function parseNote(relPath: string, text: string): Note {
  const parts = relPath.split("/");
  const file = parts.pop()!;
  const stem = file.replace(/\.md$/i, "");
  let meta: Record<string, unknown> = {};
  let body = text.replace(/^﻿/, "");
  const fm = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(body);
  if (fm) {
    const parsed = parseYaml(fm[1]);
    if (parsed && typeof parsed === "object") meta = parsed as Record<string, unknown>;
    body = body.slice(fm[0].length);
  }
  return {
    id: [...parts, stem].map(slugify).join("/"),
    topicPath: parts,
    title: (typeof meta.title === "string" && meta.title.trim() ? meta.title.trim() : (leadingH1(body) ?? stem)).replace(/`/g, ""),
    publish: meta.publish === true,
    order: typeof meta.order === "number" ? meta.order : undefined,
    created: asDate(meta.created),
    updated: asDate(meta.updated),
    body: body.trim() + "\n",
  };
}

export async function readNotes(root: string): Promise<Note[]> {
  const notes: Note[] = [];
  const walk = async (dir: string, rel: string[]) => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      if (entry.name.startsWith(".") || entry.name.startsWith("_")) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (rel.length === 0 && SKIP_DIRS.has(entry.name)) continue;
        await walk(full, [...rel, entry.name]);
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith(".md")) {
        notes.push(parseNote([...rel, entry.name].join("/"), await readFile(full, "utf8")));
      }
    }
  };
  await walk(root, []);
  const seen = new Map<string, string>();
  for (const n of notes) {
    if (seen.has(n.id)) throw new Error(`Two notes map to the same link "${n.id}": rename one of them`);
    seen.set(n.id, n.title);
  }
  return notes;
}
