"use client";
import { useState, useRef, useEffect, useLayoutEffect } from "react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  EyeOff,
  Settings2,
  ThumbsUp,
  X,
  RefreshCw,
  Star,
  ChevronsRight,
  Link2,
  Undo2,
  Sparkles,
  ExternalLink,
} from "lucide-react";
import type { view } from "../lib/service";
import type { Pick } from "../lib/rank";
import { ratingFor } from "../lib/presentation";
import ModelPicker from "./ModelPicker";
type Data = ReturnType<typeof view>;
function LastCheck({ timestamp }: { timestamp: number }) {
  const [local, setLocal] = useState(false);
  useEffect(() => setLocal(true), []);
  if (!timestamp) return <>Waiting to sync</>;
  const date = new Date(timestamp);
  return (
    <>
      Last check{" "}
      <time dateTime={date.toISOString()}>
        {local ? date.toLocaleString() : date.toISOString()}
      </time>
    </>
  );
}
function Rating({
  item,
  interactive = false,
}: {
  item: Pick;
  interactive?: boolean;
}) {
  const rating = ratingFor(item);
  if (!rating) return null;
  if (interactive) {
    const isImdb = rating.source === "IMDb";
    return (
      <a
        className={isImdb ? "imdbBadge" : "tmdbBadge"}
        href={`https://www.imdb.com/title/${item.id}/`}
        target="_blank"
        rel="noreferrer"
        title={`Open ${item.name} on IMDb (${rating.value} ${rating.source})`}
      >
        <span className="badgeTag">{rating.source}</span>
        <strong>{rating.value}</strong>
        <ExternalLink aria-hidden="true" />
      </a>
    );
  }
  return (
    <span className="rating" title={`${rating.value} on ${rating.source}`}>
      <Star aria-hidden="true" fill="currentColor" />
      {rating.value}
      {rating.source !== "IMDb" && <span>{rating.source}</span>}
    </span>
  );
}
function Synopsis({
  item,
  onOpen,
}: {
  item: Pick;
  onOpen: () => void;
}) {
  const textRef = useRef<HTMLParagraphElement>(null);
  const [clipped, setClipped] = useState(false);
  useLayoutEffect(() => {
    const el = textRef.current;
    if (!el) return;
    const measure = () => setClipped(el.scrollHeight > el.clientHeight + 2);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [item.id, item.overview]);
  if (!item.overview) return null;
  return (
    <div className="synopsisWrap">
      <p
        ref={textRef}
        className={clipped ? "synopsisText clipped" : "synopsisText"}
        onClick={clipped ? onOpen : undefined}
      >
        {item.overview}
      </p>
      {clipped && (
        <button
          className="readMoreBtn"
          aria-label={"Read full synopsis for " + item.name}
          onClick={onOpen}
        >
          Read more
        </button>
      )}
    </div>
  );
}
function Backdrop({ item }: { item: Pick }) {
  const [current, setCurrent] = useState(item.background);
  const [prev, setPrev] = useState("");
  useEffect(() => {
    if (item.background === current) return;
    let active = true;
    const next = item.background;
    if (!next) {
      setPrev(current);
      setCurrent("");
      return;
    }
    const image = new Image();
    image.src = next;
    image
      .decode()
      .then(() => {
        if (!active) return;
        setPrev(current);
        setCurrent(next);
      })
      .catch(() => {
        if (!active) return;
        setPrev("");
        setCurrent("");
      });
    return () => {
      active = false;
    };
  }, [item.background, current]);
  useEffect(() => {
    if (!prev) return;
    const timer = setTimeout(() => setPrev(""), 460);
    return () => clearTimeout(timer);
  }, [prev]);
  if (!prev && !current) return null;
  return (
    <div className="backdropFrame" aria-hidden="true">
      {prev && (
        <img
          key={"prev-" + prev}
          className="backdrop backdropOut"
          alt=""
          src={prev}
        />
      )}
      {current && (
        <img
          key={current}
          className={prev ? "backdrop backdropIn" : "backdrop"}
          alt=""
          src={current}
          onError={() => setCurrent("")}
        />
      )}
    </div>
  );
}
function scrollBehavior() {
  return matchMedia("(prefers-reduced-motion: reduce)").matches
    ? "instant"
    : "smooth";
}
function Shelf({
  items,
  title,
  selected,
  choose,
}: {
  items: Pick[];
  title: string;
  selected: string;
  choose: (id: string) => void;
}) {
  const strip = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ start: true, end: false });
  useEffect(() => {
    const el = strip.current;
    if (!el) return;
    const sync = () => {
      const start = el.scrollLeft <= 2;
      const end = el.scrollLeft + el.clientWidth >= el.scrollWidth - 2;
      setEdges((cur) =>
        cur.start === start && cur.end === end ? cur : { start, end },
      );
    };
    sync();
    el.addEventListener("scroll", sync, { passive: true });
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    return () => {
      el.removeEventListener("scroll", sync);
      ro.disconnect();
    };
  }, [items.length]);
  function step(dir: number) {
    const el = strip.current;
    if (!el || el.children.length < 2) return;
    const pitch =
      el.children[1].getBoundingClientRect().left -
      el.children[0].getBoundingClientRect().left;
    const style = getComputedStyle(el);
    const visible = el.clientWidth - 2 * parseFloat(style.paddingLeft);
    const count = Math.floor(
      (visible + parseFloat(style.columnGap) + 1) / pitch,
    );
    el.scrollBy({
      left: dir * pitch * Math.max(1, count),
      behavior: scrollBehavior(),
    });
  }
  return (
    <section aria-label={title} className="shelf">
      <div className="heading">
        <h2>{title}</h2>
        <button
          className="navArrow"
          disabled={edges.start}
          aria-label={"Previous " + title}
          onClick={() => step(-1)}
        >
          <ChevronLeft />
        </button>
        <button
          className="navArrow"
          disabled={edges.end}
          aria-label={"Next " + title}
          onClick={() => step(1)}
        >
          <ChevronRight />
        </button>
      </div>
      <div ref={strip} className="strip">
        {items.map((t) => (
          <button
            key={t.id}
            title={t.name}
            aria-pressed={t.id === selected}
            className="tile"
            onClick={() => choose(t.id)}
          >
            <div className="cover">
              <img
                loading="lazy"
                src={t.poster}
                alt=""
                onError={(e) => (e.currentTarget.style.visibility = "hidden")}
              />
              {t.id === selected && (
                <span>
                  <Check size={15} />
                </span>
              )}
            </div>
            <strong>{t.name}</strong>
            <small>
              {t.year}
              <Rating item={t} />
            </small>
          </button>
        ))}
        {!items.length && (
          <p>No eligible titles. Check your hidden list or refresh SIMKL.</p>
        )}
      </div>
    </section>
  );
}
export default function Preview({ initial }: { initial: Data }) {
  const [data, set] = useState(initial),
    [active, select] = useState(""),
    [busy, wait] = useState(false),
    [error, fail] = useState("");
  const [copied, copy] = useState(false),
    [undo, remember] = useState<{ pick: Pick; index: number } | null>(null),
    [notice, setNotice] = useState<{
      area: "simkl" | "ai";
      text: string;
    } | null>(null);
  useEffect(() => {
    if (!undo) return;
    const timer = setTimeout(() => remember(null), 7000);
    return () => clearTimeout(timer);
  }, [undo]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 4500);
    return () => clearTimeout(timer);
  }, [notice]);
  const settings = useRef<HTMLDialogElement>(null);
  const details = useRef<HTMLDialogElement>(null);
  const info = useRef<HTMLDivElement>(null);
  const [panel, show] = useState("Settings");
  const [listFilter, setListFilter] = useState("");
  const queueRef = useRef<Promise<unknown>>(Promise.resolve());
  const seqRef = useRef(0);
  const titles = [...data.rows.series, ...data.rows.movie];
  const t = titles.find((t) => t.id === active) ?? titles[0];
  const liked = t && data.feedback[t.id] === "like";
  function choose(id: string) {
    select(id);
    // Keep both shelves in place when the selected title is already visible.
    if ((info.current?.getBoundingClientRect().top ?? 0) < 0) {
      window.scrollTo({ top: 0, behavior: scrollBehavior() });
    }
  }
  function open(name: string) {
    show(name);
    setListFilter("");
    setNotice(null);
    copy(false);
    const el = settings.current;
    if (el) {
      el.showModal();
      el.focus({ preventScroll: true });
    }
  }
  function openSynopsis() {
    const el = details.current;
    if (el) {
      el.showModal();
      el.focus({ preventScroll: true });
    }
  }
  function optimistic(
    cur: Data,
    action: string,
    id?: string,
    value?: boolean,
    restorePick?: { pick: Pick; index: number } | null,
  ): Data {
    const feedback = { ...cur.feedback };
    let liked = cur.liked;
    let hidden = cur.hidden;
    let rows = cur.rows;
    let anime = cur.anime;
    const item = id
      ? [...cur.rows.series, ...cur.rows.movie].find((x) => x.id === id)
      : undefined;
    if (action === "anime" && typeof value === "boolean") {
      anime = value;
      if (!value) {
        rows = {
          series: cur.rows.series.filter((x) => !x.anime),
          movie: cur.rows.movie.filter((x) => !x.anime),
        };
      }
    } else if (action === "like" && id) {
      feedback[id] = "like";
      hidden = cur.hidden.filter((x) => x.id !== id);
      if (item) {
        liked = [
          {
            id,
            name: item.name,
            kind: item.kind,
            year: item.year,
            poster: item.poster,
          },
          ...cur.liked.filter((x) => x.id !== id),
        ];
      }
    } else if (action === "hide" && id) {
      feedback[id] = "hide";
      liked = cur.liked.filter((x) => x.id !== id);
      rows = {
        series: cur.rows.series.filter((x) => x.id !== id),
        movie: cur.rows.movie.filter((x) => x.id !== id),
      };
      if (item) {
        hidden = [
          {
            id,
            name: item.name,
            kind: item.kind,
            year: item.year,
            poster: item.poster,
          },
          ...cur.hidden.filter((x) => x.id !== id),
        ];
      }
    } else if (action === "clear" && id) {
      delete feedback[id];
      liked = cur.liked.filter((x) => x.id !== id);
      hidden = cur.hidden.filter((x) => x.id !== id);
      if (restorePick && restorePick.pick.id === id) {
        const list = [...cur.rows[restorePick.pick.kind]];
        if (!list.some((x) => x.id === id)) {
          list.splice(
            Math.min(restorePick.index, list.length),
            0,
            restorePick.pick,
          );
          rows = { ...cur.rows, [restorePick.pick.kind]: list };
        }
      }
    } else if (action === "clear-all-hidden") {
      for (const [k, v] of Object.entries(feedback))
        if (v === "hide") delete feedback[k];
      hidden = [];
    } else if (action === "clear-all-liked") {
      for (const [k, v] of Object.entries(feedback))
        if (v === "like") delete feedback[k];
      liked = [];
    }
    return { ...cur, anime, feedback, liked, hidden, rows };
  }
  async function save(action: string, id?: string, value?: boolean) {
    const fast = [
      "like",
      "hide",
      "clear",
      "clear-all-hidden",
      "clear-all-liked",
      "anime",
    ].includes(action);
    if (!fast && busy) return false;
    fail("");
    setNotice(null);
    if (fast) {
      const seq = ++seqRef.current;
      const snapshot = data;
      const hiddenPick =
        action === "hide" && id
          ? (titles.find((x) => x.id === id) ?? t)
          : null;
      let hiddenIndex = 0;
      if (action === "hide" && hiddenPick) {
        const row = data.rows[hiddenPick.kind];
        hiddenIndex = Math.max(
          0,
          row.findIndex((x) => x.id === hiddenPick.id),
        );
        if (t?.id === hiddenPick.id) {
          const next = row[hiddenIndex + 1] ?? row[hiddenIndex - 1];
          if (next) select(next.id);
        }
      }
      const restorePick = action === "clear" && undo?.pick.id === id ? undo : null;
      set((cur) => optimistic(cur, action, id, value, restorePick));
      if (action === "hide" && hiddenPick)
        remember({ pick: hiddenPick, index: hiddenIndex });
      if (action === "clear" || action === "clear-all-hidden") remember(null);
      if (restorePick) select(restorePick.pick.id);
      const run = queueRef.current.then(async () => {
        const res = await fetch("/api/edit", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action, id, value }),
        });
        if (!res.ok) throw Error();
        const result: Data = await res.json();
        if (seq === seqRef.current) set(result);
        return true;
      });
      queueRef.current = run.catch(() => false);
      try {
        return await run;
      } catch {
        if (seq === seqRef.current) set(snapshot);
        fail("Could not save. Please retry.");
        return false;
      }
    }
    wait(true);
    try {
      const endpoint =
        action === "refresh"
          ? "/api/refresh"
          : action === "rerank"
            ? "/api/rerank"
            : "/api/edit";
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, id, value }),
      });
      if (!res.ok) throw Error();
      const result: Data = await res.json();
      set(result);
      if (action === "refresh")
        setNotice({ area: "simkl", text: "SIMKL synced." });
      if (action === "rerank")
        setNotice({ area: "ai", text: "Both rows regenerated." });
      if (action === "disconnect") {
        remember(null);
        select("");
      }
      if (action === "rotate") copy(false);
      return true;
    } catch {
      fail("Could not save. Please retry.");
      return false;
    } finally {
      wait(false);
    }
  }
  return (
    <main>
      <header>
        <div className="word">
          <ChevronsRight strokeWidth={3.5} />
          NextUp
        </div>
        <button className="status" onClick={() => open("Settings")}>
          <i />
          {data.sample ? "Sample history" : "SIMKL connected"}
        </button>
        <button
          title="Settings"
          aria-label="Settings"
          onClick={() => open("Settings")}
        >
          <Settings2 />
        </button>
        <button className="install" onClick={() => open("Install add-on")}>
          <Link2 />
          Install add-on
        </button>
      </header>
      {t && (
        <article className="spot" aria-live="polite">
          <Backdrop item={t} />
          <div className="info" ref={info} key={t.id}>
            <div className="context">
              <Rating item={t} interactive />
              {ratingFor(t) && <b>·</b>}
              {t.kind === "series" ? "Series" : "Movie"}
              <b>·</b>
              {t.year}
              {!!t.genres.length && (
                <>
                  <b>·</b>
                  <span className="genres">
                    {t.genres.slice(0, 2).join(" / ")}
                  </span>
                </>
              )}
            </div>
            <h1 className="ts-title" data-long={t.name.length > 26}>
              {t.name}
            </h1>
            <Synopsis item={t} onOpen={openSynopsis} />
            <p className="reason">
              {t.reason}
              {t.discovery ? " · Discovery" : ""}
            </p>
            <div className="tools">
              <button
                className="primary likeBtn ts-button"
                disabled={busy}
                aria-pressed={liked}
                onClick={() => save(liked ? "clear" : "like", t.id)}
              >
                <span
                  key={liked ? "liked" : "more"}
                  className={liked ? "likeIcon pop" : "likeIcon"}
                >
                  {liked ? <Check /> : <ThumbsUp />}
                </span>
                {liked ? "Liked" : "More like this"}
              </button>
              <button
                className="glass"
                disabled={busy}
                onClick={() => save("hide", t.id)}
              >
                <EyeOff />
                Hide
              </button>
            </div>
          </div>
        </article>
      )}
      {data.error && (
        <p className="warning" role="alert">
          {data.error}
        </p>
      )}
      {error && (
        <p className="warning" role="alert">
          {error}
        </p>
      )}
      {(["series", "movie"] as const).map((kind) => (
        <Shelf
          key={kind}
          title={kind === "series" ? "Series For You" : "Movies For You"}
          items={data.rows[kind]}
          selected={t?.id}
          choose={choose}
        />
      ))}
      {undo && (
        <div className="toast" role="status" key={undo.pick.id}>
          <span>{undo.pick.name} hidden</span>
          <button
            disabled={busy}
            onClick={() => {
              save("clear", undo.pick.id);
            }}
          >
            <Undo2 />
            Undo
          </button>
          <button aria-label="Dismiss" onClick={() => remember(null)}>
            <X />
          </button>
        </div>
      )}
      {t && (
        <dialog
          ref={details}
          tabIndex={-1}
          className="synopsisDialog"
          aria-labelledby="synopsisTitle"
          onClick={(e) => {
            if (e.target === details.current) details.current.close();
          }}
        >
          <div className="inside">
            <div className="heading">
              <h2 id="synopsisTitle">{t.name}</h2>
              <button
                aria-label="Close synopsis"
                onClick={() => details.current?.close()}
              >
                <X />
              </button>
            </div>
            <div className="synopsisMeta">
              <Rating item={t} interactive />
              <span>
                {t.kind === "series" ? "Series" : "Movie"} · {t.year}
              </span>
              {!!t.genres.length && (
                <span>· {t.genres.slice(0, 3).join(" / ")}</span>
              )}
            </div>
            <p className="synopsisBody">{t.overview}</p>
            <p className="synopsisReason">
              {t.reason}
              {t.discovery ? " · Discovery" : ""}
            </p>
          </div>
        </dialog>
      )}
      <dialog
        ref={settings}
        tabIndex={-1}
        aria-labelledby="modalHeading"
        onClose={() => {
          show("Settings");
          setNotice(null);
        }}
        onClick={(e) => {
          if (e.target === settings.current) settings.current.close();
        }}
      >
        <div className="inside">
          <div
            className={
              panel === "AI model" ||
              panel === "Hidden titles" ||
              panel === "Liked titles"
                ? "heading pickerHeading"
                : "heading"
            }
          >
            {(panel === "AI model" ||
              panel === "Hidden titles" ||
              panel === "Liked titles") && (
              <button
                aria-label="Back to settings"
                onClick={() => {
                  setNotice(null);
                  show("Settings");
                }}
              >
                <ChevronLeft />
              </button>
            )}
            <h2 id="modalHeading">{panel}</h2>
            <button
              aria-label="Close"
              onClick={() => settings.current?.close()}
            >
              <X />
            </button>
          </div>
          {error && <p role="alert">{error}</p>}
          {panel === "AI model" ? (
            <ModelPicker data={data} onSave={set} />
          ) : panel === "Liked titles" || panel === "Hidden titles" ? (
            (() => {
              const isLiked = panel === "Liked titles";
              const items = isLiked ? data.liked : data.hidden;
              const q = listFilter.trim().toLowerCase();
              const filtered = q
                ? items.filter((x) => x.name.toLowerCase().includes(q))
                : items;
              return (
                <div className="hiddenPanel">
                  {items.length > 6 && (
                    <input
                      className="hiddenSearch"
                      type="search"
                      placeholder={
                        isLiked
                          ? "Filter liked titles…"
                          : "Filter hidden titles…"
                      }
                      aria-label={
                        isLiked ? "Filter liked titles" : "Filter hidden titles"
                      }
                      value={listFilter}
                      onChange={(e) => setListFilter(e.target.value)}
                    />
                  )}
                  {items.length === 0 ? (
                    <p className="metaNote">
                      {isLiked ? "No liked titles yet." : "No hidden titles."}
                    </p>
                  ) : filtered.length === 0 ? (
                    <p className="metaNote">No matching titles.</p>
                  ) : (
                    <>
                      <div className="hiddenList">
                        {filtered.map((x) => (
                          <div className="hiddenRow" key={x.id}>
                            <div className="hiddenLeft">
                              {x.poster && (
                                <img
                                  className="miniPoster"
                                  src={x.poster}
                                  alt=""
                                  loading="lazy"
                                />
                              )}
                              <div className="hiddenName">
                                <span>{x.name}</span>
                                <small>
                                  {x.kind === "series" ? "Series" : "Movie"}
                                  {x.year ? ` · ${x.year}` : ""}
                                </small>
                              </div>
                            </div>
                            <button
                              className="glass compact"
                              disabled={busy}
                              onClick={() => save("clear", x.id)}
                            >
                              {isLiked ? "Remove" : "Restore"}
                            </button>
                          </div>
                        ))}
                      </div>
                      {items.length > 1 && (
                        <button
                          className="danger fullBtn"
                          disabled={busy}
                          onClick={() => {
                            if (
                              confirm(
                                isLiked
                                  ? `Remove all ${items.length} liked titles?`
                                  : `Restore all ${items.length} hidden titles?`,
                              )
                            )
                              save(
                                isLiked
                                  ? "clear-all-liked"
                                  : "clear-all-hidden",
                              );
                          }}
                        >
                          {isLiked
                            ? `Clear all (${items.length})`
                            : `Restore all (${items.length})`}
                        </button>
                      )}
                    </>
                  )}
                </div>
              );
            })()
          ) : panel === "Settings" ? (
            <>
              <h3>SIMKL</h3>
              {data.connected ? (
                <>
                  <p className="metaNote">
                    {data.count} library entries ·{" "}
                    <LastCheck timestamp={data.checked} />
                  </p>
                  <div className="modalActions">
                    <button
                      disabled={busy}
                      className="glass"
                      onClick={() => save("refresh")}
                    >
                      <RefreshCw />
                      {busy ? "Working…" : "Sync now"}
                    </button>
                    <button
                      disabled={busy}
                      className="danger"
                      onClick={() => {
                        if (
                          confirm(
                            "Forget this library, feedback and installation link?",
                          )
                        )
                          save("disconnect");
                      }}
                    >
                      Disconnect
                    </button>
                  </div>
                  {notice?.area === "simkl" && (
                    <p className="settingsNotice" role="status">
                      <Check />
                      {notice.text}
                    </p>
                  )}
                </>
              ) : data.configured ? (
                <form method="post" action="/api/connect">
                  <button className="primary">Connect SIMKL</button>
                </form>
              ) : (
                <>
                  <p>
                    You’re previewing sample history. Set SIMKL and TMDB
                    credentials in .env.local and restart NextUp to connect your
                    library.
                  </p>
                  <a
                    href="https://simkl.com/settings/developer/"
                    target="_blank"
                    rel="noreferrer"
                  >
                    SIMKL developer settings
                  </a>
                </>
              )}
              <h3>Recommendations</h3>
              <div className="settingList">
                <button
                  className="aiLink"
                  disabled={busy}
                  onClick={() => show("AI model")}
                >
                  <span>AI model</span>
                  <span>{data.modelSettings.model ?? "Local ranking"}</span>
                  <ChevronRight />
                </button>
                <label className="switch">
                  <span>Show anime</span>
                  <input
                    type="checkbox"
                    checked={data.anime}
                    disabled={busy}
                    onChange={() => save("anime", undefined, !data.anime)}
                  />
                </label>
                {data.liked.length > 0 && (
                  <button
                    className="aiLink"
                    disabled={busy}
                    onClick={() => {
                      setListFilter("");
                      show("Liked titles");
                    }}
                  >
                    <span>Liked titles</span>
                    <span>{data.liked.length}</span>
                    <ChevronRight />
                  </button>
                )}
                {data.hidden.length > 0 && (
                  <button
                    className="aiLink"
                    disabled={busy}
                    onClick={() => {
                      setListFilter("");
                      show("Hidden titles");
                    }}
                  >
                    <span>Hidden titles</span>
                    <span>{data.hidden.length}</span>
                    <ChevronRight />
                  </button>
                )}
              </div>
              {data.connected && data.modelSettings.model && (
                <button
                  className="glass fullBtn"
                  disabled={busy}
                  onClick={() => save("rerank")}
                >
                  <Sparkles />
                  {busy ? "Regenerating…" : "Regenerate AI picks"}
                </button>
              )}
              {notice?.area === "ai" && (
                <p className="settingsNotice" role="status">
                  <Check />
                  {notice.text}
                </p>
              )}
              {data.ai !== (data.modelSettings.model ?? "Local ranking") && (
                <p className="metaNote">Last ranking · {data.ai}</p>
              )}
            </>
          ) : (
            <>
              <p>
                {data.sample
                  ? "This link serves sample picks. Connect SIMKL before installing your personal rows."
                  : "Paste this private manifest link into your player’s add-on settings."}
              </p>
              {data.manifest.startsWith("http:") && (
                <p>
                  Local preview only. Other devices need a hosted HTTPS address.
                </p>
              )}
              <input
                className="manifestInput"
                aria-label="Manifest URL"
                readOnly
                value={data.manifest}
                onFocus={(e) => e.target.select()}
              />
              <div className="modalActions">
                <button
                  className="primary"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(data.manifest);
                      copy(true);
                    } catch {
                      fail("Select the link and copy it manually.");
                    }
                  }}
                >
                  {copied ? <Check /> : <Copy />}
                  {copied ? "Copied" : "Copy link"}
                </button>
                <button
                  className="glass"
                  disabled={busy}
                  onClick={() => {
                    if (
                      confirm(
                        "Replace the link? Existing installs will stop working.",
                      )
                    )
                      save("rotate");
                  }}
                >
                  <RefreshCw />
                  Replace link
                </button>
              </div>
              <p className="finePrint">
                Anyone with this link can see these two rows. Keep it private.
              </p>
            </>
          )}
        </div>
      </dialog>
    </main>
  );
}
