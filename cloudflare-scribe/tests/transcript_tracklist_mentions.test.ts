import test from "node:test";
import assert from "node:assert/strict";
import { applyTracklistMentions } from "../src/transcript_tracklist_mentions.ts";
const list = [
  "Ahh World (I Won The Alpha Bet)",
  "Field Notes",
  "Jheri Curl Jump",
  "Show Me Missouri in Mink",
];
const one = { find: "A World, I Won the Alphabet", replace: list[0] };
const two = { find: "Jerry Curl Jump", replace: list[2] };
test("checks distinctive words, the track introduction and neighboring songs before restoring a spelling", () => {
  const body =
    "The record kicks off with A World, I Won the Alphabet. Then we get Field Notes. Jerry Curl Jump is next.";
  assert.equal(
    applyTracklistMentions(body, list, [one, two]).text,
    body.replace(one.find, one.replace).replace(two.find, two.replace),
  );
  const multi = { find: "Show Me Missouri and Mink", replace: list[3] };
  assert.equal(
    applyTracklistMentions("The song Show Me Missouri and Mink.", list, [multi]).text,
    "The song Show Me Missouri in Mink.",
  );
  assert.equal(
    applyTracklistMentions("We heard Show Me Missouri and Mink.", list, [multi]).applied.length,
    0,
  );
  assert.equal(
    applyTracklistMentions("The song Show Me Missouri and Mink by Some Other Band.", list, [multi]).applied
      .length,
    0,
  );
});
test("preserves partial spoken titles, token counts in numbered titles and ambiguous siblings", () => {
  assert.equal(
    applyTracklistMentions("The track Show Me Missouri.", list, [
      { find: "Show Me Missouri", replace: list[3] },
    ]).applied.length,
    0,
  );
  assert.equal(
    applyTracklistMentions("The track Jerry Curl Jump.", [...list, "Some Other Curl Jump"], [two]).applied
      .length,
    0,
  );
});

test("the review tracklist cannot add an unspoken article", () => {
  const heard = "I Don't Drink Whiskey Anymore";
  const title = "I Don’t Drink The Whiskey Anymore";
  const passage = "The song " + heard + " follows Standing Still.";
  assert.equal(
    applyTracklistMentions(passage, ["Standing Still", title], [{ find: heard, replace: title }]).text,
    passage,
  );
});

test("a ligature in a complete title can be verified by an explicitly adjacent song", () => {
  const heard = "Famous Vagrant",
    title = "Fæmous Vagrant",
    list = [title, "Plume"];
  const p = { find: heard, replace: title };
  assert.equal(
    applyTracklistMentions('Whether it’s Famous Vagrant or "Plume", I liked both.', list, [p]).text,
    'Whether it’s Fæmous Vagrant or "Plume", I liked both.',
  );
  assert.equal(applyTracklistMentions("A Famous Vagrant came into the room.", list, [p]).applied.length, 0);
  assert.equal(
    applyTracklistMentions("The song Famous Vagrant.", [...list, "Famous Vagrant"], [p]).applied.length,
    0,
  );
});
