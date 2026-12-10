import assert from "node:assert/strict";
import test from "node:test";

import {
  discordReactionRemovalTarget,
  LEGACY_TRANSCRIPT_TARGET_MARKER,
  publishedTranscriptClaimMarkers,
  TRANSCRIPT_QUEUE_STATUS_EMOJIS,
  transcriptQueueStatusEmoji,
} from "../src/discord_transcript_reactions.ts";

test("uses only the intended transcript lifecycle status markers", () => {
  assert.equal(transcriptQueueStatusEmoji("draft", 0), "🔎");
  assert.equal(transcriptQueueStatusEmoji("draft", 1), "🫵");
  assert.equal(transcriptQueueStatusEmoji("draft", 3), "🫵");
  assert.equal(transcriptQueueStatusEmoji("editor"), "🔎");
  assert.equal(transcriptQueueStatusEmoji("scheduled"), "🗓️");
  assert.equal(transcriptQueueStatusEmoji("published"), "📰");
  assert.equal(TRANSCRIPT_QUEUE_STATUS_EMOJIS.includes("✅" as never), false);
  assert.equal(TRANSCRIPT_QUEUE_STATUS_EMOJIS.includes(LEGACY_TRANSCRIPT_TARGET_MARKER as never), false);
});

test("selects the target and configured Fantano claim markers after publication", () => {
  const markers = publishedTranscriptClaimMarkers([
    { emoji: { name: "🎯" }, count: 1, me: true },
    { emoji: { name: "fantano", id: "1263931040133677147" }, count: 2, me: false },
    { emoji: { name: "📰" }, count: 1, me: true },
    { emoji: { name: "✅" }, count: 1, me: false },
  ], "fantano", "1263931040133677147");

  assert.deepEqual(markers.map((marker) => marker.emoji?.name), ["🎯", "fantano"]);
});

test("does not select similarly named custom emojis with a different identity", () => {
  const markers = publishedTranscriptClaimMarkers([
    { emoji: { name: "fantano", id: "different-id" }, count: 1 },
    { emoji: { name: "fantano-fan", id: "1263931040133677147" }, count: 1 },
  ], "fantano", "1263931040133677147");

  assert.deepEqual(markers, []);
});

test("removes the bot's own marker through the Discord @me route", () => {
  assert.equal(discordReactionRemovalTarget({ id: "bot-id", bot: true }, "bot-id"), "@me");
  assert.equal(discordReactionRemovalTarget({ id: "bot-id" }, "bot-id"), "@me");
  assert.equal(discordReactionRemovalTarget({ id: "writer-id" }, "bot-id"), "writer-id");
});
