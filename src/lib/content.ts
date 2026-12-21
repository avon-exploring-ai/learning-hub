export interface Note {
  /** URL-safe path, e.g. "pandas/pivots". */
  id: string;
  /** Folder names from the notes root, e.g. ["Gen AI", "Prompting"]. */
  topicPath: string[];
  title: string;
  publish: boolean;
  order?: number;
  created?: string;
  updated?: string;
  body: string;
}

export interface NotesBundle {
  format: 1;
  builtAt: string;
  notes: Note[];
}

export interface TopicNode {
  name: string;
  path: string[];
  id: string;
  children: TopicNode[];
  notes: Note[];
}

export function slugify(text: string): string {
  return text
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function compareNotes(a: Note, b: Note): number {
  const ao = a.order ?? Number.MAX_SAFE_INTEGER;
  const bo = b.order ?? Number.MAX_SAFE_INTEGER;
  return ao - bo || a.title.localeCompare(b.title);
}

export function buildTree(notes: Note[]): TopicNode {
  const root: TopicNode = { name: "", path: [], id: "", children: [], notes: [] };
  for (const note of notes) {
    let node = root;
    for (const name of note.topicPath) {
      let child = node.children.find((c) => c.name === name);
      if (!child) {
        const path = [...node.path, name];
        child = { name, path, id: path.map(slugify).join("/"), children: [], notes: [] };
        node.children.push(child);
      }
      node = child;
    }
    node.notes.push(note);
  }
  const sort = (node: TopicNode) => {
    node.children.sort((a, b) => a.name.localeCompare(b.name));
    node.notes.sort(compareNotes);
    node.children.forEach(sort);
  };
  sort(root);
  return root;
}

export function findTopic(root: TopicNode, id: string): TopicNode | undefined {
  if (root.id === id) return root;
  for (const child of root.children) {
    const hit = findTopic(child, id);
    if (hit) return hit;
  }
  return undefined;
}

export function countNotes(node: TopicNode): number {
  return node.notes.length + node.children.reduce((n, c) => n + countNotes(c), 0);
}

export interface SearchHit {
  note: Note;
  snippet: string;
}

/** Every term must appear in the title or body; title matches rank first. */
export function searchNotes(notes: Note[], query: string, limit = 50): SearchHit[] {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  const scored: { hit: SearchHit; score: number }[] = [];
  for (const note of notes) {
    const title = note.title.toLowerCase();
    const body = note.body.toLowerCase();
    if (!terms.every((t) => title.includes(t) || body.includes(t))) continue;
    const score = terms.reduce((s, t) => s + (title.includes(t) ? 10 : 0) + (body.includes(t) ? 1 : 0), 0);
    const at = body.indexOf(terms[0]);
    const start = Math.max(0, at - 60);
    const snippet =
      at < 0 ? "" : (start ? "…" : "") + note.body.slice(start, at + 100).replace(/\s+/g, " ").trim() + "…";
    scored.push({ hit: { note, snippet }, score });
  }
  return scored
    .sort((a, b) => b.score - a.score || compareNotes(a.hit.note, b.hit.note))
    .slice(0, limit)
    .map((s) => s.hit);
}
