import { createHash, randomBytes } from "node:crypto";
import type { Watched, Kind } from "./rank";
export const random = () => randomBytes(32).toString("base64url");
export const hash = (s: string) =>
  createHash("sha256").update(s).digest("base64url");
export const origin = () =>
  new URL(process.env.APP_URL || "http://127.0.0.1:3180").origin;
const callback = () => origin() + "/api/callback";
const client = () => process.env.SIMKL_CLIENT_ID || "";
export type Grant = { access: string; refresh: string; expires: number };
export function authorize(state: string, verifier: string) {
  return (
    "https://simkl.com/oauth2/authorize?" +
    new URLSearchParams({
      response_type: "code",
      client_id: client(),
      scope: "media:read",
      state,
      redirect_uri: callback(),
      code_challenge: hash(verifier),
      code_challenge_method: "S256",
    })
  );
}
async function request(
  path: string,
  token?: string,
  body?: Record<string, string>,
) {
  const url = new URL("https://api.simkl.com" + path);
  url.searchParams.set("client_id", client());
  url.searchParams.set("app-name", "NextUp");
  url.searchParams.set("app-version", "0.1.0");
  const r = await fetch(url, {
    headers: token ? { Authorization: "Bearer " + token } : {},
    method: body ? "POST" : "GET",
    body: body
      ? new URLSearchParams({
          ...body,
          client_id: client(),
          client_secret: process.env.SIMKL_CLIENT_SECRET!,
        })
      : undefined,
    signal: AbortSignal.timeout(14000),
    redirect: "error",
    cache: "no-store",
  });
  if (!r.ok) throw new Error("SIMKL " + r.status);
  return r.json();
}
export async function exchange(params: Record<string, string>): Promise<Grant> {
  const data = await request(
    "/oauth2/token",
    undefined,
    params.code
      ? {
          ...params,
          grant_type: "authorization_code",
          redirect_uri: callback(),
        }
      : { ...params, grant_type: "refresh_token" },
  );
  if (
    !data.access_token ||
    !data.refresh_token ||
    !(data.expires_in > 0) ||
    !data.scope?.split(" ").includes("media:read")
  )
    throw Error("Missing read grant");
  return {
    access: data.access_token,
    refresh: data.refresh_token,
    expires: Date.now() + data.expires_in * 1000,
  };
}
export function normalize(data: any): Watched[] {
  if (
    !data ||
    !["movies", "shows", "anime"].some((k) => Array.isArray(data[k]))
  )
    throw Error("Invalid SIMKL library");
  const result = new Map<string, Watched>();
  for (const group of ["movies", "shows", "anime"]) {
    for (const item of data[group] ?? []) {
      const media = item.movie ?? item.show ?? item.anime;
      if (!media?.ids || !item.status) throw Error("Incomplete library entry");
      const kind: Kind =
        group === "movies" ||
        media.anime_type === "movie" ||
        media.type === "movie" ||
        item.movie
          ? "movie"
          : "series";
      const id = /^tt\d{7,10}$/.test(media.ids.imdb)
        ? media.ids.imdb
        : undefined;
      const tmdb = Number(media.ids.tmdb) || undefined;
      const key =
        kind +
        ":" +
        (id || tmdb || "simkl-" + (media.ids.simkl ?? media.title));
      const w: Watched = {
        kind,
        id,
        tmdb,
        name: media.title || "",
        status: item.status,
        episodes: Number(item.watched_episodes_count) || 0,
        date: Date.parse(item.last_watched_at || item.watched_at) || 0,
        rating: Number(item.user_rating) || 0,
        anime: group === "anime",
        genres: Array.isArray(media.genres)
          ? media.genres.filter((x: unknown) => typeof x === "string")
          : [],
      };
      const previous = result.get(key);
      if (
        !previous ||
        previous.date < w.date ||
        previous.status === "plantowatch"
      )
        result.set(key, w);
    }
  }
  return [...result.values()];
}
export async function library(access: string, stamp?: string) {
  // SIMKL requires write access for POST even on the activity endpoint.
  const activity = await request("/sync/activities", access);
  if (!activity || typeof activity !== "object" || activity.error)
    throw Error("Invalid activity");
  const next = hash(JSON.stringify(activity));
  if (stamp === next) return null;
  // Title counters suffice. Avoid downloading an episode list for every show.
  const history = normalize(await request("/sync/all-items/", access));
  return { history, stamp: next };
}
