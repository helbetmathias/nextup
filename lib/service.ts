import { store, type State } from "./store";
import { rank, type Title } from "./rank";
import { exchange, random, library, origin } from "./simkl";
import { discover } from "./discover";
import { rerank } from "./ai";
import { enrichRatings } from "./ratings";
import {
  configuration,
  ModelError,
  publicSettings,
  type Selection,
} from "./models";

function mergePool(pool: Title[], added: Title[]) {
  if (!added.length) return pool;
  const map = new Map(pool.map((t) => [t.id, t]));
  for (const t of added) if (!map.has(t.id)) map.set(t.id, t);
  return [...map.values()].sort((a, b) => a.id.localeCompare(b.id));
}

export const rows = (s: State) =>
  s.snapshot ??
  rank(
    s.pool,
    s.history,
    s,
    Date.now(),
    s.boosts,
    s.rotation,
    s.reasons,
    s.discoveries,
  );
export function view(s: State) {
  return {
    rows: rows(s),
    feedback: s.feedback,
    anime: s.anime,
    connected: !!s.grant,
    sample: !s.stamp,
    checked: s.checked,
    count: s.stamp ? s.history.length : 0,
    error: s.error,
    ai: s.aiStatus || "Local ranking",
    modelSettings: publicSettings(s),
    busy: (s.job?.until ?? 0) > Date.now(),
    configured: Boolean(
      process.env.TMDB_TOKEN &&
      process.env.SIMKL_CLIENT_ID &&
      process.env.SIMKL_CLIENT_SECRET,
    ),
    manifest: origin() + "/addon/" + s.install + "/manifest.json",
    liked: s.pool
      .filter((t) => s.feedback[t.id] === "like")
      .sort(
        (a, b) =>
          (s.feedbackAt?.[b.id] || 0) - (s.feedbackAt?.[a.id] || 0) ||
          a.name.localeCompare(b.name),
      )
      .map((t) => ({
        name: t.name,
        id: t.id,
        kind: t.kind,
        year: t.year,
        poster: t.poster,
      })),
    hidden: s.pool
      .filter((t) => s.feedback[t.id] === "hide")
      .sort(
        (a, b) =>
          (s.feedbackAt?.[b.id] || 0) - (s.feedbackAt?.[a.id] || 0) ||
          a.name.localeCompare(b.name),
      )
      .map((t) => ({
        name: t.name,
        id: t.id,
        kind: t.kind,
        year: t.year,
        poster: t.poster,
      })),
  };
}
// Apply a new choice to the existing pool, without syncing SIMKL or rebuilding TMDB.
export async function applySelection(selection: Selection | null) {
  const id = random();
  const s = await store((x) => {
    if (x.job && x.job.until > Date.now())
      throw new ModelError("Sync in progress. Try again when it finishes.");
    x.selection = selection;
    x.boosts = {};
    x.reasons = {};
    x.discoveries = {};
    x.aiStatus = "Local ranking";
    if (selection && x.stamp) x.job = { id, until: Date.now() + 180000 };
  });
  if (s.job?.id !== id) return s;
  const result = await rerank(s, id);
  await enrichRatings(result.added);
  return store((x) => {
    if (x.job?.id !== id) return;
    x.pool = mergePool(x.pool, result.added);
    x.aiStatus = result.status;
    x.boosts = result.boosts;
    x.reasons = result.reasons;
    x.discoveries = result.discoveries;
    x.lastAI = new Date().toISOString().slice(0, 10);
    x.job = undefined;
  });
}
export async function rerankNow() {
  const id = random();
  const s = await store((x) => {
    if (x.job && x.job.until > Date.now())
      throw new ModelError("Sync in progress. Try again when it finishes.");
    if (!x.stamp || !configuration(x)) return;
    x.job = { id, until: Date.now() + 180000 };
  });
  if (s.job?.id !== id) return s;
  try {
    const result = await rerank(s, id);
    await enrichRatings(result.added);
    return await store((x) => {
      if (x.job?.id !== id) return;
      x.pool = mergePool(x.pool, result.added);
      x.aiStatus = result.status;
      x.boosts = result.boosts;
      x.reasons = result.reasons;
      x.discoveries = result.discoveries;
      x.lastAI = new Date().toISOString().slice(0, 10);
      x.job = undefined;
    });
  } catch {
    return store((x) => {
      if (x.job?.id === id) x.job = undefined;
    });
  }
}
export async function refresh(mode: "check" | "daily" | "manual" | "initial") {
  const id = random();
  const started = Date.now();
  const s = await store((x) => {
    if (
      !x.grant ||
      (x.job && x.job.until > started) ||
      (mode === "check" && started - x.checked < 1800000)
    )
      return;
    x.job = { id, until: started + 290000 };
  });
  if (!s.grant || s.job?.id !== id) return s;
  try {
    if (s.grant.expires < started + 60000) {
      const grant = await exchange({ refresh_token: s.grant.refresh });
      await store((x) => {
        if (x.job?.id !== id) throw Error("Superseded");
        x.grant = grant;
      });
      s.grant = grant;
    }
    const next = await library(s.grant.access, s.stamp);
    const history = next?.history ?? s.history;
    if (next && s.stamp) {
      const old = new Map(s.history.filter((w) => w.id).map((w) => [w.id, w]));
      for (const w of history) {
        const prev = w.id ? old.get(w.id) : undefined;
        const meta = s.pool.find(
          (t) =>
            t.id === w.id ||
            (t.kind === w.kind && w.tmdb === t.tmdb && !!t.tmdb),
        );
        if (!w.genres.length) w.genres = prev?.genres ?? meta?.genres ?? [];
      }
    }
    const rebuild = mode !== "check" || !s.stamp;
    let pool = s.pool;
    let status = s.aiStatus;
    let boosts = s.boosts;
    let reasons = s.reasons ?? {};
    let discoveries = s.discoveries ?? {};
    let rotation = s.rotation;
    if (rebuild) {
      try {
        pool = await discover(history, s.stamp ? s.pool : []);
        // Always retain liked/hidden titles so Settings and AI prompts keep their names.
        pool = mergePool(
          pool,
          s.pool.filter((t) => Boolean(s.feedback[t.id])),
        );
      } catch (error) {
        // Keep fresh exclusions even when discovery is temporarily unavailable.
        if (next && s.stamp)
          await store((x) => {
            if (x.job?.id === id) {
              x.history = history;
              x.stamp = next.stamp;
            }
          });
        throw error;
      }
      if (mode === "daily" && s.stamp) {
        const old = rows(s);
        rotation = [...old.movie.slice(-5), ...old.series.slice(-5)].map(
          (t) => t.id,
        );
      }
      if (
        mode === "initial" ||
        (mode === "daily" &&
          s.lastAI !== new Date(started).toISOString().slice(0, 10))
      ) {
        const result = await rerank({ ...s, pool, history }, id);
        pool = mergePool(pool, result.added);
        boosts = result.boosts;
        reasons = result.reasons;
        discoveries = result.discoveries;
        status = result.status;
      } else if (s.stamp) {
        // Keep previously AI-curated titles in the pool between daily AI runs.
        pool = mergePool(
          pool,
          s.pool.filter((t) => (boosts[t.id] || 0) > 0),
        );
      }
      await enrichRatings(pool);
    }
    return await store((x) => {
      if (x.job?.id !== id) return;
      Object.assign(x, {
        history,
        pool,
        rotation,
        boosts,
        reasons,
        discoveries,
        aiStatus: status,
        stamp: next?.stamp ?? s.stamp,
        checked: Date.now(),
        job: undefined,
        error: undefined,
      });
      if (rebuild) x.generated = Date.now();
      if (mode === "daily" || mode === "initial")
        x.lastAI = new Date(started).toISOString().slice(0, 10);
    });
  } catch (e) {
    const message = e instanceof Error ? e.message : "";
    return await store((x) => {
      if (x.job?.id !== id) return;
      x.error = /^(TMDB|SIMKL) \d+$/.test(message)
        ? message + " · Check your connection and try again."
        : "Sync failed. Check SIMKL and TMDB settings, then retry.";
      x.job = undefined;
      x.checked = Date.now();
    });
  }
}
