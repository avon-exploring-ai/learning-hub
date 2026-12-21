import { useEffect, useMemo, useRef, useState } from "react";
import type { ProgressStore } from "../lib/progress.ts";
import { BLOCK_SELECTOR, buildScript, englishVoices, Reader, type ReaderSnapshot } from "../lib/speech.ts";

interface Settings {
  rate: number;
  voiceURI: string;
  readCode: boolean;
  follow: boolean;
}

const SETTINGS_KEY = "lh.listen";
const RATES = [0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3];

function loadSettings(): Settings {
  const base: Settings = { rate: 1, voiceURI: "", readCode: false, follow: true };
  try {
    return { ...base, ...(JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "{}") as Partial<Settings>) };
  } catch {
    return base;
  }
}

function Icon({ d, label }: { d: string; label?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden={label ? undefined : true} role={label ? "img" : undefined}>
      <path d={d} />
    </svg>
  );
}

const ICONS = {
  play: "M8 5v14l11-7z",
  pause: "M7 5h4v14H7zM13 5h4v14h-4z",
  prev: "M6 5h2v14H6zM20 5v14L9 12z",
  next: "M16 5h2v14h-2zM4 5l11 7-11 7z",
  repeat: "M12 5V2L7 6l5 4V7a5 5 0 1 1-5 5H5a7 7 0 1 0 7-7z",
  close: "M6 6l12 12M18 6L6 18",
};

interface Props {
  article: HTMLElement;
  noteId: string;
  progress: ProgressStore;
  onClose: () => void;
}

