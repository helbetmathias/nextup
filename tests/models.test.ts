import test from "node:test";
import assert from "node:assert/strict";
import { listModels, optionsFor, publicSettings, getKey } from "../lib/models";
import { empty, seal, open } from "../lib/store";
import { view } from "../lib/service";
const fast = {
  cost: { input: 0.3, output: 2.5 },
  structured_output: true,
  release_date: "2026-01-01",
};
const newID = "gemini-13-nova";
const key = "private-test-only";
test("new text models can win without a hardcoded model list", () => {
  const catalog = {
    [newID]: fast,
    "gemini-3-flash-preview": fast,
    "gemini-4-pro": { ...fast, cost: { input: 12, output: 50 } },
    "gemini-13-image": fast,
    "gemini-13-embed": fast,
    "gemini-13-small": { ...fast, structured_output: false },
  };
  const rows = [...Object.keys(catalog), "gemini-8-unknown"].map((id) => ({
    name: "models/" + id,
    supportedGenerationMethods: ["generateContent"],
  }));
  const result = optionsFor(
    "gemini",
    [
      ...rows,
      ...rows,
      {
        name: "models/gemini-8-other",
        supportedGenerationMethods: ["countTokens"],
      },
    ],
    catalog,
  );
  assert.equal(result[0].id, newID);
  assert.equal(result.length, 4);
  assert.equal(result.at(-1)?.rate, 0);
  assert.equal(result[0].rate, 2.5);
});
test("OpenAI API key stays at provider, model rows with no price cannot outrank priced options", async (t) => {
  const id = "gpt-13-mini";
  t.mock.method(
    globalThis,
    "fetch",
    async (url: string | URL, opts: RequestInit) => {
      if (String(url) === "https://models.dev/api.json") {
        assert.equal(JSON.stringify(opts).includes(key), false);
        return Response.json({ openai: { models: { [id]: fast } } });
      }
      assert.equal(String(url), "https://api.openai.com/v1/models");
      assert.equal(
        new Headers(opts.headers).get("authorization"),
        "Bearer " + key,
      );
      return Response.json({
        data: [
          { id },
          { id: "gpt-11" },
          { id: "gpt-4o-audio-preview" },
          { id: "gpt-6-realtime" },
          { id: "text-embedding-3-small" },
        ],
      });
    },
  );
  const rows = await listModels("openai", key);
  assert.deepEqual(
    rows.map((o) => o.id),
    [id, "gpt-11"],
  );
  assert.equal(rows[1].rate, 0);
});
test("Gemini pagination and API errors do not echo keys", async (t) => {
  let pages = 0;
  t.mock.method(
    globalThis,
    "fetch",
    async (url: URL | string, opts: RequestInit) => {
      if (String(url) === "https://models.dev/api.json")
        return Response.json({ google: { models: { [newID]: fast } } });
      const page = new URL(url);
      assert.equal(page.hostname, "generativelanguage.googleapis.com");
      assert.equal(new Headers(opts.headers).get("x-goog-api-key"), key);
      assert.ok(!page.href.includes(key));
      pages++;
      if (pages > 2) return Response.json({ error: key }, { status: 403 });
      if (!page.searchParams.has("pageToken"))
        return Response.json({ models: [], nextPageToken: "two" });
      return Response.json({
        models: [
          {
            name: "models/" + newID,
            supportedGenerationMethods: ["generateContent"],
          },
        ],
      });
    },
  );
  assert.equal((await listModels("gemini", key))[0].id, newID);
  assert.equal(pages, 2);
  await assert.rejects(
    listModels("gemini", key),
    (e) =>
      e instanceof Error &&
      e.message.includes("permission") &&
      !e.message.includes(key),
  );
});
test("stored keys do not appear in client props and local mode overrides environment", () => {
  const s = empty();
  s.selection = {
    provider: "gemini",
    key,
    model: newID,
    rate: 2.5,
    pricedAt: Date.now(),
  };
  const secret = Buffer.alloc(32, 14);
  const stored = open(seal(s, secret), secret);
  assert.equal(getKey(stored, "gemini"), key);
  assert.notEqual(getKey(stored, "openai"), key);
  assert.ok(!JSON.stringify(view(stored)).includes(key));
  assert.equal(publicSettings(stored).model, newID);
  s.selection = null;
  assert.equal(publicSettings(s).provider, null);
});
