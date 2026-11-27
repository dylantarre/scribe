import { changesSpokenTitleWords } from "./transcript_title_spelling.ts";
import type { MusicReference } from "./transcript_music_catalog";

type Kind = MusicReference["kind"];
type Proposal = { find: string; replace: string; reason?: string };
type Edit = { offset: number; find: string; replace: string; kind: Kind; reason: string };
type Name = {
  name: string;
  kind: Kind;
  artist?: string;
  review: boolean;
  hint: boolean;
  shorthand?: boolean;
  component?: string;
  form: string;
  words: number;
};
type Hit = {
  start: number;
  end: number;
  text: string;
  ref: Name;
  exact: boolean;
  model: boolean;
  shared: boolean;
};

const wordPattern = /[\p{L}\p{M}\p{N}$]+(?:[’'][\p{L}\p{M}\p{N}$]+)*|&/gu;
const smallNumbers: Record<string, string> = {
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
  first: "1st",
  second: "2nd",
  third: "3rd",
  fourth: "4th",
  fifth: "5th",
  ninth: "9th",
};
const weak = new Set(
  "a an and are as at be by can do for from has he her here his i in is it its me my not of oh on or our out she so that the their them this to too up we with you your".split(
    " ",
  ),
);
const literal = (s: string) => s.normalize("NFC").replace(/[‘’]/g, "'").trim().toLowerCase();
function form(s: string) {
  return s
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/\$/g, "s")
    .replace(/&/g, "and")
    .replace(/\b[a-z]+\b/g, (w) => smallNumbers[w] ?? w)
    .replace(/[^\p{L}\p{N}]/gu, "")
    .replace(/(?<=\d)oh(?=\d)/g, "0");
}

function sound(s: string) {
  return s
    .replace(/^wr/, "r")
    .replace(/^kn/, "n")
    .replace(/ph/g, "f")
    .replace(/ck|qu/g, "k")
    .replace(/c(?=[eiy])/g, "s")
    .replace(/c/g, "k")
    .replace(/z/g, "s")
    .replace(/x/g, "ks")
    .replace(/(.)\1+/g, "$1")
    .replace(/(?!^)[aeiouy]/g, "");
}

// Check only a bounded number of single-character edits. Most windows fail on
// length or on the first few letters; cutoff prevents quadratic long-name work.
function close(a: string, b: string, limit: number) {
  if (Math.abs(a.length - b.length) > limit) return false;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      const d = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + Number(a[i - 1] !== b[j - 1]));
      next.push(d);
      best = Math.min(best, d);
    }
    if (best > limit) return false;
    row = next;
  }
  return row[b.length] <= limit;
}

function proposalWords(text: string) {
  return (text.match(wordPattern) || []).map(literal).map((w) => (w === "&" ? "and" : w));
}

function numberedForm(value: string) {
  return proposalWords(value)
    .map((w) => (/^(?:pt|pts|part|parts)$/.test(w) ? "part" : smallNumbers[w] || w))
    .join(" ");
}

function includesName(text: string, name: string) {
  return (" " + proposalWords(text).join(" ") + " ").includes(" " + proposalWords(name).join(" ") + " ");
}

// A provider sometimes returns a sentence containing several names. Isolate a
// complete credited name using the unchanged words immediately around it.
// Never authorize the other edits in the sentence.
function scopedProposals(names: Name[], patches: readonly Proposal[]) {
  const pairs = new Map<string, Set<string>>();
  const add = (heard: string, target: string) => {
    const values = pairs.get(heard) || new Set<string>();
    values.add(target);
    pairs.set(heard, values);
  };
  for (const p of patches) {
    if (!p.find || !p.replace || p.find.length > 3000 || p.replace.length > 3000) continue;
    add(proposalWords(p.find).join(" "), literal(p.replace));
    const before = proposalWords(p.find),
      after = proposalWords(p.replace);
    const source = " " + before.join(" ") + " ",
      output = " " + after.join(" ") + " ";
    for (const n of names) {
      const canonical = proposalWords(n.name);
      const label = canonical.join(" ");
      if (!output.includes(" " + label + " ") || source.includes(" " + label + " ")) continue;
      for (let j = 0; j + canonical.length <= after.length; j++) {
        if (after.slice(j, j + canonical.length).join(" ") !== label) continue;
        const creditedEnd = j + canonical.length;
        for (let i = 0; i < before.length; i++) {
          if (j === 0 && i > 2) continue;
          if (j && i && !(after[j - 1] === before[i - 1] || sound(form(before[i]))[0] === sound(n.form)[0]))
            continue;
          for (
            let end = i + Math.max(1, canonical.length - 2);
            end <= Math.min(before.length, i + canonical.length + 2);
            end++
          ) {
            const left = j > 0 && i > 0 && after[j - 1] === before[i - 1];
            const right =
              creditedEnd < after.length && end < before.length && after[creditedEnd] === before[end];
            const leftEdge = !j && !i,
              rightEdge = creditedEnd === after.length && end === before.length;
            const leftTwo = left && j >= 2 && i >= 2 && after[j - 2] === before[i - 2];
            const rightTwo =
              right &&
              creditedEnd + 1 < after.length &&
              end + 1 < before.length &&
              after[creditedEnd + 1] === before[end + 1];
            if (!((left || leftEdge) && (right || rightEdge)) && !leftTwo && !rightTwo) continue;
            const raw = before.slice(i, end).join(" ");
            const key = form(raw);
            if (Math.abs(key.length - n.form.length) > 5 || Math.min(key.length, n.form.length) < 3) continue;
            if (!close(key, n.form, Math.min(5, Math.max(2, Math.floor(n.form.length / 3))))) continue;
            add(raw, literal(n.name));
          }
        }
      }
    }
  }
  return pairs;
}

