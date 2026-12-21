import { useEffect, useState } from "react";

export type Route = { kind: "home" } | { kind: "topic"; id: string } | { kind: "note"; id: string };

export function parseHash(hash: string): Route {
  const m = /^#\/([nt])\/(.+)$/.exec(hash);
  if (!m) return { kind: "home" };
  return { kind: m[1] === "n" ? "note" : "topic", id: decodeURIComponent(m[2]) };
}

export const noteHref = (id: string) => `#/n/${id}`;
export const topicHref = (id: string) => `#/t/${id}`;

export function useHashRoute(): [Route, string] {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const on = () => setHash(location.hash);
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  return [parseHash(hash), hash];
}
