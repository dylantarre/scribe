import assert from "node:assert/strict";
import test from "node:test";

import {
  findGhostEditorCreditTag,
  ghostEditorCreditTagName,
  ghostEditorCreditTagSlug,
  ghostEditorFirstName,
  isGhostEditorCreditScope,
  reconcileGhostEditorCreditTags,
} from "../src/ghost_editor_credits.ts";

const TRANSCRIPT_CHANNEL_ID = "1538960288991281292";
const WEEKLY_RELEASE_CHANNEL_ID = "1357833656344772884";
const LEGACY_ASSIGN_CHANNEL_ID = "1076020499370479696";

test("manages credits only for transcript-queue stories in the transcription channel", () => {
  assert.equal(isGhostEditorCreditScope("transcript_queue", TRANSCRIPT_CHANNEL_ID, TRANSCRIPT_CHANNEL_ID), true);
  assert.equal(isGhostEditorCreditScope("transcript_queue", LEGACY_ASSIGN_CHANNEL_ID, TRANSCRIPT_CHANNEL_ID), false);
  assert.equal(isGhostEditorCreditScope("transcript_queue", undefined, TRANSCRIPT_CHANNEL_ID), false);
});

test("never manages edited-by credits for the actual weekly release route or channel", () => {
  assert.equal(isGhostEditorCreditScope("weekly_release_highlights", WEEKLY_RELEASE_CHANNEL_ID, TRANSCRIPT_CHANNEL_ID), false);
  assert.equal(isGhostEditorCreditScope("weekly_release_highlights", TRANSCRIPT_CHANNEL_ID, TRANSCRIPT_CHANNEL_ID), false);
});

test("uses a validated first name from the Ghost staff display name", () => {
  assert.equal(ghostEditorFirstName("  Dylan Tarre "), "Dylan");
  assert.equal(ghostEditorFirstName("Mary-Jane Writer"), "Mary-Jane");
  assert.equal(ghostEditorFirstName("D'Arcy Writer"), "D'Arcy");
  assert.equal(ghostEditorFirstName("dylan@example.com"), undefined);
  assert.equal(ghostEditorCreditTagName("Dylan"), "Edited by Dylan");
  assert.equal(ghostEditorCreditTagSlug("D'Arcy"), "edited-by-darcy");
});

test("reuses an existing Ghost tag across name case and historical full-name variants", () => {
  const tags = [
    { id: "dylan-id", name: "edited by dylan", slug: "edited-by-dylan" },
    { id: "steve-id", name: "edited by steve acedo", slug: "edited-by-steve-acedo" },
  ];
  assert.equal(findGhostEditorCreditTag(tags, "Dylan")?.id, "dylan-id");
  assert.equal(findGhostEditorCreditTag(tags, "Steve", "Steve Acedo")?.id, "steve-id");
});

test("prefers an exact historical full display-name tag over a first-name variant", () => {
  const tags = [
    { id: "legacy-id", name: "edited by nic huber", slug: "edited-by-nic-huber" },
    { id: "canonical-id", name: "edited by nic", slug: "edited-by-nic" },
  ];
  assert.equal(findGhostEditorCreditTag(tags, "Nic", "Nic Huber")?.id, "legacy-id");
});

test("does not guess when first-name-only matching is ambiguous", () => {
  const tags = [
    { id: "daniel-g", name: "edited by daniel g", slug: "edited-by-daniel-g" },
    { id: "daniel-h", name: "edited by daniel h", slug: "edited-by-daniel-h" },
  ];
  assert.equal(findGhostEditorCreditTag(tags, "Daniel", "Daniel Jones"), undefined);
  assert.equal(findGhostEditorCreditTag(tags, "Daniel", "Daniel G")?.id, "daniel-g");
});

test("adds multiple editor credits idempotently without touching unrelated tags", () => {
  const opinion = { id: "opinion", name: "Opinion", slug: "opinion" };
  const dylan = { id: "dylan", name: "Edited by Dylan", slug: "edited-by-dylan" };
  const leah = { id: "leah", name: "Edited by Leah", slug: "edited-by-leah" };
  const result = reconcileGhostEditorCreditTags([opinion, dylan], [dylan, leah]);
  assert.deepEqual(result.map((tag) => tag.id), ["opinion", "dylan", "leah"]);
});

test("removes only the named workflow credit on explicit unclaim", () => {
  const result = reconcileGhostEditorCreditTags([
    { id: "opinion", name: "Opinion", slug: "opinion" },
    { id: "dylan", name: "edited by dylan", slug: "edited-by-dylan" },
    { id: "leah", name: "Edited by Leah", slug: "edited-by-leah" },
  ], [], ["Dylan"]);
  assert.deepEqual(result.map((tag) => tag.id), ["opinion", "leah"]);
});
