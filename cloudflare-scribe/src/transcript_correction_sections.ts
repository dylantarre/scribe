export interface CorrectionSection {
  start: number;
  end: number;
  words: number;
  before: string;
  after: string;
}

// The section boundaries are UTF-16 offsets into the exact ASR string.
// Each character belongs to one section, including whitespace and punctuation.
export function correctionSections(text: string, maxWords: number): CorrectionSection[] {
  const threshold = Number.isFinite(maxWords) && maxWords >= 1 ? Math.floor(maxWords) : 4500;
  const words = Array.from(text.matchAll(/[\p{L}\p{M}\p{N}$]+(?:[’'`][\p{L}\p{M}\p{N}]+)*/gu));
  if (words.length <= threshold)
    return [{ start: 0, end: text.length, words: words.length, before: "", after: "" }];

  const limit = Math.min(threshold, 1000);
  const count = Math.ceil(words.length / limit);
  const result: CorrectionSection[] = [];
  let first = 0;
  let start = 0;
  for (let left = count; left > 1; left--) {
    const remaining = words.length - first;
    const ideal = first + Math.ceil(remaining / left);
    const radius = Math.min(150, Math.floor(limit / 8));
    const low = Math.max(first + 1, words.length - (left - 1) * limit, ideal - radius);
    const high = Math.min(first + limit, words.length - left + 1, ideal + radius);
    let end = words[ideal].index;
    let next = ideal;
    let best = -Infinity;
    for (let i = low; i <= high; i++) {
      const previous = words[i - 1];
      const gapStart = previous.index + previous[0].length;
      const gap = text.slice(gapStart, words[i].index);
      const lastSpace = /\s+(?=\S*$)/u.exec(gap);
      const paragraph = /\r?\n[ \t]*(?:\r?\n[ \t]*)+/u.exec(gap);
      const separator = paragraph || lastSpace;
      const rank = paragraph ? 3 : /[.!?…]["'’”)]*\s/u.test(gap) ? 2 : lastSpace ? 1 : 0;
      const score = rank * (2 * radius + 1) - Math.abs(i - ideal);
      if (score > best) {
        best = score;
        next = i;
        end = separator ? gapStart + separator.index + separator[0].length : words[i].index;
      }
    }
    result.push({ start, end, words: next - first, before: "", after: "" });
    start = end;
    first = next;
  }
  result.push({ start, end: text.length, words: words.length - first, before: "", after: "" });
  for (const section of result) {
    // Cut at whitespace so a partial name is not presented as an independent name.
    section.before = text.slice(Math.max(0, section.start - 300), section.start).replace(/^\S+\s*/, "");
    section.after = text.slice(section.end, section.end + 300).replace(/\s*\S+$/, "");
  }
  return result;
}

export function sectionPromptContext(section: CorrectionSection) {
  if (!section.before && !section.after) return "";
  return `The <transcript> below is the only editable passage. Use the neighboring context only to identify who or what is being discussed. Copy every heard span and any quoted citation from <transcript> only. Count occurrences within that passage.
Previous context (read only): ${section.before}
Following context (read only): ${section.after}

`;
}

export interface StageChanges<T extends { offset: number }> {
  inputLength: number;
  applied: readonly T[];
}

// Offsets from different stages refer to different versions of the transcript.
// Advance by the earlier sections' input lengths for THIS stage, not raw ASR lengths.
export function wholeTranscriptEdits<T extends { offset: number }>(stages: StageChanges<T>[]) {
  let base = 0;
  return stages.flatMap((stage, i) => {
    const events = stage.applied.map((edit) =>
      stages.length === 1
        ? edit
        : {
            ...edit,
            offset: base + edit.offset,
            section: i + 1,
          },
    );
    base += stage.inputLength;
    return events;
  });
}

interface OffsetEdit {
  offset: number;
  find: string;
  replace: string;
}

// Only accept an additional seam correction when neither side independently
// yields that edit. Quotes supplied by a model never enter this verification.
export function correctSectionBoundaries<T extends OffsetEdit>(
  parts: readonly string[],
  verify: (text: string) => { applied: readonly T[] },
) {
  const merged = parts.join("");
  const possible = new Map<string, T>();
  let end = 0;
  const key = (edit: OffsetEdit) => JSON.stringify([edit.offset, edit.find, edit.replace]);
  for (let i = 0; i + 1 < parts.length; i++) {
    end += parts[i].length;
    const left = parts[i].slice(-1100),
      right = parts[i + 1].slice(0, 1100);
    const begin = end - left.length;
    const found = verify(left + right).applied;
    if (!found.length) continue;
    const local = new Set([
      ...verify(left).applied.map((e) => key(e)),
      ...verify(right).applied.map((e) => key({ ...e, offset: e.offset + left.length })),
    ]);
    for (const e of found) {
      if (local.has(key(e))) continue;
      const global = { ...e, offset: begin + e.offset };
      if (merged.slice(global.offset, global.offset + e.find.length) === e.find)
        possible.set(key(global), global);
    }
  }
  const edits = [...possible.values()].sort((a, b) => a.offset - b.offset);
  const applied = edits.filter(
    (e, i) =>
      !edits.some(
        (other, j) =>
          i !== j && e.offset < other.offset + other.find.length && other.offset < e.offset + e.find.length,
      ),
  );
  let text = merged;
  for (const e of [...applied].reverse())
    text = text.slice(0, e.offset) + e.replace + text.slice(e.offset + e.find.length);
  return { text, applied };
}
