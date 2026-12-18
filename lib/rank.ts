import { catalogDescription } from "./presentation";

export const kinds = ["series", "movie"] as const;
export type Kind = (typeof kinds)[number];
export type Title = {
  id: string;
  kind: Kind;
  name: string;
  genres: string[];
  year: number;
  rating: number;
  anime: boolean;
  poster: string;
  background: string;
  overview?: string;
  tmdb?: number;
  related?: string[];
  quality?: number;
};
export type Watched = {
  id?: string;
  tmdb?: number;
  kind: Kind;
  name: string;
  genres: string[];
  status: string;
  episodes: number;
  date: number;
  rating: number;
  anime: boolean;
};
export type Preferences = {
  anime: boolean;
  feedback: Record<string, "like" | "hide">;
};
export type Pick = Title & {
  reason: string;
  discovery: boolean;
  score: number;
};

// Curated by IMDb series ID. A cancellation flag alone never proves a cliffhanger.
// Remove a record if the story gets a resolution.
export const unresolved: Readonly<Record<string, string>> = {
  tt9319668:
    "https://www.tvline.com/news/1899-cancelled-at-netflix-1234910258/", // 1899
  tt4635282:
    "https://telltaletv.com/2024/01/15-tv-shows-that-ended-cliffhanger-1899-agent-carter-pushing-daisies/", // The OA
};
export function endingPenalty(t: Title) {
  return t.kind === "series" && Object.hasOwn(unresolved, t.id) ? 2 : 0;
}
export function interest(w: Watched, now: number) {
  if (w.rating > 0) return (w.rating - 5.5) / 3;
  if (w.status === "dropped") return -0.25;
  if (w.status === "completed") return 0.7;
  if (w.status !== "watching" || w.episodes < 2) return 0;
  return Math.min(0.8, Math.log2(w.episodes) / 5);
}
function similarity(a: string[], b: string[]) {
  if (!a.length || !b.length) return 0;
  return a.filter((g) => b.includes(g)).length / Math.sqrt(a.length * b.length);
}
export function rank(
  pool: Title[],
  history: Watched[],
  prefs: Preferences,
  now = Date.now(),
  boosts: Record<string, number> = {},
  rotation: string[] = [],
  reasons: Record<string, string> = {},
  discoveries: Record<string, boolean> = {},
) {
  const excluded = new Set<string>();
  const watchedMovies = history.filter(
    (w) => w.kind === "movie" && w.status !== "plantowatch" && w.genres.length,
  );
  const familyMovies = watchedMovies.filter((w) =>
    w.genres.includes("Family"),
  ).length;
  const dampenFamily =
    watchedMovies.length >= 4 && familyMovies / watchedMovies.length < 0.25;

  const profile = history
    .map((w) => {
      if (w.id) excluded.add(w.id);
      if (w.tmdb) excluded.add(w.kind + ":" + w.tmdb);
      const long = interest(w, now);
      const recent = w.date
        ? Math.exp(-Math.max(0, now - w.date) / (21 * 86400000))
        : 0;
      const outlier =
        dampenFamily && w.kind === "movie" && w.genres.includes("Family")
          ? 0.25
          : 1;
      return { ...w, weight: long * (1 + 0.55 * recent) * outlier };
    })
    .filter((w) => w.weight !== 0);
  const likes = pool.filter((t) => prefs.feedback[t.id] === "like");
  const taken = new Set<string>();
  const eligible = pool.filter((t) => {
    if (
      !/^tt\d{7,10}$/.test(t.id) ||
      !t.poster ||
      !t.year ||
      t.year > new Date(now).getUTCFullYear() ||
      excluded.has(t.id) ||
      excluded.has(t.kind + ":" + t.tmdb) ||
      taken.has(t.id) ||
      (!prefs.anime && t.anime) ||
      prefs.feedback[t.id] === "hide"
    )
      return false;
    taken.add(t.id);
    return true;
  });
  const results = eligible.map((t) => {
    let fit = 0,
      mass = 0,
      best = 0,
      source = "";
    for (const w of profile) {
      if (!w.genres.length && !t.related?.includes(w.id || "")) continue;
      const weight = w.weight * (w.kind === t.kind ? 1 : 0.45);
      const affinity = similarity(t.genres, w.genres);
      const shared = t.genres.filter((g) => w.genres.includes(g)).length;
      const linked = Boolean(w.id && t.related?.includes(w.id));
      const strength = weight * (affinity + (linked ? 0.65 : 0));
      fit += strength;
      mass += Math.abs(weight);
      if (strength > best && (linked || affinity >= 0.5 || shared >= 2)) {
        best = strength;
        source = w.name;
      }
    }
    let like = 0;
    for (const l of likes) {
      const s = similarity(l.genres, t.genres);
      if (s > like) {
        like = s;
        if (s > 0.5) source = l.name;
      }
    }
    const aiBoost = Math.min(40, Math.max(0, boosts[t.id] || 0));
    const score =
      (50 * fit) / Math.max(1, mass) +
      2 * (t.rating || t.quality || 6) +
      like * 12 +
      aiBoost -
      endingPenalty(t) -
      (rotation.includes(t.id) ? 3 : 0);
    const reason =
      reasons[t.id] ||
      (source
        ? "Inspired by " + source
        : "Matches your " + (t.genres[0] || "catalog").toLowerCase() + " picks");
    return { ...t, score, reason, discovery: false };
  });
  function row(kind: Kind) {
    const left = results
      .filter((t) => t.kind === kind)
      .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
    const picks: Pick[] = [];
    while (left.length && picks.length < 20) {
      const discovery = (picks.length + 1) % 5 === 0;
      let chosen = 0,
        max = -Infinity;
      left.forEach((t, i) => {
        const repeat = picks.reduce(
          (n, p) => Math.max(n, similarity(p.genres, t.genres)),
          0,
        );
        const fresh = t.genres.filter(
          (g) => !picks.some((p) => p.genres.includes(g)),
        ).length;
        const aiDisc = discovery && discoveries[t.id] ? 8 : 0;
        const value =
          t.score +
          aiDisc -
          repeat * (discovery ? 9 : 3) +
          (discovery ? fresh * 2 : 0);
        if (value > max) {
          chosen = i;
          max = value;
        }
      });
      picks.push({ ...left.splice(chosen, 1)[0], discovery });
    }
    return picks;
  }
  return { series: row("series"), movie: row("movie") };
}
export const manifest = {
  id: "app.nextup.personal",
  version: "0.1.0",
  name: "NextUp",
  description: "Personal recommendations from your viewing history.",
  resources: ["catalog"],
  types: [...kinds],
  catalogs: kinds.map((type) => ({
    type,
    id: "nextup-" + type,
    name: "For You",
  })),
};
export function meta(t: Title) {
  return {
    id: t.id,
    type: t.kind,
    name: t.name,
    genres: t.genres,
    releaseInfo: String(t.year),
    poster: t.poster,
    background: t.background,
    description: catalogDescription(t),
    imdbRating: t.rating ? String(t.rating) : undefined,
  };
}
