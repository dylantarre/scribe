import assert from "node:assert/strict";
import test from "node:test";
import { applyTranscriptLearningPatch } from "../src/transcript_learning.ts";

test("learned punctuation preserves whole words at both edges", () => {
  function punctuation(text: string, find: string, replace: string) {
    return applyTranscriptLearningPatch(text, { find, replace, category: "punctuation" }, []);
  }
  assert.deepEqual(punctuation("The, artist is here.", "The, artist", "The artist"), { text: "The artist is here." });
  for (const [text, find, replace] of [
    ["They're here.", "They", "They,"],
    ["It’s fine.", "s fine", "s, fine"],
    ["Beyonce\u0301 sang.", "Beyonce", "Beyonce,"],
    ["It is. Fine.", "is. ", "is"],
    ["This, is good.", ", is", "is"],
    ["They ‘d follow.", "They ", "They"],
  ]) {
    assert.deepEqual(punctuation(text, find, replace), {
      reason: "patch_splits_or_joins_word_at_boundary", safetyViolation: true,
    });
  }
  assert.deepEqual(punctuation("Beyonce\u0301 sang.", "Beyonce\u0301", "Beyonce"), {
    reason: "punctuation_patch_changed_words", safetyViolation: true,
  });
});

test("corrections require a unique complete match and the literal human spelling", () => {
  const rule = { changeType: "correction", find: "Hollis", replace: "2hollis" };
  const patch = { category: "correction" as const, find: rule.find, replace: rule.replace };
  assert.deepEqual(applyTranscriptLearningPatch("I heard Hollis today.", patch, [rule]), { text: "I heard 2hollis today." });
  assert.deepEqual(applyTranscriptLearningPatch("I heard Hollister today.", patch, [rule]), {
    reason: "patch_splits_or_joins_word_at_boundary", safetyViolation: true,
  });
  assert.deepEqual(applyTranscriptLearningPatch("Hollis or Hollis?", patch, [rule]), {
    reason: "find_must_occur_exactly_once", safetyViolation: false,
  });
  assert.deepEqual(applyTranscriptLearningPatch("I heard Hollis.", { ...patch, replace: '"2hollis"' }, [rule]), {
    reason: "word_correction_not_learned_from_human_reference", safetyViolation: true,
  });
});

test("replacement preserves literal dollar sequences", () => {
  const text = "I heard $& yesterday.";
  assert.deepEqual(applyTranscriptLearningPatch(text, { category: "punctuation", find: "heard $&", replace: "heard $&," }, []), {
    text: "I heard $&, yesterday.",
  });
});

test("filler deletion stays in the deterministic source-aware cleanup", () => {
  for (const [text, find] of [
    ["I like this album.", "like "],
    ["This is unlikely.", "like"],
    ['The lyric goes “um, yeah.”', "um, "],
    ["This, you know, works.", "you know, "],
  ]) {
    assert.deepEqual(applyTranscriptLearningPatch(text, { find, replace: "", category: "filler_removal" }, []), {
      reason: "filler_removal_reserved_for_deterministic_cleanup", safetyViolation: true,
    });
  }
});
