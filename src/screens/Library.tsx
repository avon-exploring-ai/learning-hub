import { useEffect, useMemo, useRef, useState } from "react";
import { Markdown } from "../components/Markdown.tsx";
import {
  buildTree,
  countNotes,
  findTopic,
  searchNotes,
  slugify,
  type Note,
  type NotesBundle,
  type TopicNode,
} from "../lib/content.ts";
import { noteHref, topicHref, useHashRoute, videoHref, videosHref, type Route } from "../lib/route.ts";
import { VideoStore, type VideosView } from "../lib/video-store.ts";
import type { Video } from "../lib/videos.ts";
import type { Session } from "../lib/vault.ts";
import { VideosPage, VideoView } from "./Videos.tsx";

interface Props {
  bundle: NotesBundle;
  status: string;
  offline: boolean;
  session: Session;
  onLock: () => void;
}

function useVideos(session: Session): [VideoStore, VideosView] {
  const store = useMemo(() => new VideoStore(session.key, session.source), [session]);
  const [view, setView] = useState(() => store.view());
  useEffect(() => {
    const unsubscribe = store.subscribe(setView);
    void store.load();
    const retry = () => document.visibilityState === "visible" && void store.sync();
    addEventListener("online", retry);
    document.addEventListener("visibilitychange", retry);
    return () => {
      unsubscribe();
      removeEventListener("online", retry);
      document.removeEventListener("visibilitychange", retry);
    };
  }, [store]);
  return [store, view];
}

export function Library({ bundle, status, offline, session, onLock }: Props) {
  const [route, hash] = useHashRoute();
  const tree = useMemo(() => buildTree(bundle.notes), [bundle]);
  const byId = useMemo(() => new Map(bundle.notes.map((n) => [n.id, n])), [bundle]);
  const [query, setQuery] = useState("");
  const [drawer, setDrawer] = useState(false);
  const [videoStore, videos] = useVideos(session);
  const toWatch = videos.doc.videos.filter((v) => v.status === "unwatched").length;

  useEffect(() => {
    setDrawer(false);
    setQuery("");
    window.scrollTo(0, 0);
  }, [hash]);

  const note = route.kind === "note" ? byId.get(route.id) : undefined;
  const topic = route.kind === "topic" ? findTopic(tree, route.id) : undefined;
  const video = route.kind === "video" ? videos.doc.videos.find((v) => v.id === route.id) : undefined;

  return (
    <div className={`shell ${drawer ? "drawer-open" : ""}`}>
      <header className="topbar">
        <button className="icon-btn menu-btn" aria-label="Topics" onClick={() => setDrawer((d) => !d)}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 6h16M4 12h16M4 18h16" />
          </svg>
        </button>
        <a className="brand" href="#/">
          Learning Hub
        </a>
        <input
          className="search"
          type="search"
          placeholder="Search notes"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Search notes"
        />
      </header>

      <aside className="sidebar" aria-label="Topics">
        <nav>
          <a href={videosHref} className="side-link" aria-current={route.kind.startsWith("video") ? "page" : undefined}>
            <span>Videos</span>
            <span className="count">{toWatch} to watch</span>
          </a>
          <TopicTree node={tree} route={route} />
        </nav>
        <footer className="sidebar-foot">
          <p className={offline ? "status offline" : "status"}>{status}</p>
          <button className="link" onClick={onLock}>
            Lock
          </button>
        </footer>
      </aside>
      <div className="scrim" onClick={() => setDrawer(false)} />

      <main className="content">
        {query.trim() ? (
          <SearchResults notes={bundle.notes} videos={videos.doc.videos} query={query} />
        ) : note ? (
          <NoteView key={note.id} note={note} />
        ) : topic ? (
          <TopicView topic={topic} />
        ) : route.kind === "videos" ? (
          <VideosPage view={videos} store={videoStore} />
        ) : video ? (
          <VideoView key={video.id} video={video} view={videos} store={videoStore} />
        ) : route.kind === "video" && !videos.loaded ? (
          <p className="muted">Loading…</p>
        ) : route.kind === "home" ? (
          <Home tree={tree} notes={bundle.notes} toWatch={toWatch} />
        ) : (
          <p className="muted">That page does not exist any more.</p>
        )}
      </main>
    </div>
  );
}

function containsNote(node: TopicNode, id: string): boolean {
  return node.notes.some((n) => n.id === id) || node.children.some((c) => containsNote(c, id));
}

function TopicTree({ node, route }: { node: TopicNode; route: Route }) {
  return (
    <ul className="tree">
      {node.children.map((child) => {
        const open =
          (route.kind === "note" && containsNote(child, route.id)) ||
          (route.kind === "topic" && (route.id + "/").startsWith(child.id + "/"));
        return (
          <li key={child.id}>
            <details open={open}>
              <summary>
                <span>{child.name}</span>
                <span className="count">{countNotes(child)}</span>
              </summary>
              <TopicTree node={child} route={route} />
            </details>
          </li>
        );
      })}
      {node.notes.map((n) => (
        <li key={n.id}>
          <a
            href={noteHref(n.id)}
            className="tree-note"
            aria-current={route.kind === "note" && route.id === n.id ? "page" : undefined}
          >
            {n.title}
          </a>
        </li>
      ))}
    </ul>
  );
}

