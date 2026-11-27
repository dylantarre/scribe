import test from "node:test";
import assert from "node:assert/strict";
import { applyCitedMentions } from "../src/transcript_cited_mentions.ts";
const references = [
  { kind: "artist" as const, name: "Yaeji", origin: "video_roundup" as const },
  { kind: "track" as const, name: "ddr", artist: "Yaeji", origin: "video_roundup" as const },
];
const check = (text: string, find: string, name: string, context: string, kind = "artist") =>
  applyCitedMentions(text, [{ kind, find, name, context }], references);
test("uses a unique literal source quotation and a typed independent name for a single occurrence", () => {
  const raw = "A record from Yeji is here. Someone else named Yeji wrote in.";
  assert.equal(
    check(raw, "Yeji", "Yaeji", "A record from Yeji is here.").text,
    "A record from Yaeji is here. Someone else named Yeji wrote in.",
  );
  assert.equal(check(raw, "Yeji", "Yaeji", "A record from Yeji is really good.").text, raw);
  assert.equal(check(raw, "Yeji", "Yezhi", "A record from Yeji is here.").text, raw);
  assert.equal(check(raw, "Yeji", "Yaeji", "Someone else named Yeji wrote in.").text, raw);
});
test("rejects role mismatches, narrator jokes, unrelated words and duplicate spans", () => {
  const raw = "A record from Yeji is here.";
  assert.equal(check(raw, "Yeji", "Yaeji", raw, "track").text, raw);
  assert.equal(check(raw + " " + raw, "Yeji", "Yaeji", raw).text, raw + " " + raw);
  assert.equal(
    check("A record from Tokyo is here.", "Tokyo", "Yaeji", "A record from Tokyo is here.").applied.length,
    0,
  );
  const r = "A record from Yeji, Tano here.";
  assert.equal(check(r, "Yeji", "Yaeji", r).text, r);
});

test("a verified cited passage preserves spoken function words and already-capitalized track names", () => {
  for (const [find, name] of [
    ["I'm a Star", "I’m a star"],
    ["I Don't Drink Whiskey Anymore", "I Don’t Drink The Whiskey Anymore"],
    ["Night Day", "Night and Day"],
  ]) {
    const text = "We listened to the new track " + find + " by Lena Marsh.";
    const ref = {
      kind: "track" as const,
      name,
      artist: "Lena Marsh",
      origin: "artist_release_page" as const,
    };
    const result = applyCitedMentions(text, [{ kind: "track", find, name, context: text }], [ref]);
    assert.equal(result.text, text);
  }
});
