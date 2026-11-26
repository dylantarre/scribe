export interface DiscordReactionMarker {
  emoji?: { id?: string | null; name?: string | null };
  count?: number;
  me?: boolean;
}

export interface DiscordReactionUser {
  id?: string;
  bot?: boolean;
}

export const LEGACY_TRANSCRIPT_TARGET_MARKER = "🎯";
export const TRANSCRIPT_QUEUE_STATUS_EMOJIS = ["🫵", "🔎", "🗓️", "📰"] as const;
export type TranscriptQueueStatusEmoji = typeof TRANSCRIPT_QUEUE_STATUS_EMOJIS[number];
export type TranscriptQueueStage = "draft" | "editor" | "scheduled" | "published";

export function transcriptQueueStatusEmoji(stage: TranscriptQueueStage, claimantCount = 0): TranscriptQueueStatusEmoji {
  if (stage === "scheduled") return "🗓️";
  if (stage === "published") return "📰";
  if (stage === "editor") return "🔎";
  return claimantCount > 0 ? "🫵" : "🔎";
}

export function discordReactionRemovalTarget(user: DiscordReactionUser, applicationId?: string) {
  if (!user.id) return undefined;
  return user.bot === true || user.id === applicationId ? "@me" : user.id;
}

export function isPublishedTranscriptClaimMarker(
  reaction: DiscordReactionMarker,
  claimEmojiName: string,
  claimEmojiId?: string,
) {
  const name = reaction.emoji?.name || "";
  const id = reaction.emoji?.id || undefined;
  if (name === LEGACY_TRANSCRIPT_TARGET_MARKER) return true;
  return name === claimEmojiName && (!claimEmojiId || id === claimEmojiId);
}

export function publishedTranscriptClaimMarkers(
  reactions: DiscordReactionMarker[] | undefined,
  claimEmojiName: string,
  claimEmojiId?: string,
) {
  return (reactions || []).filter((reaction) => isPublishedTranscriptClaimMarker(reaction, claimEmojiName, claimEmojiId));
}
