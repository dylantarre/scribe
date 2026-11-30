import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { catalogPairQueryBudget, verifyTranscriptCatalogPairs } from "../src/transcript_catalog_pairs.ts";

const groupId = "c41347b7-c93c-42d8-825b-529c7de0bed2";
const artistId = "3cdb40fe-a63e-4bb9-b40d-17cda5f50979";
const source = "Gray Area album from Little Sims";
const proposal = { kind: "release", title: "Grey Area", artist: "Little Simz", heardTitle: "Gray Area", heardArtist: "Little Sims" };
const credit = { artist: { id: artistId, name: "Little Simz" } };
const group = { id: groupId, title: "GREY Area", "primary-type": "Album", "artist-credit": [credit] };
const verified = { count: 1, "release-groups": [group] };
const env = { DB: { prepare() { return { bind: () => ({ first: async () => ({ id: 1 }), run: async () => undefined }) }; } } as unknown as D1Database };

function provider(t: TestContext, data: unknown) {
  return t.mock.method(globalThis, "fetch", async () => Response.json(data));
}

test("fixes the adjacent artist and release and leaves the same spelling elsewhere intact", async (t) => {
  const upstream = provider(t, verified);
  const text = `I called it a Gray Area. I heard this ${source}.`;
  const result = await verifyTranscriptCatalogPairs(text, [proposal, proposal], env);
  assert.equal(result.text, "I called it a Gray Area. I heard this GREY Area album from Little Simz.");
  assert.deepEqual(result.applied.map((e) => [e.kind, text.slice(e.offset, e.offset + e.find.length)]), [["release", "Gray Area"], ["artist", "Little Sims"]]);
  assert.ok(result.applied.every((e) => e.reason.includes(groupId) && e.reason.includes(artistId)));
  assert.equal(upstream.mock.callCount(), 1);
});

test("requires an explicit, unique, literal pairing and close proper-name spellings before lookup", async (t) => {
  const upstream = provider(t, verified);
  for (const [text, p] of [
    ["Gray Area. I think Little Sims is good.", proposal],
    [`${source}. And the ${source}.`, proposal],
    [source + "’s mother.", proposal],
    [source.replace("from", "\nfrom"), proposal],
    ["Little Sims’s album Gray Area", { ...proposal, artist: "Little Richard" }],
    ["album Turn by Calm", { kind: "track", artist: "Calm", title: "Turn", heardTitle: "Turn", heardArtist: "Palm" }],
    ["Turn by Palm", { kind: "track", artist: "Calm", title: "Turn", heardTitle: "Turn", heardArtist: "Palm" }],
  ] as const) {
    const result = await verifyTranscriptCatalogPairs(text, [p], env);
    assert.equal(result.text, text);
    assert.equal(result.applied.length, 0);
  }
  assert.equal(upstream.mock.callCount(), 0);
});

test("different IDs, wrong credit, unrelated release type and unexamined result pages abstain", async (t) => {
  for (const data of [
    { count: 2, "release-groups": [group, { ...group, id: artistId }] },
    { count: 1, "release-groups": [{ ...group, "artist-credit": [{ artist: { id: artistId, name: "A Different Artist" } }] }] },
    { count: 1, "release-groups": [{ ...group, "primary-type": "Single" }] },
    { count: 5, "release-groups": [group] },
  ]) {
    const upstream = provider(t, data);
    const res = await verifyTranscriptCatalogPairs(source, [proposal], env);
    assert.equal(res.text, source);
    assert.equal(res.unresolved[0].reason, "catalog_identity_unverified");
    upstream.mock.restore();
  }
});

test("track corrections use exact recording credits, preserved clauses and bounded queries", async (t) => {
  const p = { kind: "track", heardArtist: "Little Sims", artist: "Little Simz", heardTitle: "Sad Times", title: "Sad Times" };
  const query = provider(t, { count: 1, recordings: [{ id: groupId, title: "Sad Times", "artist-credit": [credit] }] });
  const text = 'I heard Little Sims’s song “Sad Times” yesterday, and I loved it.';
  const out = await verifyTranscriptCatalogPairs(text, [p], env);
  assert.equal(out.text, 'I heard Little Simz’s song “Sad Times” yesterday, and I loved it.');
  assert.equal(out.applied[0].kind, "artist");
  assert.equal(query.mock.callCount(), 1);
  query.mock.restore();
  const upstream = provider(t, { count: 0, "release-groups": [] });
  const candidates = ["A", "B", "C", "D"].map((x) => ({ ...proposal, title: `Grey Area ${x}`, heardTitle: `Gray Area ${x}` }));
  const four = candidates.map((c) => `${c.heardTitle} album from ${c.heardArtist}`).join(". ");
  const result = await verifyTranscriptCatalogPairs(four, candidates, env);
  assert.equal(upstream.mock.callCount(), 3);
  assert.equal(result.unresolved[3].reason, "query_budget");
});

test("discovers an explicit two-sided spoken pair without a model and verifies a unique close catalog identity", async (t) => {
  const data = { count: 1, "release-groups": [{ ...group, score: 100 }] };
  const upstream = t.mock.method(globalThis, "fetch", async (url: URL) => {
    assert.equal(url.searchParams.get("query"), "releasegroup:(Gray~1 AND Area~1) AND artist:(Little~1 AND Sims~1)");
    return Response.json(data);
  });
  const res = await verifyTranscriptCatalogPairs("I liked this " + source + " yesterday.", [], env);
  assert.equal(res.text, "I liked this GREY Area album from Little Simz yesterday.");
  assert.equal(res.applied.length, 2);
  assert.ok(res.applied.every((e) => e.reason.includes("Explicit spoken pair")));
  assert.equal(upstream.mock.callCount(), 1);
});

test("source-only discovery ignores ordinary phrases, quoted conversation and incomplete or ambiguous identities", async (t) => {
  const gate = provider(t, verified);
  for (const text of [
    "I'm in a gray area, whatever that means to Little Sims.",
    "A New Song from The Local Band.",
    "The Good Day album from The Nice Man.",
    "I heard Gray Area. Little Sims did the track.",
  ]) assert.equal((await verifyTranscriptCatalogPairs(text, [], env)).text, text);
  assert.equal(gate.mock.callCount(), 0);
  gate.mock.restore();
  for (const rows of [
    [{ ...group, score: 90 }],
    [{ ...group, score: 100 }, { ...group, id: artistId, score: 87 }],
    [{ ...group, title: "Unknown Area", score: 100 }],
  ]) {
    const api = provider(t, { count: rows.length, "release-groups": rows });
    const res = await verifyTranscriptCatalogPairs(source, undefined, env);
    assert.deepEqual(res.applied, []);
    assert.equal(res.unresolved[0].reason, "catalog_identity_unverified");
    assert.equal(res.unresolved[0].heardTitle, "Gray Area");
    api.mock.restore();
  }
});

test("separate transcript sections reuse catalog evidence without spending a second query or sharing a text offset", async (t) => {
  const fetcher = provider(t, verified);
  const shared = catalogPairQueryBudget();
  const first = await verifyTranscriptCatalogPairs(source, [proposal], env, shared);
  const secondText = "A longer introduction. " + source;
  const second = await verifyTranscriptCatalogPairs(secondText, [proposal], env, shared);
  assert.equal(fetcher.mock.callCount(), 1);
  assert.equal(first.applied.length, 2);
  assert.deepEqual(second.applied.map(e => e.offset), first.applied.map(e => e.offset + secondText.indexOf(source)));
  assert.ok(second.applied.every(e => secondText.slice(e.offset, e.offset + e.find.length) === e.find));
});
