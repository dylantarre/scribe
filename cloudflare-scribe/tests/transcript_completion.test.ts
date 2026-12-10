import assert from "node:assert/strict";
import test from "node:test";

import {
  isDiscordCompletionEmoji,
  parseGhostDoneTitle,
  summarizeDiscordCompletionReactions,
} from "../src/transcript_completion.ts";

test("normalizes supported done markers to one canonical prefix", () => {
  for (const title of [
    "[DONE] Article title",
    "{done} Article title",
    "(DONE)Article title",
    "DONE - Article title",
    "done Article title",
    "'DONE' Article title",
    "\"done\" Article title",
    "['DONE'] Article title",
    "\"[done]\" Article title",
    "[\"DONE\"] [done] Article title",
  ]) {
    const parsed = parseGhostDoneTitle(title);
    assert.equal(parsed.detected, true, title);
    assert.equal(parsed.title, "Article title", title);
    assert.equal(parsed.canonicalTitle, "[DONE] Article title", title);
  }
});

test("does not mistake ordinary title words for a done marker", () => {
  for (const title of ["Well done", "Donegal Forever", "Undone", "Article title [DONE]", "Article title DONE", "We are done now"]) {
    const parsed = parseGhostDoneTitle(title);
    assert.equal(parsed.detected, false, title);
    assert.equal(parsed.title, title, title);
  }
});

test("recognizes every supported Discord completion check", () => {
  for (const emoji of ["✅", "✔", "✔️", "☑", "☑️"]) assert.equal(isDiscordCompletionEmoji(emoji), true);
  assert.equal(isDiscordCompletionEmoji("🔎"), false);
});

test("separates the bot completion check from human completion checks", () => {
  assert.deepEqual(summarizeDiscordCompletionReactions([
    { emoji: { name: "✅" }, count: 3, me: true },
    { emoji: { name: "✔️" }, count: 1, me: false },
    { emoji: { name: "🔎" }, count: 5, me: true },
  ]), {
    totalChecks: 4,
    botChecks: 1,
    humanChecks: 3,
  });
});
