import type { MusicReference } from "./transcript_music_catalog.ts";

type Change = { offset: number; find: string; replace: string; kind: "release"; reason: string };
const tokenPattern = /[\p{L}\p{M}\p{N}]+(?:['’][\p{L}\p{M}\p{N}]+)*|[°&]/gu;
const numbers: Record<string, string> = { two: "2", ii: "2", three: "3", iii: "3", four: "4", iv: "4" };
const clean = (s: string) => s.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "").replace(/[’']/g, "");
function word(s: string) {
  const t = clean(s);
  return numbers[t] || (t === "°" || t === "degree" ? "degrees" : t === "&" ? "and" : t);
}
function sound(s: string) {
  return s
    .replace(/ph/g, "f")
    .replace(/ck|ch|c(?=[aou])/g, "k")
    .replace(/w(?=r)/g, "")
    .replace(/[aeiouy]/g, "")
    .replace(/d/g, "t")
    .replace(/(.)\1+/g, "$1");
}
function close(a: string, b: string, limit: number) {
  if (Math.abs(a.length - b.length) > limit) return false;
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 0; i < a.length; i++) {
    const next = [i + 1];
    for (let j = 0; j < b.length; j++)
      next.push(Math.min(previous[j + 1] + 1, next[j] + 1, previous[j] + Number(a[i] !== b[j])));
    if (Math.min(...next) > limit) return false;
    previous = next;
  }
  return previous[b.length] <= limit;
}
const weak = new Set(
  "this that these those with from your their into only where when some time like what then them were here and the".split(
    " ",
  ),
);
const leftCue =
  /\b(?:album|record|mixtape|project|release|EP|LP)(?:\s+(?:called|titled|named))?\s*[,:"“]?\s*$/i;
const rightCue =
  /^["”]?(?:\s+(?:album|record|EP|mixtape|project)\b|,\s+(?:the|an?|their|his|her)\s+(?:\w+\s+){0,2}(?:record|album)\b)/i;
function localAttribution(before: string, after: string, artist: string) {
  const direct = /^["”]?,?\s+by\s+([\p{L}\p{N}].{0,80})/iu.exec(after);
  if (direct && !clean(direct[1]).startsWith(clean(artist))) return false;
  const pos =
    /\b(?:his|her|their|the|this)\s+(?:new\s+|latest\s+)?([\p{Lu}][\p{L}\d.'’&-]*(?:\s+[\p{Lu}][\p{L}\d.'’&-]*){0,5})\s+(?:album|record)\s*[,:"“]?\s*$/u.exec(
      before,
    );
  return !pos || clean(artist).endsWith(clean(pos[1]));
}

export function applyReleaseMentions(text: string, refs: readonly MusicReference[]) {
  const tokens = [...text.matchAll(tokenPattern)];
  const words = tokens.map((t) => word(t[0]));
  const positions = new Map<string, number[]>();
  words.forEach((w, i) => {
    const list = positions.get(w) || [];
    list.push(i);
    positions.set(w, list);
  });
  const proposals: Array<Change & { confirmed: boolean; artist: string; end: number }> = [];
  const titles = new Set<string>();
  for (const ref of refs) {
    if (ref.kind !== "release" || !ref.artist || /[<>\n\r]/.test(ref.name) || ref.name.length > 90) continue;
    if ((ref.name.match(/"/g) || []).length % 2) continue;
    const identity = ref.artist.toLowerCase() + "\n" + ref.name;
    if (titles.has(identity)) continue;
    titles.add(identity);
    const parts = (ref.name.match(tokenPattern) || []).map(word);
    if (!parts.length || parts.length > 8) continue;
    const single = parts.length === 1;
    if (single && (ref.origin !== "video_review" || parts[0].length < 4)) continue;
    const compact = parts.join("");
    const anchors = parts.filter((p) => p.length >= 4 && !weak.has(p)).filter((p) => positions.has(p));
    if (!single && !anchors.length) continue;
    const starts = new Set<number>();
    if (single) {
      for (let i = 0; i < tokens.length; i++)
        if (
          /^[\p{Lu}\d]/u.test(tokens[i][0]) &&
          words[i][0] === parts[0][0] &&
          words[i] !== parts[0] &&
          close(words[i], parts[0], 1)
        )
          starts.add(i);
    } else {
      for (const anchor of new Set(anchors))
        for (const i of positions.get(anchor)!)
          for (let j = Math.max(0, i - parts.length); j <= i; j++) starts.add(j);
    }
    for (const i of starts) {
      const offset = tokens[i].index;
      const before = text.slice(Math.max(0, offset - 175), offset);
      for (
        let size = Math.max(1, parts.length - 1);
        size <= Math.min(single ? 1 : parts.length + 1, tokens.length - i);
        size++
      ) {
        const slice = words.slice(i, i + size),
          last = i + size - 1,
          end = tokens[last].index + tokens[last][0].length;
        const find = text.slice(offset, end),
          after = text.slice(end, end + 100);
        if (/[^\p{L}\p{N}\p{M},'’°& \t-]/u.test(find) || /[,;.!?]$/.test(find) || /^['’]s\b/i.test(after))
          continue;
        if (
          clean(find) === clean(ref.name) ||
          /^[.…!?]|[.…!?]$/.test(ref.name) ||
          (slice.join("") === compact &&
            !/[°\d]/u.test(ref.name) &&
            !/\b(?:ii|iii|iv)\b/i.test(ref.name) &&
            slice.length === parts.length) ||
          !localAttribution(before, after, ref.artist)
        )
          continue;
        const listCue =
          !single &&
          anchors.filter((a) => slice.includes(a)).length >= 2 &&
          /\b(?:album|record|project|discography)\b[^.!?;\n]{0,75}$/i.test(before) &&
          /\p{Lu}/u.test(find);
        const explicit = leftCue.test(before) || rightCue.test(after) || listCue;
        const inList = ref.origin === "video_album_list" && clean(before).includes(clean(ref.artist));
        if (
          single &&
          !explicit &&
          !/^\s+(?:just\s+)?(?:has|features|includes|contains)\s+[^.!?\n]{0,100}\b(?:tracks?|songs?|production)\b/i.test(
            after,
          )
        )
          continue;
        if (!single) {
          if (
            !anchors.some((a) => slice.includes(a)) ||
            slice[0][0] !== parts[0][0] ||
            slice.at(-1)!.at(-1) !== parts.at(-1)!.at(-1)
          )
            continue;
          const joined = slice.join(" "),
            canonical = parts.join(" ");
          if (
            canonical.startsWith(joined + " ") ||
            canonical.endsWith(" " + joined) ||
            joined.startsWith(canonical + " ") ||
            joined.endsWith(" " + canonical)
          )
            continue;
          if (clean(ref.name) === clean(ref.artist) && !leftCue.test(before) && !rightCue.test(after))
            continue;
          const heard = slice.join("");
          const nearby = close(heard, compact, Math.min(4, Math.floor(compact.length / 4)));
          const sameSound = sound(heard) === sound(compact);
          if (!nearby && !(sameSound && close(heard, compact, Math.max(3, Math.floor(compact.length / 2)))))
            continue;
          if (!explicit && !inList && !/^\p{Lu}/u.test(find)) continue;
          // The edges must belong to the title; retain adjacent articles and short spoken qualifiers.
          if (
            (slice[0] !== parts[0] && weak.has(slice[0])) ||
            (slice.at(-1) !== parts.at(-1) && weak.has(slice.at(-1)!))
          )
            continue;
        }
        proposals.push({
          offset,
          find,
          replace: ref.name,
          kind: "release",
          reason: "artist_credited_album_mention",
          confirmed: explicit || inList,
          artist: ref.artist,
          end,
        });
      }
    }
  }
  const agreed = new Set(
    proposals.filter((p) => p.confirmed).map((p) => [p.artist, p.replace, p.find.toLowerCase()].join("\n")),
  );
  const eligible = proposals.filter(
    (p) => p.confirmed || agreed.has([p.artist, p.replace, p.find.toLowerCase()].join("\n")),
  );
  // Competing interpretations and overlapping shorter fragments stay as spoken.
  const applied: Change[] = [];
  const ordered = eligible.sort((a, b) => a.offset - b.offset || b.end - a.end);
  for (let i = 0; i < ordered.length; ) {
    const first = ordered[i++],
      candidates = [first];
    let end = first.end;
    while (i < ordered.length && ordered[i].offset < end) {
      candidates.push(ordered[i]);
      end = Math.max(end, ordered[i++].end);
    }
    if (candidates.length !== 1) continue;
    const { offset, find, replace, kind, reason } = first;
    applied.push({ offset, find, replace, kind, reason });
  }
  let cursor = 0,
    body = "";
  for (const change of applied) {
    body += text.slice(cursor, change.offset) + change.replace;
    cursor = change.offset + change.find.length;
  }
  return { text: body + text.slice(cursor), applied };
}