function prepare(refs: readonly MusicReference[], hints: readonly string[], patches: readonly Proposal[]) {
  const names = new Map<string, Name>();
  const add = (name: string, kind: Kind, artist: string | undefined, review: boolean, hint = false) => {
    const key = form(name);
    const words = (name.match(wordPattern) || []).length;
    if (!words || words > 8 || key.length < 3 || key.length > 75 || /[\n\r<>_*“”"]/.test(name)) return;
    names.set([kind, literal(name), literal(artist || "")].join("|"), {
      name,
      kind,
      artist,
      review,
      hint,
      form: key,
      words,
    });
  };
  // A standalone proposal can corroborate one complete credited collaborator;
  // the component is still tied to the original full credit below.
  for (const r of refs) {
    add(r.name, r.kind, r.artist, r.origin === "video_review");
    if (r.kind !== "artist") continue;
    for (const part of r.name.split(/\s+&\s+|,\s+|\s*[()]\s*/u)) {
      if (
        part === r.name ||
        (part.match(wordPattern) || []).length < 2 ||
        !patches.some((p) => includesName(p.replace, part))
      )
        continue;
      add(part, "artist", undefined, false);
      const candidate = names.get(["artist", literal(part), ""].join("|"));
      if (candidate) candidate.component = r.name;
    }
  }
  const primary = [
    ...new Map(
      refs.filter((r) => r.origin === "video_review" && r.kind === "artist").map((r) => [literal(r.name), r]),
    ).values(),
  ];
  if (primary.length === 1) {
    for (const hint of hints) {
      if (Array.from(names.values()).some((n) => n.kind === "track" && n.form === form(hint))) continue;
      const proposed = patches.find(
        (p) => literal(p.replace) === literal(hint) && form(p.find) !== form(p.replace),
      );
      add(proposed?.replace || hint, "track", primary[0].name, false, true);
    }
    const given = primary[0].name.split(/\s+/)[0];
    if (
      given.length >= 4 &&
      given !== primary[0].name &&
      /^\p{Lu}/u.test(given) &&
      (primary[0].name.match(wordPattern) || []).length === 2 &&
      patches.some((p) => literal(p.replace) === literal(given) && literal(p.find) !== literal(given))
    ) {
      add(given, "artist", undefined, false);
      const n = names.get(["artist", literal(given), ""].join("|"));
      if (n) n.shorthand = true;
      const possessive = given + "'s";
      if (patches.some((p) => literal(p.replace) === literal(possessive))) {
        add(possessive, "artist", undefined, false);
        const variant = names.get(["artist", literal(possessive), ""].join("|"));
        if (variant) variant.shorthand = true;
      }
    }
  }
  return [...names.values()];
}

function protectedCreditSpans(text: string, names: readonly Name[]) {
  const spans: { start: number; end: number }[] = [];
  for (const n of names) {
    const pieces = n.name.match(wordPattern) || [];
    // Protect the complete original credit despite punctuation, spaced
    // initials, ASR paragraph breaks or a possessive immediately after it.
    const expression = pieces
      .map((piece) => piece.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/[’']/g, "[’']"))
      .join("[\\s\\p{P}]{1,12}");
    for (const m of text.matchAll(
      new RegExp("(?<![\\p{L}\\p{N}])" + expression + "(?![\\p{L}\\p{N}])", "giu"),
    )) {
      spans.push({ start: m.index, end: m.index + m[0].length });
    }
  }
  // The host opens with a changing review-themed pun on his own name.
  // The introduction ends before he identifies the work under review.
  const intro =
    /^\s*(?:hi|hey|hello|what['’]s up)[, !]*(?:every(?:one|body)|guys|folks)\b[\s\S]{0,140}?\bhere(?=[\s\S]{0,65}?(?:internet|busiest|music nerd))/i.exec(
      text,
    );
  if (intro) spans.push({ start: 0, end: intro[0].length });
  return spans;
}

function possessiveCount(value: string) {
  return (value.replace(/\b(?:there|it|that|what|who|he|she|here)['’]s\b/gi, "").match(/[‘’']s\b/gi) || [])
    .length;
}

function targetContainsUnspokenNumber(heard: string, name: string) {
  const source = (heard.match(wordPattern) || []).map(form);
  return (name.match(wordPattern) || []).map(form).some((w) => /^\d+$/.test(w) && !source.includes(w));
}
function bucket(key: string) {
  const first = sound(key)[0];
  return /^[aeiou]$/.test(first) ? "~" : first;
}

function artistIntro(before: string) {
  return /\b(?:we(?:'ve)?(?: also)? (?:have|got)|(?:single|track|one|song|music|material) (?:here )?(?:from|by)|shout[ -]?out to|features? (?:none other than|like)|features|from,? of course,?|featuring|feat\.?|ft\.?|rapper|singer|producer|artist|band|listening to|new one (?:over )?here from|acclimated to|from|by)(?:[, :]\s*|\s+)(?:(?:a|the)\s+)?["“]?$/i.test(
    before,
  );
}
function titleIntro(before: string) {
  return /\b(?:this|the)?\s*(?:track|song|single|opener|closer|cut|album|project|record|EP|LP|following|titled|called)(?:\s+(?:here|over here|called|titled|named|from them|off of it|like))?[,.:]?\s+["“]?$/i.test(
    before,
  );
}
function protectAttribution(text: string, hit: Hit) {
  const artist = hit.ref.artist;
  if (hit.ref.kind === "artist" || !artist) return false;
  const after = text.slice(hit.end, hit.end + 100);
  const by = /^["”]?,?\s+by\s+(?:the\s+)?(.+)/i.exec(after);
  if (by) {
    const expected = artist.replace(/^the\s+/i, "");
    const expectedParts = expected.match(wordPattern) || [];
    const claimed = (by[1].match(wordPattern) || []).slice(0, expectedParts.length).join(" ");
    if (form(claimed) !== form(expected)) return true;
  }
  const before = text.slice(Math.max(0, hit.start - 110), hit.start);
  const possessive =
    /([^.!?;:\n]{1,85})['’]s\s+(?:(?:new|recent|latest|debut)\s+)?(?:track|song|single|album|record|EP|LP)\s*(?:called|titled)?\s*[,:"“]?\s*$/i.exec(
      before,
    );
  return Boolean(possessive && !form(possessive[1]).endsWith(form(artist)));
}

type Range = { start: number; end: number };
type Surface = Range & { raw: string; strength: number };
function surfaceStrength(raw: string, name: string, role: "artist" | "track", model: boolean) {
  const a = form(raw),
    b = form(name);
  if (a === b) return 4;
  if (Math.min(a.length, b.length) < 4) return 0;
  const repeated = (s: string) => s.replace(/(.)\1+/g, "$1");
  if (repeated(a) === repeated(b)) return 4;
  const x = sound(a),
    y = sound(b);
  if (x === y && close(repeated(a), repeated(b), Math.min(3, Math.max(1, Math.floor(b.length / 3)))))
    return 3;
  if (model && close(a, b, Math.min(3, Math.max(1, Math.floor(b.length / 3))))) return 2;
  // A compact credited title can phonetically represent several spoken words.
  // Insist on an unambiguous prefix and a very close long consonant sequence.
  if (
    role === "track" &&
    Math.min(x.length, y.length) >= 7 &&
    a.slice(0, 3) === b.slice(0, 3) &&
    Math.abs(a.length - b.length) <= 4 &&
    close(x, y, 2)
  )
    return 1;
  return 0;
}
function neighboringRoundupCredits(
  text: string,
  references: readonly MusicReference[],
  patches: readonly Proposal[],
  occupied: Range[],
  previous: Edit[],
) {
  const words = Array.from(text.matchAll(wordPattern));
  const pairs = new Map<string, MusicReference>();
  for (const r of references)
    if (r.origin === "video_roundup" && r.kind === "track" && r.artist)
      pairs.set(literal(r.artist) + "\n" + literal(r.name), r);
  const candidates: Edit[] = [];
  if (!pairs.size) return candidates;
  const explicit = new Set(patches.map((p) => literal(p.find) + "\n" + literal(p.replace)));
  const anchors: { kind: "artist" | "track"; name: string; heard: string; offset: number }[] = [];
  function propose(hit: Surface, name: string, kind: "artist" | "track", reason: string) {
    if (kind === "track" && changesSpokenTitleWords(hit.raw, name)) return;
    if (!surfaceStrength(hit.raw, name, kind, explicit.has(literal(hit.raw) + "\n" + literal(name)))) return;
    if (
      literal(hit.raw) === literal(name) ||
      (hit.raw.match(wordPattern) || []).map(literal).join(" ") ===
        (name.match(wordPattern) || []).map(literal).join(" ")
    )
      return;
    if (occupied.some((s) => s.start < hit.end && s.end > hit.start)) return;
    if (/[?!.,]$/.test(name) && /^[?!.,]/.test(text.slice(hit.end))) return;
    candidates.push({ offset: hit.start, find: hit.raw, replace: name, kind, reason });
  }
  function at(i: number, count: number): Surface | undefined {
    if (i < 0 || count < 1 || i + count > words.length) return;
    const start = words[i].index,
      last = words[i + count - 1],
      end = last.index + last[0].length,
      raw = text.slice(start, end);
    if (raw.length > 90 || /[;:!?\n"]|\.\s+[\p{L}\p{N}]{2}/u.test(raw)) return;
    return { start, end, raw, strength: 0 };
  }
  for (const pair of pairs.values()) {
    const artist = pair.artist!,
      title = pair.name,
      countArtist = (artist.match(wordPattern) || []).length,
      countTrack = (title.match(wordPattern) || []).length;
    if (countArtist > 6 || countTrack > 7 || countTrack < 1 || !countArtist) continue;
    for (let i = 0; i < words.length; i++) {
      if (bucket(form(words[i][0])) !== bucket(form(artist))) continue;
      const from = at(i, countArtist);
      if (!from) continue;
      from.strength = surfaceStrength(
        from.raw,
        artist,
        "artist",
        explicit.has(literal(from.raw) + "\n" + literal(artist)),
      );
      if (!from.strength) continue;
      if (
        literal(from.raw) !== literal(artist) &&
        occupied.some((s) => s.start < from.end && s.end > from.start)
      )
        continue;
      const lead = text.slice(Math.max(0, from.start - 110), from.start);
      const artistIsNamed =
        artistIntro(lead) || /\b(?:new|big fan of|listening to|shouting out the new)\s+$/i.test(lead);
      if (!artistIsNamed) continue;
      const options: Surface[] = [];
      for (let j = i + countArtist; j < words.length && words[j].index - from.end <= 105; j++) {
        if (bucket(form(words[j][0])) !== bucket(form(title))) continue;
        const gap = text.slice(from.end, words[j].index);
        if (
          /\b(?:instead of|unlike|as opposed to|compared to|sounds? like)\b/i.test(gap) ||
          /[!?;]|\n\n/.test(gap)
        )
          continue;
        const adjacent = /^[\s:.,–-]{1,8}$/u.test(gap);
        for (let count = Math.max(1, countTrack - 1); count <= Math.min(7, countTrack + 3); count++) {
          const work = at(j, count);
          if (!work) continue;
          const following = text.slice(work.end, work.end + 100);
          if (
            /^,\s+(?:go|come|listen|look|show|take|don['’]?t|please|stop|grab|turn|get|(?:he|she|they|I) said)\b/i.test(
              following,
            )
          )
            continue;
          if (
            !/^(?:$|[.,:!?;“”"\n]|\s+(?:is|was|has|it[’']s|it is|sounds?|seems?|tracks?|songs?|singles?)\b)/i.test(
              following,
            )
          )
            continue;
          const roleAfter = /^(?:[,\s]+(?:is the name of (?:the|this) )?(?:track|song|single))\b/i.test(
            text.slice(work.end, work.end + 60),
          );
          if (
            !adjacent &&
            !(
              roleAfter &&
              !/[.!?]/.test(gap) &&
              /\b(?:coming through with|comes? through with|releases?|sings?|performs?|plays?|drops?|dropping)\b/i.test(
                gap,
              )
            )
          )
            continue;
          work.strength = surfaceStrength(
            work.raw,
            title,
            "track",
            explicit.has(literal(work.raw) + "\n" + literal(title)),
          );
          if (changesSpokenTitleWords(work.raw, title)) continue;
          if (!work.strength || (work.strength === 1 && !(roleAfter && from.strength === 4))) continue;
          options.push(work);
        }
      }
      options.sort((a, b) => b.strength - a.strength);
      const best = options[0];
      if (
        !best ||
        options.some(
          (v) => v !== best && v.strength === best.strength && (v.start !== best.start || v.end !== best.end),
        )
      )
        continue;
      if (form(artist).length <= 3 && form(title).length <= 3) continue;
      for (const [hit, name, kind] of [
        [from, artist, "artist"],
        [best, title, "track"],
      ] as const) {
        anchors.push({ kind, name, heard: hit.raw, offset: hit.start });
        propose(hit, name, kind, "artist_and_track_introduced_together");
      }
    }
  }
  // Repetitions must use the same surface form, be in the same local passage,
  // and have an explicit listener/artist role or a track-subject predicate.
  for (const a of anchors) {
    if (literal(a.name) === literal(a.heard)) continue;
    const escaped = a.heard.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const lo = Math.max(0, a.offset - 780),
      hi = Math.min(text.length, a.offset + 780);
    for (const m of text
      .slice(lo, hi)
      .matchAll(new RegExp("(?<![\\p{L}\\p{N}])" + escaped + "(?![\\p{L}\\p{N}])", "giu"))) {
      const start = lo + m.index,
        end = start + m[0].length;
      if (start === a.offset) continue;
      const before = text.slice(Math.max(0, start - 80), start),
        after = text.slice(end, end + 85);
      const role =
        a.kind === "artist"
          ? /\b(?:shout[ -]?out to|listening to|looking forward to new)\s+$/i.test(before) ||
            /^\s+(?:fan|guy)\b/i.test(after) ||
            (/\bmore\s+$/i.test(before) && /^\s+(?:very )?soon\b/i.test(after))
          : /^,?\s+(?:has to be|(?:finds?\s+)?finds?\s+(?:a|the)\s+(?:[a-z]+\s+){0,2}balance|strikes?\s+(?:a|the)\s+(?:[a-z]+\s+){0,2}balance|is (?:a|the) (?:new |next |best )?(?:single|track|song))\b/i.test(
              after,
            );
      if (role)
        propose(
          { start, end, raw: m[0], strength: 0 },
          a.name,
          a.kind,
          "nearby_repetition_of_locally_credited_name",
        );
    }
  }
  return candidates.filter(
    (c) =>
      ![...previous, ...candidates].some(
        (other) =>
          c !== other &&
          c.offset < other.offset + other.find.length &&
          other.offset < c.offset + c.find.length &&
          (literal(c.replace) !== literal(other.replace) ||
            c.offset !== other.offset ||
            c.find.length !== other.find.length),
      ),
  );
}

export function applyCreditAlignment(
  text: string,
  references: readonly MusicReference[],
  trackHints: readonly string[],
  patches: readonly Proposal[],
) {
  const applied: Edit[] = [];
  if (!text || !references.length) return { text, applied };
  const names = prepare(references, trackHints, patches);
  const primary = references.find((r) => r.kind === "artist" && r.origin === "video_review");
  const monthlyFormats = new Map<string, Set<string>>();
  for (const ref of references) {
    if (ref.origin !== "video_album_list" || ref.kind !== "release" || !ref.artist) continue;
    const format = ref.name.match(/\b(EP|LP)$/i)?.[1].toUpperCase();
    if (!format) continue;
    const key = literal(ref.artist);
    const formats = monthlyFormats.get(key) || new Set<string>();
    formats.add(format);
    monthlyFormats.set(key, formats);
  }
  const conflictingShorthands = new Set<string>();
  for (const p of patches) {
    const n = names.find(
      (candidate) => candidate.shorthand && literal(candidate.name) === literal(p.replace),
    );
    if (!n || !primary) continue;
    const stem = literal(p.find).replace(/'s$/, "");
    const esc = stem.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    // A repeated or hesitating first name is spoken disfluency. A different
    // surname (including lowercased particles such as "de la") denotes a
    // competing artist and vetoes inferred first-name edits for this video.
    const pattern = new RegExp(
      `(?<![\\p{L}\\p{N}])(?=(${esc})\\s+((?:(?:de|del|da|di|la|le|van|von)\\s+){0,3}[\\p{L}.-]+))`,
      "giu",
    );
    for (const m of text.matchAll(pattern)) {
      const following = m[2].replace(/[.-]+$/, "");
      if (!/^(?:(?:de|del|da|di|la|le|van|von)\s+){0,3}\p{Lu}/u.test(following)) continue;
      if (literal(following) === stem || primary.name.toLowerCase().endsWith(" " + literal(following)))
        continue;
      conflictingShorthands.add(stem);
    }
  }
  const proposals = scopedProposals(names, patches);
  const direct = new Set(
    patches.filter((p) => p.find && p.replace).map((p) => [literal(p.find), literal(p.replace)].join("\n")),
  );
  const tokens = Array.from(text.matchAll(wordPattern));
  const buckets = new Map<string, Name[]>();
  for (const n of names) {
    const k = bucket(n.form);
    const items = buckets.get(k) || [];
    items.push(n);
    buckets.set(k, items);
  }
  const hits: Hit[] = [];
  const occupied = protectedCreditSpans(text, names);
  for (let i = 0; i < tokens.length; i++) {
    const start = tokens[i].index,
      first = form(tokens[i][0]),
      possible = buckets.get(bucket(first));
    if (!possible) continue;
    const sourceWords: string[] = [];
    let compact = "";
    for (let j = i; j < Math.min(i + 9, tokens.length); j++) {
      const token = tokens[j],
        end = token.index + token[0].length;
      if (j > i) {
        const prev = tokens[j - 1],
          gap = text.slice(prev.index + prev[0].length, token.index);
        if (!/^[ \t.\-–’']*$/u.test(gap) || (/\.\s/u.test(gap) && prev[0].length > 1)) break;
      }
      const piece = form(token[0]);
      compact += piece;
      sourceWords.push(piece);
      if (compact.length > 76) break;
      const heard = text.slice(start, end);
      for (const ref of possible) {
        if (Math.abs(ref.words - sourceWords.length) > 2) continue;
        const exact = compact === ref.form;
        const model = proposals.get(proposalWords(heard).join(" "))?.has(literal(ref.name)) ?? false;
        const directPair = direct.has([literal(heard), literal(ref.name)].join("\n"));
        if (!exact && sourceWords.length !== ref.words && targetContainsUnspokenNumber(heard, ref.name))
          continue;
        const phonetic =
          directPair &&
          sourceWords.length >= 2 &&
          ref.words >= 2 &&
          Math.min(compact.length, ref.form.length) >= 8 &&
          close(
            sound(form(heard.replace(/\band\b/gi, ""))),
            sound(form(ref.name)),
            Math.floor(sound(ref.form).length / 3),
          );
        if (
          !exact &&
          !phonetic &&
          (Math.abs(compact.length - ref.form.length) > 5 ||
            Math.min(compact.length, ref.form.length) < (model ? 3 : 4))
        )
          continue;
        // Preserve grammatical endings and do not fit a title by swallowing
        // or dropping a separate function word at either end.
        if (possessiveCount(heard) !== possessiveCount(ref.name)) continue;
        if (literal(heard).endsWith("'s") !== literal(ref.name).endsWith("'s")) continue;
        const targetWords = ref.name.match(wordPattern) || [];
        if (
          !exact &&
          !model &&
          sourceWords.length !== ref.words &&
          (weak.has(literal(tokens[i][0])) ||
            weak.has(literal(token[0])) ||
            weak.has(literal(targetWords[0]!)) ||
            weak.has(literal(targetWords.at(-1)!)))
        )
          continue;
        const shared = targetWords.some(
          (w) => w.length >= 4 && !weak.has(literal(w)) && sourceWords.includes(form(w)),
        );
        if (!exact) {
          const allowance = Math.min(
            model ? 5 : 4,
            Math.max(model ? 2 : 1, Math.floor(ref.form.length * (model ? 0.37 : 0.22))),
          );
          if (!phonetic && !close(compact, ref.form, allowance)) continue;
          if (!model && !shared && !(sound(compact) === sound(ref.form))) continue;
        }
        if (exact && literal(heard) === literal(ref.name)) occupied.push({ start, end });
        hits.push({ start, end, text: heard, ref, exact, model, shared });
      }
    }
  }

  const edits: Edit[] = [];
  const overlap = (a: Hit, b: Hit) => a.start < b.end && b.start < a.end;
  for (const h of hits) {
    const n = h.ref;
    if (literal(h.text) === literal(n.name) || protectAttribution(text, h)) continue;
    if (n.kind !== "artist" && changesSpokenTitleWords(h.text, n.name)) continue;
    const heardParts = h.text.match(wordPattern) || [],
      targetParts = n.name.match(wordPattern) || [];
    // Case, apostrophe typography and punctuation alone are handled by the presentation pass.
    if (heardParts.map(literal).join(" ") === targetParts.map(literal).join(" ")) continue;
    if (/[!?.,]$/.test(n.name) && text[h.end] === n.name.at(-1)) continue;
    if (occupied.some((p) => p.start < h.end && p.end > h.start)) continue;
    if (
      hits.some(
        (other) =>
          other !== h &&
          h.start === other.start &&
          h.end === other.end &&
          literal(other.ref.name) !== literal(n.name) &&
          (other.exact || !h.exact),
      )
    )
      continue;
    const otherCredit = hits.some((other) => {
      if (other === h || overlap(h, other) || Math.max(h.start - other.end, other.start - h.end) > 190)
        return false;
      const artist = n.kind === "artist" ? h : other,
        work = n.kind === "artist" ? other : h;
      if (
        artist.ref.kind !== "artist" ||
        work.ref.kind === "artist" ||
        !work.ref.artist ||
        literal(work.ref.artist) !== literal(artist.ref.component || artist.ref.name)
      )
        return false;
      const gap = text.slice(Math.min(h.end, other.end), Math.max(h.start, other.start));
      if (
        (gap.includes("\n\n") && gap.length > 60) ||
        /\b(?:instead of|unlike|sounds? like|compared (?:to|with))\b/i.test(gap)
      )
        return false;
      if (!other.exact && !other.model && !other.shared) return false;
      return (
        /\b(?:song|from|by|track|single|album|here|new|called|titled|record|feature|featuring|ft)\b/i.test(
          gap,
        ) ||
        (/^[\s,.:–-]{1,5}$/.test(gap) &&
          artistIntro(text.slice(Math.max(0, artist.start - 75), artist.start)))
      );
    });
    const before = text.slice(Math.max(0, h.start - 120), h.start),
      after = text.slice(h.end, h.end + 100);
    const introduced = artistIntro(before);
    const musicPredicate =
      /^,?\s+(?:who(?:'s| is| has| are)|(?:is|are|was|were|has|have|had) (?:back|releas|drop|[a-z ]{0,18}(?:music|material|album|record|single|track))|(?:has|have) come through)\b/i.test(
        after,
      );
    const titleMention =
      titleIntro(before) ||
      /^(?:[,.!?]\s+|\s+is\s+)(?:an? |the |another )?(?:new |next |following )?(?:track|single|song)\b/i.test(
        after,
      );
    const groupCredit =
      h.model &&
      n.kind === "artist" &&
      (/^(?:,?\s+)(?:new (?:music|song)|crossover|coming out with (?:new )?music|number\b)/i.test(after) ||
        (/(?:^|[, ])and\s+$/i.test(before) &&
          /^(?:\s+and|,?\s+(?:crossover|collaboration|are|together))\b/i.test(after)));
    const cued = n.kind === "artist" ? introduced || musicPredicate || groupCredit : titleMention;
    const startsProper = /^\p{Lu}/u.test(h.text);
    const fullName = (h.text.match(wordPattern) || []).length >= 2 && n.words >= 2;
    // Outside a linked credit, require a full proper name and a source-backed
    // proposal or unambiguous multi-word spelling inside a music introduction.
    const localName = cued && fullName && (h.model || (startsProper && (h.shared || h.exact)));
    const reviewMention =
      n.kind === "artist" &&
      n.review &&
      startsProper &&
      (h.model || h.exact) &&
      (/^\s+(?:is|are|has|have|had|was|were|returns?|delivers?|sounds?|seems?|makes?|album|LP|EP|record)\b/i.test(
        after,
      ) ||
        /^['’]s\s+(?:new|latest|music|lyrics|voice|album|record|songs|catalog)\b/i.test(after));
    // A monthly list explicitly credits both the artist and the work's format.
    // In “the new [name] EP”, require that format, a distinctive proper name,
    // and a unique near-identical pronunciation among all the listed credits.
    const format = after.match(/^\s+(EP|LP)\b(?!\s+(?:by|from)\b)/i)?.[1].toUpperCase();
    const heardForm = form(h.text);
    const monthlyArtist =
      n.kind === "artist" &&
      n.words === 1 &&
      heardParts.length === 1 &&
      startsProper &&
      n.form.length >= 5 &&
      heardForm !== n.form &&
      format &&
      monthlyFormats.get(literal(n.name))?.has(format) &&
      /\b(?:new(?:[- ]?ish)?|latest|debut|upcoming|forthcoming)\s+$/i.test(before) &&
      sound(heardForm) === sound(n.form) &&
      close(heardForm, n.form, 1) &&
      !names.some(
        (other) =>
          literal(other.name) !== literal(n.name) &&
          (close(heardForm, other.form, 1) || sound(heardForm) === sound(other.form)),
      );
    const heardStem = literal(h.text).replace(/'s$/, "");
    const nextWords = after.trimStart().split(/\s+/);
    const repeated = literal(nextWords[0] || "") === heardStem;
    const subjectAfter = repeated ? " " + nextWords.slice(1).join(" ") : after;
    const subject =
      n.shorthand &&
      h.model &&
      startsProper &&
      !conflictingShorthands.has(heardStem) &&
      (/^,?\s+(?:(?:certainly|also|actually|still|really)\s+)?(?:is|isn't|are|was|has|had|does|did|sings|sang|releases?|delivers?|raps?|appears?|brings?|sounds?|makes?|references?|writing|singing|playing)\b/i.test(
        subjectAfter,
      ) ||
        /^\s+and\s+(?:his|her|their)\s+(?:band|voice|music|singing)\b/i.test(after) ||
        /^\s+and\s+\p{Lu}[\p{L}’'-]*['’]s\s+(?:voice|vocals|harmonies)\b/u.test(after) ||
        (literal(h.text).endsWith("'s") &&
          /^\s+(?:new |latest )?(?:records?|albums?|career|songs?|vocals?|voice|music|work)\b/i.test(
            after,
          )) ||
        (/\bfor\s+$/i.test(before) &&
          /^\s+to\s+(?:try|sing|move|release|explore|write|collaborate|perform)\b/i.test(after)));
    if (n.shorthand && !subject) continue;
    if (
      n.component &&
      !otherCredit &&
      !(h.model && fullName && (introduced || musicPredicate || groupCredit))
    )
      continue;
    const shortCredit = groupCredit && h.exact && /\d/.test(n.name);
    // Numbered parts have an exact spoken equivalent. Keep the credited
    // conjunction, every numeral, and the entire title stem in order.
    const numberedTitle =
      n.kind === "track" &&
      titleMention &&
      /\bpts?\.?\s+\d/i.test(n.name) &&
      /\bparts?\s+/i.test(h.text) &&
      direct.has([literal(h.text), literal(n.name)].join("\n")) &&
      numberedForm(h.text) === numberedForm(n.name);
    const proposedTitle =
      n.kind === "track" &&
      titleMention &&
      startsProper &&
      n.form.length >= 6 &&
      direct.has([literal(h.text), literal(n.name)].join("\n"));
    if (
      !otherCredit &&
      !localName &&
      !reviewMention &&
      !subject &&
      !shortCredit &&
      !proposedTitle &&
      !monthlyArtist &&
      !numberedTitle
    )
      continue;
    if (n.kind !== "artist" && !titleMention && !h.model && !startsProper) continue;
    if (n.kind === "release" && !otherCredit) continue;
    if (n.hint && !cued && !otherCredit) continue;
    // A lone common word or short title needs both a positive model spelling
    // and a local, independently credited counterpart before changing words.
    if (
      (n.words === 1 || !fullName) &&
      !h.exact &&
      !h.model &&
      !monthlyArtist &&
      !(otherCredit && startsProper && n.form.length >= 6)
    )
      continue;
    if (h.exact && !h.model && !fullName && n.form.length < 6) continue;
    if (
      (!numberedTitle && h.text.includes("&") !== n.name.includes("&")) ||
      h.text.includes("/") !== n.name.includes("/")
    )
      continue;
    if (n.hint && n.name === n.name.toUpperCase()) {
      // An uppercase listening list gives lexical information but cannot supply
      // title casing. Preserve the spoken span's case token-by-token.
      if (heardParts.length !== targetParts.length) continue;
    }
    let replacement = n.name;
    if (n.hint && n.name === n.name.toUpperCase()) {
      let index = 0;
      replacement = n.name.replace(wordPattern, (word) => {
        const heard = heardParts[index++];
        if (/^\p{Lu}/u.test(heard)) return word.slice(0, 1).toUpperCase() + word.slice(1).toLowerCase();
        return word.toLowerCase();
      });
    }
    if (h.text === replacement) continue;
    edits.push({
      offset: h.start,
      find: h.text,
      replace: replacement,
      kind: n.kind,
      reason: monthlyArtist
        ? "artist_introduced_with_listed_release_format"
        : subject
          ? "artist_first_name_confirmed_by_review_and_model"
          : otherCredit
            ? "aligned_artist_and_work_in_video_credits"
            : "complete_name_in_credited_music_context",
    });
  }
  edits.push(...neighboringRoundupCredits(text, references, patches, occupied, edits));
  edits.sort((a, b) => a.offset - b.offset || b.find.length - a.find.length);
  for (const e of edits) {
    const last = applied.at(-1);
    if (last && last.offset + last.find.length > e.offset) continue;
    applied.push(e);
  }
  let corrected = text;
  for (const e of [...applied].reverse())
    corrected = corrected.slice(0, e.offset) + e.replace + corrected.slice(e.offset + e.find.length);
  return { text: corrected, applied };
}
