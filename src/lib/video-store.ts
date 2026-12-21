import type { VaultSource } from "./source.ts";
import { SyncedStore, type SyncedView } from "./synced-store.ts";
import { applyOps, emptyVideos, type VideoOp, type VideosDoc } from "./videos.ts";

export type VideoStore = SyncedStore<VideosDoc, VideoOp>;
export type VideosView = SyncedView<VideosDoc>;

export const createVideoStore = (key: CryptoKey, source: VaultSource | null): VideoStore =>
  new SyncedStore(key, source, {
    file: "videos.bin",
    localKey: "videosLocal",
    empty: emptyVideos,
    apply: applyOps,
    message: (n) => `Update videos (${n} changes)`,
  });