function Breadcrumb({ path }: { path: string[] }) {
  return (
    <nav className="crumbs" aria-label="Breadcrumb">
      <a href="#/">Home</a>
      {path.map((name, i) => (
        <span key={i}>
          {" / "}
          <a href={topicHref(path.slice(0, i + 1).map(slugify).join("/"))}>{name}</a>
        </span>
      ))}
    </nav>
  );
}

function formatDate(iso?: string) {
  if (!iso) return "";
  const d = new Date(iso);
  return isNaN(d.getTime()) ? "" : d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

function Home({ tree, notes, toWatch }: { tree: TopicNode; notes: Note[]; toWatch: number }) {
  const recent = [...notes].sort((a, b) => (b.updated ?? "").localeCompare(a.updated ?? "")).slice(0, 6);
  return (
    <div className="page">
      <h1>Topics</h1>
      <div className="cards">
        <a className="topic-card videos-card" href={videosHref}>
          <span className="topic-name">Videos</span>
          <span className="muted">{toWatch} to watch</span>
        </a>
        {tree.children.map((t) => (
          <a key={t.id} className="topic-card" href={topicHref(t.id)}>
            <span className="topic-name">{t.name}</span>
            <span className="muted">
              {countNotes(t)} {countNotes(t) === 1 ? "note" : "notes"}
            </span>
          </a>
        ))}
      </div>
      <h2>Recently updated</h2>
      <NoteList notes={recent} showTopic />
    </div>
  );
}

function NoteList({ notes, showTopic }: { notes: Note[]; showTopic?: boolean }) {
  return (
    <ul className="note-list">
      {notes.map((n) => (
        <li key={n.id}>
          <a href={noteHref(n.id)}>
            <span>{n.title}</span>
            {showTopic && <span className="muted small">{n.topicPath.join(" / ")}</span>}
          </a>
        </li>
      ))}
    </ul>
  );
}

function TopicView({ topic }: { topic: TopicNode }) {
  return (
    <div className="page">
      <Breadcrumb path={topic.path.slice(0, -1)} />
      <h1>{topic.name}</h1>
      {topic.children.length > 0 && (
        <div className="cards">
          {topic.children.map((t) => (
            <a key={t.id} className="topic-card" href={topicHref(t.id)}>
              <span className="topic-name">{t.name}</span>
              <span className="muted">{countNotes(t)} notes</span>
            </a>
          ))}
        </div>
      )}
      <NoteList notes={topic.notes} />
    </div>
  );
}

interface Heading {
  id: string;
  text: string;
  depth: number;
}

function NoteView({ note }: { note: Note }) {
  const article = useRef<HTMLElement>(null);
  const [outline, setOutline] = useState<Heading[]>([]);
  const ownH1 = /^\s*#\s/.test(note.body);

  useEffect(() => {
    const found = Array.from(article.current?.querySelectorAll<HTMLElement>("h1[id], h2[id], h3[id]") ?? []);
    if (ownH1 && found[0]?.tagName === "H1") found.shift();
    setOutline(found.map((h) => ({ id: h.id, text: h.textContent ?? "", depth: Number(h.tagName[1]) })));
  }, [note, ownH1]);

  const jump = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });

  return (
    <div className="page note">
      <Breadcrumb path={note.topicPath} />
      {outline.length > 2 && (
        <details className="outline">
          <summary>On this page · {outline.length} sections</summary>
          <ol>
            {outline.map((h) => (
              <li key={h.id} className={`d${h.depth}`}>
                <button className="link" onClick={() => jump(h.id)}>
                  {h.text}
                </button>
              </li>
            ))}
          </ol>
        </details>
      )}
      <article ref={article} className="prose">
        {!ownH1 && <h1>{note.title}</h1>}
        <Markdown body={note.body} />
      </article>
      {note.updated && <p className="muted small">Updated {formatDate(note.updated)}</p>}
    </div>
  );
}

function SearchResults({ notes, videos, query }: { notes: Note[]; videos: Video[]; query: string }) {
  const hits = useMemo(() => searchNotes(notes, query), [notes, query]);
  const videoHits = useMemo(() => {
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
    return videos.filter((v) => terms.every((t) => `${v.title} ${v.category}`.toLowerCase().includes(t)));
  }, [videos, query]);
  const total = hits.length + videoHits.length;
  return (
    <div className="page">
      <h1>
        {total} {total === 1 ? "result" : "results"}
      </h1>
      {videoHits.length > 0 && (
        <ul className="note-list">
          {videoHits.map((v) => (
            <li key={v.id}>
              <a href={videoHref(v.id)}>
                <span>{v.title}</span>
                <span className="muted small">Video · {v.category}</span>
              </a>
            </li>
          ))}
        </ul>
      )}
      <ul className="note-list">
        {hits.map(({ note, snippet }) => (
          <li key={note.id}>
            <a href={noteHref(note.id)}>
              <span>{note.title}</span>
              <span className="muted small">{note.topicPath.join(" / ")}</span>
              {snippet && <span className="snippet">{snippet}</span>}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
