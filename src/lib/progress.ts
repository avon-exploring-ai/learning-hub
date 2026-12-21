import type { VaultSource } from "./source.ts";
import { SyncedStore, type SyncedView } from "./synced-store.ts";

/** Where listening stopped in one note. */
export interface Position {
  index: number;
  total: number;
  section?: string;
  at: string;
}

export interface ProgressDoc {
  format: 1;
  notes: Record<string, Position>;
}

export type ProgressOp = { type: "position"; noteId: string } & Position;

export const emptyProgress = (): ProgressDoc => ({ format: 1, notes: {} });

/** Latest time wins, so an old device cannot rewind a newer position. */
export function applyProgress(doc: ProgressDoc, ops: ProgressOp[]): ProgressDoc {
  const notes = { ...doc.notes };
  for (const { type: _t, noteId, ...pos } of ops) {
    if (!notes[noteId] || notes[noteId].at <= pos.at) notes[noteId] = pos;
  }
  return { format: 1, notes };
}

/** Only the newest position per note is worth saving. */
export function compactProgress(ops: ProgressOp[]): ProgressOp[] {
  const latest = new Map<string, ProgressOp>();
  for (const op of ops) latest.set(op.noteId, op);
  return [...latest.values()];
}

export type ProgressStore = SyncedStore<ProgressDoc, ProgressOp>;
export type ProgressView = SyncedView<ProgressDoc>;

export const createProgressStore = (key: CryptoKey, source: VaultSource | null): ProgressStore =>
  new SyncedStore(key, source, {
    file: "progress.bin",
    localKey: "progressLocal",
    empty: emptyProgress,
    apply: applyProgress,
    compact: compactProgress,
    message: () => "Update listening position",
  });
