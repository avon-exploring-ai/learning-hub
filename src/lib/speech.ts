/**
 * Read a rendered note aloud with the device's own voices (Web Speech API).
 *
 * The note is turned into a script of sentences, each tied to the block it
 * came from and the section it is in. Speaking one sentence at a time makes
 * highlighting, repeating and resuming exact, and avoids engines that stop
 * part-way through long passages.
 */

export interface Sentence {
  block: HTMLElement;
  /** Character offsets in the block's own text; end < 0 means "whole block". */
  start: number;
  end: number;
  spoken: string;
  section: number;
}

export interface Section {
  id: string | null;
  title: string;
  first: number;
}

export interface Script {
  sentences: Sentence[];
  sections: Section[];
}

export const BLOCK_SELECTOR = "h1,h2,h3,h4,h5,h6,p,li,pre,tr";
const NESTED = "p,ul,ol,pre,table,blockquote,h1,h2,h3,h4,h5,h6";

/** Text nodes that belong to this block, not to blocks nested inside it. */
function ownTextNodes(block: HTMLElement): Text[] {
  const out: Text[] = [];
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
    acceptNode(n) {
      if (n.nodeType === Node.TEXT_NODE) return NodeFilter.FILTER_ACCEPT;
      return n !== block && (n as Element).matches(NESTED) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP;
    },
  });
  while (walker.nextNode()) out.push(walker.currentNode as Text);
  return out;
}

