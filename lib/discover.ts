import { interest, kinds, type Kind, type Watched, type Title } from "./rank";
import { imageUrl } from "./sample";

async function tmdb(path: string, optional = false) {
  const key = process.env.TMDB_TOKEN!;
  const url = new URL("https://api.themoviedb.org/3/" + path);
  const headers: Record<string, string> = {};
  if (key.includes(".")) headers.Authorization = "Bearer " + key;
  else url.searchParams.set("api_key", key);
  const r = await fetch(url, {
    headers,
    signal: AbortSignal.timeout(7000),
    cache: "no-store",
    redirect: "error",
  });
  if (optional && r.status === 404) return null;
  if (!r.ok) throw Error("TMDB " + r.status);
  return r.json();
}

async function batch<T>(items: T[], fn: (x: T) => Promise<void>, concurrency = 8) {
  let cursor = 0;
  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      while (cursor < items.length) {
        const value = items[cursor++];
        await fn(value);
      }
    }),
  );
}

const pathFor = (kind: Kind) => (kind === "series" ? "tv" : "movie");
const still = (path: string, size: string) =>
  "https://image.tmdb.org/t/p/" + size + path;
const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

type CollectionPart = { id: number; release: string };

async function isUnstartedSequel(
  d: any,
  today: string,
  watchedMovieTmdb: Set<number>,
  collections: Map<number, CollectionPart[]>,
) {
  const cid = d?.belongs_to_collection?.id;
  if (!cid || typeof cid !== "number") return false;
  let parts = collections.get(cid);
  if (!parts) {
    try {
      const col = await tmdb("collection/" + cid, true);
      parts = (col?.parts ?? [])
        .filter((p: any) => p?.id && p?.release_date && p.release_date <= today)
        .map((p: any) => ({ id: Number(p.id), release: String(p.release_date) }))
        .sort((a: CollectionPart, b: CollectionPart) =>
          a.release.localeCompare(b.release),
        );
    } catch {
      parts = [];
    }
    collections.set(cid, parts!);
  }
  const idx = parts!.findIndex((p) => p.id === Number(d.id));
  if (idx <= 0) return false;
  const earlier = parts!.slice(0, idx);
  return !earlier.some((p) => watchedMovieTmdb.has(p.id));
}

async function hydrateTitle(
  kind: Kind,
  id: number,
  today: string,
  linked: string[],
  watchedMovieTmdb: Set<number>,
  collections: Map<number, CollectionPart[]>,
): Promise<Title | null> {
  const path = pathFor(kind);
  const d = await tmdb(
    path + "/" + id + "?append_to_response=external_ids,keywords",
    true,
  );
  if (!d) return null;
  const imdb = d.external_ids?.imdb_id;
  const release = d.release_date || d.first_air_date;
  if (
    !/^tt\d{7,10}$/.test(imdb) ||
    !release ||
    release > today ||
    !d.poster_path ||
    d.adult ||
    ["Planned", "In Production", "Post Production", "Rumored"].includes(
      d.status,
    )
  )
    return null;
  if (
    kind === "movie" &&
    (await isUnstartedSequel(d, today, watchedMovieTmdb, collections))
  )
    return null;
  const genres: string[] = (d.genres ?? []).map((g: any) => g.name);
  const keywords = d.keywords?.results ?? d.keywords?.keywords ?? [];
  const anime =
    genres.includes("Animation") &&
    (d.original_language === "ja" ||
      keywords.some((k: any) => k.name === "anime"));
  return {
    id: imdb,
    tmdb: id,
    name: d.name || d.title,
    year: Number(release.slice(0, 4)),
    kind,
    genres,
    anime,
    related: linked,
    poster: still(d.poster_path, "w500"),
    background: d.backdrop_path
      ? still(d.backdrop_path, "w1280")
      : imageUrl(imdb, true),
    overview: d.overview,
    rating: 0,
    quality: Number(d.vote_average) || 0,
  };
}

