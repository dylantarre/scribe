import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { verifyTranscriptArtistLookups as verify } from "../src/transcript_artist_lookup.ts";

const a = "b21824b1-5f87-40fc-9999-c7ed20d040ab",
  b = "748d177f-c68b-4599-be04-441d85e4fe80";
const env = {
  DB: {
    prepare() {
      return { bind: () => ({ first: async () => ({ id: 1 }), run: async () => undefined }) };
    },
  } as unknown as D1Database,
};
function catalog(t: TestContext, name: string, fields: Record<string, unknown> = {}, alternative = false) {
  return t.mock.method(globalThis, "fetch", async (url: URL) => {
    const match = { id: a, name, score: 100 };
    const artists = alternative ? [match, { ...match, id: b }] : [match];
    return Response.json(
      url.pathname.endsWith("/artist")
        ? { count: artists.length, artists }
        : { id: a, name, type: "Person", ...fields },
    );
  });
}

test("an independently credited work binds the correction only to the spoken performer mention", async (t) => {
  const fetcher = catalog(t, "bleood", { "release-groups": [{ id: b, title: "KILL YOUR IDOLS" }] });
  const text =
    "Blood on the album cover. Blood's Kill Your Idols and this song. Then there's blood over here with kill your idols.";
  const res = await verify(
    text,
    [
      { find: "Blood", replace: "bleood", reason: "artist name" },
      { heardArtist: "blood", artist: "bleood" },
    ],
    env,
  );
  assert.equal(
    res.text,
    "Blood on the album cover. bleood's Kill Your Idols and this song. Then there's bleood over here with kill your idols.",
  );
  assert.equal(res.applied.length, 2);
  assert.equal(fetcher.mock.callCount(), 2);
  assert.ok(
    res.applied.every((x) => text.slice(x.offset, x.offset + x.find.length) === x.find && x.artistId === a),
  );
});

test("verifies a band's actual member with an independently supplied subject before changing the surname", async (t) => {
  catalog(t, "Julian Casablancas", {
    relations: [{ type: "member of band", artist: { id: b, name: "The Strokes" } }],
  });
  const p = { heardArtist: "Julian Casablanca", artist: "Julian Casablancas" };
  const text = "Julian Casablanca is on the album.";
  assert.equal(
    (await verify(text, [p], env, { title: "My Response to The Strokes Music Video" })).text,
    "Julian Casablancas is on the album.",
  );
  assert.equal((await verify(text, [p], env, { title: "Any other discussion" })).text, text);
});

test("a distinctive registered alias requires an explicit performer cue", async (t) => {
  catalog(t, "A. G. Cook", { aliases: [{ name: "A.G. Cook" }] });
  const text = "A.G. Cook is mentioned. The producer A.G. Cook made this record.";
  assert.equal(
    (await verify(text, [{ heardArtist: "A.G. Cook", artist: "A. G. Cook" }], env)).text,
    "A.G. Cook is mentioned. The producer A. G. Cook made this record.",
  );
});

test("a sole canonical match, common alias, an unconnected work and a title asserting a hypothetical member all abstain", async (t) => {
  catalog(t, "bleood", {
    aliases: [{ name: "Blood" }],
    "release-groups": [{ id: b, title: "Kill Your Idols" }],
    relations: [{ type: "member of band", artist: { id: b, name: "Test Band" } }],
  });
  const text = "Blood on the wall. The next artist recorded the album Kill Your Idols. A singer named Blood.";
  const res = await verify(text, [{ find: "Blood", replace: "bleood", reason: "artist name" }], env, {
    title: "Test Band Album Review",
  });
  assert.equal(res.text, text);
  assert.equal(res.unresolved[0].reason, "artist_context_unverified");
});

test("enforces the request ceiling and refuses duplicate or unavailable identities", async (t) => {
  const fetcher = catalog(t, "bleood", {}, true);
  const p = { heardArtist: "Blood", artist: "bleood" };
  const text = "Blood's Kill Your Idols";
  assert.equal((await verify(text, [p], env, { maxRequests: 0 })).requests, 0);
  assert.equal((await verify(text, [p], env)).text, text);
  assert.equal(fetcher.mock.callCount(), 1);
});

test("checks each part of a verified full name at an explicit recording credit and musical cue", async (t) => {
  catalog(t, "Chappell Roan");
  const p = { heardArtist: "chapel Roan", artist: "Chappell Roan" };
  const text = "The remix with chapel Roan. It's a great song. I saw chapel Roan on a sign.";
  const result = await verify(text, [p], env);
  assert.equal(result.text, "The remix with Chappell Roan. It's a great song. I saw chapel Roan on a sign.");
  assert.equal(result.requests, 2);
  assert.equal((await verify("The remix with chapel Roan.", [p], env)).applied.length, 0);
  assert.equal(
    (await verify("A song was being discussed. Then chapel Roan appeared.", [p], env)).applied.length,
    0,
  );
});

