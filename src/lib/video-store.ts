/**
 * Videos are edited on any device. Each change is recorded as an operation,
 * applied locally at once, and saved to the vault when online. Saving reads
 * the latest copy, replays the pending operations on it, and writes it back
 * only if nobody saved in between; otherwise it retries.
 *
 * On the device everything (saved copy and pending changes) stays encrypted.
 */
import { decryptJson, encryptJson } from "./crypto.ts";
import type { Bytes } from "./encoding.ts";
import { idbGet, idbSet } from "./idb.ts";
import { SourceError, type VaultSource } from "./source.ts";
import { applyOps, emptyVideos, type VideoOp, type VideosDoc } from "./videos.ts";

const FILE = "videos.bin";
const LOCAL = "videosLocal";

interface LocalState {
  base: VideosDoc;
  baseSha: string | null;
  pending: VideoOp[];
}

export interface VideosView {
  loaded: boolean;
  doc: VideosDoc;
  pending: number;
  syncing: boolean;
  error?: string;
}

export class VideoStore {
  private key: CryptoKey;
  private source: VaultSource | null;
  private state: LocalState = { base: emptyVideos(), baseSha: null, pending: [] };
  private loaded = false;
  private syncing = false;
  private error?: string;
  private listeners = new Set<(v: VideosView) => void>();
  private flushing: Promise<void> | null = null;

  constructor(key: CryptoKey, source: VaultSource | null) {
    this.key = key;
    this.source = source;
  }

  view(): VideosView {
    return {
      loaded: this.loaded,
      doc: applyOps(this.state.base, this.state.pending),
      pending: this.state.pending.length,
      syncing: this.syncing,
      error: this.error,
    };
  }

  subscribe(fn: (v: VideosView) => void): () => void {
    this.listeners.add(fn);
    fn(this.view());
    return () => this.listeners.delete(fn);
  }

  private emit() {
    const v = this.view();
    this.listeners.forEach((fn) => fn(v));
  }

  private async persist() {
    await idbSet(LOCAL, await encryptJson(this.key, this.state, LOCAL));
  }

  async load() {
    const saved = await idbGet<Bytes>(LOCAL);
    if (saved) {
      try {
        this.state = await decryptJson<LocalState>(this.key, saved, LOCAL);
      } catch {
        // Saved with a different key; start from the vault copy.
      }
    }
    this.loaded = true;
    this.emit();
    await this.sync();
  }

  /** Record a change: visible immediately, saved to the vault when possible. */
  async change(op: VideoOp) {
    this.state = { ...this.state, pending: [...this.state.pending, op] };
    this.emit();
    await this.persist();
    void this.sync();
  }

  /** Pull the latest copy and push any pending changes. Safe to call repeatedly. */
  sync(): Promise<void> {
    this.flushing ??= this.doSync().finally(() => {
      this.flushing = null;
    });
    return this.flushing;
  }

  private async doSync() {
    if (!this.source) {
      this.error = "Not connected to the vault on this device.";
      return this.emit();
    }
    this.syncing = true;
    this.emit();
    try {
      for (let attempt = 0; attempt < 4; attempt++) {
        const remote = await this.source.readVersioned(FILE);
        const base = remote ? await decryptJson<VideosDoc>(this.key, remote.bytes, FILE) : emptyVideos();
        const sha = remote?.sha ?? null;
        const sent = this.state.pending;
        if (!sent.length) {
          this.state = { base, baseSha: sha, pending: [] };
          break;
        }
        const merged = applyOps(base, sent);
        try {
          const blob = await encryptJson(this.key, merged, FILE);
          const newSha = await this.source.writeVersioned(FILE, blob, sha, `Update videos (${sent.length} changes)`);
          // Keep anything added while this save was in flight.
          this.state = { base: merged, baseSha: newSha, pending: this.state.pending.slice(sent.length) };
          if (!this.state.pending.length) break;
        } catch (e) {
          if (e instanceof SourceError && e.kind === "conflict") continue;
          throw e;
        }
      }
      this.error = undefined;
      await this.persist();
    } catch (e) {
      this.error =
        e instanceof SourceError && e.kind === "network"
          ? undefined // offline: pending changes wait quietly
          : (e as Error).message;
    } finally {
      this.syncing = false;
      this.emit();
    }
  }
}
