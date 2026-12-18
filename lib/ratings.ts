import type { Title } from "./rank";

function parseScore(raw: unknown) {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 && n <= 10 ? Math.round(n * 10) / 10 : 0;
}

async function batch<T>(items: T[], fn: (x: T) => Promise<void>, concurrency = 10) {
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

async function fetchMdblist(titles: Title[], apiKey: string) {
  const missing = titles.filter((t) => !t.rating && /^tt\d{7,10}$/.test(t.id));
  if (!missing.length) return;
  for (const kind of ["movie", "series"] as const) {
    const group = missing.filter((t) => t.kind === kind);
    const media = kind === "series" ? "show" : "movie";
    for (let i = 0; i < group.length; i += 100) {
      const chunk = group.slice(i, i + 100);
      try {
        const url = new URL("https://api.mdblist.com/imdb/" + media);
        url.searchParams.set("apikey", apiKey);
        const res = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ids: chunk.map((t) => t.id) }),
          signal: AbortSignal.timeout(8000),
          cache: "no-store",
          redirect: "error",
        });
        if (!res.ok) continue;
        const rows = await res.json();
        if (!Array.isArray(rows)) continue;
        const byId = new Map(chunk.map((t) => [t.id, t]));
        for (const row of rows) {
          const imdbId = row?.ids?.imdb || row?.imdbid;
          const target = typeof imdbId === "string" ? byId.get(imdbId) : undefined;
          if (!target) continue;
          const imdbEntry = Array.isArray(row?.ratings)
            ? row.ratings.find((r: any) => r?.source === "imdb")
            : undefined;
          const score = parseScore(imdbEntry?.value ?? row?.score_imdb);
          if (score) target.rating = score;
        }
      } catch {
        // Fall through to Cinemeta fallback below.
      }
    }
  }
}

async function fetchCinemeta(titles: Title[]) {
  const missing = titles.filter((t) => !t.rating && /^tt\d{7,10}$/.test(t.id));
  if (!missing.length) return;
  await batch(
    missing,
    async (t) => {
      try {
        const res = await fetch(
          `https://v3-cinemeta.strem.io/meta/${t.kind}/${t.id}.json`,
          {
            signal: AbortSignal.timeout(5000),
            cache: "no-store",
            redirect: "error",
          },
        );
        if (!res.ok) return;
        const data = await res.json();
        const score = parseScore(data?.meta?.imdbRating);
        if (score) t.rating = score;
      } catch {
        // Leave t.rating as 0 so presentation falls back to TMDB score.
      }
    },
    10,
  );
}

// Populate cached IMDb ratings (MDBList when configured, with free zero-key Cinemeta fallback).
export async function enrichRatings(titles: Title[]) {
  const apiKey = process.env.MDBLIST_API_KEY?.trim();
  if (apiKey) await fetchMdblist(titles, apiKey);
  await fetchCinemeta(titles);
}
