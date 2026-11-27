import test from "node:test";
import assert from "node:assert/strict";
import { applyReleaseMentions } from "../src/transcript_release_mentions.ts";
import type { MusicReference } from "../src/transcript_music_catalog.ts";
const ref = (
  name: string,
  artist = "An Artist",
  origin: MusicReference["origin"] = "earlier_video_review",
): MusicReference => ({ name, kind: "release", artist, origin });
test("a known older album can confirm a repeated multiword ASR rendering", () => {
  const s = "I reviewed their album Floor to Water Blues. We liked Floor to Water Blues, too.";
  const r = applyReleaseMentions(s, [ref("Florida Water Blues")]);
  assert.equal(r.applied.length, 2);
  assert.equal(r.text, s.replaceAll("Floor to Water Blues", "Florida Water Blues"));
  assert.equal(
    applyReleaseMentions("I liked Floor to Water Blues.", [ref("Florida Water Blues")]).applied.length,
    0,
  );
});
test("cued short titles keep ordinary words, other artist credits and abbreviated titles intact", () => {
  const r = ref("Perfecth", "Example Band", "video_review");
  const s = "That's a perfect guitar. Their new Example Band album, Perfect. A perfect ending.";
  assert.equal(
    applyReleaseMentions(s, [r]).text,
    "That's a perfect guitar. Their new Example Band album, Perfecth. A perfect ending.",
  );
  assert.equal(applyReleaseMentions("The album Perfect by Another Band.", [r]).applied.length, 0);
  const q = "This album from Queens of the Stone Age. The Queens of the Stone Age record.";
  assert.equal(applyReleaseMentions(q, [ref("Queens of the Stone Age", "Queens of the Stone Age")]).text, q);
  assert.equal(
    applyReleaseMentions("Their album Floor to Water.", [ref("Florida Water Blues")]).applied.length,
    0,
  );
});
test("a verified title can include a spoken symbol or roman numeral", () => {
  const r = applyReleaseMentions(
    "I reviewed the Standing on the Corner album, Standing on the Corner 2. The Four Degrees in Winter EP.",
    [
      ref('Standing on the Corner "II"', "Standing on the Corner", "video_album_list"),
      ref("Four° in Winter"),
    ],
  );
  assert.equal(
    r.text,
    'I reviewed the Standing on the Corner album, Standing on the Corner "II". The Four° in Winter EP.',
  );
});
