export type TranscriptDelivery = "direct" | "hypothetical_voice";

export type TranscriptEditorialRole =
  | "main_argument"
  | "source_quote"
  | "chat_interaction"
  | "housekeeping"
  | "tangent";

export interface EditorialTranscriptBlock {
  text: string;
  delivery?: TranscriptDelivery;
  editorialRole?: TranscriptEditorialRole;
}

export interface ClassifiedEditorialTranscriptBlock extends EditorialTranscriptBlock {
  confidence?: number;
  end?: string;
  start?: string;
}

export interface EditorialSplitThresholds {
  minimumPublicWords: number;
  minimumHiddenWords: number;
  minimumChatWords: number;
  minimumPublicBlocks: number;
  minimumPublicRatio: number;
  maximumPublicRatio: number;
}

export interface EditorialSplitDecision {
  split: boolean;
  reason: string;
  publicBlockIndexes: number[];
  hiddenBlockIndexes: number[];
  totalWords: number;
  publicWords: number;
  hiddenWords: number;
  chatWords: number;
  publicRatio: number;
  roleCounts: Record<string, number>;
  roleWordCounts: Record<string, number>;
  thresholds: EditorialSplitThresholds;
}

export const DEFAULT_EDITORIAL_SPLIT_THRESHOLDS: EditorialSplitThresholds = {
  minimumPublicWords: 250,
  minimumHiddenWords: 250,
  minimumChatWords: 20,
  minimumPublicBlocks: 3,
  minimumPublicRatio: 0.35,
  maximumPublicRatio: 0.90,
};

const PUBLIC_EDITORIAL_ROLES = new Set<TranscriptEditorialRole>(["main_argument", "source_quote"]);

export function mergeEditorialSentenceContinuations<T extends ClassifiedEditorialTranscriptBlock>(
  blocks: T[],
  isContinuation: (previous: T, current: T) => boolean,
): T[] {
  const merged: T[] = [];

  for (const block of blocks) {
    const previous = merged[merged.length - 1];
    if (!previous || !isContinuation(previous, block)) {
      merged.push({ ...block });
      continue;
    }

    const confidence = [previous.confidence, block.confidence]
      .filter((value): value is number => typeof value === "number" && Number.isFinite(value));
    previous.text = `${previous.text.trim()} ${block.text.trim()}`;
    previous.start ||= block.start;
    previous.end = block.end || previous.end;
    previous.confidence = confidence.length ? Math.min(...confidence) : undefined;
    previous.delivery = mergeSentenceContinuationDelivery(previous.delivery, block.delivery);
    previous.editorialRole = mergeSentenceContinuationRole(previous.editorialRole, block.editorialRole);
  }

  return merged;
}

function mergeSentenceContinuationDelivery(
  previous: TranscriptDelivery | undefined,
  current: TranscriptDelivery | undefined,
) {
  if (previous === current) return previous;
  // A single spoken sentence cannot be partly direct and partly performed. Prefer
  // unstyled direct speech when the classifier disagrees inside the sentence.
  if (previous === "direct" || current === "direct") return "direct";
  return previous || current;
}

function mergeSentenceContinuationRole(
  previous: TranscriptEditorialRole | undefined,
  current: TranscriptEditorialRole | undefined,
) {
  if (previous === current) return previous;
  // Preserve the whole sentence in the public edit if any part advances the
  // argument. Other disagreements remain hidden and retain the leading role.
  if (previous === "main_argument" || current === "main_argument") return "main_argument";
  if (previous === "source_quote" || current === "source_quote") return "source_quote";
  return previous || current;
}

