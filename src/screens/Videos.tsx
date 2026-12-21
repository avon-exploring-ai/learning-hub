import { useMemo, useState, type FormEvent } from "react";
import { videoHref, videosHref } from "../lib/route.ts";
import type { VideoStore, VideosView } from "../lib/video-store.ts";
import {
  categoriesOf,
  embedUrl,
  parseYouTube,
  STATUS_LABELS,
  thumbnailUrl,
  videoIdFor,
  type Video,
  type VideoStatus,
} from "../lib/videos.ts";

const STATUSES = Object.keys(STATUS_LABELS) as VideoStatus[];
type Filter = VideoStatus | "all";

export function SyncLine({ view }: { view: VideosView }) {
  if (view.error) return <p className="sync error">Not saved: {view.error}</p>;
  if (view.syncing) return <p className="sync muted">Saving…</p>;
  if (view.pending)
    return (
      <p className="sync muted">
        {view.pending} {view.pending === 1 ? "change" : "changes"} waiting to save (offline)
      </p>
    );
  return <p className="sync muted">All changes saved</p>;
}

function StatusSelect({ video, store }: { video: Video; store: VideoStore }) {
  return (
    <select
      className={`status-select s-${video.status}`}
      value={video.status}
      aria-label={`Status of ${video.title}`}
      onChange={(e) =>
        store.change({ type: "status", id: video.id, status: e.target.value as VideoStatus, at: new Date().toISOString() })
      }
    >
      {STATUSES.map((s) => (
        <option key={s} value={s}>
          {STATUS_LABELS[s]}
        </option>
      ))}
    </select>
  );
}

export function VideosPage({ view, store }: { view: VideosView; store: VideoStore }) {
  const [filter, setFilter] = useState<Filter>("unwatched");
  const [category, setCategory] = useState("");
  const [adding, setAdding] = useState(false);
  const videos = view.doc.videos;
  const categories = useMemo(() => categoriesOf(videos), [videos]);
  const inCategory = category ? videos.filter((v) => v.category === category) : videos;
  const shown = filter === "all" ? inCategory : inCategory.filter((v) => v.status === filter);
  const count = (f: Filter) => (f === "all" ? inCategory.length : inCategory.filter((v) => v.status === f).length);

  return (
    <div className="page">
      <div className="page-head">
        <h1>Videos</h1>
        <button className="secondary" onClick={() => setAdding((a) => !a)}>
          {adding ? "Close" : "Add video"}
        </button>
      </div>
      {adding && <AddVideo store={store} categories={categories} onDone={() => setAdding(false)} />}
      <div className="chips" role="tablist" aria-label="Filter by status">
        {[...STATUSES, "all" as const].map((f) => (
          <button
            key={f}
            role="tab"
            aria-selected={filter === f}
            className="chip"
            onClick={() => setFilter(f)}
          >
            {f === "all" ? "All" : STATUS_LABELS[f]} <span className="count">{count(f)}</span>
          </button>
        ))}
      </div>
      <select className="category-select" value={category} onChange={(e) => setCategory(e.target.value)}>
        <option value="">All categories</option>
        {categories.map((c) => (
          <option key={c} value={c}>
            {c}
          </option>
        ))}
      </select>
      <SyncLine view={view} />
      {!view.loaded ? (
        <p className="muted">Loading…</p>
      ) : shown.length === 0 ? (
        <p className="muted">Nothing here.</p>
      ) : (
        <ul className="video-list">
          {shown.map((v) => (
            <li key={v.id}>
              <a href={videoHref(v.id)} className="video-main">
                <Thumb video={v} />
                <span className="video-text">
                  <span className="video-title">{v.title}</span>
                  <span className="muted small">{v.category}</span>
                </span>
              </a>
              <StatusSelect video={v} store={store} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Thumb({ video }: { video: Video }) {
  const src = thumbnailUrl(video);
  return src ? (
    <img className="thumb" src={src} alt="" loading="lazy" />
  ) : (
    <span className="thumb thumb-empty" aria-hidden="true">
      ▶
    </span>
  );
}

export function VideoView({ video, view, store }: { video: Video; view: VideosView; store: VideoStore }) {
  const embed = embedUrl(video);
  const remove = () => {
    if (!confirm(`Remove "${video.title}"?`)) return;
    void store.change({ type: "remove", id: video.id });
    location.hash = videosHref;
  };
  return (
    <div className="page">
      <nav className="crumbs" aria-label="Breadcrumb">
        <a href="#/">Home</a> / <a href={videosHref}>Videos</a> / {video.category}
      </nav>
      <h1 className="video-heading">{video.title}</h1>
      {embed && (
        <div className="player">
          <iframe
            src={embed}
            title={video.title}
            allow="encrypted-media; picture-in-picture; fullscreen"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
          />
        </div>
      )}
      <div className="status-buttons" role="group" aria-label="Status">
        {STATUSES.map((s) => (
          <button
            key={s}
            className="chip"
            aria-pressed={video.status === s}
            onClick={() => store.change({ type: "status", id: video.id, status: s, at: new Date().toISOString() })}
          >
            {STATUS_LABELS[s]}
          </button>
        ))}
      </div>
      <SyncLine view={view} />
      <p className="video-actions">
        <a href={video.url} target="_blank" rel="noopener noreferrer">
          Open in YouTube
        </a>
        <button className="link danger" onClick={remove}>
          Remove
        </button>
      </p>
    </div>
  );
}

async function lookUpTitle(url: string): Promise<string | null> {
  try {
    const res = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(url)}`, {
      credentials: "omit",
      referrerPolicy: "no-referrer",
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { title?: string };
    return body.title ?? null;
  } catch {
    return null;
  }
}

function AddVideo({ store, categories, onDone }: { store: VideoStore; categories: string[]; onDone: () => void }) {
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState(categories[0] ?? "");
  const [error, setError] = useState("");
  const [looking, setLooking] = useState(false);

  const fillTitle = async (value: string) => {
    if (title || !parseYouTube(value)) return;
    setLooking(true);
    const found = await lookUpTitle(value.trim());
    setLooking(false);
    if (found) setTitle((t) => t || found);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const clean = url.trim();
    if (!parseYouTube(clean)) return setError("That doesn't look like a YouTube video or playlist link.");
    const now = new Date().toISOString();
    void store.change({
      type: "add",
      video: {
        id: videoIdFor(clean),
        url: clean,
        title: title.trim() || clean,
        category: category.trim() || "Uncategorised",
        status: "unwatched",
        added: now,
        updated: now,
      },
    });
    onDone();
  };

  return (
    <form className="card add-video" onSubmit={submit}>
      <label>
        YouTube link
        <input
          type="url"
          value={url}
          onChange={(e) => {
            setUrl(e.target.value);
            setError("");
          }}
          onBlur={(e) => fillTitle(e.target.value)}
          onPaste={(e) => fillTitle(e.clipboardData.getData("text"))}
          placeholder="https://youtu.be/…"
          autoCapitalize="none"
          required
        />
      </label>
      <label>
        Title
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={looking ? "Looking up…" : ""} />
      </label>
      <label>
        Category
        <input value={category} onChange={(e) => setCategory(e.target.value)} list="video-categories" />
        <datalist id="video-categories">
          {categories.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
      </label>
      {error && <p className="error">{error}</p>}
      <button className="primary">Add</button>
    </form>
  );
}
