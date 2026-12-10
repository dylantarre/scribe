import assert from "node:assert/strict";
import test from "node:test";

import {
  compareTranscriptVersions,
  extractGhostTranscriptText,
  learningPatchIsAllowedFillerRemoval,
  learningPatchPreservesWords,
  parseTranscriptLearningPatches,
} from "../src/transcript_learning.ts";

test("extracts the paid full transcript instead of the public edit", () => {
  const html = [
    '<figure class="kg-card"><iframe></iframe></figure>',
    '<p><a href="https://youtube.com/watch?v=x">Watch the original video</a></p>',
    "<h2>Main argument</h2>",
    "<p>A shortened public argument.</p>",
    "<!--members-only-->",
    "<h2>Full transcript</h2>",
    '<p data-transcript-source="host"><strong>Anthony Fantano @ TND: This is the full opening.</strong></p>',
    '<p data-transcript-source="guest"><strong>Guest:</strong> This is the answer.</p>',
  ].join("\n");

  assert.equal(extractGhostTranscriptText(html), "This is the full opening.\n\nThis is the answer.");
});

test("extracts an unsplit transcript after the source link", () => {
  const html = [
    "<figure><iframe></iframe></figure>",
    '<p><a href="https://youtube.com/watch?v=x">Watch the original video</a></p>',
    "<p>First paragraph.</p>",
    "<blockquote>Quoted source.</blockquote>",
  ].join("\n");
  assert.equal(extractGhostTranscriptText(html), "First paragraph.\n\nQuoted source.");
});

test("accepts punctuation-only human edits without changing word tokens", () => {
  const comparison = compareTranscriptVersions(
    "And again, this, is just making no sense.\n",
    "And again, this is just making no sense.\n",
  );

  assert.equal(comparison.eligible, true);
  assert.equal(comparison.automaticLearningEligible, true);
  assert.equal(comparison.wordEditDistance, 0);
  assert.ok(comparison.punctuationMismatches > 0);
  assert.ok(comparison.changes.some((change) => change.type === "punctuation"));
});

test("accepts bounded human spelling corrections", () => {
  const comparison = compareTranscriptVersions(
    "I listened to two Hollis yesterday and liked it. More words pad this short fixture so the correction ratio stays conservative for automated learning.",
    "I listened to 2hollis yesterday and liked it. More words pad this short fixture so the correction ratio stays conservative for automated learning.",
    { maxCorrectionRatio: 0.1 },
  );

  assert.equal(comparison.eligible, true);
  assert.equal(comparison.automaticLearningEligible, true);
  assert.equal(comparison.insertedWords, 0);
  assert.equal(comparison.deletedNonFillerWords, 0);
  assert.deepEqual(
    comparison.changes.filter((change) => change.type === "correction").map(({ find, replace }) => ({ find, replace })),
    [{ find: "two Hollis", replace: "2hollis" }],
  );
});

test("accepts only allowlisted filler removals", () => {
  const comparison = compareTranscriptVersions(
    "This is, you know, a pretty good album and again it works.",
    "This is a pretty good album and again it works.",
    { maxRemovalRatio: 0.2 },
  );
  assert.equal(comparison.eligible, true);
  assert.equal(comparison.automaticLearningEligible, true);
  assert.equal(comparison.fillerRemovedWords, 2);
  assert.equal(comparison.deletedNonFillerWords, 0);
});

test("rejects inserted human prose", () => {
  const comparison = compareTranscriptVersions(
    "This album is good.",
    "In my view this album is genuinely good.",
  );
  assert.equal(comparison.eligible, false);
  assert.ok(comparison.safetyReasons.includes("human_inserted_words"));
  assert.ok(comparison.exclusionReasons.includes("human_edit_distance_too_large_for_benchmark"));
});

test("keeps a bounded semantic rewrite out of automatic learning", () => {
  const comparison = compareTranscriptVersions(
    "The album is good and the production is focused enough to make the central idea work for me.",
    "The album is great and the production is focused enough to make the central idea work for me.",
    { maxCorrectionRatio: 0.1 },
  );
  assert.equal(comparison.eligible, true);
  assert.equal(comparison.automaticLearningEligible, false);
  assert.ok(comparison.safetyReasons.includes("human_substitution_not_plausibly_a_transcription_correction"));
});

test("keeps a close human edit as benchmark truth without learning its non-filler deletion", () => {
  const comparison = compareTranscriptVersions(
    "This is actually a focused and surprisingly effective little song with a strong finish.",
    "This is a focused and surprisingly effective little song with a strong finish.",
  );
  assert.equal(comparison.eligible, true);
  assert.equal(comparison.automaticLearningEligible, false);
  assert.ok(comparison.safetyReasons.includes("human_removed_non_filler_words"));
});

test("rejects removed non-filler wording and large editorial cuts", () => {
  const comparison = compareTranscriptVersions(
    "This first argument matters. This second argument also matters. This conclusion follows from both arguments.",
    "This first argument matters.",
  );
  assert.equal(comparison.eligible, false);
  assert.ok(comparison.safetyReasons.includes("human_removed_non_filler_words"));
  assert.ok(comparison.exclusionReasons.includes("human_edit_distance_too_large_for_benchmark"));
});

test("patch validators distinguish punctuation from filler deletion", () => {
  assert.equal(learningPatchPreservesWords("this, is odd", "this is odd"), true);
  assert.equal(learningPatchPreservesWords("this is odd", "this is very odd"), false);
  assert.equal(learningPatchIsAllowedFillerRemoval("this is, you know, odd", "this is odd"), true);
  assert.equal(learningPatchIsAllowedFillerRemoval("this is very odd", "this is odd"), false);
});

test("distinguishes a genuine proofreader abstention from an unreadable response", () => {
  const patch = { blockId: "0", category: "punctuation", find: "of, a", replace: "of a" };
  assert.deepEqual(parseTranscriptLearningPatches('{"patches":[]}', 10), []);
  assert.equal(parseTranscriptLearningPatches(JSON.stringify({ patches: [patch] }), 10)[0].find, "of, a");
  for (const result of [{}, { edits: [patch] }, { patches: [{ ...patch, category: "rewrite" }] },
    { patches: [{ ...patch, find: null }] }, { patches: [{ ...patch, blockId: 0 }] }]) {
    assert.throws(() => parseTranscriptLearningPatches(JSON.stringify(result), 10));
  }
});
