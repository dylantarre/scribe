export interface TranscriptLearningWord {
  text: string;
  normalized: string;
  start: number;
  end: number;
  trailing: string;
}

export interface TranscriptLearningChange {
  type: "correction" | "filler_removal" | "punctuation" | "insertion" | "non_filler_removal";
  find: string;
  replace: string;
  originalWords: number;
  humanWords: number;
  safe: boolean;
  reason: string;
}

export interface TranscriptLearningComparison {
  eligible: boolean;
  automaticLearningEligible: boolean;
  exclusionReasons: string[];
  safetyReasons: string[];
  originalWords: number;
  humanWords: number;
  retainedWords: number;
  wordEditDistance: number;
  wordErrorRate: number;
  punctuationMismatches: number;
  punctuationOpportunities: number;
  punctuationAccuracy: number;
  alignmentScore: number;
  fillerRemovedWords: number;
  correctedOriginalWords: number;
  correctedHumanWords: number;
  insertedWords: number;
  deletedNonFillerWords: number;
  changes: TranscriptLearningChange[];
}

interface DiffOperation {
  type: "equal" | "delete" | "insert";
  originalIndex?: number;
  humanIndex?: number;
}

interface DiffHunk {
  deleted: number[];
  inserted: number[];
}

const FILLER_PHRASES = [
  "uh",
  "um",
  "er",
  "erm",
  "you know",
  "you know what i mean",
  "you know what i'm saying",
  "i guess",
  "like",
  "sort of like",
  "kind of like",
  "sort of like i guess",
  "so on and so forth",
  "and again",
];

const FILLER_PHRASE_WORDS = FILLER_PHRASES.map((phrase) => phrase.split(" "));

