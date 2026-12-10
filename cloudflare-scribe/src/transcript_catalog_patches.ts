import type { MusicReference } from "./transcript_music_catalog";

type Proposal = { find: string; replace: string; occurrences?: "first" | "all" | number };
type Edit = { offset: number; find: string; replace: string; kind: MusicReference["kind"]; reason: string };

function letters(text: string) {
  return text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/\$/g, "s")
    .replace(/&|\//g, "and").replace(/[^\p{L}\p{N}]/gu, "");
}

// Limit homophones to complete words. A second, distinctive word must agree.
function pronunciation(word: string) {
  return letters(word).replace(/^wr/, "r").replace(/(?:ights?|ites?)$/, "it");
}

function similarSpokenName(find: string, name: string) {
  const left = letters(find), right = letters(name);
  if (left.length < 6 || right.length < 6) return false;
  if (left === right) return true;
  const first = find.match(/[\p{L}\p{N}]+/gu) || [];
  const second = name.match(/[\p{L}\p{N}]+/gu) || [];
  return first.length > 1 && first.length === second.length
    && first.some((word, i) => word.length >= 4 && letters(word) === letters(second[i]) && !/^(?:this|that|with|from|your|have|will|what|when|then|into|over)$/i.test(word))
    && first.every((word, i) => pronunciation(word) === pronunciation(second[i]));
}

// A model proposal supplies the heard spelling. The video or catalog must
// independently name one entity, and the occurrence must read as a name.
export function applyCatalogPatchProposals(text: string, patches: readonly Proposal[], references: readonly MusicReference[]) {
  const edits = new Map<number, Edit>();
  const conflicts = new Set<number>();
  const repeated = new Map<string, number>();
  for (const patch of patches.slice(0, 80)) {
    if (patch.occurrences !== "first") continue;
    const key = JSON.stringify([patch.find, patch.replace]);
    repeated.set(key, 1 + (repeated.get(key) || 0));
  }
  const seen = new Set<string>();
  for (const {find, replace, occurrences} of patches.slice(0, 80)) {
    const key = JSON.stringify([find, replace]);
    if (seen.has(key)) continue;
    seen.add(key);
    if (!find || find.length > 110 || replace.length > 110 || /[<>"*_\n\r]/u.test(find + replace)) continue;
    if (find.toLowerCase() === replace.toLowerCase() || !similarSpokenName(find, replace)) continue;
    if ((find.match(/['’]s\b/gi) || []).length !== (replace.match(/['’]s\b/gi) || []).length) continue;
    const refs = references.filter(ref => ref.name === replace);
    if (!refs.length || new Set(refs.map(ref => ref.kind + "/" + (ref.artist || "").toLowerCase())).size !== 1) continue;
    const {kind} = refs[0];
    let escaped = find.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "[ \\t]+");
    // Whisper can break a hyphenated word across two text blocks. Only bridge
    // that break for a verified single-word track on the identified release.
    if (kind === "track" && refs.some(ref => ref.origin === "musicbrainz_release")
        && /^\p{L}+-\p{L}+$/u.test(find) && /^\p{L}+$/u.test(replace) && letters(find) === letters(replace)) {
      escaped = escaped.replace("-", "-[ \\t]*(?:\\r?\\n[ \\t]*){0,2}");
    }
    const pattern = new RegExp(`(?<![\\p{L}\\p{N}\\p{M}$])${escaped}(?![\\p{L}\\p{N}\\p{M}$])`, "gu");
    let remaining = occurrences === "all" ? 20 : typeof occurrences === "number" ? Math.min(20, occurrences) : 1;
    // Some model responses request "first" once for each separate mention of
    // the headlining artist. Any additional use must have its own music cue.
    let extra = kind === "artist" && refs.some(ref => ref.origin === "video_review")
      ? Math.min(19, (repeated.get(key) || 1) - 1) : 0;
    for (const match of text.matchAll(pattern)) {
      if (remaining <= 0 && extra <= 0) break;
      const offset = match.index, heard = match[0];
      const before = text.slice(Math.max(0, offset - 75), offset);
      const after = text.slice(offset + heard.length, offset + heard.length + 75);
      const possessiveMusic = /^[’']s\s+(?:[\p{L}-]+\s+){0,3}(?:albums?|tracks?|songs?|records?|music|catalog|discography)\b/iu.test(after);
      const artistContext = possessiveMusic || /^\s+(?:albums?|tracks?|songs?|records?|fans|catalog|discography|faves)\b/i.test(after)
        || (/\bAnthony Fantano[,]?\s+$/i.test(before) && /^,?\s+forever\b/i.test(after));
      if (/^[’']s\b/i.test(after) && !(extra > 0 && possessiveMusic)) continue;
      if (remaining <= 0 && !artistContext) continue;
      const cued = kind === "artist" ? /\b(?:from|by|rapper|singer|artist|producer|band|featuring)\s+$/i.test(before)
        : kind === "track" ? /\b(?:track|single|song|opener|closer|cut)(?:\s+(?:called|titled))?[,\s"“]+$/i.test(before)
        : /\b(?:record|album|project|EP|mixtape)(?:\s+(?:called|titled))?[,\s"“]+$/i.test(before);
      // Explicit attribution to a different performer is grounds to abstain.
      if (kind !== "artist" && refs[0].artist && /^["”]?,?\s+by\s+/i.test(after)
        && !after.replace(/^["”]?,?\s+by\s+/i, "").toLowerCase().startsWith(refs[0].artist.toLowerCase())) continue;
      const properWords = heard.match(/(?<![\p{L}\p{N}])\p{Lu}[\p{L}\p{N}]*/gu) || [];
      if (!cued && (properWords.length < 2 || !refs.some(ref => ref.origin !== "musicbrainz_catalog")
          && !properWords.some(word => word.length >= 5))) continue;
      let span = heard;
      if (/[.!?]$/.test(replace) && /^[.!?]/.test(after)) {
        if ((after[0] !== "." && !replace.endsWith(after[0])) || /^[.!?]{2}/.test(after)) continue;
        span += after[0];
      }
      if (remaining > 0) remaining--;
      else extra--;
      const existing = edits.get(offset);
      if (existing && (existing.find !== span || existing.replace !== replace)) conflicts.add(offset);
      edits.set(offset, {offset, find: span, replace, kind, reason: "model_proposal_verified_by_video_or_catalog"});
    }
  }
  const ordered = [...edits.values()].sort((a,b) => a.offset - b.offset);
  const applied = ordered.filter((item, i) => !conflicts.has(item.offset)
    && !(i && ordered[i-1].offset + ordered[i-1].find.length > item.offset)
    && !(ordered[i+1] && item.offset + item.find.length > ordered[i+1].offset));
  let corrected = text;
  for (const edit of [...applied].reverse()) corrected = corrected.slice(0, edit.offset) + edit.replace + corrected.slice(edit.offset + edit.find.length);
  return {text: corrected, applied};
}
