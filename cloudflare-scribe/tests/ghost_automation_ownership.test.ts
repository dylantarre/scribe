import assert from "node:assert/strict";
import test from "node:test";
import { ghostAutomationWriteDecision } from "../src/ghost_automation_ownership.ts";

test("allows an automation retry only when Ghost still has its recorded version", () => {
  assert.deepEqual(ghostAutomationWriteDecision({
    lastAutomationUpdatedAt: "2026-09-01T00:00:00.000Z",
    currentGhostUpdatedAt: "2026-09-01T00:00:00.000Z",
  }), { allowed: true });
});

test("fails closed after an explicit human handoff or unknown legacy post", () => {
  assert.deepEqual(ghostAutomationWriteDecision({
    handoffAt: "2026-09-01 00:00:00",
    lastAutomationUpdatedAt: "2026-09-01T00:00:00.000Z",
    currentGhostUpdatedAt: "2026-09-01T00:00:00.000Z",
  }), { allowed: false, handoffReason: "human_handoff" });
  assert.deepEqual(ghostAutomationWriteDecision({
    currentGhostUpdatedAt: "2026-09-01T00:00:00.000Z",
  }), { allowed: false, handoffReason: "legacy_untracked_post" });
});

test("fails closed when Ghost changed after the worker's last write", () => {
  assert.deepEqual(ghostAutomationWriteDecision({
    lastAutomationUpdatedAt: "2026-09-01T00:00:00.000Z",
    currentGhostUpdatedAt: "2026-09-01T00:01:00.000Z",
  }), { allowed: false, handoffReason: "ghost_updated_outside_automation" });
});
