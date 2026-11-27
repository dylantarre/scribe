import { changesSpokenTitleWords, presentationOnlyTitleDifference } from "./transcript_title_spelling.ts";
import type { MusicReference } from "./transcript_music_catalog.ts";

type Change = { offset: number; find: string; replace: string; kind: MusicReference["kind"]; reason: string };
const words = /[\p{L}\p{M}\p{N}]+(?:['’][\p{L}\p{M}\p{N}]+)*|[&$]/gu;
const fold = (v: string) =>
  v
    .normalize("NFKD")
    .toLowerCase()
    .replace(/\p{M}/gu, "")
    .replace(/['’]/g, "")
    .replace(/[^\p{L}\p{N}$]+/gu, " ")
    .trim();
const compact = (v: string) => fold(v).replace(/ /g, "");
const sounds = (s: string) =>
  compact(s)
    .replace(/\$/g, "s")
    .replace(/ph/g, "f")
    .replace(/ck|qu/g, "k")
    .replace(/c(?=[ei])/g, "s")
    .replace(/c/g, "k")
    .replace(/z/g, "s")
    .replace(/d/g, "t")
    .replace(/[aeiouy]/g, "")
    .replace(/(.)\1+/g, "$1");
const esc = (v: string) => v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function editDistance(a: string, b: string) {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 0; i < a.length; i++) {
    const next = [i + 1];
    for (let j = 0; j < b.length; j++)
      next.push(Math.min(prev[j + 1] + 1, next[j] + 1, prev[j] + Number(a[i] !== b[j])));
    prev = next;
  }
  return prev[b.length];
}
function recognizablyHeard(heard: string, target: string, partner: boolean) {
  const a = compact(heard),
    b = compact(target);
  if (a.length < 3 || b.length < 3 || a.length > 70 || b.length > 70) return false;
  if ((a.startsWith(b) || b.startsWith(a)) && Math.abs(a.length - b.length) >= 3) return false;
  const h = sounds(heard),
    t = sounds(target);
  return (
    a === b ||
    editDistance(a, b) <= Math.max(1, Math.floor(Math.min(a.length, b.length) * (partner ? 0.35 : 0.23))) ||
    (h.length >= 3 && h === t && Math.min(a.length, b.length) / Math.max(a.length, b.length) > 0.55)
  );
}
const role: Record<MusicReference["kind"], RegExp> = {
  artist:
    /\b(?:music from|tracks? from|song by|shout[ -]?out to|fans of|featuring|features|artist|rapper|band|producer|singer|musician|from|by)\s*[,:"“]?\s*$/i,
  track: /\b(?:song|track|single|opener|closer|cut)(?:\s+(?:called|named|titled))?\s*[,:"“]?\s*$/i,
  release: /\b(?:album|record|project|mixtape|ep|lp|release)(?:\s+(?:called|named|titled))?\s*[,:"“]?\s*$/i,
};
const afterRole: Record<MusicReference["kind"], RegExp> = {
  artist: /^\s+(?:album|band|fans|discography|catalog|record|track)\b/i,
  track: /^["”]?,?\s+(?:track|song|single|features|featuring)\b/i,
  release: /^["”]?,?\s+(?:album|EP|mixtape|record|project)\b/i,
};
function includesName(text: string, name: string) {
  const n = fold(name);
  return n.length >= 4 && (" " + fold(text) + " ").includes(" " + n + " ");
}
export function applyCitedMentions(text: string, input: unknown, references: readonly MusicReference[]) {
  const edits: Change[] = [],
    rejected: { find: string; name: string; reason: string }[] = [];
  if (!Array.isArray(input)) return { text, applied: edits, rejected };
  for (const raw of input.slice(0, 45)) {
    if (!raw || typeof raw !== "object") continue;
    const { kind, find, name, context } = raw as Record<string, unknown>;
    if (
      (kind !== "artist" && kind !== "release" && kind !== "track") ||
      typeof find !== "string" ||
      typeof name !== "string" ||
      typeof context !== "string"
    )
      continue;
    if (
      !find ||
      find === name ||
      /[*<>\r\n]/.test(find + name) ||
      find.length > 100 ||
      name.length > 100 ||
      context.length > 420 ||
      context.length < find.length + 12
    )
      continue;
    const stop = (reason: string) => rejected.push({ find, name, reason });
    const matching = references.filter((r) => r.kind === kind && fold(r.name) === fold(name));
    const surfaces = new Set(matching.map((r) => r.name));
    if (surfaces.size !== 1) {
      stop("credit_missing_or_conflicting");
      continue;
    }
    const target = matching[0].name;
    if (kind !== "artist" && changesSpokenTitleWords(find, target)) {
      stop("unspoken_title_function_word");
      continue;
    }
    if (kind !== "artist" && presentationOnlyTitleDifference(find, target)) continue;
    if (find === target || (find.toLowerCase() === target.toLowerCase() && !/[a-z][A-Z]/.test(target)))
      continue;
    if (/[<>]/.test(target) || (/^(?:[.…!?])|[.!?…]$/.test(target) && /[.!?…]$/.test(find))) continue;
    const pos = text.indexOf(context),
      local = context.indexOf(find);
    if (pos < 0 || pos !== text.lastIndexOf(context) || local < 0 || local !== context.lastIndexOf(find)) {
      stop("context_not_unique");
      continue;
    }
    const offset = pos + local,
      end = offset + find.length;
    const before = text.slice(Math.max(0, offset - 140), offset),
      after = text.slice(end, end + 140);
    if (/[\p{L}\p{M}\p{N}$]$/u.test(before) || /^[\p{L}\p{M}\p{N}$]/u.test(after) || /^[’']s\b/i.test(after))
      continue;
    if (
      /\b(?:Tano|Fantano)\s+here\b/i.test(before.slice(-45) + " " + after.slice(0, 28)) ||
      /(?:^|[,.!?]\s+)Anthony\s*$/i.test(before)
    )
      continue;
    const tails = target.match(words) || [],
      head = find.match(words) || [];
    if (!tails.length || !head.length) continue;
    const trailing = fold(after);
    if (
      tails.length > head.length &&
      (compact(target).startsWith(compact(find)) ||
        tails
          .slice(1)
          .some((_, i) => (" " + trailing + " ").startsWith(" " + fold(tails.slice(i + 1).join(" ")) + " ")))
    )
      continue;
    if (/\d$/.test(target) && !/\d|\b(?:one|two|three|four|five|six|seven|eight|nine|ten)\b/i.test(find))
      continue;
    const others =
      kind === "artist"
        ? references
            .filter((r) => r.kind !== "artist" && r.artist && fold(r.artist) === fold(target))
            .map((r) => r.name)
        : matching.map((r) => r.artist || "").filter(Boolean);
    const neighborhood = context.slice(0, local) + " " + context.slice(local + find.length);
    const partner = others.some((other) => includesName(neighborhood, other));
    const cue = role[kind].test(before) || afterRole[kind].test(after);
    if (!partner && !cue) {
      stop("no_local_credit_cue");
      continue;
    }
    if (!recognizablyHeard(find, target, partner)) {
      stop("unsupported_spoken_form");
      continue;
    }
    // A same-sentence credit cannot override an explicit credit to another artist.
    if (
      kind !== "artist" &&
      /^["”]?,?\s+by\s+/i.test(after) &&
      !others.some((a) =>
        new RegExp('^["”]?,?\\s+by\\s+' + esc(a) + "(?:$|[^\\p{L}\\p{N}])", "iu").test(after),
      )
    )
      continue;
    if (
      /^[\p{Ll} ]+$/u.test(find) &&
      !partner &&
      head.length === 1 &&
      !/\b(?:rapper|artist|song|track|album|record|band)\s*[,:"“]?\s*$/i.test(before)
    )
      continue;
    let span = find;
    if (/[.!?]$/.test(target) && /^[.!?]/.test(after)) {
      if ((after[0] !== "." && !target.endsWith(after[0])) || /^[.!?]{2}/.test(after)) continue;
      span += after[0];
    }
    edits.push({
      offset,
      find: span,
      replace: target,
      kind,
      reason: partner
        ? "model_cited_span_with_local_credit"
        : "model_cited_span_with_verified_credit_and_role",
    });
  }
  const unique = [...new Map(edits.map((e) => [JSON.stringify(e), e])).values()].sort(
    (a, b) => a.offset - b.offset,
  );
  const applied = unique.filter(
    (e, i) =>
      !unique.some(
        (r, j) => i !== j && e.offset < r.offset + r.find.length && r.offset < e.offset + e.find.length,
      ),
  );
  let cursor = 0,
    out = "";
  for (const e of applied) {
    out += text.slice(cursor, e.offset) + e.replace;
    cursor = e.offset + e.find.length;
  }
  return { text: out + text.slice(cursor), applied, rejected };
}
