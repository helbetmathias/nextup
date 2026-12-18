import test from "node:test";
import assert from "node:assert/strict";
import {
  rank,
  endingPenalty,
  meta,
  type Title,
  type Watched,
} from "../lib/rank";
import { normalize, library, authorize } from "../lib/simkl";
import { example } from "../lib/sample";
import { empty, seal, open } from "../lib/store";
import { validateOrder } from "../lib/ai";
import { ratingFor } from "../lib/presentation";
const { pool, history } = example(),
  prefs = { anime: true, feedback: {} };
const series = pool.find((x) => x.kind === "series")!;
const twin = { ...series, id: "tt1111111", genres: ["Crime"], rating: 8 };
const unfinished = { ...twin, id: "tt9319668" };
const signal: Watched = {
  ...history[0],
  id: "tt2222222",
  genres: ["Crime"],
  rating: 0,
};
test("catalog descriptions preserve the source of each rating", () => {
  const live = { ...twin, rating: 0, quality: 7.835, overview: "A mystery." };
  assert.deepEqual(ratingFor(live), { source: "TMDB", value: "7.8" });
  assert.equal(meta(live).description, "TMDB 7.8/10 · A mystery.");
  assert.equal(meta(live).imdbRating, undefined);
  const imdb = { ...live, rating: 8.3 };
  assert.equal(ratingFor(imdb)?.source, "IMDb");
  assert.equal(meta(imdb).description, "A mystery.");
  assert.equal(meta(imdb).imdbRating, "8.3");
  assert.equal(ratingFor({ ...live, quality: 0 }), null);
});
test("a documented cliffhanger costs only two points and remains eligible", () => {
  const list = rank([unfinished, twin], [signal], prefs).series;
  assert.equal(list.length, 2);
  assert.equal(list[0].id, twin.id);
  assert.equal(list[0].score - list[1].score, 2);
  assert.equal(endingPenalty({ ...unfinished, kind: "movie" }), 0);
  assert.equal(endingPenalty({ ...twin, ...{ status: "Canceled" } }), 0);
  assert.equal(endingPenalty({ ...unfinished, id: "tt4635282" }), 2);
  assert.equal(
    rank([unfinished, { ...twin, genres: ["Comedy"] }], [signal], prefs)
      .series[0].id,
    unfinished.id,
  );
});
test("real title previews, four discovery positions, no repeated or watched IDs", () => {
  const rows = rank([...pool, ...pool], history, prefs);
  for (const row of [rows.series, rows.movie]) {
    assert.equal(row.length, 20);
    assert.equal(row.filter((t) => t.discovery).length, 4);
    assert.equal(new Set(row.map((t) => t.id)).size, 20);
    assert.ok(row.every((t) => !history.some((h) => t.id === h.id)));
    assert.match(meta(row[0]).id, /^tt/);
  }
});
test("exclude all SIMKL lists and TMDB-only matches", () => {
  for (const status of [
    "hold",
    "plantowatch",
    "watching",
    "dropped",
    "completed",
  ]) {
    assert.equal(
      rank(
        [{ ...twin, tmdb: 8 }],
        [{ ...signal, status, tmdb: 8, id: undefined }],
        prefs,
      ).series.length,
      0,
    );
  }
});
test("anime control works across movies and shows, including reserves", () => {
  const animation = pool.filter((x) => x.genres.includes("Animation"));
  const lists = rank(animation, [], { ...prefs, anime: false });
  const titles = [...lists.movie, ...lists.series];
  assert.ok(titles.length);
  assert.ok(titles.every((t) => !t.anime));
  assert.ok(rank(animation, [], prefs).series.some((t) => t.anime));
});
test("feedback changes order and hidden titles are replaced", () => {
  const first = rank(pool, history, prefs).series[0];
  const rows = rank(pool, history, {
    anime: true,
    feedback: { [first.id]: "hide" },
  });
  assert.equal(rows.series.length, 20);
  assert.ok(rows.series.every((t) => t.id !== first.id));
  assert.ok(
    rank([twin], [], { anime: true, feedback: { [twin.id]: "like" } }).series[0]
      .score > rank([twin], [], prefs).series[0].score,
  );
});
test("new viewing fades, older films and series still compete", () => {
  const other = {
    ...signal,
    id: "tt3333333",
    genres: ["Comedy"],
    date: Date.now(),
  };
  const rows = rank(
    [twin, { ...twin, id: "tt4444444", genres: ["Comedy"], year: 1960 }],
    [signal, other],
    prefs,
  );
  assert.equal(rows.series[0].year, 1960);
});
test("SIMKL normalization handles anime, deduplication, ratings and missing IDs", () => {
  const show = {
    status: "watching",
    show: { title: "X", ids: { imdb: "tt1122334", tmdb: "12" } },
    user_rating: 8,
    watched_episodes_count: 6,
  };
  const h = normalize({
    shows: [show, show],
    anime: [
      {
        status: "completed",
        show: { title: "Y", anime_type: "movie", ids: { simkl: 5 } },
      },
    ],
  });
  assert.equal(h.length, 2);
  assert.equal(h[0].rating, 8);
  assert.equal(h[0].episodes, 6);
  assert.equal(h[1].kind, "movie");
  assert.ok(h[1].anime);
  assert.throws(() => normalize({ error: "invalid" }));
});
test("activity check skips identical library and reconciles removal", async (t) => {
  let revision = 1;
  const requests: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: URL, init: RequestInit) => {
    assert.equal(
      init.method,
      "GET",
      "SIMKL media:read only permits GET for sync",
    );
    requests.push(url.pathname);
    return Response.json(
      url.pathname.endsWith("activities")
        ? { revision }
        : { shows: [], movies: [], anime: [] },
    );
  });
  const first = await library("fake");
  assert.ok(first);
  assert.equal(await library("fake", first.stamp), null);
  revision++;
  assert.ok(await library("fake", first.stamp));
  assert.equal(requests.length, 5);
  const auth = new URL(authorize("state", "verifier"));
  assert.equal(auth.searchParams.get("scope"), "media:read");
  assert.equal(auth.searchParams.get("code_challenge_method"), "S256");
});
test("AI order validation rejects unknown or duplicate IDs", () => {
  assert.throws(() => validateOrder(["bad"], ["ok"]));
  assert.throws(() => validateOrder(["ok", "ok"], ["ok"]));
  assert.equal(validateOrder(["ok"], ["ok"]).ok, 7);
});
test("stored state is authenticated and encrypted", () => {
  const s = empty(),
    key = Buffer.alloc(32, 3);
  const sealed = seal(s, key);
  assert.ok(!sealed.includes(s.install));
  assert.equal(open(sealed, key).install, s.install);
  assert.throws(() => open(sealed, Buffer.alloc(32)));
});
test("hybrid AI curates series and movies separately, excludes Plan to Watch from prompt, and blocks unstarted sequels", async (t) => {
  const { rerank } = await import("../lib/ai");
  const s = empty();
  s.selection = {
    provider: "openai",
    model: "gpt-test",
    key: "test-key-123",
    rate: 1,
    pricedAt: Date.now(),
  };
  s.history = [
    {
      id: "tt0903747",
      tmdb: 1396,
      kind: "series",
      name: "Breaking Bad",
      genres: ["Crime", "Drama"],
      status: "completed",
      episodes: 62,
      date: Date.now(),
      rating: 9,
      anime: false,
    },
    {
      id: "tt7777777",
      tmdb: 777,
      kind: "movie",
      name: "Secret Plan To Watch Film",
      genres: ["Horror"],
      status: "plantowatch",
      episodes: 0,
      date: Date.now(),
      rating: 0,
      anime: false,
    },
  ];
  process.env.TMDB_TOKEN = "fake";
  let sentBody = "";
  t.mock.method(
    globalThis,
    "fetch",
    async (input: URL | string, init: RequestInit) => {
      const url = new URL(input);
      if (url.hostname === "api.openai.com") {
        sentBody = String(init.body);
        return Response.json({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  series: [
                    {
                      title: "Mindhunter",
                      year: 2017,
                      reason: "Methodical crime psychology matching Breaking Bad",
                      discovery: false,
                    },
                  ],
                  movies: [
                    {
                      title: "Unstarted Sequel 3",
                      year: 2020,
                      reason: "Should be blocked because part 1 is unwatched",
                      discovery: false,
                    },
                    {
                      title: "Secret Plan To Watch Film",
                      year: 2021,
                      reason: "Should be filtered out because it is in Plan to Watch",
                      discovery: false,
                    },
                    {
                      title: "Prisoners",
                      year: 2013,
                      reason: "Tense atmospheric thriller with moral depth",
                      discovery: true,
                    },
                  ],
                }),
              },
            },
          ],
        });
      }
      if (url.pathname.includes("/search/tv"))
        return Response.json({
          results: [
            {
              id: 5001,
              name: "Mindhunter",
              first_air_date: "2017-10-13",
              poster_path: "/m.jpg",
              vote_count: 5000,
            },
          ],
        });
      if (url.pathname.includes("/search/movie")) {
        const q = url.searchParams.get("query") || "";
        if (q.includes("Sequel"))
          return Response.json({
            results: [
              {
                id: 6003,
                title: "Unstarted Sequel 3",
                release_date: "2020-05-01",
                poster_path: "/s3.jpg",
                vote_count: 1000,
              },
            ],
          });
        if (q.includes("Plan To Watch"))
          return Response.json({
            results: [
              {
                id: 777,
                title: "Secret Plan To Watch Film",
                release_date: "2021-01-01",
                poster_path: "/p.jpg",
                vote_count: 1000,
              },
            ],
          });
        return Response.json({
          results: [
            {
              id: 6010,
              title: "Prisoners",
              release_date: "2013-09-20",
              poster_path: "/pr.jpg",
              vote_count: 9000,
            },
          ],
        });
      }
      if (url.pathname.includes("/tv/5001"))
        return Response.json({
          id: 5001,
          name: "Mindhunter",
          first_air_date: "2017-10-13",
          poster_path: "/m.jpg",
          backdrop_path: "/mb.jpg",
          genres: [{ name: "Crime" }, { name: "Drama" }],
          external_ids: { imdb_id: "tt5290382" },
          keywords: { results: [] },
          vote_average: 8.6,
          overview: "FBI behavioral unit.",
        });
      if (url.pathname.includes("/movie/6003"))
        return Response.json({
          id: 6003,
          title: "Unstarted Sequel 3",
          release_date: "2020-05-01",
          poster_path: "/s3.jpg",
          genres: [{ name: "Action" }],
          belongs_to_collection: { id: 99, name: "Sequel Trilogy" },
          external_ids: { imdb_id: "tt6000003" },
          keywords: { keywords: [] },
          vote_average: 8.0,
        });
      if (url.pathname.includes("/collection/99"))
        return Response.json({
          parts: [
            { id: 6001, release_date: "2015-05-01" },
            { id: 6002, release_date: "2018-05-01" },
            { id: 6003, release_date: "2020-05-01" },
          ],
        });
      if (url.pathname.includes("/movie/6010"))
        return Response.json({
          id: 6010,
          title: "Prisoners",
          release_date: "2013-09-20",
          poster_path: "/pr.jpg",
          backdrop_path: "/prb.jpg",
          genres: [{ name: "Thriller" }, { name: "Drama" }],
          external_ids: { imdb_id: "tt1392214" },
          keywords: { keywords: [] },
          vote_average: 8.1,
          overview: "Missing girls mystery.",
        });
      throw Error("Unexpected URL " + url.href);
    },
  );
  const res = await rerank(s, "job1");
  assert.equal(sentBody.includes("Secret Plan To Watch Film"), false);
  assert.equal(res.status, "gpt-test");
  assert.ok(res.boosts.tt5290382 > 30);
  assert.ok(res.boosts.tt1392214 > 30);
  assert.equal(res.boosts.tt6000003, undefined);
  assert.equal(res.boosts.tt7777777, undefined);
  assert.equal(
    res.reasons.tt1392214,
    "Tense atmospheric thriller with moral depth",
  );
  assert.equal(res.discoveries.tt1392214, true);
  const ranked = rank(
    [...s.pool, ...res.added],
    s.history,
    { anime: true, feedback: {} },
    Date.now(),
    res.boosts,
    [],
    res.reasons,
    res.discoveries,
  );
  assert.equal(ranked.series[0].id, "tt5290382");
  assert.equal(
    ranked.series[0].reason,
    "Methodical crime psychology matching Breaking Bad",
  );
  assert.ok(ranked.movie.some((m) => m.id === "tt1392214"));
});
test("IMDb rating enrichment uses MDBList when configured and falls back to free Cinemeta", async (t) => {
  const { enrichRatings } = await import("../lib/ratings");
  const prevKey = process.env.MDBLIST_API_KEY;
  t.after(() => {
    if (prevKey === undefined) delete process.env.MDBLIST_API_KEY;
    else process.env.MDBLIST_API_KEY = prevKey;
  });
  process.env.MDBLIST_API_KEY = "test-mdb";
  const mdbTitle = { ...twin, id: "tt1392214", kind: "movie" as const, rating: 0 };
  const fallbackTitle = { ...twin, id: "tt5875444", kind: "series" as const, rating: 0 };
  t.mock.method(globalThis, "fetch", async (input: URL | string) => {
    const url = new URL(input);
    if (url.hostname === "api.mdblist.com") {
      if (url.pathname.endsWith("/movie"))
        return Response.json([
          { ids: { imdb: "tt1392214" }, ratings: [{ source: "imdb", value: 8.2 }] },
        ]);
      return Response.json([]);
    }
    if (url.hostname === "v3-cinemeta.strem.io") {
      assert.equal(url.pathname, "/meta/series/tt5875444.json");
      return Response.json({ meta: { imdbRating: "8.4" } });
    }
    throw Error("Unexpected URL " + url.href);
  });
  await enrichRatings([mdbTitle, fallbackTitle]);
  assert.equal(mdbTitle.rating, 8.2);
  assert.equal(fallbackTitle.rating, 8.4);
});