export function cleanForSpeech(text: string): string {
  return text
    .replace(/[\p{Extended_Pictographic}️‍]/gu, "")
    .replace(/\s*(?:→|⇒|->|=>)\s*/g, " to ")
    .replace(/[*_#`>|~]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const hasWords = (s: string) => /[\p{L}\p{N}]/u.test(s);

const segmenter =
  typeof Intl !== "undefined" && "Segmenter" in Intl ? new Intl.Segmenter("en", { granularity: "sentence" }) : null;

function sentenceSpans(text: string): [number, number][] {
  if (segmenter) return Array.from(segmenter.segment(text), (s) => [s.index, s.index + s.segment.length]);
  const spans: [number, number][] = [];
  for (const m of text.matchAll(/[^.!?]+[.!?]*\s*/g)) spans.push([m.index, m.index + m[0].length]);
  return spans;
}

export function buildScript(article: HTMLElement, readCode: boolean): Script {
  const sentences: Sentence[] = [];
  const sections: Section[] = [{ id: null, title: "Start", first: 0 }];
  const push = (s: Omit<Sentence, "section">) => sentences.push({ ...s, section: sections.length - 1 });

  for (const el of article.querySelectorAll<HTMLElement>(BLOCK_SELECTOR)) {
    if (el.tagName === "TR") {
      if (el.closest("thead")) continue;
      const cells = Array.from(el.children, (c) => cleanForSpeech(c.textContent ?? ""));
      const headers = Array.from(el.closest("table")?.querySelectorAll("thead th") ?? [], (h) =>
        cleanForSpeech(h.textContent ?? ""),
      );
      const spoken = cells
        .map((c, i) => (headers.length === cells.length && headers[i] ? `${headers[i]}: ${c}` : c))
        .filter(hasWords)
        .join(". ");
      if (spoken) push({ block: el, start: 0, end: -1, spoken });
      continue;
    }
    if (el.tagName === "PRE") {
      if (!readCode) {
        push({ block: el, start: 0, end: -1, spoken: "Code example skipped." });
      } else {
        for (const line of (el.textContent ?? "").split("\n")) {
          const spoken = cleanForSpeech(line);
          if (hasWords(spoken)) push({ block: el, start: 0, end: -1, spoken });
        }
      }
      continue;
    }
    const text = ownTextNodes(el)
      .map((n) => n.data)
      .join("");
    const depth = /^H([1-6])$/.exec(el.tagName)?.[1];
    if (depth && Number(depth) <= 3 && hasWords(text)) {
      sections.push({ id: el.id || null, title: cleanForSpeech(text), first: sentences.length });
    }
    for (const [start, end] of sentenceSpans(text)) {
      const spoken = cleanForSpeech(text.slice(start, end));
      if (hasWords(spoken)) push({ block: el, start, end, spoken });
    }
  }
  // Drop the synthetic "Start" section when the note opens with a heading.
  if (sections.length > 1 && sections[1].first === 0) {
    sections.shift();
    sentences.forEach((s) => (s.section -= 1));
  }
  return { sentences, sections };
}

function rangeFor(s: Sentence): Range | null {
  if (s.end < 0) return null;
  const range = document.createRange();
  let offset = 0;
  let started = false;
  for (const node of ownTextNodes(s.block)) {
    const len = node.data.length;
    if (!started && s.start <= offset + len) {
      range.setStart(node, s.start - offset);
      started = true;
    }
    if (started && s.end <= offset + len) {
      range.setEnd(node, s.end - offset);
      return range;
    }
    offset += len;
  }
  return null;
}

// ---------------------------------------------------------------- voices

/** Apple's novelty voices: never offered. */
const NOVELTY = new Set(
  [
    "Albert", "Bad News", "Bahh", "Bells", "Boing", "Bubbles", "Cellos", "Good News", "Jester", "Organ",
    "Superstar", "Trinoids", "Whisper", "Wobble", "Zarvox", "Deranged", "Hysterical", "Pipe Organ", "Junior", "Ralph",
    "Fred", "Kathy", "Princess",
  ].map((n) => n.toLowerCase()),
);
/** Older, robotic-sounding voices: offered, but ranked last. */
const ROBOTIC = new Set(["eddy", "flo", "grandma", "grandpa", "reed", "rocko", "sandy", "shelley"]);

const baseName = (v: SpeechSynthesisVoice) => v.name.replace(/\s*\(.*\)\s*$/, "").trim().toLowerCase();

/** English voices, best first: downloaded Premium/Enhanced, then the system default and local voices. */
export function englishVoices(): SpeechSynthesisVoice[] {
  if (!("speechSynthesis" in window)) return [];
  const lang = (navigator.language || "en-GB").toLowerCase();
  const rank = (v: SpeechSynthesisVoice) => {
    const name = baseName(v);
    let r = /premium/i.test(v.name) ? 0 : /enhanced/i.test(v.name) ? 10 : 20;
    if (ROBOTIC.has(name)) r += 50;
    if (v.default) r -= 3;
    if (v.lang.toLowerCase() === lang) r -= 2;
    if (!v.localService) r += 1;
    return r;
  };
  return speechSynthesis
    .getVoices()
    .filter((v) => v.lang.toLowerCase().startsWith("en") && !NOVELTY.has(baseName(v)))
    .sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}

export const speechSupported = () => typeof window !== "undefined" && "speechSynthesis" in window;

// ---------------------------------------------------------------- reader

export interface ReaderSnapshot {
  index: number;
  total: number;
  playing: boolean;
  finished: boolean;
  section: number;
  sections: Section[];
}

interface WakeLockLike {
  release(): Promise<void>;
}

export class Reader {
  private script: Script;
  private index: number;
  private playing = false;
  private finished = false;
  private token = 0;
  private rate = 1;
  private voice: SpeechSynthesisVoice | null = null;
  private current: SpeechSynthesisUtterance | null = null;
  private litBlock: HTMLElement | null = null;
  private wakeLock: WakeLockLike | null = null;
  follow = true;
  onChange: (s: ReaderSnapshot) => void = () => {};
  /** Called when the position moves, and with paused=true when playback stops. */
  onPosition: (index: number, paused: boolean) => void = () => {};

  constructor(script: Script, start: number) {
    this.script = script;
    this.index = Math.min(Math.max(0, start), Math.max(0, script.sentences.length - 1));
    document.addEventListener("visibilitychange", this.onVisibility);
    this.highlight();
  }

  snapshot(): ReaderSnapshot {
    return {
      index: this.index,
      total: this.script.sentences.length,
      playing: this.playing,
      finished: this.finished,
      section: this.script.sentences[this.index]?.section ?? 0,
      sections: this.script.sections,
    };
  }

  private emit() {
    this.onChange(this.snapshot());
  }

  private onVisibility = () => {
    if (document.visibilityState === "hidden" && this.playing) this.pause();
  };

  setRate(rate: number) {
    this.rate = rate;
    if (this.playing) this.speak();
  }

  setVoice(voice: SpeechSynthesisVoice | null) {
    this.voice = voice;
    if (this.playing) this.speak();
  }

  play() {
    if (!this.script.sentences.length) return;
    if (this.finished) {
      this.index = 0;
      this.finished = false;
    }
    this.playing = true;
    void this.keepAwake(true);
    this.speak();
    this.emit();
  }

  pause() {
    this.playing = false;
    this.token++;
    speechSynthesis.cancel();
    void this.keepAwake(false);
    this.onPosition(this.index, true);
    this.emit();
  }

  toggle() {
    if (this.playing) this.pause();
    else this.play();
  }

  /** Move to a sentence; keeps playing if it was playing (or if play is true). */
  seek(index: number, play = this.playing) {
    this.index = Math.min(Math.max(0, index), this.script.sentences.length - 1);
    this.finished = false;
    this.highlight(true);
    this.onPosition(this.index, false);
    if (play) this.play();
    else this.emit();
  }

  seekBlock(block: Element) {
    const i = this.script.sentences.findIndex((s) => s.block === block);
    if (i >= 0) this.seek(i, true);
  }

  nextSection() {
    const next = this.script.sections.find((s) => s.first > this.index);
    if (next) this.seek(next.first);
  }

  /** Back to the start of this section, or the previous one if already near its start. */
  prevSection() {
    const here = this.script.sections[this.snapshot().section];
    const target = this.index - here.first > 1 ? here : this.script.sections[Math.max(0, this.snapshot().section - 1)];
    this.seek(target.first);
  }

  repeatParagraph() {
    const block = this.script.sentences[this.index]?.block;
    let i = this.index;
    while (i > 0 && this.script.sentences[i - 1].block === block) i--;
    this.seek(i);
  }

  destroy() {
    this.token++;
    this.playing = false;
    speechSynthesis.cancel();
    void this.keepAwake(false);
    document.removeEventListener("visibilitychange", this.onVisibility);
    this.litBlock?.classList.remove("reading-block");
    if (typeof CSS !== "undefined" && "highlights" in CSS) CSS.highlights.delete("reading");
  }

  private speak() {
    const sentence = this.script.sentences[this.index];
    if (!sentence) return;
    const token = ++this.token;
    const u = new SpeechSynthesisUtterance(sentence.spoken);
    u.rate = this.rate;
    if (this.voice) {
      u.voice = this.voice;
      u.lang = this.voice.lang;
    }
    u.onend = () => {
      if (token !== this.token || !this.playing) return;
      if (this.index < this.script.sentences.length - 1) {
        this.index++;
        this.highlight(true);
        this.onPosition(this.index, false);
        this.speak();
        this.emit();
      } else {
        this.playing = false;
        this.finished = true;
        void this.keepAwake(false);
        this.onPosition(this.index, true);
        this.emit();
      }
    };
    u.onerror = (e) => {
      if (token !== this.token || e.error === "interrupted" || e.error === "canceled") return;
      this.pause();
    };
    this.current = u; // keep a reference: some engines drop events for collected utterances
    this.highlight(false);
    if (speechSynthesis.speaking || speechSynthesis.pending) {
      speechSynthesis.cancel();
      // Safari can swallow a speak() issued in the same tick as cancel().
      setTimeout(() => token === this.token && speechSynthesis.speak(u), 60);
    } else {
      // Must run synchronously inside the tap on iOS for the first sentence.
      speechSynthesis.speak(u);
    }
  }

  private highlight(scroll = false) {
    const s = this.script.sentences[this.index];
    if (!s) return;
    if (this.litBlock !== s.block) {
      this.litBlock?.classList.remove("reading-block");
      s.block.classList.add("reading-block");
      this.litBlock = s.block;
    }
    if (typeof CSS !== "undefined" && "highlights" in CSS) {
      const range = rangeFor(s);
      if (range) CSS.highlights.set("reading", new Highlight(range));
      else CSS.highlights.delete("reading");
    }
    if (scroll && this.follow) {
      const r = s.block.getBoundingClientRect();
      const top = 80;
      const bottom = window.innerHeight - 170; // leave room for the player bar
      if (r.top < top || r.bottom > bottom) s.block.scrollIntoView({ block: "center", behavior: "smooth" });
    }
  }

  /** Stop the screen from locking while reading (locking stops speech on iOS). */
  private async keepAwake(on: boolean) {
    const nav = navigator as Navigator & { wakeLock?: { request(type: "screen"): Promise<WakeLockLike> } };
    try {
      if (on && !this.wakeLock && nav.wakeLock) this.wakeLock = await nav.wakeLock.request("screen");
      if (!on && this.wakeLock) {
        await this.wakeLock.release();
        this.wakeLock = null;
      }
    } catch {
      // Not allowed right now (e.g. low power mode); reading still works.
    }
  }
}