export function transcriptLearningWords(text: string): TranscriptLearningWord[] {
  const normalizedText = text.replace(/[‘’`]/g, "'");
  const matches = Array.from(normalizedText.matchAll(/[\p{L}\p{N}$]+(?:'[\p{L}\p{N}]+)*/gu));
  return matches.map((match, index) => {
    const start = match.index || 0;
    const value = match[0];
    const end = start + value.length;
    const nextStart = matches[index + 1]?.index ?? normalizedText.length;
    return {
      text: value,
      normalized: value.toLocaleLowerCase(),
      start,
      end,
      trailing: punctuationSignature(normalizedText.slice(end, nextStart)),
    };
  });
}

export function extractGhostTranscriptText(html: string) {
  if (!html.trim()) return "";
  let transcriptHtml = html;
  const fullTranscriptHeading = /<h[1-6][^>]*>\s*Full transcript\s*<\/h[1-6]>/i.exec(transcriptHtml);
  if (fullTranscriptHeading?.index !== undefined) {
    transcriptHtml = transcriptHtml.slice(fullTranscriptHeading.index + fullTranscriptHeading[0].length);
  } else {
    const watchLink = /<p[^>]*>[\s\S]*?Watch the original video[\s\S]*?<\/p>/i.exec(transcriptHtml);
    if (watchLink?.index !== undefined) {
      transcriptHtml = transcriptHtml.slice(watchLink.index + watchLink[0].length);
    }
  }

  transcriptHtml = transcriptHtml
    .replace(/<!--members-only-->/gi, "")
    .replace(/<figure\b[\s\S]*?<\/figure>/gi, "")
    .replace(/<(?:script|style)\b[\s\S]*?<\/(?:script|style)>/gi, "")
    .replace(/(<(?:p|blockquote)\b[^>]*>\s*)<strong>\s*[^<]{1,80}(?:@\s*TND)?\s*:\s*/gi, "$1")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(?:p|blockquote|h[1-6]|li)>/gi, "\n\n")
    .replace(/<(?:p|blockquote|h[1-6]|li)\b[^>]*>/gi, "")
    .replace(/<[^>]+>/g, "")
    .replace(/\u00a0/g, " ");

  return decodeHtmlEntities(transcriptHtml)
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function compareTranscriptVersions(
  originalText: string,
  humanText: string,
  options: { maxRemovalRatio?: number; maxCorrectionRatio?: number; maxCorrectionHunkWords?: number } = {},
): TranscriptLearningComparison {
  const original = transcriptLearningWords(originalText);
  const human = transcriptLearningWords(humanText);
  const operations = myersWordDiff(original, human);
  const changes: TranscriptLearningChange[] = [];
  const hunks = diffHunks(operations);
  const maxCorrectionHunkWords = options.maxCorrectionHunkWords ?? 4;
  let fillerRemovedWords = 0;
  let correctedOriginalWords = 0;
  let correctedHumanWords = 0;
  let insertedWords = 0;
  let deletedNonFillerWords = 0;

  for (const hunk of hunks) {
    const deletedTokens = hunk.deleted.map((index) => original[index]);
    const insertedTokens = hunk.inserted.map((index) => human[index]);
    const find = deletedTokens.map((token) => token.text).join(" ");
    const replace = insertedTokens.map((token) => token.text).join(" ");

    if (deletedTokens.length && insertedTokens.length) {
      const bounded = deletedTokens.length <= maxCorrectionHunkWords && insertedTokens.length <= maxCorrectionHunkWords;
      const plausible = bounded && isPlausibleTranscriptionCorrection(
        deletedTokens.map((token) => token.normalized),
        insertedTokens.map((token) => token.normalized),
      );
      correctedOriginalWords += deletedTokens.length;
      correctedHumanWords += insertedTokens.length;
      changes.push({
        type: "correction",
        find,
        replace,
        originalWords: deletedTokens.length,
        humanWords: insertedTokens.length,
        safe: plausible,
        reason: !bounded
          ? "correction_span_too_large"
          : plausible
            ? "bounded_plausible_transcription_correction"
            : "human_substitution_not_plausibly_a_transcription_correction",
      });
      continue;
    }

    if (deletedTokens.length) {
      const allowed = isAllowedFillerRemoval(deletedTokens.map((token) => token.normalized));
      if (allowed) fillerRemovedWords += deletedTokens.length;
      else deletedNonFillerWords += deletedTokens.length;
      changes.push({
        type: allowed ? "filler_removal" : "non_filler_removal",
        find,
        replace: "",
        originalWords: deletedTokens.length,
        humanWords: 0,
        safe: allowed,
        reason: allowed ? "allowlisted_spoken_filler" : "human_removed_non_filler_words",
      });
      continue;
    }

    insertedWords += insertedTokens.length;
    changes.push({
      type: "insertion",
      find: "",
      replace,
      originalWords: 0,
      humanWords: insertedTokens.length,
      safe: false,
      reason: "human_text_inserted_words_not_present_in_scribe",
    });
  }

  let retainedWords = 0;
  let punctuationMismatches = 0;
  for (const operation of operations) {
    if (operation.type !== "equal" || operation.originalIndex === undefined || operation.humanIndex === undefined) continue;
    retainedWords += 1;
    const source = original[operation.originalIndex];
    const target = human[operation.humanIndex];
    if (source.trailing !== target.trailing) {
      punctuationMismatches += 1;
      changes.push({
        type: "punctuation",
        find: source.text + source.trailing,
        replace: target.text + target.trailing,
        originalWords: 1,
        humanWords: 1,
        safe: true,
        reason: "same_word_with_human_punctuation_change",
      });
    }
  }

  const wordEditDistance = hunks.reduce((total, hunk) => total + Math.max(hunk.deleted.length, hunk.inserted.length), 0);
  const maxWords = Math.max(original.length, human.length, 1);
  const wordErrorRate = wordEditDistance / maxWords;
  const punctuationOpportunities = Math.max(retainedWords, 1);
  const punctuationAccuracy = 1 - (punctuationMismatches / punctuationOpportunities);
  const alignmentScore = Math.max(0, 1 - ((wordEditDistance * 4 + punctuationMismatches) / (maxWords * 5)));
  const removalRatio = original.length ? (fillerRemovedWords + deletedNonFillerWords) / original.length : 1;
  const correctionRatio = original.length ? Math.max(correctedOriginalWords, correctedHumanWords) / original.length : 1;
  const exclusionReasons: string[] = [];
  const safetyReasons: string[] = [];

  if (!original.length) exclusionReasons.push("scribe_transcript_empty");
  if (!human.length) exclusionReasons.push("human_transcript_empty");
  if (insertedWords) safetyReasons.push("human_inserted_words");
  if (deletedNonFillerWords) safetyReasons.push("human_removed_non_filler_words");
  if (changes.some((change) => change.type === "correction" && change.reason === "correction_span_too_large")) {
    safetyReasons.push("correction_span_too_large");
  }
  if (changes.some((change) => change.type === "correction" && change.reason === "human_substitution_not_plausibly_a_transcription_correction")) {
    safetyReasons.push("human_substitution_not_plausibly_a_transcription_correction");
  }
  const maxRemovalRatio = options.maxRemovalRatio ?? 0.12;
  const maxCorrectionRatio = options.maxCorrectionRatio ?? 0.03;
  if (removalRatio > maxRemovalRatio) safetyReasons.push("removal_ratio_exceeded");
  if (correctionRatio > maxCorrectionRatio) safetyReasons.push("correction_ratio_exceeded");
  const minimumRetainedRatio = Math.max(0.7, 1 - maxRemovalRatio - maxCorrectionRatio - 0.02);
  if (retainedWords / maxWords < Math.min(0.75, minimumRetainedRatio)) exclusionReasons.push("word_order_or_alignment_too_different");
  if (wordErrorRate > 0.2) exclusionReasons.push("human_edit_distance_too_large_for_benchmark");

  return {
    eligible: exclusionReasons.length === 0,
    automaticLearningEligible: exclusionReasons.length === 0 && safetyReasons.length === 0,
    exclusionReasons: [...new Set(exclusionReasons)],
    safetyReasons: [...new Set(safetyReasons)],
    originalWords: original.length,
    humanWords: human.length,
    retainedWords,
    wordEditDistance,
    wordErrorRate,
    punctuationMismatches,
    punctuationOpportunities,
    punctuationAccuracy,
    alignmentScore,
    fillerRemovedWords,
    correctedOriginalWords,
    correctedHumanWords,
    insertedWords,
    deletedNonFillerWords,
    changes,
  };
}

const LEARNING_PATCH_WORD = /[\p{L}\p{N}\p{M}$]+(?:['‘’`][\p{L}\p{N}\p{M}$]+)*/gu;

export function learningPatchPreservesWords(find: string, replace: string) {
  const words = (text: string) => Array.from(text.normalize("NFC").matchAll(LEARNING_PATCH_WORD),
    ([word]) => word.toLocaleLowerCase().replace(/[‘’`]/g, "'"));
  const findWords = words(find);
  return findWords.length > 0 && arraysEqual(findWords, words(replace));
}

// Check both edges together, including contractions, possessives and decomposed accents.
function cutsTranscriptWord(text: string, start: number, end: number) {
  for (const word of text.matchAll(LEARNING_PATCH_WORD)) {
    const wordEnd = word.index + word[0].length;
    if (word.index >= end) break;
    if ((word.index < start && start < wordEnd) || (word.index < end && end < wordEnd)) return true;
  }
  return false;
}

export function applyTranscriptLearningPatch(
  text: string,
  patch: { find: string; replace: string; category: "punctuation" | "correction" | "filler_removal" },
  rules: ReadonlyArray<{ changeType: string; find: string; replace: string }>,
): { text: string } | { reason: string; safetyViolation: boolean } {
  const { find, replace, category } = patch;
  if (!find || find.length > 180 || replace.length > 180) {
    return { reason: "patch_size_invalid", safetyViolation: false };
  }
  if (/[\n\r<>*_`]/.test(find) || /[\n\r<>*_`]/.test(replace)) {
    return { reason: "multiline_or_markup_not_allowed", safetyViolation: true };
  }
  const start = text.indexOf(find);
  if (start < 0 || text.indexOf(find, start + 1) >= 0) {
    return { reason: "find_must_occur_exactly_once", safetyViolation: false };
  }
  // Historical benchmark text doesn't distinguish a host paragraph from lyrics or a quote.
  // Only the source-aware deterministic cleanup can delete fillers in a delivered transcript.
  if (category === "filler_removal") {
    return { reason: "filler_removal_reserved_for_deterministic_cleanup", safetyViolation: true };
  }
  const end = start + find.length;
  const candidate = text.slice(0, start) + replace + text.slice(end);
  if (cutsTranscriptWord(text, start, end) || cutsTranscriptWord(candidate, start, start + replace.length)) {
    return { reason: "patch_splits_or_joins_word_at_boundary", safetyViolation: true };
  }
  if (category === "punctuation" && !learningPatchPreservesWords(find, replace)) {
    return { reason: "punctuation_patch_changed_words", safetyViolation: true };
  }
  if (category === "correction" && !rules.some((rule) =>
    rule.changeType === "correction" && rule.find === find && rule.replace === replace)) {
    return { reason: "word_correction_not_learned_from_human_reference", safetyViolation: true };
  }
  return { text: candidate };
}

export function learningPatchIsAllowedFillerRemoval(find: string, replace: string) {
  const comparison = compareTranscriptVersions(find, replace, {
    maxRemovalRatio: 1,
    maxCorrectionRatio: 0,
    maxCorrectionHunkWords: 0,
  });
  return comparison.insertedWords === 0 &&
    comparison.deletedNonFillerWords === 0 &&
    comparison.correctedOriginalWords === 0 &&
    comparison.fillerRemovedWords > 0;
}

function punctuationSignature(value: string) {
  const paragraphBreak = /\n\s*\n/.test(value) ? "¶" : "";
  return value
    .replace(/&(?:[a-z]+|#\d+|#x[\da-f]+);/gi, "")
    .replace(/[\s\p{L}\p{N}$]/gu, "")
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[–—]/g, "-") + paragraphBreak;
}

function isPlausibleTranscriptionCorrection(original: string[], human: string[]) {
  if (!original.length || !human.length) return false;
  const numberWords: Record<string, string> = {
    zero: "0",
    one: "1",
    two: "2",
    three: "3",
    four: "4",
    five: "5",
    six: "6",
    seven: "7",
    eight: "8",
    nine: "9",
    ten: "10",
  };
  const surface = (words: string[]) => words
    .map((word) => numberWords[word] || word)
    .join("")
    .replace(/[^\p{L}\p{N}]/gu, "");
  const left = surface(original);
  const right = surface(human);
  if (!left || !right || left === right) return true;
  const distance = boundedLevenshtein(left, right);
  const longest = Math.max(left.length, right.length);
  return distance <= 2 || distance / longest <= 0.5;
}

function boundedLevenshtein(left: string, right: string) {
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let leftIndex = 1; leftIndex <= left.length; leftIndex += 1) {
    const current = [leftIndex];
    for (let rightIndex = 1; rightIndex <= right.length; rightIndex += 1) {
      current[rightIndex] = Math.min(
        current[rightIndex - 1] + 1,
        previous[rightIndex] + 1,
        previous[rightIndex - 1] + (left[leftIndex - 1] === right[rightIndex - 1] ? 0 : 1),
      );
    }
    previous = current;
  }
  return previous[right.length];
}

function isAllowedFillerRemoval(words: string[]) {
  if (!words.length) return false;
  let cursor = 0;
  while (cursor < words.length) {
    const phrase = FILLER_PHRASE_WORDS
      .filter((candidate) => candidate.length <= words.length - cursor)
      .sort((left, right) => right.length - left.length)
      .find((candidate) => arraysEqual(candidate, words.slice(cursor, cursor + candidate.length)));
    if (!phrase) return false;
    cursor += phrase.length;
  }
  return true;
}

function myersWordDiff(original: TranscriptLearningWord[], human: TranscriptLearningWord[]): DiffOperation[] {
  const originalWords = original.map((word) => word.normalized);
  const humanWords = human.map((word) => word.normalized);
  const maximum = originalWords.length + humanWords.length;
  let frontier = new Map<number, number>([[1, 0]]);
  const trace: Array<Map<number, number>> = [];

  for (let distance = 0; distance <= maximum; distance += 1) {
    trace.push(new Map(frontier));
    const next = new Map(frontier);
    for (let diagonal = -distance; diagonal <= distance; diagonal += 2) {
      const down = frontier.get(diagonal + 1) ?? Number.NEGATIVE_INFINITY;
      const right = frontier.get(diagonal - 1) ?? Number.NEGATIVE_INFINITY;
      let x = diagonal === -distance || (diagonal !== distance && right < down) ? down : right + 1;
      if (!Number.isFinite(x)) x = 0;
      let y = x - diagonal;
      while (x < originalWords.length && y < humanWords.length && originalWords[x] === humanWords[y]) {
        x += 1;
        y += 1;
      }
      next.set(diagonal, x);
      if (x >= originalWords.length && y >= humanWords.length) {
        return backtrackMyers(trace, originalWords, humanWords, distance);
      }
    }
    frontier = next;
  }
  return [];
}

function backtrackMyers(trace: Array<Map<number, number>>, original: string[], human: string[], finalDistance: number) {
  let x = original.length;
  let y = human.length;
  const operations: DiffOperation[] = [];

  for (let distance = finalDistance; distance >= 0; distance -= 1) {
    const frontier = trace[distance];
    const diagonal = x - y;
    const down = frontier.get(diagonal + 1) ?? Number.NEGATIVE_INFINITY;
    const right = frontier.get(diagonal - 1) ?? Number.NEGATIVE_INFINITY;
    const previousDiagonal = diagonal === -distance || (diagonal !== distance && right < down)
      ? diagonal + 1
      : diagonal - 1;
    const previousX = frontier.get(previousDiagonal) ?? 0;
    const previousY = previousX - previousDiagonal;

    while (x > previousX && y > previousY) {
      operations.push({ type: "equal", originalIndex: x - 1, humanIndex: y - 1 });
      x -= 1;
      y -= 1;
    }
    if (distance === 0) break;
    if (x === previousX) {
      operations.push({ type: "insert", humanIndex: y - 1 });
      y -= 1;
    } else {
      operations.push({ type: "delete", originalIndex: x - 1 });
      x -= 1;
    }
  }

  return operations.reverse();
}

function diffHunks(operations: DiffOperation[]) {
  const hunks: DiffHunk[] = [];
  let active: DiffHunk | undefined;
  for (const operation of operations) {
    if (operation.type === "equal") {
      if (active) hunks.push(active);
      active = undefined;
      continue;
    }
    active ||= { deleted: [], inserted: [] };
    if (operation.type === "delete" && operation.originalIndex !== undefined) active.deleted.push(operation.originalIndex);
    if (operation.type === "insert" && operation.humanIndex !== undefined) active.inserted.push(operation.humanIndex);
  }
  if (active) hunks.push(active);
  return hunks;
}

function decodeHtmlEntities(value: string) {
  const named: Record<string, string> = {
    amp: "&",
    quot: '"',
    apos: "'",
    "#39": "'",
    lt: "<",
    gt: ">",
    nbsp: " ",
    ndash: "–",
    mdash: "—",
    hellip: "…",
  };
  return value.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (entity, name: string) => {
    const lower = name.toLocaleLowerCase();
    if (named[lower] !== undefined) return named[lower];
    if (lower.startsWith("#x")) return String.fromCodePoint(Number.parseInt(lower.slice(2), 16));
    if (lower.startsWith("#")) return String.fromCodePoint(Number.parseInt(lower.slice(1), 10));
    return entity;
  });
}

function arraysEqual(left: string[], right: string[]) {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

export interface TranscriptLearningPatch {
  blockId: string;
  find: string;
  replace: string;
  category: "correction" | "filler_removal" | "punctuation";
  reason?: string;
  confidence?: number;
}

export function parseTranscriptLearningPatches(value: string, maxPatches: number): TranscriptLearningPatch[] {
  const cleaned = value.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "");
  const result = JSON.parse(cleaned);
  if (!Array.isArray(result?.patches)) throw new Error("Proofreader response is missing the patches array");
  const patches: TranscriptLearningPatch[] = [];
  for (const item of result.patches) {
    if (!item || typeof item.blockId !== "string" || !item.blockId.trim() ||
        typeof item.find !== "string" || !item.find || typeof item.replace !== "string" ||
        !["correction", "filler_removal", "punctuation"].includes(item.category)) {
      throw new Error("Proofreader returned a malformed patch");
    }
    if (patches.length < maxPatches) {
      patches.push({
        blockId: item.blockId,
        category: item.category,
        find: item.find,
        replace: item.replace,
        reason: typeof item.reason === "string" ? item.reason : undefined,
        confidence: typeof item.confidence === "number" ? Math.min(1, Math.max(0, item.confidence)) : undefined,
      });
    }
  }
  return patches;
}
