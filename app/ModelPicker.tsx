"use client";
import { useState } from "react";
import { RefreshCw, Check, ChevronDown } from "lucide-react";
import type { Option } from "../lib/models";
import type { view } from "../lib/service";

type Data = ReturnType<typeof view>;
const vendors = { gemini: "Gemini", openai: "OpenAI", local: "Local" };
type Mode = keyof typeof vendors;
export default function ModelPicker({
  data,
  onSave,
}: {
  data: Data;
  onSave: (d: Data) => void;
}) {
  const config = data.modelSettings;
  const [mode, pick] = useState<Mode>(config.provider ?? "gemini");
  const [key, setKey] = useState("");
  const [options, setOptions] = useState<Option[] | null>(null);
  const [selected, select] = useState("");
  const [pending, setPending] = useState<"list" | "save" | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const saved = mode !== "local" && config.hasKey[mode];
  const recommendation = options?.[0];
  const choice = options?.find((o) => o.id === selected);
  function reset() {
    setOptions(null);
    select("");
    setError("");
    setNotice("");
  }
  async function request(save: boolean) {
    if (pending) return;
    setPending(save ? "save" : "list");
    setError("");
    setNotice("");
    try {
      const res = await fetch(save ? "/api/choose-model" : "/api/models", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: mode,
          key: key.trim(),
          model: save ? selected : undefined,
        }),
      });
      const result = await res.json();
      if (!res.ok) {
        setError(result.message || "Unable to load models.");
        return;
      }
      if (save) {
        setKey("");
        onSave(result);
        setNotice(
          mode === "local"
            ? "Local ranking restored."
            : result.sample
              ? "Saved for your first SIMKL sync."
              : result.ai === selected
                ? "Both rows updated."
                : "Saved. " + result.ai,
        );
      } else {
        const list: Option[] = result.options;
        setOptions(list);
        const current =
          selected || (mode === config.provider ? config.model : null);
        select(
          list.find((o) => o.id === current)?.id ?? list[0]?.id ?? "",
        );
        if (!list.length) setError("No compatible text models were returned.");
      }
    } catch {
      setError("Connection failed. Please retry.");
    } finally {
      setPending(null);
    }
  }
  return (
    <div className="picker">
      <div className="providers" role="group" aria-label="Ranking provider">
        {(Object.keys(vendors) as Mode[]).map((v) => (
          <button
            key={v}
            disabled={!!pending}
            aria-pressed={mode === v}
            onClick={() => {
              if (mode === v) return;
              setKey("");
              reset();
              pick(v);
            }}
          >
            {vendors[v]}
          </button>
        ))}
      </div>
      {mode === "local" ? (
        <>
          <p>
            Rank with SIMKL history and TMDB only. Switching to local clears AI
            boosts and removes the key saved through this page.
          </p>
          <button
            className="primary"
            disabled={!!pending || !config.provider}
            onClick={() => request(true)}
          >
            {config.provider ? "Use local ranking" : "Local ranking active"}
          </button>
        </>
      ) : (
        <>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              request(false);
            }}
          >
            <label htmlFor="modelKey">{vendors[mode]} API key</label>
            <input
              id="modelKey"
              key={mode}
              type="password"
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              disabled={!!pending}
              value={key}
              placeholder={
                saved ? "Saved key · Paste to replace" : "Paste your API key"
              }
              onChange={(e) => {
                reset();
                setKey(e.target.value);
              }}
            />
            <button
              className={options ? "glass" : "primary"}
              disabled={!!pending || (!saved && !key.trim())}
            >
              {options && <RefreshCw size={16} />}
              {pending === "list"
                ? "Loading…"
                : options
                  ? "Refresh models"
                  : "Load models"}
            </button>
          </form>
          {!options && mode === config.provider && config.model && (
            <p className="activeModel">
              Active model <span>{config.model}</span>
            </p>
          )}
          {options && options.length > 0 && (
            <div className="modelSection">
              <label htmlFor="modelChoice">Model</label>
              <div className="selectWrap">
                <select
                  id="modelChoice"
                  disabled={!!pending}
                  value={selected}
                  onChange={(e) => {
                    select(e.target.value);
                    setNotice("");
                    setError("");
                  }}
                >
                  {options.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.id}
                      {recommendation === o ? " · Recommended" : ""}
                    </option>
                  ))}
                </select>
                <ChevronDown aria-hidden="true" />
              </div>
              {choice && (
                <p className="modelMeta">
                  {choice.reason}
                  {choice.rate > 0
                    ? ` · ~$${((choice.rate * 10000) / 1e6).toFixed(4)} / 10k tokens`
                    : ""}
                </p>
              )}
              <button
                className="primary"
                disabled={!!pending || !choice}
                onClick={() => request(true)}
              >
                {pending === "save"
                  ? "Saving…"
                  : data.sample
                    ? "Save model"
                    : "Save & rank"}
              </button>
              <p className="pickerHint">
                Key stored encrypted · Ranks on save and daily sync.
              </p>
            </div>
          )}
        </>
      )}
      {error && <p role="alert">{error}</p>}
      {notice && (
        <p role="status">
          <Check />
          {notice}
        </p>
      )}
    </div>
  );
}
