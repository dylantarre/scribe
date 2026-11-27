export interface TranscriptReferenceEntity {
  kind: "artist" | "track" | "release";
  name: string;
  artist?: string;
}

interface EntityChange {
  offset: number;
  find: string;
  replace: string;
  kind: TranscriptReferenceEntity["kind"];
  reason: string;
}

const words = /[\p{L}\p{M}\p{N}]+(?:['’][\p{L}\p{M}\p{N}]+)*|&/gu;
const minor = new Set("a an and are as at be by for from has he her here his i in is it its me my of on or our out she so that the their them they this to us was we what when with you your".split(" "));

function fold(value: string) {
  return value.normalize("NFKD").toLowerCase().replace(/\p{M}/gu, "").replace(/&/g, "and").replace(/[^\p{L}\p{N}]/gu, "");
}

function oneLetterApart(left: string, right: string) {
  if (Math.abs(left.length - right.length) > 1) return false;
  let a = 0;
  let b = 0;
  let edits = 0;
  while (a < left.length && b < right.length) {
    if (left[a] === right[b]) {
      a++;
      b++;
      continue;
    }
    if (++edits > 1) return false;
    if (left.length >= right.length) a++;
    if (right.length >= left.length) b++;
  }
  return edits + (left.length - a) + (right.length - b) === 1;
}

const trackCue = /\b(?:track|song|single|closer|opener|cut)(?:\s+(?:called|titled|named|entitled))?\s*[:,]?\s*["“]?$/i;
const releaseCue = /\b(?:album|record|EP|LP|mixtape|project|release)(?:\s+(?:called|titled|named|entitled))?\s*[:,]?\s*["“]?$/i;

function artistCue(before: string, after: string) {
  return /\b(?:artist|band|rapper|singer|producer|featuring|feat\.?|ft\.?|from|by)\s+$/i.test(before) ||
    /^\s+(?:album|record|EP|LP|track|song|single|project|fans|catalog|discography)\b/i.test(after) ||
    (/\bAnthony Fantano[,]?\s+$/i.test(before) && /^,?\s+forever\b/i.test(after));
}

// A nearby explicit credit supersedes the video's general association. If a
// title is credited to somebody else, leave that occurrence to the writer.
function otherArtist(before: string, after: string, artist: string | undefined) {
  if (!artist) return false;
  const byline = /^["”]?,?\s+by\s+(?:the\s+)?(.+)/i.exec(after);
  if (byline) {
    const expected = artist.replace(/^the\s+/i, "");
    const length = (expected.match(words) || []).length;
    const leading = (byline[1].match(words) || []).slice(0, length).join(" ");
    if (fold(leading) !== fold(expected)) return true;
  }
  const namedReview = /\b(?:this|the|that) (?:new|latest|debut) ([^.!?,;:\n]{1,65}?) (?:track|song|single|album|record|EP|LP|mixtape|project)\s*[:,]?\s*["“]?$/i.exec(before);
  if (namedReview && fold(namedReview[1]) !== fold(artist)) return true;
  const possessive = /([^.!?;:\n]{1,80})['’]s\s+(?:(?:new|latest|debut|last|recent|hit)\s+)?(?:track|song|single|album|record|EP|LP|mixtape|project)\s*(?:called|titled|named)?\s*["“]?$/i.exec(before);
  return Boolean(possessive && !fold(possessive[1]).endsWith(fold(artist)));
}

function quoteBounds(text: string) {
  const ranges: Array<{ start: number; end: number }> = [];
  for (const pair of text.matchAll(/“[^”\n]*”|"[^"\n]*"/g)) {
    ranges.push({ start: pair.index + 1, end: pair.index + pair[0].length - 1 });
  }
  return ranges;
}

export function applyContextualEntityCorrections(text: string, entities: readonly TranscriptReferenceEntity[]) {
  if (!text || !entities.length) return { text, applied: [] as EntityChange[] };
  const input = Array.from(text.matchAll(words));
  const quoted = quoteBounds(text);
  const spokenCounts = new Map<string, number>();
  for (const token of input) {
    const key = fold(token[0]);
    spokenCounts.set(key, (spokenCounts.get(key) || 0) + 1);
  }
  const releaseArtists = new Set(entities.filter(ref => ref.kind === "release" && ref.artist).map(ref => fold(ref.artist!)));
  const entries = new Map<string, Array<{ entity: TranscriptReferenceEntity; pieces: string[] }>>();
  const fuzzyByLength = new Map<number, Array<{ entity: TranscriptReferenceEntity; pieces: string[]; key: string }>>();
  const seen = new Set<string>();
  for (const entity of entities) {
    const key = fold(entity.name);
    const pieces = entity.name.match(words) || [];
    const id = JSON.stringify([entity.kind, entity.name, entity.artist?.toLowerCase()]);
    if (seen.has(id) || key.length < 4 || key.length > 70 || pieces.length > 7 ||
        /[<>_*\n\r“”"]|[!?]./u.test(entity.name) || /^\d+$/.test(key)) continue;
    seen.add(id);
    const entry = { entity, pieces, key };
    const exact = entries.get(key) || [];
    exact.push(entry);
    entries.set(key, exact);
    if (key.length >= 7) {
      for (const length of [key.length - 1, key.length, key.length + 1]) {
        const near = fuzzyByLength.get(length) || [];
        near.push(entry);
        fuzzyByLength.set(length, near);
      }
    }
  }
  const proposals: Array<EntityChange & { end: number }> = [];
  const protectedNames: Array<{ start: number; end: number }> = [];
  let currentQuote = 0;
  for (let i = 0; i < input.length; i++) {
    const start = input[i].index;
    while (currentQuote < quoted.length && quoted[currentQuote].end < start) currentQuote++;
    const quote = quoted[currentQuote];
    const before = text.slice(Math.max(0, start - 130), start);
    const track = trackCue.test(before);
    const release = releaseCue.test(before);
    let key = "";
    for (let j = i; j < Math.min(i + 8, input.length); j++) {
      const token = input[j];
      if (j > i) {
        const previous = input[j - 1];
        const gap = text.slice(previous.index + previous[0].length, token.index);
        if (!/^[\t .’'\-/–]*$/u.test(gap) || (/\.[\t ]/u.test(gap) && previous[0].length > 1)) break;
      }
      key += fold(token[0]);
      if (key.length > 71) break;
      const wordEnd = token.index + token[0].length;
      const after = text.slice(wordEnd, wordEnd + 130);
      const roles = {
        artist: artistCue(before, after),
        track, release,
      };
      const exact = entries.get(key) || [];
      const candidates = exact.length ? exact : (roles.artist || roles.track || roles.release)
        ? (fuzzyByLength.get(key.length) || []).filter(item => roles[item.entity.kind] && oneLetterApart(key, item.key))
        : [];
      const matching: EntityChange[] = [];
      for (const {entity, pieces} of candidates) {
        const { name, kind, artist } = entity;
        let end = wordEnd;
        const expressive = /[!?]$/.test(name);
        if (expressive) {
          // Only replace an ordinary sentence stop with an official terminal
          // mark in a title introduction with its artist identified.
          if (kind === "artist" || !artist || !fold(before).includes(fold(artist)) ||
              !/^[.!?](?:$|\s|[”"])/.test(after) || (after[0] !== "." && !name.endsWith(after[0]))) continue;
          end++;
        } else if (name.endsWith(".") && after.startsWith(".")) {
          end++;
        }
        const find = text.slice(start, end);
        const inQuote = quote && quote.start <= start && quote.end >= end;
        if (find === name) {
          protectedNames.push({ start, end });
          continue;
        }
        if (!roles[kind] || (inQuote && (kind === "artist" || quote.start !== start || !/^[,.]?$/.test(text.slice(end, quote.end))))) continue;
        if (kind !== "artist" && otherArtist(before, text.slice(end, end + 130), artist)) continue;
        if (/^[’']s\b/i.test(after) || /\d/.test(key) !== /\d/.test(name)) continue;
        if (find.includes("&") !== name.includes("&") || find.replace(/[’‘]/g, "'") === name.replace(/[’‘]/g, "'")) continue;
        if (kind === "artist" && j > i && pieces.length > 1 && j - i + 1 !== pieces.length &&
            !/\b\p{Lu}\./u.test(name)) continue;
        const caseOnly = find.replace(/[’‘]/g, "'").toLowerCase() === name.replace(/[’‘]/g, "'").toLowerCase();
        if (caseOnly && kind !== "artist") {
          // Catalogs sometimes normalize a title to sentence case or all caps.
          // Keep a writer-ready capitalized word unless the spelling also changes.
          const originalPieces = find.match(words) || [];
          const lowersWord = pieces.some((piece, index) => /^\p{Ll}/u.test(piece) && /^\p{Lu}/u.test(originalPieces[index] || ""));
          if (lowersWord || name === name.toUpperCase()) continue;
        }
        const anchoredWord = pieces.some(piece => piece.length >= 4 && !minor.has(piece.toLowerCase()) &&
          input.slice(i, j + 1).some(part => fold(part[0]) === fold(piece)));
        if (caseOnly && pieces.length === 1 && !/\d|[a-z][A-Z]|^[A-Z]{4,}$/.test(name)) continue;
        if (find === find.toUpperCase() && name !== name.toUpperCase()) continue;
        if (!exact.length) {
          // A one-letter mismatch must have another independently matching name
          // component, or be a proper name inside an explicit artist credit.
          if (!anchoredWord && !(kind === "artist" && pieces.length === 1 && i === j &&
                /^\p{Lu}/u.test(find) && /^\p{Lu}/u.test(name) && key.length >= 7 &&
                releaseArtists.has(fold(name)) && (spokenCounts.get(key) || 0) >= 2)) continue;
          if (key + "s" === fold(name) || fold(name) + "s" === key) continue;
        }
        matching.push({
          offset: start, find, replace: name, kind,
          reason: exact.length ? "verified_entity_spelling_in_context" : "verified_entity_one_letter_in_context",
        });
      }
      if (matching.length === 1) proposals.push({ ...matching[0], end: start + matching[0].find.length });
    }
  }
  const ordered = proposals.sort((left, right) => left.offset - right.offset || right.end - left.end);
  const applied: EntityChange[] = [];
  let cursor = 0;
  const output: string[] = [];
  for (const { end, ...proposal } of ordered) {
    if (proposal.offset < cursor || protectedNames.some(p => p.start < end && p.end > proposal.offset)) continue;
    output.push(text.slice(cursor, proposal.offset), proposal.replace);
    cursor = end;
    applied.push(proposal);
  }
  return { text: output.join("") + text.slice(cursor), applied };
}
