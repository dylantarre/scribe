import assert from "node:assert/strict";
import test from "node:test";

import { detectRogueTranscriptCommaRules, repairRogueTranscriptCommas } from "../src/transcript_cleanup.ts";

test("repairs high-confidence comma errors from recent production transcripts", () => {
  const cases = new Map([
    ["Because, some of the best hardcore is religious in tone.", "Because some of the best hardcore is religious in tone."],
    ["The band kind of, updates the metalcore ethos.", "The band kind of updates the metalcore ethos."],
    ["The band is, just smashing a keg.", "The band is just smashing a keg."],
    ["It's hard to feel like, this album is anything other than boring.", "It's hard to feel like this album is anything other than boring."],
    ["I actually, enjoy this track quite a bit.", "I actually enjoy this track quite a bit."],
    ["That is a, pretty expensive stereo.", "That is a pretty expensive stereo."],
    ["A flower that, can thrive in harsh conditions.", "A flower that can thrive in harsh conditions."],
    ["Their new record, is coming soon.", "Their new record is coming soon."],
    ["The record has, a lot going for it.", "The record has a lot going for it."],
    ["Their new record is, coming soon.", "Their new record is coming soon."],
    ["The artist was, included in the lineup.", "The artist was included in the lineup."],
    ["Let's call, this track a highlight.", "Let's call this track a highlight."],
    ["It makes it difficult to, focus on anything else.", "It makes it difficult to focus on anything else."],
    ["Some decent writing about, just this unpredictability.", "Some decent writing about just this unpredictability."],
    ["The band circles back to, those ideas.", "The band circles back to those ideas."],
    ["It's off of that, Spider-Man soundtrack.", "It's off of that Spider-Man soundtrack."],
  ]);

  for (const [input, expected] of cases) {
    assert.equal(repairRogueTranscriptCommas(input).text, expected, input);
  }
});

test("preserves legitimate lists, direct address, and paired parentheticals", () => {
  const cases = [
    "Hi, everyone. Anthony Fantano here.",
    "The production is loud, dense, and heavy.",
    "The album, in my opinion, is excellent.",
    "The vocals, which, again, are excellent, carry the track.",
    "No Cure, a Birmingham, Alabama band, made the record.",
    "He can sing sort of, I mean, the strained bits are annoying.",
    "If you want to know what I'm talking about, the video is right there.",
    "Where I'm from, New York is the default reference point.",
    "While I am crossing my fingers for that, I am enjoying the record as is.",
    "On top of that, the production is excellent.",
    "With me now covering this album and being late to doing that, I'm addressing the obvious question.",
    "Beyond that, all you have to do is listen.",
  ];

  for (const input of cases) {
    assert.equal(repairRogueTranscriptCommas(input).text, input);
    assert.deepEqual(detectRogueTranscriptCommaRules(input), []);
  }
});

test("reports each repair category for the cleanup audit", () => {
  const result = repairRogueTranscriptCommas("But, it is, just hard to feel like, this works.");
  assert.equal(result.text, "But it is just hard to feel like this works.");
  assert.deepEqual(result.replacements, {
    rogue_comma_after_coordinator: 1,
    rogue_comma_after_auxiliary: 1,
    rogue_comma_after_feel_like: 1,
  });
});

test("repairs commas inside music phrases while keeping the spoken words", () => {
  const cases = [
    ["As opposed to, the actual style.", "As opposed to the actual style."],
    ["The length of, the studio original.", "The length of the studio original."],
    ["A song where the, vocals get louder.", "A song where the vocals get louder."],
    ["The band I grew up with, the one from Leeds, played.", "The band I grew up with, the one from Leeds, played."],
    ["Speaking of, my favorite band just released a record.", "Speaking of, my favorite band just released a record."],
    ["That is the, the chorus.", "That is the, the chorus."],
    ["I put on Kid A, the album.", "I put on Kid A, the album."],
    ["In terms of, I think, the sound.", "In terms of, I think, the sound."],
  ];
  for (const [source, expected] of cases) {
    const result = repairRogueTranscriptCommas(source);
    assert.equal(result.text, expected);
    assert.equal(repairRogueTranscriptCommas(result.text).text, expected);
  }
});