export async function discover(history: Watched[], old: Title[]) {
  const today = new Date().toISOString().slice(0, 10);
  const known = new Set<string>();
  const watchedMovieTmdb = new Set<number>();
  for (const w of history) {
    if (w.tmdb) known.add(w.kind + ":" + w.tmdb);
    if (w.id) known.add(w.id);
    if (w.kind === "movie" && w.status !== "plantowatch" && w.tmdb)
      watchedMovieTmdb.add(w.tmdb);
  }
  const collections = new Map<number, CollectionPart[]>();
  const pool: Title[] = [];

  for (const kind of kinds) {
    const path = pathFor(kind);
    const active = history
      .filter((w) => w.kind === kind && w.status !== "plantowatch" && (w.id || w.tmdb))
      .sort((a, b) => b.date - a.date);
    const positive = active.filter((w) => interest(w, Date.now()) > 0);
    const byRating = [...positive].sort(
      (a, b) => b.rating - a.rating || b.episodes - a.episodes || b.date - a.date,
    );
    // Enrich all watched/watching entries so none are skipped with empty genres.
    const toEnrich = active.slice(0, 60);
    const seedSet = new Set([
      ...positive.slice(0, 10),
      ...byRating.slice(0, 12),
    ]);
    const refs = new Map<number, Set<string>>();
    const genreCounts = new Map<number, number>();
    let familyCount = 0;

    await batch(toEnrich, async (w) => {
      if (!w.tmdb && w.id) {
        const found = await tmdb("find/" + w.id + "?external_source=imdb_id");
        w.tmdb = found[path + "_results"]?.[0]?.id;
        if (w.tmdb) {
          known.add(kind + ":" + w.tmdb);
          if (kind === "movie") watchedMovieTmdb.add(w.tmdb);
        }
      }
      if (!w.tmdb) return;
      const isSeed = seedSet.has(w);
      if (!isSeed && w.genres.length && w.id) return;
      const d = await tmdb(
        path +
          "/" +
          w.tmdb +
          "?append_to_response=" +
          (isSeed ? "recommendations,external_ids" : "external_ids"),
        true,
      );
      if (!d) return;
      w.id = w.id || d.external_ids?.imdb_id || undefined;
      if (w.id) known.add(w.id);
      const list = d.genres ?? [];
      w.genres = list.map((g: any) => g.name);
      const isFamily = w.genres.includes("Family");
      if (isFamily) familyCount++;
      if (isSeed) {
        for (const g of list) {
          genreCounts.set(g.id, (genreCounts.get(g.id) || 0) + 1);
        }
        // Don't let a rare one-off family movie flood TMDB recommendation seeds.
        if (kind === "movie" && isFamily && active.length >= 4) return;
        for (const m of d.recommendations?.results ?? []) {
          if (!refs.has(m.id)) refs.set(m.id, new Set());
          if (w.id) refs.get(m.id)!.add(w.id);
        }
      }
    });

    // Exclude Family (10751) from generic TMDB discover when it's an isolated watch.
    if (
      kind === "movie" &&
      active.length >= 4 &&
      familyCount / active.length < 0.25
    ) {
      genreCounts.delete(10751);
    }
    const top = [...genreCounts]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([id]) => id);
    const candidates = new Set<number>();
    const page = 1 + (Math.floor(Date.now() / 86400000) % 5);
    for (const sort of ["vote_average.desc", "popularity.desc"]) {
      const data = await tmdb(
        "discover/" +
          path +
          "?vote_count.gte=250&sort_by=" +
          sort +
          "&page=" +
          page +
          (top.length ? "&with_genres=" + top.join("|") : ""),
      );
      for (const m of data.results) candidates.add(m.id);
    }
    // Dynamic rolling 24-month window so recent releases stay fresh in any year (2026, 2030+).
    const twoYearsAgo = new Date(Date.now() - 730 * 86400000)
      .toISOString()
      .slice(0, 10);
    const dateField =
      kind === "series" ? "first_air_date" : "primary_release_date";
    const minVotes = kind === "series" ? 50 : 80;
    const recentData = await tmdb(
      `discover/${path}?${dateField}.gte=${twoYearsAgo}&${dateField}.lte=${today}&vote_average.gte=7.0&vote_count.gte=${minVotes}&sort_by=popularity.desc&page=1` +
        (top.length ? "&with_genres=" + top.join("|") : ""),
      true,
    );
    const recentIds: number[] = (recentData?.results ?? []).map(
      (m: any) => m.id,
    );
    const unseen = (id: number) => !known.has(kind + ":" + id);
    const related = [...refs.keys()]
      .filter(unseen)
      .sort((a, b) => refs.get(b)!.size - refs.get(a)!.size);
    const ids = [
      ...new Set([
        ...related.slice(0, 32),
        ...recentIds.filter(unseen).slice(0, 16),
        ...[...candidates].filter(unseen),
        ...related,
      ]),
    ].slice(0, 64);
    const previous = old.filter((t) => t.kind === kind);
    await batch(ids, async (id) => {
      const cached = previous.find((t) => t.tmdb === id);
      const linked = [...(refs.get(id) ?? [])];
      if (cached) {
        if (kind === "movie") {
          const d = await tmdb("movie/" + id, true);
          if (d && (await isUnstartedSequel(d, today, watchedMovieTmdb, collections)))
            return;
        }
        pool.push({ ...cached, related: linked });
        return;
      }
      const item = await hydrateTitle(
        kind,
        id,
        today,
        linked,
        watchedMovieTmdb,
        collections,
      );
      if (item && !known.has(item.id)) pool.push(item);
    });
    if (!pool.some((t) => t.kind === kind)) throw Error("Empty discovery");
  }
  return pool.sort((a, b) => a.id.localeCompare(b.id));
}

