import type { State } from "./store";

export type Provider = "openai" | "gemini";
export type Selection = {
  provider: Provider;
  model: string;
  key?: string;
  rate: number;
  pricedAt: number;
};
export type Option = {
  id: string;
  rate: number;
  reason: string;
  score: number;
};
export class ModelError extends Error {}
export const provider = (v: unknown): v is Provider =>
  v === "gemini" || v === "openai";
const envKey = (v: Provider) =>
  v === "gemini" ? process.env.GEMINI_API_KEY : process.env.OPENAI_API_KEY;
export function getKey(s: State, v: Provider) {
  return (
    (s.selection && s.selection.provider === v ? s.selection.key : undefined) ||
    envKey(v)
  );
}
export function configuration(s: State) {
  if (s.selection !== undefined) return s.selection;
  const v = process.env.AI_PROVIDER,
    model = process.env.AI_MODEL;
  return provider(v) && model && envKey(v)
    ? {
        provider: v,
        model,
        rate: Number(process.env.AI_MAX_USD_PER_MILLION),
        pricedAt: 0,
      }
    : null;
}
export function publicSettings(s: State) {
  const config = configuration(s);
  return {
    provider: config?.provider ?? null,
    model: config?.model ?? null,
    hasKey: { openai: !!getKey(s, "openai"), gemini: !!getKey(s, "gemini") },
  };
}
type RecordInfo = {
  cost?: { input: number; output: number };
  release_date?: string;
  structured_output?: boolean;
  modalities?: { output?: string[] };
  status?: string;
};
type Catalog = Record<string, RecordInfo>;
type ModelRow = {
  id?: string;
  name?: string;
  supportedGenerationMethods?: string[];
  created?: number;
  inputTokenLimit?: number;
  outputTokenLimit?: number;
};
const specialty =
  /(?:^|[-.])(audio|tts|realtime|image|vision|live|embedding|embed|search|transcribe|translate|robotics|deep-research|computer-use|codex|healthcare|customtools|moderation|instruct|daybreak|native-audio|video|music|agent)(?:[-.]|$)/i;
const snapshot = /-20\d\d-\d\d-\d\d$/;
export function optionsFor(
  v: Provider,
  rows: ModelRow[],
  catalog: Catalog,
): Option[] {
  const options = new Map<string, Option>();
  for (const row of rows) {
    const id = v === "gemini" ? row.name?.replace(/^models\//, "") : row.id;
    if (!id || !/^[-a-zA-Z0-9._]{1,120}$/.test(id) || specialty.test(id))
      continue;
    if (v === "gemini") {
      if (
        !id.startsWith("gemini-") ||
        !row.supportedGenerationMethods?.includes("generateContent") ||
        (row.inputTokenLimit ?? Infinity) < 8192 ||
        (row.outputTokenLimit ?? Infinity) < 2048
      )
        continue;
    } else if (!/^(gpt-\d|o\d)/.test(id) || /-pro(?:[-.]|$)/i.test(id)) continue;
    const info = catalog[id] ?? catalog[id.replace(snapshot, "")];
    if (
      info?.structured_output === false ||
      info?.status === "deprecated" ||
      (info?.modalities?.output && !info.modalities.output.includes("text"))
    )
      continue;
    const cost = info?.cost;
    const rate =
      cost &&
      Number.isFinite(cost.input) &&
      Number.isFinite(cost.output) &&
      cost.input > 0 &&
      cost.output > 0
        ? Math.max(cost.input, cost.output)
        : 0;
    const preview = /(?:preview|experimental|exp\b|latest|beta)/i.test(id);
    const compact = /flash|mini|lite|nano|luna/.test(id);
    const date =
      Date.parse(info?.release_date || "") || Number(row.created) * 1000 || 0;
    // Prefer low-cost, versioned models with explicit JSON support. Recency breaks close ties.
    const recency = Math.max(
      0,
      Math.min(12, (date - Date.UTC(2024, 0, 1)) / (1000 * 86400 * 90)),
    );
    const score =
      (rate ? 60 : 20) +
      recency +
      (info?.structured_output ? 16 : 0) +
      (compact ? 8 : 0) -
      (/lite|nano/.test(id) ? 6 : 0) -
      (preview ? 25 : 0) -
      (snapshot.test(id) ? 8 : 0) -
      (rate ? Math.min(45, rate * 2) : 0);
    const reasons = [
      !preview ? "Stable" : "Preview",
      info?.structured_output ? "Structured JSON" : "Text generation",
    ];
    if (rate > 0 && rate <= 5) reasons.push("Low cost");
    options.set(id, {
      id,
      rate,
      score,
      reason: reasons.join(" · "),
    });
  }
  return [...options.values()].sort(
    (a, b) => b.score - a.score || a.id.localeCompare(b.id),
  );
}
export async function pricing(v: Provider): Promise<Catalog> {
  // No key, title, provider choice or model ID goes to the price directory.
  try {
    const r = await fetch("https://models.dev/api.json", {
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(6500),
    });
    if (!r.ok) return {};
    const data = await r.json();
    return data[v === "gemini" ? "google" : "openai"]?.models ?? {};
  } catch {
    return {};
  }
}
export async function listModels(v: Provider, key: string) {
  if (!key || !/^\S{8,512}$/.test(key))
    throw new ModelError("Enter an API key for this provider.");
  const gemini = v === "gemini";
  const url = new URL(
    gemini
      ? "https://generativelanguage.googleapis.com/v1beta/models"
      : "https://api.openai.com/v1/models",
  );
  if (gemini) url.searchParams.set("pageSize", "1000");
  const rows: ModelRow[] = [];
  for (let page = 0; page < 10; page++) {
    const res = await fetch(url, {
      headers: gemini
        ? { "x-goog-api-key": key }
        : { Authorization: "Bearer " + key },
      cache: "no-store",
      signal: AbortSignal.timeout(9000),
      redirect: "error",
    });
    if (!res.ok)
      throw new ModelError(
        [400, 401, 403].includes(res.status)
          ? "Check your key and its permission to list models."
          : res.status === 429
            ? "Provider rate limit reached. Try again shortly."
            : "Model list unavailable. Please retry.",
      );
    const list = await res.json();
    const items = gemini ? list.models : list.data;
    if (!Array.isArray(items))
      throw new ModelError("The provider returned no models.");
    rows.push(...items);
    if (!gemini || !list.nextPageToken) break;
    url.searchParams.set("pageToken", list.nextPageToken);
  }
  return optionsFor(v, rows, await pricing(v));
}
