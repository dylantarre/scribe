import assert from "node:assert/strict";
import test from "node:test";
import { applyContextualEntityCorrections, type TranscriptReferenceEntity } from "../src/transcript_entity_matcher.ts";

const refs: TranscriptReferenceEntity[] = [
  {kind: "artist", name: "Jeremiah Chiu"},
  {kind: "artist", name: "Quadeca"},
  {kind: "release", name: "Life 1", artist: "Quadeca"},
  {kind: "track", name: "Too Little, Too Late", artist: "Orville Peck"},
  {kind: "release", name: "Oh yeah?", artist: "Steve Lacy"},
];

test("applies complete credited names in their local artist, track and release contexts", () => {
  const before = "🔊 A new one from Jeremiah Chu. The Orville Peck song, Too Little Too Late. This new Steve Lacy album, Oh Yeah. It works.";
  const result = applyContextualEntityCorrections(before, refs);
  assert.equal(result.text, "🔊 A new one from Jeremiah Chiu. The Orville Peck song, Too Little, Too Late. This new Steve Lacy album, Oh yeah? It works.");
  assert.deepEqual(result.applied.map(item => item.kind), ["artist", "track", "release"]);
  for (const p of result.applied) assert.equal(before.slice(p.offset, p.offset + p.find.length), p.find);
  assert.deepEqual(applyContextualEntityCorrections(result.text, refs).applied, []);
});

test("requires independent repetition and a release credit for an isolated one-letter artist variant", () => {
  const note = "Quideca played the song. Anthony Fantano, Quideca, forever.";
  assert.equal(applyContextualEntityCorrections(note, refs).text, "Quideca played the song. Anthony Fantano, Quadeca, forever.");
  assert.equal(applyContextualEntityCorrections(note, refs.filter(e => e.kind === "artist")).text, note);
  assert.equal(applyContextualEntityCorrections("A track from Quideca.", refs).applied.length, 0);
});

test("preserves a different credited person, an intact longer name and conflicting credible matches", () => {
  const original = "One from Jeremiah Chu. One from Jeremiah Chu Band.";
  assert.equal(applyContextualEntityCorrections(original, [...refs, {kind:"artist", name:"Jeremiah Chu"}]).text, original);
  const longer = "A song from Jeremiah Chu Band.";
  assert.equal(applyContextualEntityCorrections(longer, [...refs, {kind:"artist", name:"Jeremiah Chu Band"}]).text, longer);
  assert.equal(applyContextualEntityCorrections(original, [...refs, {kind:"artist", name:"Jeremiah Chun"}]).text, original);
});

test("retains common phrases, unsupported source text and titles attributed to a different artist", () => {
  const note = 'Too little too late, he said. The song Too Little Too Late by Another Band. The new Other Singer album, Oh Yeah. Adele’s song “Too Little Too Late”.';
  assert.equal(applyContextualEntityCorrections(note, refs).text, note);
  const common = 'from future, a song called home, a record called life.';
  const commonRefs: TranscriptReferenceEntity[] = [
    {kind:"artist",name:"Future"}, {kind:"track",name:"Home"}, {kind:"release",name:"Life"},
  ];
  assert.equal(applyContextualEntityCorrections(common, commonRefs).text, common);
});

test("preserves quoted lyrics, substrings, line breaks and authored styling", () => {
  const original = 'He sang “a song Too Little Too Late about us”. A musician called Quadecations. A track called “Too Little Too Late Again”. A song Too Little\nToo Late. One from Other & Another.';
  assert.equal(applyContextualEntityCorrections(original, refs).text, original);
  const held = 'The song TOO LITTLE TOO LATE. I liked ON NOTHING.';
  assert.equal(applyContextualEntityCorrections(held, refs).text, held);
});

test("catalog title casing cannot lower a capitalized word or impose all caps", () => {
  const input = 'The track Further Shores. The single Dark Horizons. The EP Ordinary Days. The track ordinary days. The song I’ve Been Here.';
  const metadata: TranscriptReferenceEntity[] = [
    {kind:"track", name:"Further shores"}, {kind:"track", name:"DARK HORIZONS"},
    {kind:"release", name:"Ordinary days"}, {kind:"track", name:"Ordinary Days"}, {kind:"track", name:"I've been here"},
  ];
  assert.equal(applyContextualEntityCorrections(input, metadata).text, input.replace("track ordinary days", "track Ordinary Days"));
});
