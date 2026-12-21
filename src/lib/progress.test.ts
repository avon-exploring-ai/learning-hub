import { describe, expect, it } from "vitest";
import { applyProgress, compactProgress, emptyProgress, type ProgressOp } from "./progress.ts";

const op = (noteId: string, index: number, at: string): ProgressOp => ({ type: "position", noteId, index, total: 50, at });

describe("listening progress", () => {
  it("keeps the newest position per note", () => {
    const doc = applyProgress(emptyProgress(), [op("a", 3, "2026-01-01T10:00"), op("a", 9, "2026-01-01T10:05")]);
    expect(doc.notes.a.index).toBe(9);
  });

  it("does not let an older device rewind a newer position", () => {
    const newer = applyProgress(emptyProgress(), [op("a", 20, "2026-01-02")]);
    expect(applyProgress(newer, [op("a", 2, "2026-01-01")]).notes.a.index).toBe(20);
  });

  it("compacts to one pending change per note", () => {
    const ops = [op("a", 1, "t1"), op("b", 1, "t1"), op("a", 2, "t2")];
    expect(compactProgress(ops).map((o) => [o.noteId, o.index])).toEqual([
      ["a", 2],
      ["b", 1],
    ]);
  });
});
