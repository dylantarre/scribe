import assert from "node:assert/strict";
import test from "node:test";
import { applyRankedMentions } from "../src/transcript_ranked_mentions.ts";
import type { MusicReference } from "../src/transcript_music_catalog.ts";

const source = "https://example.org/songs";
const credit = (name: string, artist: string, rank?: number, sourceUrl = source): MusicReference => ({
  kind: "track",
  origin: "linked_ranked_list",
  name,
  artist,
  rank,
  sourceUrl,
});
const rankings = [
  credit("Chrome Country", "Oneohtrix Point Never", 35),
  credit("Thunder Road", "Bruce Springsteen", 34),
  credit("Dancing On My Own", "Robyn", 33),
  credit("Garden Party", "Sam Cooke", 32),
  credit("Mind Playing Tricks on Me", "Geto Boys", 31),
];

test("resolves independently paired artists and preserves possessives and original UTF-16 offsets", () => {
  const raw =
    "🎧 Chrome Country. One of tricks point. Never. Robin, dancing on my own. Ghetto Boys mind playing tricks on me. Better than Robin's dancing on my own?";
  const result = applyRankedMentions(raw, rankings, []);
  assert.equal(
    result.text,
    "🎧 Chrome Country. Oneohtrix Point Never. Robyn, dancing on my own. Geto Boys mind playing tricks on me. Better than Robyn's dancing on my own?",
  );
  assert.deepEqual(
    result.applied.map((e) => e.find),
    ["One of tricks point. Never", "Robin", "Ghetto Boys", "Robin"],
  );
  assert.ok(
    result.applied.every(
      (e) => raw.slice(e.offset, e.offset + e.find.length) === e.find && e.sourceUrl === source,
    ),
  );
  assert.deepEqual(
    result.applied.map((edit) => edit.rank),
    [35, 33, 31, 33],
  );
  assert.deepEqual(applyRankedMentions(result.text, rankings, []).applied, []);
});

test("brackets a misheard track with ranked neighbors and an explicitly credited first name, keeping the repetition and paragraph", () => {
  const s = "Chrome Country. Thunder. Thunder.\n\nOde. Okay. From Bruce. Robin, dancing on my own.";
  assert.equal(
    applyRankedMentions(s, rankings).text,
    "Chrome Country. Thunder. Thunder\n\nRoad. Okay. From Bruce. Robyn, dancing on my own.",
  );
  for (const text of [
    s.replace("From Bruce.", "From Bruce Hornsby."),
    s.replace("From Bruce.", "The weather looks fine."),
    s.replace("Chrome Country.", "First Day."),
  ])
    assert.doesNotMatch(applyRankedMentions(text, rankings).text, /Thunder\s+Road/);
});

test("a source-ranked proposed title still needs a local music cue, the ordered neighbors, and audible spelling", () => {
  const p = [{ find: "Thunder Ode", replace: "Thunder Road" }];
  const positive = "Chrome Country. Next up, Thunder Ode. Dancing on my own.";
  assert.match(applyRankedMentions(positive, rankings, p).text, /Next up, Thunder Road/);
  for (const s of [
    "Chrome Country. That poet used thunder ode in the verse. Dancing on my own.",
    "Chrome Country. Next up, Thunder Ode. Different song.",
    "Dancing on my own. Next up, Thunder Ode. Chrome Country.",
  ])
    assert.equal(applyRankedMentions(s, rankings, p).applied.length, 0);
  assert.equal(
    applyRankedMentions("Chrome Country. Next up, cloudy skies. Dancing on my own.", rankings, [
      { find: "cloudy skies", replace: "Thunder Road" },
    ]).applied.length,
    0,
  );
});

test("an introduction year can connect a song to a misspelled performer", () => {
  const s = "Stardust from 1927. Hoagie Carmichael.";
  assert.equal(
    applyRankedMentions(s, [credit("Stardust", "Hoagy Carmichael", 5)]).text,
    "Stardust from 1927. Hoagy Carmichael.",
  );
});

test("leaves prose, short names, omitted surnames, and unrelated artists alone", () => {
  for (const s of [
    "I met Robin dancing on my own.",
    "I found Robin's dancing on my own worksheet.",
    "Dancing on My Own. Roberta Flack.",
    "Chrome Country. One.",
    "Famous Vagrant. Bruce.",
    "When Robin met Sam Cooke, dancing on my own was the last thing I wanted.",
  ]) {
    assert.equal(
      applyRankedMentions(s, rankings, [
        { find: "Bruce", replace: "Bruce Springsteen" },
        { find: "Roberta Flack", replace: "Robyn" },
      ]).applied.length,
      0,
      s,
    );
  }
  assert.equal(applyRankedMentions("Robin. Home.", [credit("Home", "Robyn")]).applied.length, 0);
  assert.equal(
    applyRankedMentions("Remember April. Simon and Garfunkel.", [credit("Remember April", "Simon & Garfunkel")])
      .applied.length,
    0,
  );
});

