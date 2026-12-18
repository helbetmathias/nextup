import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { store } from "../lib/store";
import { applySelection, refresh, rows } from "../lib/service";
import { rerank } from "../lib/ai";

test("SIMKL to catalogs, daily AI, shared cooldown, stale metadata fallback", async (t) => {
  const cwd = process.cwd();
  const dir = await mkdtemp(path.join(os.tmpdir(), "nextup-test-"));
  process.chdir(dir);
  t.after(async () => {
    process.chdir(cwd);
    await rm(dir, { recursive: true, force: true });
  });
  delete process.env.VERCEL;
  delete process.env.DATABASE_URL;
  delete process.env.STATE_KEY;
  Object.assign(process.env, {
    APP_URL: "http://127.0.0.1:3180",
    TMDB_TOKEN: "fake",
    SIMKL_CLIENT_ID: "test",
    AI_PROVIDER: "openai",
    OPENAI_API_KEY: "fake",
    AI_MODEL: "test",
    AI_MAX_USD_PER_MILLION: "1",
  });
  let activity = 1,
    aiCalls = 0,
    checks = 0,
    offline = false,
    badMetadata = false;
  t.mock.method(
    globalThis,
    "fetch",
    async (input: URL | string, init: RequestInit) => {
      const { hostname, pathname } = new URL(input);
      if (hostname === "api.simkl.com") {
        if (offline) return new Response(null, { status: 503 });
        if (pathname === "/sync/activities") {
          checks++;
          return Response.json({ activity });
        }
        assert.equal(pathname, "/sync/all-items/");
        const shows = Array.from({ length: activity }, (_, i) => ({
          status: "completed",
          show: {
            ids: { tmdb: 10 + i, imdb: "tt10000" + (10 + i) },
            title: "Show " + i,
          },
        }));
        return Response.json({ shows, movies: [], anime: [] });
      }
      if (hostname === "api.themoviedb.org") {
        if (badMetadata) return new Response(null, { status: 503 });
        const movie = pathname.includes("movie");
        const offset = movie ? 100 : 10;
        if (pathname.includes("discover"))
          return Response.json({
            results: [1, 2, 3, 4].map((n) => ({ id: n + offset })),
          });
        const id = Number(pathname.split("/").at(-1));
        return Response.json({
          name: "Title " + id,
          genres: [{ name: "Crime", id: 80 }],
          recommendations: { results: [] },
          external_ids: { imdb_id: "tt" + (1000000 + id) },
          first_air_date: "2010-01-01",
          poster_path: "/example.jpg",
        });
      }
      if (hostname === "v3-cinemeta.strem.io") {
        return Response.json({ meta: { imdbRating: "8.1" } });
      }
      aiCalls++;
      assert.ok(!String(init.body).includes("secret-access"));
      if (hostname === "generativelanguage.googleapis.com")
        return Response.json({
          candidates: [
            { content: { parts: [{ text: '{"ids":["tt1000013"]}' }] } },
          ],
        });
      assert.equal(hostname, "api.openai.com");
      return Response.json({
        choices: [{ message: { content: '{"ids":["tt1000011"]}' } }],
      });
    },
  );
  await store((s) => {
    s.grant = {
      access: "secret-access",
      refresh: "secret-refresh",
      expires: Date.now() + 3600000,
    };
  });
  let state = await refresh("initial");
  assert.ok(!state.error, state.error);
  assert.equal(rows(state).series[0].id, "tt1000011");
  assert.equal(rows(state).movie.length, 4);
  assert.equal(aiCalls, 1);
  await refresh("daily");
  assert.equal(aiCalls, 1);
  activity = 2;
  await store((s) => {
    s.checked = 0;
  });
  await Promise.all([refresh("check"), refresh("check")]);
  state = await store();
  assert.equal(checks, 3);
  assert.equal(rows(state).series.length, 3);
  assert.equal(aiCalls, 1);
  offline = true;
  state = await refresh("manual");
  assert.match(state.error!, /SIMKL 503/);
  assert.equal(rows(state).series.length, 3);
  offline = false;
  badMetadata = true;
  activity = 3;
  state = await refresh("manual");
  assert.match(state.error!, /TMDB 503/);
  assert.equal(rows(state).series.length, 2);
  process.env.AI_PROVIDER = "gemini";
  process.env.GEMINI_API_KEY = "fake";
  state = await store((s) => {
    s.job = { id: "mock", until: Date.now() + 10000 };
  });
  assert.equal((await rerank(state, "mock")).boosts.tt1000013, 7);
  assert.equal(aiCalls, 2);
  await assert.rejects(applySelection(null), /Sync in progress/);
  await store((s) => {
    s.job = undefined;
  });
  const picked = await applySelection({
    provider: "gemini",
    model: "gemini-test",
    key: "test-key-123",
    rate: 1.5,
    pricedAt: Date.now(),
  });
  assert.equal(picked.aiStatus, "gemini-test");
  assert.equal(picked.boosts.tt1000013, 7);
  assert.equal(aiCalls, 3);
  const local = await applySelection(null);
  assert.deepEqual(local.boosts, {});
  assert.equal(local.selection, null);
  assert.equal(aiCalls, 3);
});
