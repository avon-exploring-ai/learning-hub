export type VideoStatus = "unwatched" | "watching" | "watched" | "rewatch";

export const STATUS_LABELS: Record<VideoStatus, string> = {
  unwatched: "To watch",
  watching: "Watching",
  watched: "Watched",
  rewatch: "Rewatch",
};

export interface Video {
  id: string;
  url: string;
  title: string;
  category: string;
  status: VideoStatus;
  added: string;
  updated: string;
}

export interface VideosDoc {
  format: 1;
  videos: Video[];
}

export type VideoOp =
  | { type: "add"; video: Video }
  | { type: "status"; id: string; status: VideoStatus; at: string }
  | { type: "edit"; id: string; title?: string; category?: string; at: string }
  | { type: "remove"; id: string };

export const emptyVideos = (): VideosDoc => ({ format: 1, videos: [] });

export function normaliseStatus(raw: string): VideoStatus {
  const s = raw.trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (s === "watched") return "watched";
  if (s === "rewatch") return "rewatch";
  if (s === "partially_watched" || s === "partly_watched" || s === "watching") return "watching";
  return "unwatched";
}

export interface YouTubeRef {
  kind: "video" | "playlist";
  id: string;
}

/** Recognise watch, short, embed, youtu.be and playlist links. */
export function parseYouTube(url: string): YouTubeRef | null {
  let u: URL;
  try {
    u = new URL(url.trim());
  } catch {
    return null;
  }
  const host = u.hostname.replace(/^(www|m|music)\./, "");
  const ok = /^[\w-]{6,}$/;
  if (host === "youtu.be") {
    const id = u.pathname.slice(1).split("/")[0];
    return ok.test(id) ? { kind: "video", id } : null;
  }
  if (host !== "youtube.com" && host !== "youtube-nocookie.com") return null;
  const v = u.searchParams.get("v");
  if (u.pathname === "/watch" && v && ok.test(v)) return { kind: "video", id: v };
  const m = /^\/(?:shorts|embed|live)\/([\w-]+)/.exec(u.pathname);
  if (m && m[1] !== "videoseries" && ok.test(m[1])) return { kind: "video", id: m[1] };
  const list = u.searchParams.get("list");
  if (list && ok.test(list)) return { kind: "playlist", id: list };
  return null;
}

export function videoIdFor(url: string): string {
  const ref = parseYouTube(url);
  if (ref) return `${ref.kind === "video" ? "yt" : "ytpl"}-${ref.id}`;
  let h = 0;
  for (const c of url) h = (Math.imul(h, 31) + c.charCodeAt(0)) | 0;
  return `url-${(h >>> 0).toString(36)}`;
}

export function embedUrl(video: Video): string | null {
  const ref = parseYouTube(video.url);
  if (!ref) return null;
  return ref.kind === "video"
    ? `https://www.youtube-nocookie.com/embed/${ref.id}?rel=0&playsinline=1`
    : `https://www.youtube-nocookie.com/embed/videoseries?list=${ref.id}&rel=0&playsinline=1`;
}

export function thumbnailUrl(video: Video): string | null {
  const ref = parseYouTube(video.url);
  return ref?.kind === "video" ? `https://i.ytimg.com/vi/${ref.id}/mqdefault.jpg` : null;
}

/** Replay pending changes on top of a saved document. Pure; never mutates its input. */
export function applyOps(doc: VideosDoc, ops: VideoOp[]): VideosDoc {
  let videos = doc.videos.slice();
  for (const op of ops) {
    switch (op.type) {
      case "add":
        if (!videos.some((v) => v.id === op.video.id)) videos = [op.video, ...videos];
        break;
      case "status":
        videos = videos.map((v) => (v.id === op.id ? { ...v, status: op.status, updated: op.at } : v));
        break;
      case "edit":
        videos = videos.map((v) =>
          v.id === op.id
            ? { ...v, title: op.title ?? v.title, category: op.category ?? v.category, updated: op.at }
            : v,
        );
        break;
      case "remove":
        videos = videos.filter((v) => v.id !== op.id);
        break;
    }
  }
  return { format: 1, videos };
}

export function categoriesOf(videos: Video[]): string[] {
  return [...new Set(videos.map((v) => v.category))].sort((a, b) => a.localeCompare(b));
}