test("exact already credited artists and ambiguous track credits take precedence", () => {
  const competing = [...rankings, credit("Dancing On My Own", "Robin", 6)];
  assert.equal(applyRankedMentions("Robin, Dancing on My Own.", competing).applied.length, 0);
  const validOther = [...rankings, credit("Garden Window", "Robin", 8, "https://example.net/list")];
  assert.equal(applyRankedMentions("Robin, Dancing on My Own.", validOther).applied.length, 0);
});

test("independently evaluates two full ranked pages, merges agreements, and rejects contradictory corrections", () => {
  const second = "https://example.net/list",
    a = Array.from({ length: 199 }, (_, i) => credit("First Volume " + i, "Artist A" + i, i + 2)),
    b = Array.from({ length: 199 }, (_, i) => credit("Second Volume " + i, "Artist B" + i, i + 2, second));
  const one = credit("Dancing on My Own", "Robyn", 1),
    two = credit("Clear Glass", "Jonas Reeve", 1, second);
  const r = applyRankedMentions("Robin, dancing on my own. Clear Glass. Jonas Reve.", [one, ...a, two, ...b]);
  assert.deepEqual(
    r.applied.map((x) => [x.replace, x.sourceUrl]),
    [
      ["Robyn", source],
      ["Jonas Reeve", second],
    ],
  );
  assert.equal(
    applyRankedMentions("Robin, Dancing On My Own.", [one, { ...one, sourceUrl: second }]).applied.length,
    1,
  );
  assert.equal(
    applyRankedMentions("Robin, Dancing On My Own.", [one, { ...one, artist: "Roben", sourceUrl: second }])
      .applied.length,
    0,
  );
});

test("list rank and source boundaries prevent entries from unrelated pages backing a title", () => {
  const s = "Chrome Country. Thunder. Thunder. Ode. Okay. From Bruce. Dancing on my own.";
  for (const refs of [
    [rankings[0], rankings[1], { ...rankings[2], sourceUrl: "https://example.net/list" }],
    [rankings[0], { ...rankings[1], rank: 22 }, rankings[2]],
    rankings.map((r) => ({ ...r, origin: "musicbrainz_release" as const })),
  ]) {
    assert.equal(applyRankedMentions(s, refs).applied.filter((x) => x.kind === "track").length, 0);
  }
});

test("repeats an already paired artist spelling locally at a music work, retaining the row provenance", () => {
  const refs = [credit("He Would Have Laughed", "Deerhunter", 63)];
  const s =
    "Deer hunter. He would have laughed best deer hunter record. In my opinion, if you're going to pick a deer hunter album, this works.";
  const r = applyRankedMentions(s, refs);
  assert.equal(
    r.text,
    "Deerhunter. He would have laughed best Deerhunter record. In my opinion, if you're going to pick a Deerhunter album, this works.",
  );
  assert.deepEqual(
    r.applied.map(({ kind, reason, rank, sourceUrl }) => [kind, reason, rank, sourceUrl]),
    [
      ["artist", "adjacent_ranked_artist_and_track", 63, source],
      ["artist", "nearby_repeated_ranked_artist_before_music_work", 63, source],
      ["artist", "nearby_repeated_ranked_artist_before_music_work", 63, source],
    ],
  );
  assert.deepEqual(applyRankedMentions(r.text, refs).applied, []);
});

test("an artist repeat needs the same heard spelling, a local initial credit and music usage", () => {
  const refs = [credit("Golden Shadows", "Moonpark", 8), credit("Blue Dreams", "Jonas Reeve", 7)];
  const start = "Moon park, Golden Shadows. ";
  for (const after of [
    "I walked through the moon park.",
    "The moon park record holder lives here.",
    "They filed a moon park record.",
    "I like the moon park photo album.",
    "I like the moon park album of family photographs.",
    "I saw the moon park track an animal.",
    "I watched the moon park single out a visitor.",
    "The Moon Parks album came out yesterday.",
    "I liked a moon-park album.",
    "\n\nMy favorite moon park record.",
    "\r\n \r\nI liked a moon park album.",
    "small talk ".repeat(24) + "My favorite moon park record.",
    "Blue Dreams. Jonas Reve. My favorite moon park record.",
  ]) {
    const r = applyRankedMentions(start + after, refs);
    assert.equal(
      r.applied.filter((x) => x.reason === "nearby_repeated_ranked_artist_before_music_work").length,
      0,
      after,
    );
  }
  const chained =
    start +
    "Some words. ".repeat(8) +
    "A moon park song. " +
    "Some words. ".repeat(8) +
    "Another moon park album.";
  assert.equal(
    applyRankedMentions(chained, refs).applied.filter(
      (e) => e.reason === "nearby_repeated_ranked_artist_before_music_work",
    ).length,
    1,
  );
  assert.equal(applyRankedMentions("My favorite moon park record.", refs).applied.length, 0);
  assert.equal(
    applyRankedMentions(start + "a moon park song.", refs).text,
    "Moonpark, Golden Shadows. a Moonpark song.",
  );
});