export function buildEditorialSplitDecision(
  blocks: EditorialTranscriptBlock[],
  options: {
    enabled: boolean;
    eligible: boolean;
    classificationComplete: boolean;
    thresholds?: Partial<EditorialSplitThresholds>;
  },
): EditorialSplitDecision {
  const thresholds = { ...DEFAULT_EDITORIAL_SPLIT_THRESHOLDS, ...options.thresholds };
  const publicBlockIndexes: number[] = [];
  const hiddenBlockIndexes: number[] = [];
  const roleCounts: Record<string, number> = {};
  const roleWordCounts: Record<string, number> = {};
  let totalWords = 0;
  let publicWords = 0;
  let chatWords = 0;

  for (const [index, block] of blocks.entries()) {
    const role = block.editorialRole || "unclassified";
    const words = editorialWordCount(block.text);
    totalWords += words;
    roleCounts[role] = (roleCounts[role] || 0) + 1;
    roleWordCounts[role] = (roleWordCounts[role] || 0) + words;
    if (role === "chat_interaction") chatWords += words;

    if (block.editorialRole && PUBLIC_EDITORIAL_ROLES.has(block.editorialRole)) {
      publicBlockIndexes.push(index);
      publicWords += words;
    } else {
      hiddenBlockIndexes.push(index);
    }
  }

  const hiddenWords = Math.max(0, totalWords - publicWords);
  const publicRatio = totalWords ? publicWords / totalWords : 0;
  const base = {
    publicBlockIndexes,
    hiddenBlockIndexes,
    totalWords,
    publicWords,
    hiddenWords,
    chatWords,
    publicRatio,
    roleCounts,
    roleWordCounts,
    thresholds,
  };

  if (!options.enabled) return { ...base, split: false, reason: "disabled" };
  if (!options.eligible) return { ...base, split: false, reason: "not_eligible" };
  if (!options.classificationComplete || roleCounts.unclassified) {
    return { ...base, split: false, reason: "classification_incomplete" };
  }
  if (publicBlockIndexes.length < thresholds.minimumPublicBlocks) {
    return { ...base, split: false, reason: "public_block_count_below_minimum" };
  }
  if (publicWords < thresholds.minimumPublicWords) {
    return { ...base, split: false, reason: "public_word_count_below_minimum" };
  }
  if (hiddenWords < thresholds.minimumHiddenWords) {
    return { ...base, split: false, reason: "hidden_word_count_below_minimum" };
  }
  if (chatWords < thresholds.minimumChatWords) {
    return { ...base, split: false, reason: "chat_word_count_below_minimum" };
  }
  if (publicRatio < thresholds.minimumPublicRatio) {
    return { ...base, split: false, reason: "public_ratio_below_minimum" };
  }
  if (publicRatio > thresholds.maximumPublicRatio) {
    return { ...base, split: false, reason: "public_ratio_above_maximum" };
  }

  return { ...base, split: true, reason: "coherent_public_argument_with_chat_cut" };
}

export function wrapTranscriptDeliveryHtml(delivery: TranscriptDelivery | undefined, html: string) {
  return delivery === "hypothetical_voice" ? `<em>${html}</em>` : html;
}

export function buildTranscriptPublicationSections(input: {
  embedHtml: string;
  watchLinkHtml: string;
  fullTranscriptHtml: string;
  publicTranscriptHtml?: string;
  split: boolean;
}) {
  const blocks = [input.embedHtml, input.watchLinkHtml];
  const split = input.split && Boolean(input.publicTranscriptHtml);
  if (split) {
    blocks.push(
      "<h2>Main argument</h2>",
      "<p><em>This public edit preserves the main argument. The complete transcript, including livestream chat and digressions, is available to paid members below.</em></p>",
      input.publicTranscriptHtml as string,
      "<!--members-only-->",
      "<h2>Full transcript</h2>",
      input.fullTranscriptHtml,
    );
  } else {
    blocks.push(input.fullTranscriptHtml);
  }
  return { html: blocks.join("\n\n"), visibility: split ? "paid" : "public" };
}

export function editorialWordCount(text: string) {
  return text.trim().split(/\s+/).filter(Boolean).length;
}
