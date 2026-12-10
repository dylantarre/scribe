import assert from "node:assert/strict";
import test from "node:test";

import { quoteEscapedTrackTitle } from "../src/transcript_track_titles.ts";

test("renders the period and comma inside new track-title quotes", () => {
  const html = quoteEscapedTrackTitle("The lead single Rock Music. I like ROCK MUSIC, too.", "Rock Music");
  assert.equal(html, 'The lead single "Rock Music." I like "ROCK MUSIC," too.');
  assert.equal(quoteEscapedTrackTitle(html, "Rock Music"), html);
});

test("retains authored quotes and avoids a second pair around punctuation", () => {
  for (const html of [
    "&quot;Camera,&quot; then &quot;Camera&quot;.",
    '“Camera.” Then “Camera”.',
    'Play "Camera," then "Camera".',
    "<strong>Camera</strong>, <em>Camera</em>.",
  ]) {
    assert.equal(quoteEscapedTrackTitle(html, "Camera"), html);
  }
});

test("preserves ellipses, decimals, technical tokens and other trailing marks", () => {
  const html = "Go... Go… Go? Go! Go: Go; (Go.) Go.2 Go,000. Going.";
  assert.equal(quoteEscapedTrackTitle(html, "Go"), '"Go"... "Go"… "Go"? "Go"! "Go": "Go"; ("Go.") "Go".2 "Go",000. Going.');
});

test("keeps markup entities, apostrophes and punctuation in official titles", () => {
  const text = "I like Love &amp; War, then What&#39;s Next?.";
  const rendered = quoteEscapedTrackTitle(quoteEscapedTrackTitle(text, "Love &amp; War"), "What&#39;s Next?");
  assert.equal(rendered, 'I like "Love &amp; War," then "What&#39;s Next?".');
});
