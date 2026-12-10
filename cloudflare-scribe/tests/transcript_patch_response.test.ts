import assert from "node:assert/strict";
import test from "node:test";
import { readTranscriptPatchResponse } from "../src/transcript_patch_response.ts";
test("recovers only fully received items of a length-limited structured reply", () => {
  const one = { find: 'a } ], "name"', replace: "b" };
  const two = { kind: "track", name: "a", context: 'literal [ ] } " text' };
  const json = JSON.stringify({ patches: [one], creditMentions: [two, { name: "unfinished" }] });
  const cutoff = json.indexOf("unfinished") + 1;
  assert.deepEqual(readTranscriptPatchResponse(json.slice(0, cutoff), true), {
    patches: [one],
    creditMentions: [two],
  });
  assert.throws(() => readTranscriptPatchResponse(json.slice(0, cutoff), false));
  assert.throws(() => readTranscriptPatchResponse('{"patches":[{"find":"unfinished', true));
  assert.throws(() => readTranscriptPatchResponse('{"patches":[{"find":true}]!!],"other":[{}', true));
  assert.deepEqual(readTranscriptPatchResponse('{"patches":[]}', false), { patches: [] });
});
