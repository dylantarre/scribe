const LEADING_DECORATED_DONE_MARKER = /^\s*[\[\{\("'\u201c\u201d\u2018\u2019]+\s*done\s*[\]\}\)"'\u201c\u201d\u2018\u2019]+/i;
const LEADING_BARE_DONE_MARKER = /^\s*done(?=\s|[-:\u2013\u2014]|$)/i;
const LEADING_DONE_SEPARATOR = /^\s*(?:[-:\u2013\u2014]\s*)?/;

export const DISCORD_COMPLETION_EMOJIS = ["✅", "✔", "☑"] as const;

export interface GhostDoneTitle {
  detected: boolean;
  title: string;
  canonicalTitle: string;
}

export interface DiscordCompletionState {
  totalChecks: number;
  botChecks: number;
  humanChecks: number;
}

export function normalizeDiscordEmojiName(value: string) {
  return value.replace(/\uFE0F/g, "");
}

export function isDiscordCompletionEmoji(value: string) {
  return DISCORD_COMPLETION_EMOJIS.includes(normalizeDiscordEmojiName(value) as typeof DISCORD_COMPLETION_EMOJIS[number]);
}

export function parseGhostDoneTitle(value: string): GhostDoneTitle {
  const original = value.trim();
  let title = original;
  let detected = false;

  while (title) {
    const next = stripOneLeadingDoneMarker(title);
    if (next === title) break;
    detected = true;
    title = next;
  }

  return {
    detected,
    title,
    canonicalTitle: title ? `[DONE] ${title}` : "[DONE]",
  };
}

export function summarizeDiscordCompletionReactions(reactions: unknown): DiscordCompletionState {
  if (!Array.isArray(reactions)) return { totalChecks: 0, botChecks: 0, humanChecks: 0 };
  let totalChecks = 0;
  let botChecks = 0;

  for (const rawReaction of reactions) {
    if (!rawReaction || typeof rawReaction !== "object" || Array.isArray(rawReaction)) continue;
    const reaction = rawReaction as Record<string, unknown>;
    const emoji = reaction.emoji;
    if (!emoji || typeof emoji !== "object" || Array.isArray(emoji)) continue;
    const name = (emoji as Record<string, unknown>).name;
    if (typeof name !== "string" || !isDiscordCompletionEmoji(name)) continue;
    const count = Math.max(0, Math.trunc(Number(reaction.count) || 0));
    totalChecks += count;
    if (reaction.me === true && count > 0) botChecks += 1;
  }

  return {
    totalChecks,
    botChecks,
    humanChecks: Math.max(0, totalChecks - botChecks),
  };
}

function stripOneLeadingDoneMarker(value: string) {
  const marker = value.match(LEADING_DECORATED_DONE_MARKER) || value.match(LEADING_BARE_DONE_MARKER);
  if (!marker) return value;
  return value.slice(marker[0].length).replace(LEADING_DONE_SEPARATOR, "").trim();
}