export type Suggestion = { kind: Kind; title: string; year?: number };

export async function resolveSuggestions(
  suggestions: Suggestion[],
  history: Watched[],
  existingPool: Title[],
) {
  const today = new Date().toISOString().slice(0, 10);
  const known = new Set<string>();
  const watchedMovieTmdb = new Set<number>();
  for (const w of history) {
    if (w.tmdb) known.add(w.kind + ":" + w.tmdb);
    if (w.id) known.add(w.id);
    if (w.kind === "movie" && w.status !== "plantowatch" && w.tmdb)
      watchedMovieTmdb.add(w.tmdb);
  }
  const collections = new Map<number, CollectionPart[]>();
  const resolved = new Map<string, Title>();
  const added: Title[] = [];
  const addedIds = new Set(existingPool.map((t) => t.id));

  const keyFor = (s: Suggestion) =>
    s.kind + ":" + norm(s.title) + ":" + (s.year || "");

  const toSearch: Suggestion[] = [];
  for (const s of suggestions) {
    const key = keyFor(s);
    if (resolved.has(key)) continue;
    const target = norm(s.title);
    const match = existingPool.find(
      (t) =>
        t.kind === s.kind &&
        norm(t.name) === target &&
        (!s.year || Math.abs(t.year - s.year) <= 2),
    );
    if (match) {
      resolved.set(key, match);
    } else {
      toSearch.push(s);
    }
  }

  await batch(toSearch, async (s) => {
    const key = keyFor(s);
    const path = pathFor(s.kind);
    const q = new URLSearchParams({ query: s.title, include_adult: "false" });
    if (s.year) q.set(s.kind === "series" ? "first_air_date_year" : "year", String(s.year));
    try {
      let data = await tmdb("search/" + path + "?" + q.toString(), true);
      let results: any[] = data?.results ?? [];
      if (!results.length && s.year) {
        q.delete(s.kind === "series" ? "first_air_date_year" : "year");
        data = await tmdb("search/" + path + "?" + q.toString(), true);
        results = data?.results ?? [];
      }
      const target = norm(s.title);
      const best = results
        .filter((r) => {
          const title = norm(r.name || r.title || "");
          const orig = norm(r.original_name || r.original_title || "");
          const yr = Number(String(r.release_date || r.first_air_date || "").slice(0, 4));
          const titleOk =
            title === target ||
            orig === target ||
            (title.length > 3 && (title.includes(target) || target.includes(title)));
          const yearOk = !s.year || !yr || Math.abs(yr - s.year) <= 2;
          return titleOk && yearOk && r.poster_path;
        })
        .sort((a, b) => {
          const aExact = norm(a.name || a.title || "") === target ? 1 : 0;
          const bExact = norm(b.name || b.title || "") === target ? 1 : 0;
          return bExact - aExact || (b.vote_count || 0) - (a.vote_count || 0);
        })[0];
      if (!best?.id || known.has(s.kind + ":" + best.id)) return;
      const existingByTmdb = existingPool.find(
        (t) => t.kind === s.kind && t.tmdb === best.id,
      );
      if (existingByTmdb) {
        resolved.set(key, existingByTmdb);
        return;
      }
      const item = await hydrateTitle(
        s.kind,
        best.id,
        today,
        [],
        watchedMovieTmdb,
        collections,
      );
      if (!item || known.has(item.id)) return;
      resolved.set(key, item);
      if (!addedIds.has(item.id)) {
        addedIds.add(item.id);
        added.push(item);
      }
    } catch {
      // Ignore individual lookup failures; other suggestions still resolve.
    }
  });

  return { resolved, added, keyFor };
}