export function Player({ article, noteId, progress, onClose }: Props) {
  const [settings, setSettings] = useState(loadSettings);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>(() => englishVoices());
  const [snap, setSnap] = useState<ReaderSnapshot | null>(null);
  const [panel, setPanel] = useState<"sections" | "settings" | null>(null);
  const reader = useRef<Reader | null>(null);

  const update = (patch: Partial<Settings>) =>
    setSettings((s) => {
      const next = { ...s, ...patch };
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
      return next;
    });

  useEffect(() => {
    const load = () => setVoices(englishVoices());
    speechSynthesis.addEventListener("voiceschanged", load);
    return () => speechSynthesis.removeEventListener("voiceschanged", load);
  }, []);

  // A saved choice wins; otherwise (or if it is no longer offered) take the best-ranked voice.
  const voice = useMemo(
    () => voices.find((v) => v.voiceURI === settings.voiceURI) ?? voices[0] ?? null,
    [voices, settings.voiceURI],
  );

  const latest = useRef({ settings, voice });
  latest.current = { settings, voice };

  // One reader per note (rebuilt if code reading is switched on or off).
  useEffect(() => {
    const script = buildScript(article, settings.readCode);
    const saved = progress.view().doc.notes[noteId];
    const resumeAt = saved && saved.total === script.sentences.length && saved.index < saved.total - 1 ? saved.index : 0;
    const r = new Reader(script, resumeAt);
    r.setRate(latest.current.settings.rate);
    r.setVoice(latest.current.voice);
    r.follow = latest.current.settings.follow;
    r.onChange = setSnap;
    r.onPosition = (index, paused) => {
      void progress.change(
        {
          type: "position",
          noteId,
          index,
          total: script.sentences.length,
          section: script.sections[script.sentences[index]?.section ?? 0]?.title,
          at: new Date().toISOString(),
        },
        { defer: !paused },
      );
    };
    reader.current = r;
    setSnap(r.snapshot());

    const onTap = (e: MouseEvent) => {
      const target = e.target as Element;
      if (target.closest("a, button, summary, input, select")) return;
      const block = target.closest(BLOCK_SELECTOR);
      if (block && article.contains(block)) r.seekBlock(block);
    };
    article.addEventListener("click", onTap);
    return () => {
      article.removeEventListener("click", onTap);
      r.destroy();
      reader.current = null;
      void progress.sync();
    };
    // The reader keeps its own settings; rate/voice are pushed in below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [article, noteId, settings.readCode]);

  useEffect(() => reader.current?.setRate(settings.rate), [settings.rate]);
  useEffect(() => reader.current?.setVoice(voice), [voice]);
  useEffect(() => {
    if (reader.current) reader.current.follow = settings.follow;
  }, [settings.follow]);

  useEffect(() => {
    document.body.classList.add("player-open");
    return () => document.body.classList.remove("player-open");
  }, []);

  if (!snap) return null;
  const r = reader.current!;
  const section = snap.sections[snap.section];
  const pct = snap.total ? ((snap.index + (snap.finished ? 1 : 0)) / snap.total) * 100 : 0;

  return (
    <div className="player-bar" role="region" aria-label="Listen">
      {panel === "sections" && (
        <div className="player-panel">
          <ol className="player-sections">
            {snap.sections.map((s, i) => (
              <li key={i}>
                <button
                  className={i === snap.section ? "current" : ""}
                  onClick={() => {
                    r.seek(s.first, true);
                    setPanel(null);
                  }}
                >
                  {s.title}
                </button>
              </li>
            ))}
          </ol>
        </div>
      )}
      {panel === "settings" && (
        <div className="player-panel player-settings">
          <label>
            Speed · {settings.rate}×
            <input
              type="range"
              min={0}
              max={RATES.length - 1}
              step={1}
              value={Math.max(0, RATES.indexOf(settings.rate))}
              onChange={(e) => update({ rate: RATES[Number(e.target.value)] })}
            />
          </label>
          <label>
            Voice
            <select value={voice?.voiceURI ?? ""} onChange={(e) => update({ voiceURI: e.target.value })}>
              {voices.map((v) => (
                <option key={v.voiceURI} value={v.voiceURI}>
                  {v.name} ({v.lang})
                </option>
              ))}
            </select>
          </label>
          <p className="hint">
            Better voices: Settings → Accessibility → Read &amp; Speak → Voices → English, then download an
            “Enhanced” or “Premium” voice.
          </p>
          <label className="check">
            <input type="checkbox" checked={settings.readCode} onChange={(e) => update({ readCode: e.target.checked })} />
            Read code examples aloud
          </label>
          <label className="check">
            <input type="checkbox" checked={settings.follow} onChange={(e) => update({ follow: e.target.checked })} />
            Scroll to follow along
          </label>
        </div>
      )}
      <div className="player-progress" style={{ width: `${pct}%` }} />
      <div className="player-row">
        <button className="player-section" onClick={() => setPanel(panel === "sections" ? null : "sections")}>
          <span className="muted small">
            Section {snap.section + 1} of {snap.sections.length}
          </span>
          <span className="player-section-title">{snap.finished ? "Finished" : section?.title}</span>
        </button>
        <button className="icon-btn" aria-label="Close player" onClick={onClose}>
          <Icon d={ICONS.close} />
        </button>
      </div>
      <div className="player-row player-controls">
        <button className="icon-btn" aria-label="Previous section" onClick={() => r.prevSection()}>
          <Icon d={ICONS.prev} />
        </button>
        <button className="icon-btn" aria-label="Repeat paragraph" onClick={() => r.repeatParagraph()}>
          <Icon d={ICONS.repeat} />
        </button>
        <button className="play-btn" aria-label={snap.playing ? "Pause" : "Play"} onClick={() => r.toggle()}>
          <Icon d={snap.playing ? ICONS.pause : ICONS.play} />
        </button>
        <button className="icon-btn" aria-label="Next section" onClick={() => r.nextSection()}>
          <Icon d={ICONS.next} />
        </button>
        <button
          className="rate-btn"
          aria-label="Listening settings"
          onClick={() => setPanel(panel === "settings" ? null : "settings")}
        >
          {settings.rate}×
        </button>
      </div>
    </div>
  );
}
