import samples from "./samples.json";
import type { Title, Watched, Kind } from "./rank";
export function imageUrl(id: string, background = false) {
  return (
    "https://images.metahub.space/" +
    (background ? "background" : "poster") +
    "/medium/" +
    id +
    "/img"
  );
}
export function example() {
  const pool: Title[] = samples.map((t) => ({
    ...t,
    kind: t.kind as Kind,
    poster: imageUrl(t.id),
    background: imageUrl(t.id, true),
  }));
  const seeds = [
    "tt0903747",
    "tt2356777",
    "tt1796960",
    "tt2911666",
    "tt1375666",
  ];
  const history: Watched[] = pool
    .filter((t) => seeds.includes(t.id))
    .map((t) => ({
      ...t,
      status: "completed",
      episodes: 0,
      rating: 0,
      date: 0,
    }));
  return { pool, history };
}
