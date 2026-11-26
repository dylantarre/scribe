export type GhostAutomationWriteDecision =
  | { allowed: true }
  | { allowed: false; handoffReason: "human_handoff" | "legacy_untracked_post" | "ghost_updated_outside_automation" };

/**
 * Ghost only accepts an update made against the version an editor opened. Keep
 * the version written by this worker so a retry can prove it is still the sole
 * writer. Missing history is deliberately treated as human-owned: old drafts
 * are more valuable than an automatic reprocessing update.
 */
export function ghostAutomationWriteDecision(input: {
  handoffAt?: string | null;
  lastAutomationUpdatedAt?: string | null;
  currentGhostUpdatedAt?: string | null;
}): GhostAutomationWriteDecision {
  if (input.handoffAt) return { allowed: false, handoffReason: "human_handoff" };
  if (!input.lastAutomationUpdatedAt) return { allowed: false, handoffReason: "legacy_untracked_post" };
  if (!input.currentGhostUpdatedAt || input.currentGhostUpdatedAt !== input.lastAutomationUpdatedAt) {
    return { allowed: false, handoffReason: "ghost_updated_outside_automation" };
  }
  return { allowed: true };
}
