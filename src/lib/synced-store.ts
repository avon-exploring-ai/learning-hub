/**
 * A small document edited on any device and kept in the vault.
 *
 * Each change is an operation: applied locally at once, kept (encrypted) on
 * the device until saved, and saved by reading the latest copy, replaying
 * the pending operations on it, and writing it back only if nobody saved in
 * between (otherwise retry). Devices therefore never overwrite each other.
 */
import { decryptJson, encryptJson } from "./crypto.ts";
import type { Bytes } from "./encoding.ts";
import { idbGet, idbSet } from "./idb.ts";
import { SourceError, type VaultSource } from "./source.ts";

export interface SyncedConfig<D, O> {
  /** File in the vault, e.g. "videos.bin". */
  file: string;
  /** IndexedDB key for this device's copy. */
  localKey: string;
  empty: () => D;
  apply: (doc: D, ops: O[]) => D;
  /** Optional: shrink the pending list (e.g. keep only the latest position per note). */
  compact?: (ops: O[]) => O[];
  message: (count: number) => string;
}

export interface SyncedView<D> {
  loaded: boolean;
  doc: D;
  pending: number;
  syncing: boolean;
  error?: string;
}

interface LocalState<D, O> {
  base: D;
  baseSha: string | null;
  pending: O[];
}

export class SyncedStore<D, O> {
  private key: CryptoKey;
  private source: VaultSource | null;
  private cfg: SyncedConfig<D, O>;
  private state: LocalState<D, O>;
  private loaded = false;
  private syncing = false;
  private error?: string;
  private listeners = new Set<(v: SyncedView<D>) => void>();
  private inFlight: Promise<void> | null = null;
  private cachedView: SyncedView<D> | null = null;

  constructor(key: CryptoKey, source: VaultSource | null, cfg: SyncedConfig<D, O>) {
    this.key = key;
    this.source = source;
    this.cfg = cfg;
    this.state = { base: cfg.empty(), baseSha: null, pending: [] };
  }

  view(): SyncedView<D> {
    this.cachedView ??= {
      loaded: this.loaded,
      doc: this.cfg.apply(this.state.base, this.state.pending),
      pending: this.state.pending.length,
      syncing: this.syncing,
      error: this.error,
    };
    return this.cachedView;
  }

  subscribe(fn: (v: SyncedView<D>) => void): () => void {
    this.listeners.add(fn);
    fn(this.view());
    return () => this.listeners.delete(fn);
  }

  private emit() {
    this.cachedView = null;
    const v = this.view();
    this.listeners.forEach((fn) => fn(v));
  }

  private async persist() {
    await idbSet(this.cfg.localKey, await encryptJson(this.key, this.state, this.cfg.localKey));
  }

  async load() {
    const saved = await idbGet<Bytes>(this.cfg.localKey);
    if (saved) {
      try {
        this.state = await decryptJson<LocalState<D, O>>(this.key, saved, this.cfg.localKey);
      } catch {
        // Saved with a different key; start from the vault copy.
      }
    }
    this.loaded = true;
    this.emit();
    await this.sync();
  }

  /** Record a change. With defer, it is kept on the device until the next sync(). */
  async change(op: O, { defer = false }: { defer?: boolean } = {}) {
    const pending = [...this.state.pending, op];
    this.state = { ...this.state, pending: this.cfg.compact ? this.cfg.compact(pending) : pending };
    this.emit();
    await this.persist();
    if (!defer) void this.sync();
  }

  /** Pull the latest copy and push pending changes. Safe to call repeatedly. */
  sync(): Promise<void> {
    this.inFlight ??= this.doSync().finally(() => {
      this.inFlight = null;
    });
    return this.inFlight;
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
        const remote = await this.source.readVersioned(this.cfg.file);
        const base = remote ? await decryptJson<D>(this.key, remote.bytes, this.cfg.file) : this.cfg.empty();
        const sha = remote?.sha ?? null;
        const sent = this.state.pending;
        if (!sent.length) {
          this.state = { base, baseSha: sha, pending: [] };
          break;
        }
        const merged = this.cfg.apply(base, sent);
        try {
          const blob = await encryptJson(this.key, merged, this.cfg.file);
          const newSha = await this.source.writeVersioned(this.cfg.file, blob, sha, this.cfg.message(sent.length));
          // Keep anything recorded while this save was in flight.
          this.state = { base: merged, baseSha: newSha, pending: this.state.pending.filter((op) => !sent.includes(op)) };
          if (!this.state.pending.length) break;
        } catch (e) {
          if (e instanceof SourceError && e.kind === "conflict") continue;
          throw e;
        }
      }
      this.error = undefined;
      await this.persist();
    } catch (e) {
      // Offline: pending changes wait quietly.
      this.error = e instanceof SourceError && e.kind === "network" ? undefined : (e as Error).message;
    } finally {
      this.syncing = false;
      this.emit();
    }
  }
}
