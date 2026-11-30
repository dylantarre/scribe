import type { MusicReference } from "./transcript_music_catalog.ts";
import { changesSpokenTitleWords } from "./transcript_title_spelling.ts";

type Word = { key: string; start: number; end: number };
type Span = { first: number; last: number };
type Proposal = { find: string; replace: string };
type RankedEdit = {
  offset: number;
  find: string;
  replace: string;
  kind: "artist" | "track";
  reason: string;
  rank?: number;
  sourceUrl: string;
};
type Candidate = RankedEdit & { distance: number };
const tokens = /[\p{L}\p{M}\p{N}]+/gu;
const fold = (s: string) => s.normalize("NFKD").toLowerCase().replace(/\p{M}/gu, "");
const keys = (s: string) => (s.match(tokens) || []).map(fold);
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const releaseYear = /^\s+from\s+(?:18|19|20)\d{2}[.!?]\s+$/iu;
const bridge = /^[\s.,:!?"“”‘’'–—-]*(?:(?:by|from|with|on|the (?:track|song)|['’]s)[\s.,:!?"“”‘’'–—-]*)?$/iu;
const ordinary =
  /^(?:this|that|there|here|what|when|where|why|which|for|the|and|but|love|home|time|live|song|track|band|music|yeah|no|yes|please|good|great|never|stop)$/i;

function distance(a: string, b: string) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 0; i < a.length; i++) {
    const next = [i + 1];
    for (let j = 0; j < b.length; j++) {
      next.push(Math.min(row[j + 1] + 1, next[j] + 1, row[j] + Number(a[i] !== b[j])));
    }
    row = next;
  }
  return row[b.length];
}

// Preserve input paragraph separators when a canonical word boundary corresponds to the split.
function preserveBreaks(source: string, target: string) {
  const old = [...source.matchAll(tokens)],
    corrected = [...target.matchAll(tokens)];
  let result = target;
  for (let i = old.length - 1; i > 0; i--) {
    const gap = source.slice(old[i - 1].index + old[i - 1][0].length, old[i].index);
    const br = gap.match(/\r?\n(?:[ \t]*\r?\n)*/)?.[0];
    if (!br) continue;
    const dest = corrected.length - (old.length - i);
    if (dest <= 0 || dest >= corrected.length) continue;
    if (old.length !== corrected.length && fold(old[i][0]) !== fold(corrected[dest][0])) continue;
    const left = corrected[dest - 1].index + corrected[dest - 1][0].length,
      right = corrected[dest].index;
    if (/^\s+$/u.test(target.slice(left, right))) result = result.slice(0, left) + br + result.slice(right);
  }
  return result;
}

