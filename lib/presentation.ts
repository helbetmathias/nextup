import type { Title } from "./rank";

export function ratingFor(t: Title) {
  const score = t.rating || t.quality;
  if (!score || !Number.isFinite(score) || score <= 0 || score > 10)
    return null;
  return { source: t.rating ? "IMDb" : "TMDB", value: score.toFixed(1) };
}

export function catalogDescription(t: Title) {
  const rating = ratingFor(t);
  const overview = t.overview?.trim();
  // Clients that only understand imdbRating can still show the labeled TMDB score.
  if (rating?.source !== "TMDB") return overview || undefined;
  return [`TMDB ${rating.value}/10`, overview].filter(Boolean).join(" · ");
}
