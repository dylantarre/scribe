import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import test, { type TestContext } from "node:test";
import { browseArtistReleaseGroups, musicBrainzGet } from "../src/musicbrainz_client.ts";

function fixture(t: TestContext) {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(readFileSync(new URL("../migrations/0017_musicbrainz_rate_limit.sql", import.meta.url), "utf8"));
  t.after(() => sqlite.close());
  const db = { prepare(query: string) {
    const statement = sqlite.prepare(query);
    return {
      first: async () => statement.get() ?? null,
      bind: (...values: (string | number)[]) => ({
        first: async () => statement.get(...values) ?? null,
        run: async () => statement.run(...values),
      }),
    };
  } };
  const items = new Map<string, Response>();
  const previous = Object.getOwnPropertyDescriptor(globalThis, "caches");
  Object.defineProperty(globalThis, "caches", { configurable: true, value: { default: {
    match: async (key: Request) => items.get(key.url)?.clone(),
    put: async (key: Request, response: Response) => { items.set(key.url, response.clone()); },
  } } });
  t.after(() => previous ? Object.defineProperty(globalThis, "caches", previous) : Reflect.deleteProperty(globalThis, "caches"));
  return { env: { DB: db as unknown as D1Database }, items, sqlite };
}

const artist = "c42e60f4-4520-4954-b6e4-82bbdf532c11";
const group = "35c0bf93-887d-4d79-8f2a-5466370e8b29";

test("artist browse caches only the single bounded, credit-matched album/EP page", async (t) => {
  const { env, items } = fixture(t);
  const hit = { id: group, title: "LP!", "primary-type": "Album", "artist-credit": [{ artist: { id: artist } }] };
  const upstream = t.mock.method(globalThis, "fetch", async (url: URL, options: RequestInit) => {
    assert.equal(url.origin + url.pathname, "https://musicbrainz.org/ws/2/release-group");
    assert.equal(url.searchParams.get("artist"), artist);
    assert.equal(url.searchParams.get("limit"), "100");
    assert.equal(url.searchParams.get("inc"), "artist-credits");
    assert.match(new Headers(options.headers).get("User-Agent")!, /https:\/\//);
    assert.ok(options.signal);
    assert.equal(options.redirect, "manual");
    return Response.json({ "release-groups": [hit, hit, { ...hit, id: artist, "primary-type": "Single" },
      { ...hit, id: artist, "artist-credit": [{ artist: { id: group } }] }] });
  });
  assert.deepEqual(await browseArtistReleaseGroups("not-an-id", env), []);
  const expected = [{ id: group, title: "LP!", primaryType: "Album" }];
  assert.deepEqual(await browseArtistReleaseGroups(artist, env), expected);
  assert.deepEqual(await browseArtistReleaseGroups(artist, env), expected);
  assert.equal(upstream.mock.callCount(), 1);
  assert.equal(items.size, 1);
});

test("independent cache misses share a lease, then observe a full cooldown", async (t) => {
  const { env } = fixture(t);
  let release!: () => void;
  let started!: () => void;
  const open = new Promise<void>((resolve) => { release = resolve; });
  const start = new Promise<void>((resolve) => { started = resolve; });
  const times: number[] = [];
  t.mock.method(globalThis, "fetch", async () => {
    times.push(Date.now());
    if (times.length === 1) { started(); await open; }
    return Response.json({ releases: [] });
  });
  const first = musicBrainzGet("release", { query: "first" }, env);
  await start;
  await assert.rejects(musicBrainzGet("release", { query: "other" }, env), { code: "busy" });
  release();
  await first;
  await musicBrainzGet("release", { query: "next" }, env);
  assert.equal(times.length, 2);
  assert.ok(times[1] - times[0] >= 1000);
});

test("provider backoff skips network requests across workflows, and errors stay out of cache", async (t) => {
  const { env, items } = fixture(t);
  const upstream = t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 503, headers: { "Retry-After": "3" } }));
  await assert.rejects(musicBrainzGet("release", { query: "artist" }, env), { code: "http_503" });
  await assert.rejects(musicBrainzGet("release", { query: "other" }, env), { code: "busy" });
  assert.equal(upstream.mock.callCount(), 1);
  assert.equal(items.size, 0);
});

test("MusicBrainz redirects are rejected and never cached", async (t) => {
  const { env, items } = fixture(t);
  t.mock.method(globalThis, "fetch", async (_url: URL, options: RequestInit) => {
    assert.equal(options.redirect, "manual");
    return new Response(null, {status:302, headers:{Location:"https://example.org/"}});
  });
  await assert.rejects(musicBrainzGet("release", {query:"artist"}, env), {code:"http_302"});
  assert.equal(items.size, 0);
});