function matchRankedList(
  text: string,
  list: readonly MusicReference[],
  proposals: readonly Proposal[],
  creditedNames: Set<string>,
) {
  const applied: RankedEdit[] = [];
  if (!list.length || list.length > 200) return applied;
  const words: Word[] = [...text.matchAll(tokens)].map((m) => ({
    key: fold(m[0]),
    start: m.index,
    end: m.index + m[0].length,
  }));
  const starts = new Map<string, number[]>();
  words.forEach((w, i) => {
    const values = starts.get(w.key);
    if (values) values.push(i);
    else starts.set(w.key, [i]);
  });
  const exact = (name: string): Span[] => {
    const terms = keys(name);
    if (!terms.length || (terms.length === 1 && (terms[0].length < 4 || ordinary.test(terms[0])))) return [];
    return (starts.get(terms[0]) || [])
      .filter((i) => terms.every((t, j) => words[i + j]?.key === t))
      .map((first) => ({ first, last: first + terms.length - 1 }));
  };
  const entries = list.map((ref) => ({
    title: ref.name,
    artist: ref.artist!,
    sourceUrl: ref.sourceUrl!,
    rank: ref.rank,
    trackHits: exact(ref.name),
    artistHits: exact(ref.artist!),
  }));
  const candidates: Candidate[] = [];
  const proposed = new Set(
    proposals
      .slice(0, 250)
      .filter((p) => typeof p?.find === "string" && typeof p?.replace === "string")
      .map((p) => keys(p.find).join(" ") + "\n" + keys(p.replace).join(" ")),
  );

  function consider(
    first: number,
    last: number,
    target: string,
    kind: RankedEdit["kind"],
    source: (typeof entries)[number],
    reason: string,
  ) {
    if (first < 0 || last >= words.length || first > last) return;
    const a = words.slice(first, last + 1).map((w) => w.key),
      b = keys(target);
    const left = a.join(""),
      right = b.join("");
    if (
      a.join(" ") === b.join(" ") ||
      Math.min(left.length, right.length) < 4 ||
      Math.max(left.length, right.length) > 80 ||
      a[0][0] !== b[0]?.[0]
    )
      return;
    if (a.length === 1 && ordinary.test(a[0])) return;
    if (creditedNames.has(kind + "\n" + a.join(" "))) return;
    if (keys(target.replace(/&/gu, " and ")).join(" ") === a.join(" ")) return;
    if (a.some((word, j) => j > 0 && word === a[j - 1]) || b.some((word, j) => j > 0 && word === b[j - 1]))
      return;
    // A shorter mention or a completed name followed by unrelated words already expresses its own meaning.
    const one = a.join(" "),
      two = b.join(" ");
    if (
      one.startsWith(two + " ") ||
      two.startsWith(one + " ") ||
      one.endsWith(" " + two) ||
      two.endsWith(" " + one)
    )
      return;
    const start = words[first].start,
      end = words[last].end,
      find = text.slice(start, end);
    if (find.length > 115 || /[^\p{L}\p{M}\p{N}\s.'’!?&-]/u.test(find) || /[!?].*\S/su.test(find)) return;
    if (kind === "track" && changesSpokenTitleWords(find, target)) return;
    if (first && words[first - 1].key === a[0] && !/[.!?]/.test(text.slice(words[first - 1].end, start)))
      return;
    const common = a.filter((t) => t.length >= 4 && !ordinary.test(t) && b.includes(t));
    const cutoff = Math.min(
      4,
      Math.max(1, Math.floor(Math.min(left.length, right.length) * (common.length ? 0.32 : 0.22))),
    );
    if (Math.abs(left.length - right.length) > cutoff) return;
    const d = distance(left, right);
    if (d > cutoff || (a.length !== b.length && !common.length && left !== right)) return;
    if (a.length === b.length && a.length > 1 && !common.length && a.some((t, i) => t[0] !== b[i][0])) return;
    const replacement = preserveBreaks(find, target);
    candidates.push({
      offset: start,
      find,
      replace: replacement,
      kind,
      sourceUrl: source.sourceUrl,
      rank: source.rank,
      reason,
      distance: d,
    });
  }

  function nextTo(hit: Span, target: string, kind: RankedEdit["kind"], source: (typeof entries)[number]) {
    const n = keys(target).length;
    if (!n || n > 12) return;
    for (let gap = 0; gap <= 2; gap++) {
      for (const direction of [-1, 1]) {
        const edge = direction === -1 ? hit.first - gap - 1 : hit.last + gap + 1;
        if (edge < 0 || edge >= words.length) continue;
        const join =
          direction === -1
            ? text.slice(words[edge].end, words[hit.first].start)
            : text.slice(words[hit.last].end, words[edge].start);
        if (
          join.length > 20 ||
          !(bridge.test(join) || (kind === "artist" && direction === 1 && releaseYear.test(join)))
        )
          continue;
        for (let len = Math.max(1, n - 1); len <= n + 2; len++) {
          const first = direction === -1 ? edge - len + 1 : edge,
            last = direction === -1 ? edge : edge + len - 1;
          if (first < 0 || last >= words.length) continue;
          const utteranceStart = Math.min(words[first].start, words[hit.first].start);
          const prior = text.slice(Math.max(0, utteranceStart - 54), utteranceStart);
          if (
            utteranceStart &&
            /[\p{L}\p{N}]/u.test(prior) &&
            !/[.!?\n][\s"'“”]*$/u.test(prior) &&
            !/(?:\b(?:by|from|track|song|single|play|playing|featuring|than|with)|[:,;])\s*$/iu.test(prior)
          )
            continue;
          consider(first, last, target, kind, source, "adjacent_ranked_artist_and_track");
        }
      }
    }
  }
  for (let i = 0; i < entries.length; i++) {
    const row = entries[i];
    const ambiguousTitle = entries.some(
      (other) =>
        other.title.toLowerCase() === row.title.toLowerCase() &&
        other.artist.toLowerCase() !== row.artist.toLowerCase(),
    );
    if (!ambiguousTitle) for (const hit of row.trackHits) nextTo(hit, row.artist, "artist", row);
    for (const hit of row.artistHits) nextTo(hit, row.title, "track", row);
    const previous = entries[i - 1],
      next = entries[i + 1],
      title = keys(row.title),
      artist = keys(row.artist);
    if (!previous || !next || title.length < 2 || ordinary.test(title[0]) || title[0].length < 4) continue;
    if (
      row.rank !== undefined &&
      (Math.abs((previous.rank ?? 0) - row.rank) !== 1 ||
        Math.abs((next.rank ?? 0) - row.rank) !== 1 ||
        previous.rank === next.rank)
    )
      continue;
    // A pair of neighboring ranked entries restricts this branch to the passage about this particular song.
    for (const first of starts.get(title[0]) || []) {
      if (
        !previous.trackHits.some((h) => h.last < first && first - h.last <= 100) ||
        !next.trackHits.some((h) => h.first > first && h.first - first <= 100)
      )
        continue;
      for (let len = title.length; len <= title.length + 1 && first + len <= words.length; len++) {
        const last = first + len - 1,
          heard = words
            .slice(first, last + 1)
            .map((w) => w.key)
            .join(" ");
        const after = text.slice(words[last].end, words[last].end + 65);
        const namedPerformer =
          artist.length > 1 &&
          artist[0].length >= 4 &&
          !ordinary.test(artist[0]) &&
          new RegExp(
            `^[.!?,\\s]*(?:(?:okay|yeah|yes)[.!?,\\s]+)?(?:from|by)\\s+${escape(artist[0])}(?=[.!?,]|$)`,
            "iu",
          ).test(after);
        const cue = /\b(?:song|track|cut|titled|called|up next|next up|next)[:,\s"“]+$/iu.test(
          text.slice(Math.max(0, words[first].start - 40), words[first].start),
        );
        if (namedPerformer || (cue && proposed.has(heard + "\n" + title.join(" ")))) {
          consider(first, last, row.title, "track", row, "ranked_neighbors_and_attributed_song");
        }
      }
    }
  }
  candidates.sort((a, b) => a.distance - b.distance || a.find.length - b.find.length || a.offset - b.offset);
  for (const candidate of candidates) {
    const end = candidate.offset + candidate.find.length;
    if (
      candidates.some(
        (other) =>
          other.offset === candidate.offset &&
          other.find === candidate.find &&
          other.replace !== candidate.replace,
      ) ||
      applied.some((other) => candidate.offset < other.offset + other.find.length && other.offset < end)
    )
      continue;
    const { distance: _, ...edit } = candidate;
    applied.push(edit);
  }
  applied.sort((a, b) => a.offset - b.offset);
  return applied;
}

// An immediately repeated spelling can describe another song or album by the paired artist.
// Only use the original, already resolved credit as an anchor. A repeat cannot seed more repeats.
function pairedArtistRepeats(text: string, edits: readonly RankedEdit[]): RankedEdit[] {
  const artists = edits.filter((e) => e.kind === "artist" && e.reason === "adjacent_ranked_artist_and_track");
  const repeats: RankedEdit[] = [];
  for (const anchor of artists) {
    if (!/^[\p{L}\p{M}\p{N}]+(?:[ \t]+[\p{L}\p{M}\p{N}]+)*$/u.test(anchor.find)) continue;
    const heard = keys(anchor.find).join(" ");
    if (
      heard.length < 5 ||
      artists.some((other) => keys(other.find).join(" ") === heard && other.replace !== anchor.replace)
    )
      continue;

    const start = anchor.offset + anchor.find.length;
    let passage = text.slice(start, start + 180).split(/\r?\n[ \t]*\r?\n/u, 1)[0];
    const differentArtist = artists.find(
      (other) =>
        other.offset >= start && other.offset < start + passage.length && other.replace !== anchor.replace,
    );
    if (differentArtist) passage = passage.slice(0, differentArtist.offset - start);
    const spelling = anchor.find
      .trim()
      .split(/[ \t]+/u)
      .map(escape)
      .join("[ \\t]+");
    const pattern = new RegExp(
      `(?<![\\p{L}\\p{M}\\p{N}'’–-])(${spelling})(?=[ \\t]+(album|EP|LP|single|song|track|record)\\b)`,
      "giu",
    );
    for (const match of passage.matchAll(pattern)) {
      const after = passage.slice(match.index + match[0].length);
      if (/^[ \t]+album[ \t]+of[ \t]+/iu.test(after)) continue;
      if (/^(?:record|track|single)$/iu.test(match[2])) {
        const before = passage.slice(0, match.index);
        // These words can also be verbs or part of a non-musical compound.
        if (
          !/\b(?:best|favorite|favourite|latest|debut|studio|first|last|previous|new|greatest)\s+$/iu.test(
            before,
          ) ||
          !/^[ \t]+(?:record|track|single)[.,!?]/iu.test(after)
        )
          continue;
      }
      const offset = start + match.index;
      const overlapping = (other: RankedEdit) =>
        offset < other.offset + other.find.length && other.offset < offset + match[0].length;
      if (edits.some(overlapping) || repeats.some(overlapping)) continue;
      repeats.push({
        ...anchor,
        offset,
        find: match[0],
        reason: "nearby_repeated_ranked_artist_before_music_work",
      });
    }
  }
  return repeats;
}

export function applyRankedMentions(
  text: string,
  refs: readonly MusicReference[],
  proposals: readonly Proposal[] = [],
) {
  const sources = new Map<string, MusicReference[]>();
  const creditedNames = new Set<string>();
  for (const ref of refs) {
    if (
      ref.origin !== "linked_ranked_list" ||
      ref.kind !== "track" ||
      !ref.artist ||
      !ref.name ||
      !ref.sourceUrl
    )
      continue;
    const group = sources.get(ref.sourceUrl) ?? [];
    group.push(ref);
    sources.set(ref.sourceUrl, group);
    creditedNames.add("artist\n" + keys(ref.artist).join(" "));
    creditedNames.add("track\n" + keys(ref.name).join(" "));
  }
  const applied: RankedEdit[] = [];
  if (!sources.size || sources.size > 2) return { text, applied };
  const edits = [...sources.values()].flatMap((group) =>
    matchRankedList(text, group, proposals, creditedNames),
  );
  for (const edit of edits) {
    const ambiguous = edits.some(
      (other) =>
        other.sourceUrl !== edit.sourceUrl &&
        edit.offset < other.offset + other.find.length &&
        other.offset < edit.offset + edit.find.length &&
        (edit.offset !== other.offset || edit.find !== other.find || edit.replace !== other.replace),
    );
    if (!ambiguous && !applied.some((other) => other.offset === edit.offset && other.find === edit.find))
      applied.push(edit);
  }
  applied.sort((a, b) => a.offset - b.offset);
  applied.push(...pairedArtistRepeats(text, applied));
  applied.sort((a, b) => a.offset - b.offset);
  let result = text;
  for (const edit of [...applied].reverse())
    result = result.slice(0, edit.offset) + edit.replace + result.slice(edit.offset + edit.find.length);
  return { text: result, applied };
}
