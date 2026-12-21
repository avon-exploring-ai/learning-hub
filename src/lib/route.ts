import { useEffect, useState } from "react";

export type Route =
  | { kind: "home" }
  | { kind: "topic"; id: string }
  | { kind: "note"; id: string }
  | { kind: "videos" }
  | { kind: "video"; id: string };

export function parseHash(hash: string): Route {
  if (hash === "#/videos") return { kind: "videos" };
  const m = /^#\/([ntv])\/(.+)$/.exec(hash);
  if (!m) return { kind: "home" };
  const id = decodeURIComponent(m[2]);
  return m[1] === "n" ? { kind: "note", id } : m[1] === "t" ? { kind: "topic", id } : { kind: "video", id };
}

export const noteHref = (id: string) => `#/n/${id}`;
export const topicHref = (id: string) => `#/t/${id}`;
export const videosHref = "#/videos";
export const videoHref = (id: string) => `#/v/${encodeURIComponent(id)}`;

export function useHashRoute(): [Route, string] {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const on = () => setHash(location.hash);
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  return [parseHash(hash), hash];
}
