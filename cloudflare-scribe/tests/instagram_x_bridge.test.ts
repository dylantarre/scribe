import assert from "node:assert/strict";
import test from "node:test";
import { splitCaptionForThread } from "../src/instagram_x_bridge.ts";

test("caption thread split preserves the complete caption without splitting words", () => {
  const caption = "One two three four five six seven eight nine ten";
  const chunks = splitCaptionForThread(caption, 12);
  assert.ok(chunks.every((chunk) => chunk.length <= 12));
  assert.equal(chunks.join(""), caption);
});

test("caption within the limit remains unchanged", () => {
  assert.deepEqual(splitCaptionForThread("Original caption", 280), ["Original caption"]);
});
