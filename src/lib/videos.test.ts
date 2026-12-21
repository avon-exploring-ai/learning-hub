import { describe, expect, it } from "vitest";
import { applyOps, embedUrl, normaliseStatus, parseYouTube, videoIdFor, type Video } from "./videos.ts";

const v = (id: string, status: Video["status"] = "unwatched"): Video => ({
  id,
  url: `https://youtu.be/${id}`,
  title: id,
  category: "AI",
  status,
  added: "2026-01-01",
  updated: "2026-01-01",
});

describe("parseYouTube", () => {
  it.each([
    ["https://www.youtube.com/watch?v=kmJz8w5ij8Y", "video", "kmJz8w5ij8Y"],
    ["https://youtu.be/kmJz8w5ij8Y?t=30", "video", "kmJz8w5ij8Y"],
    ["https://m.youtube.com/shorts/abcDEF12345", "video", "abcDEF12345"],
    ["https://www.youtube.com/playlist?list=PL-osiE80TeTt2d9bfVyTiXJA-UTHn6WwU", "playlist", "PL-osiE80TeTt2d9bfVyTiXJA-UTHn6WwU"],
  ])("%s", (url, kind, id) => {
    expect(parseYouTube(url)).toEqual({ kind, id });
  });

  it("rejects other sites and junk", () => {
    expect(parseYouTube("https://evil.example/watch?v=kmJz8w5ij8Y")).toBeNull();
    expect(parseYouTube("not a url")).toBeNull();
  });

  it("builds privacy-enhanced embed links", () => {
    expect(embedUrl(v("kmJz8w5ij8Y"))).toMatch(/^https:\/\/www\.youtube-nocookie\.com\/embed\/kmJz8w5ij8Y\?/);
  });

  it("gives the same id for different links to one video", () => {
    expect(videoIdFor("https://youtu.be/kmJz8w5ij8Y")).toBe(videoIdFor("https://www.youtube.com/watch?v=kmJz8w5ij8Y"));
  });
});

describe("applyOps", () => {
  it("applies changes in order without touching the input", () => {
    const base = { format: 1 as const, videos: [v("aaaaaa"), v("bbbbbb")] };
    const out = applyOps(base, [
      { type: "status", id: "aaaaaa", status: "watched", at: "t1" },
      { type: "add", video: v("cccccc") },
      { type: "remove", id: "bbbbbb" },
    ]);
    expect(out.videos.map((x) => [x.id, x.status])).toEqual([
      ["cccccc", "unwatched"],
      ["aaaaaa", "watched"],
    ]);
    expect(base.videos[0].status).toBe("unwatched");
  });

  it("merges a phone change onto a newer copy from another device", () => {
    const newer = { format: 1 as const, videos: [v("aaaaaa", "watching"), v("bbbbbb", "watched")] };
    const out = applyOps(newer, [{ type: "status", id: "aaaaaa", status: "watched", at: "t2" }]);
    expect(out.videos.map((x) => x.status)).toEqual(["watched", "watched"]);
  });

  it("ignores a duplicate add", () => {
    const base = { format: 1 as const, videos: [v("aaaaaa")] };
    expect(applyOps(base, [{ type: "add", video: v("aaaaaa") }]).videos).toHaveLength(1);
  });
});

describe("normaliseStatus", () => {
  it("maps old statuses", () => {
    expect(normaliseStatus("partly watched")).toBe("watching");
    expect(normaliseStatus("partially_watched")).toBe("watching");
    expect(normaliseStatus("unwatched")).toBe("unwatched");
    expect(normaliseStatus("")).toBe("unwatched");
  });
});