test("verifies a named musician at a direct performer attribution and preserves a conflicting catalog identity", async (t) => {
  const spy = catalog(t, "Billy Corgan");
  const text = "We talked about Mr. Billy Corrigan, one of the most influential songwriters of the 1990s.";
  const p = { heardArtist: "Billy Corrigan", artist: "Billy Corgan" };
  assert.equal((await verify(text, [p], env)).text, text.replace("Corrigan", "Corgan"));
  spy.mock.mockImplementation(async (url: URL) =>
    Response.json(
      url.pathname.endsWith("/artist")
        ? {
            count: 2,
            artists: [
              { id: a, name: "Billy Corgan", score: 100 },
              { id: b, name: "Billy Corrigan", score: 83 },
            ],
          }
        : { id: a, name: "Billy Corgan", type: "Person" },
    ),
  );
  assert.equal((await verify(text, [p], env)).text, text);
});

test("ordinary phrases and unverified single names cannot use the two-part performer rule", async (t) => {
  catalog(t, "Blue Day");
  const text = "The song was a remix with Blue Days. That song was great.";
  assert.equal((await verify(text, [{ heardArtist: "Blue Days", artist: "Blue Day" }], env)).text, text);
});

test("a catalog display name preserves an explicitly proposed possessive and refuses deletion", async (t) => {
  catalog(t, "Julian Casablancas", {
    relations: [{ type: "member of band", artist: { id: b, name: "The Strokes" } }],
  });
  const text = "The Strokes singer Julian Casablanca’s dissing me on the album.";
  const p = { heardArtist: "Julian Casablanca’s", artist: "Julian Casablancas'" };
  assert.equal(
    (await verify(text, [p], env)).text,
    "The Strokes singer Julian Casablancas’ dissing me on the album.",
  );
  assert.equal((await verify(text, [{ ...p, artist: "Julian Casablancas" }], env)).text, text);
});

test("a verified personal credit can supply only a nearby heard first name in a performer role", async (t) => {
  const spy = catalog(t, "Brooke Vale");
  const p = { heardArtist: "brook Vale", artist: "Brooke Vale" };
  const source =
    "There’s a new remix with brook Vale. This song works. Brook coming in adds a new vocal dynamic. Brook changes the vibe of the song. The brook edition makes this song more fun. The old brook has a bridge. A music video at the brook looks nice.";
  const expected = source
    .replace("brook Vale", "Brooke Vale")
    .replace("Brook coming", "Brooke coming")
    .replace("Brook changes", "Brooke changes")
    .replace("The brook edition", "The Brooke edition");
  const r = await verify(source, [p], env);
  assert.equal(r.text, expected);
  assert.equal(spy.mock.callCount(), 2);
  assert.ok(
    r.applied.every((e) => e.artistId === a && source.slice(e.offset, e.offset + e.find.length) === e.find),
  );
});

test("new subjects, venues, lists and a different similarly named performer break first-name reuse", async (t) => {
  catalog(t, "Brooke Vale");
  const p = { heardArtist: "brook Vale", artist: "Brooke Vale" };
  const pre = "A new remix with brook Vale. I like this song. ";
  for (const passage of [
    "They filmed it at the brook. Brook changes the vibe of the song.",
    "Next artist: Brook changes the vibe of the song.",
    "The remix with Brook Moss was released. Brook changes the vibe of the song.",
    "The guest list includes artists such as Fern, Jules, and Brook singing on the song.",
    "Brook, Kate and Ian are on vocals.",
  ]) {
    const r = await verify(pre + passage, [p], env, { knownArtists: ["Brook Moss"] });
    assert.equal(r.text, pre.replace("brook Vale", "Brooke Vale") + passage);
  }
});

test("a named guest version ties a two-part mishearing to the same catalog work", async (t) => {
  catalog(t, "Chappell Roan", { "release-groups": [{ id: b, title: "expectations" }] });
  const p = { heardArtist: "chapel Rome", artist: "Chappell Roan" };
  const positive =
    "That would be the song Expectations from the new album. And this is the version with chapel Rome. Chapel's the venue name.";
  assert.equal((await verify(positive, [p], env)).text, positive.replace("chapel Rome", "Chappell Roan"));
  for (const text of [
    "These are our expectations. A new song has arrived. This is the version with chapel Rome.",
    "The song Expectations was decent. A different song is out. This is the version with chapel Rome.",
    "The song Something Else is out. This is the version with chapel Rome.",
  ])
    assert.equal((await verify(text, [p], env)).text, text);
});
