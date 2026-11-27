import { changesSpokenTitleWords } from "./transcript_title_spelling.ts";
type Patch = { find: string; replace: string };
type TrackEdit = { offset: number; find: string; replace: string; kind: "track"; reason: string };
const strip = (s: string) =>
  s
    .normalize("NFKD")
    .toLowerCase()
    .replace(/\p{M}/gu, "")
    .replace(/[’']/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
const short = new Set(
  "the with and for from got into like this that its his her down your our mine been some have them they".split(
    " ",
  ),
);
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function near(a: string, b: string) {
  const max = Math.max(1, Math.floor(Math.min(a.length, b.length) * 0.29));
  if (Math.abs(a.length - b.length) > max) return false;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 0; i < a.length; i++) {
    const next = [i + 1];
    for (let j = 0; j < b.length; j++)
      next.push(Math.min(next[j] + 1, prev[j + 1] + 1, prev[j] + Number(a[i] !== b[j])));
    prev = next;
  }
  return prev[b.length] <= max;
}

// Two distinctive shared words identify a proposed track on the reviewed
// record. Require a track introduction or a neighboring song from that list.
export function applyTracklistMentions(
  text: string,
  tracklist: readonly string[],
  proposals: readonly Patch[],
) {
  const applied: TrackEdit[] = [];
  if (tracklist.length < 2) return { text, applied };
  const edits: TrackEdit[] = [];
  const cleanList = tracklist.map(strip);
  const seen = new Set<string>();
  for (const p of proposals.slice(0, 160)) {
    if (
      !p.find ||
      typeof p.replace !== "string" ||
      p.find.length > 110 ||
      /[<>\r\n]/u.test(p.find + p.replace)
    )
      continue;
    const official = strip(p.replace),
      idx = cleanList.indexOf(official);
    if (idx < 0 || cleanList.lastIndexOf(official) !== idx) continue;
    const target = tracklist[idx];
    const heard = strip(p.find);
    if (!heard || heard === official || seen.has(heard + "\n" + official)) continue;
    seen.add(heard + "\n" + official);
    const a = heard.split(" "),
      b = official.split(" ");
    // Reject added or removed whole function words. A different syllable at
    // the same spoken position can still identify the credited song.
    if (changesSpokenTitleWords(p.find, target)) {
      const content = (tokens: string[]) =>
        tokens
          .filter((t) => !/^(?:a|an|the|my|your|his|her|its|our|their|and|or|but|nor)$/u.test(t))
          .join("");
      if (content(a) === content(b)) continue;
    }
    const compounds = (parts: string[]) =>
      new Set(
        parts.flatMap((part, i) =>
          part.length >= 3 && (parts[i + 1]?.length || 0) >= 2 && !short.has(part) && !short.has(parts[i + 1])
            ? [part + parts[i + 1]]
            : [],
        ),
      );
    const foldedTarget = compounds(b),
      foldedSource = compounds(a);
    const anchors = [
      ...new Set([
        ...a.filter((w) => w.length >= 4 && !short.has(w) && (b.includes(w) || foldedTarget.has(w))),
        ...b.filter((w) => w.length >= 5 && foldedSource.has(w)),
      ]),
    ];
    // Some artist-published tracklists use a ligature for a spoken vowel.
    // Match every other letter and require a second distinctive, intact word.
    const ligatureSpelling =
      anchors.length >= 1 &&
      /[æœ]/u.test(official) &&
      new RegExp("^" + esc(official).replace(/æ/g, "(?:ae|a|e)").replace(/œ/g, "(?:oe|o|e)") + "$", "u").test(
        heard,
      );
    if (!ligatureSpelling && (anchors.length < 2 || !near(a.join(""), b.join("")))) continue;
    if (
      cleanList.some(
        (name, i) =>
          i !== idx && anchors.every((w) => name.split(" ").includes(w) || compounds(name.split(" ")).has(w)),
      )
    )
      continue;
    if (
      official.startsWith(heard + " ") ||
      official.endsWith(" " + heard) ||
      heard.startsWith(official + " ") ||
      heard.endsWith(" " + official)
    )
      continue;
    if ((target.match(/\d+/g) || []).join("/") !== (p.find.match(/\d+/g) || []).join("/")) continue;
    const pattern = new RegExp(`(?<![\\p{L}\\p{N}\\p{M}])${esc(p.find)}(?![\\p{L}\\p{N}\\p{M}])`, "giu");
    for (const m of text.matchAll(pattern)) {
      const offset = m.index,
        end = offset + m[0].length;
      if (text.slice(end, end + 2).match(/^['’]s/i)) continue;
      const before = text.slice(Math.max(0, offset - 160), offset);
      const after = text.slice(end, end + 100);
      if (/^["”]?,?\s+by\s+/i.test(after)) continue;
      const intro =
        /\b(?:track|song|cut|closer|opener|kicks off with|opens with|followed by|leads into|transitions into)(?:\s+(?:called|titled))?[,\s"“]+$/i.test(
          before,
        );
      const left = " " + strip(text.slice(Math.max(0, offset - 1350), offset)) + " ";
      const right = " " + strip(text.slice(end, end + 1350)) + " ";
      const sibling = cleanList.some(
        (n, i) =>
          i !== idx &&
          Math.abs(i - idx) <= 3 &&
          ((n.length >= 7 && (i < idx ? left : right).includes(" " + n + " ")) ||
            (ligatureSpelling && i === idx + 1 && n.length >= 3 && right.startsWith(" or " + n + " "))),
      );
      if (!intro && !sibling) continue;
      if (!intro && !(m[0].match(/\p{Lu}/gu) || []).length) continue;
      let find = m[0];
      if (/[.!?]$/.test(target) && /^[.!?]/.test(after)) {
        if ((after[0] !== "." && !target.endsWith(after[0])) || /^[.!?]{2}/.test(after)) continue;
        find += after[0];
      }
      edits.push({
        offset,
        find,
        replace: target,
        kind: "track",
        reason: intro
          ? "review_tracklist_with_spoken_introduction"
          : "review_tracklist_with_neighboring_song",
      });
    }
  }
  for (const e of edits)
    if (
      !edits.some(
        (other) =>
          e !== other &&
          e.offset < other.offset + other.find.length &&
          other.offset < e.offset + e.find.length,
      )
    )
      applied.push(e);
  applied.sort((a, b) => a.offset - b.offset);
  let out = "",
    cursor = 0;
  for (const e of applied) {
    out += text.slice(cursor, e.offset) + e.replace;
    cursor = e.offset + e.find.length;
  }
  return { text: out + text.slice(cursor), applied };
}
