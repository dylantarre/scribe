import { musicBrainzGet } from "./musicbrainz_client.ts";

interface ArtistProposal {
  heard: string;
  artist: string;
}
interface ArtistEdit {
  offset: number;
  find: string;
  replace: string;
  kind: "artist";
  reason: string;
  artistId: string;
}
interface ArtistMiss {
  find: string;
  replace: string;
  reason: string;
}
interface ArtistContext {
  title?: string;
  knownArtists?: string[];
  maxRequests?: number;
}
interface Anchor {
  name: string;
  type: "recording" | "release-group" | "member of band";
}
interface Identity {
  id: string;
  name: string;
  type: string;
  aliases: string[];
  otherResultNames: string[];
  anchors: Anchor[];
}

const MBID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MUSIC =
  /\b(?:album|band|discography|duo|frontman|frontwoman|guitarist|hip-hop|mixtape|music|musician|producer|rapper|record|release|singer|song|songwriter|track|vocalist)\b/i;
const ROLE =
  "(?:band|duo|group|rapper|producer|musician|guitarist|singer(?:-songwriter)?|songwriter|drummer|vocalist)";
const roleBefore = new RegExp(`\\b${ROLE}(?: (?:called|named|known as))?[, :“\\\"]*$`, "i");
const roleAfter = new RegExp(
  `^\\s*[,–—-]?\\s*(?:(?:is|was|are|were) (?:an? |the )?|(?:the|an?) )(?:[a-z-]+ ){0,2}${ROLE}\\b`,
  "i",
);
const COMMON_ANCHOR =
  /^(?:live|album|ep|single|intro|outro|interlude|untitled|instrumental|deluxe|remix|i|you|they|she|he|me|we|home|live|dream|dreams|music|love|work|life|best|great|new|song|record|part|the|my|this|good|all|first|black|white|blue|red|year|time|face|mess|fine|hey|ball|little|some|day|night|again)$/i;
const MEMBER = new Set(["member of band", "founder"]);
const surface = (s: string) =>
  s.normalize("NFC").replace(/[‘’]/g, "'").replace(/\s+/gu, " ").trim().toLowerCase();
const compact = (s: string) =>
  surface(s)
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/\$/g, "s")
    .replace(/[^\p{L}\p{N}]/gu, "");
const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function literal(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value === value.trim() &&
    value.length >= 2 &&
    value.length <= 90 &&
    value.split(/\s+/).length <= 6 &&
    !/[\x00-\x1f\x7f<>*`]/.test(value) &&
    /[\p{L}\p{N}]/u.test(value)
  );
}
function readProposal(raw: unknown): ArtistProposal | undefined {
  if (!raw || typeof raw !== "object") return;
  const p = raw as Record<string, unknown>;
  const typed = literal(p.heardArtist) && literal(p.artist);
  if (
    !typed &&
    !(
      typeof p.reason === "string" &&
      /\b(?:artist|band|rapper|musician|singer|producer|composer)\b/i.test(p.reason)
    )
  )
    return;
  const heard = typed ? p.heardArtist : p.find,
    artist = typed ? p.artist : p.replace;
  if (
    !literal(heard) ||
    !literal(artist) ||
    heard === artist ||
    /\b(?:here|been|was|throughout|himself|album|record|track|song)\b/i.test(artist)
  )
    return;
  return { heard, artist };
}
function offsets(text: string, name: string, ignoreCase = false) {
  const pattern = new RegExp(
    `(?<![\\p{L}\\p{M}\\p{N}$])${escaped(name)}(?![\\p{L}\\p{M}\\p{N}$])`,
    ignoreCase ? "giu" : "gu",
  );
  return Array.from(text.matchAll(pattern), (m) => m.index);
}
function plausible(heard: string, name: string) {
  const a = compact(heard),
    b = compact(name);
  if (a.length < 4 || b.length < 4) return false;
  if (a === b) return true;
  if (heard.trim().split(/\s+/).length !== name.trim().split(/\s+/).length) return false;
  const limit = Math.min(2, Math.floor(Math.max(a.length, b.length) / 4));
  if (Math.abs(a.length - b.length) > limit || (a[0] !== b[0] && !a.endsWith(b) && !b.endsWith(a)))
    return false;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++)
      next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + Number(a[i - 1] !== b[j - 1]));
    row = next;
  }
  return row[b.length] <= limit;
}
function recordArray(value: unknown): Array<Record<string, any>> {
  return Array.isArray(value) ? value.filter((row) => row && typeof row === "object") : [];
}
function artistId(data: Record<string, unknown>, proposed: string) {
  const rows = recordArray(data.artists);
  const matches = rows.filter(
    (r) =>
      MBID.test(r.id) && literal(r.name) && compact(r.name) === compact(proposed) && Number(r.score) >= 95,
  );
  // Search is ordered by score. An unexamined equally strong identity makes the result ambiguous.
  if (data.count !== rows.length && (rows.length !== 10 || !(Number(rows.at(-1)?.score) < 95))) return;
  const ids = new Set(matches.map((r) => String(r.id)));
  if (ids.size === 1) return [...ids][0];
}
function catalogIdentity(
  data: Record<string, unknown>,
  id: string,
  proposed: string,
  search: Record<string, unknown>,
): Identity | undefined {
  if (data.id !== id || !literal(data.name) || compact(data.name) !== compact(proposed)) return;
  const anchors: Anchor[] = [];
  for (const [field, type] of [
    ["recordings", "recording"],
    ["release-groups", "release-group"],
  ] as const) {
    for (const entry of recordArray(data[field]))
      if (MBID.test(entry.id) && literal(entry.title)) anchors.push({ name: entry.title, type });
  }
  for (const rel of recordArray(data.relations)) {
    if (MEMBER.has(rel.type) && MBID.test(rel.artist?.id) && literal(rel.artist?.name))
      anchors.push({ name: rel.artist.name, type: "member of band" });
  }
  const otherResultNames = recordArray(search.artists)
    .filter((r) => r.id !== id && MBID.test(r.id))
    .flatMap((r) => [r.name, ...recordArray(r.aliases).map((alias) => alias.name)])
    .filter(literal);
  return {
    id,
    name: data.name,
    type: String(data.type || ""),
    otherResultNames,
    aliases: recordArray(data.aliases)
      .map((r) => r.name)
      .filter(literal),
    anchors,
  };
}
function closeNameParts(heard: string, name: string) {
  const spoken = heard.split(/\s+/u),
    verified = name.split(/\s+/u);
  if (spoken.length !== 2 || verified.length !== 2 || !spoken.some((word) => /^\p{Lu}/u.test(word)))
    return false;
  return spoken.every((word, i) => {
    const a = compact(word),
      b = compact(verified[i]);
    if (
      !/^[\p{L}][\p{L}'’\-]+$/u.test(word) ||
      a.length < 3 ||
      b.length < 3 ||
      COMMON_ANCHOR.test(word) ||
      COMMON_ANCHOR.test(verified[i])
    )
      return false;
    return (
      a === b ||
      plausible(word, verified[i]) ||
      (a.length >= 5 && b.length >= 5 && a.replace(/(.)\1+/g, "$1") === b.replace(/(.)\1+/g, "$1"))
    );
  });
}
function explicitlyCreditsPerformer(before: string, after: string, identity: Identity) {
  const clauseBefore = before.split(/[.!?;\n]/u).at(-1) || "";
  const clauseAfter = after.split(/[.!?;\n]/u)[0] || "";
  const music =
    /\b(?:music|recording|record|project|genre|song|vocals?|rhymes?|rapping|lyrics|remix|album|track|beat|hip-hop|rap)\b/i;
  const workCredit =
    /\b(?:remix|single|recording|collaboration|duet|track|song|album)\s+(?:with|by|featuring)\s+$/i;
  const artistList =
    /\b(?:artists|performers|rappers|musicians|singers|producers)\s+(?:such as|like|including)\s*$/i;
  for (const cue of [workCredit, artistList]) {
    const match = cue.exec(clauseBefore);
    if (match && music.test(clauseBefore.slice(0, match.index) + " " + after.slice(0, 100))) return true;
  }
  const apposition =
    /^\s*[,–—]\s*(?:one of (?:the )?(?:most )?|(?:the |an? )?)(?:(?:influential|prolific|leading|celebrated|best|greatest|legendary) ){0,2}(?:rapper|producer|singer(?:-songwriter)?|songwriter|musician|guitarist|vocalist|drummer|composer|bassist)s?\b/i;
  return (
    identity.type === "Person" &&
    apposition.test(clauseAfter) &&
    (music.test(clauseBefore) || /\b(?:Mr\.|Ms\.|frontman|frontwoman|vocalist)\s*$/i.test(before))
  );
}
function corroboration(text: string, at: number, p: ArtistProposal, identity: Identity, title: string) {
  const end = at + p.heard.length;
  const before = text.slice(Math.max(0, at - 195), at);
  const after = text.slice(end, end + 195);
  const nearby = `${before} \u0000 ${after}`;
  // Singular descriptions of a group member can be intentional ("the smashing pumpkin himself").
  if (
    identity.type === "Group" &&
    (compact(p.heard) + "s" === compact(identity.name) || compact(identity.name) + "s" === compact(p.heard))
  )
    return;
  for (const a of identity.anchors) {
    if (compact(a.name) === compact(identity.name) || COMMON_ANCHOR.test(a.name) || a.name.length < 4)
      continue;
    if (a.type === "member of band") {
      const localGroup = offsets(nearby, a.name, true).length > 0;
      const fullPersonalName =
        identity.type === "Person" &&
        p.heard.split(/\s+/).filter((word) => !/^(?:a|an|the|of|and)$/i.test(word)).length >= 2;
      const memberCue =
        /\b(?:duo|group|members?|singer|frontman|frontwoman|vocalist|guitarist|drummer|bassist)\b/i.test(
          nearby,
        );
      if (
        MUSIC.test(nearby) &&
        ((localGroup && (memberCue || fullPersonalName)) ||
          (fullPersonalName && offsets(title, a.name, true).length))
      )
        return `artist relationship: ${a.name}`;
    } else {
      // Bind the artist and title in the same spoken construction: a nearby catalog title
      // alone could refer to the next performer or a common word in ordinary speech.
      const name = escaped(a.name),
        work = "(?:album|track|song|single|mixtape|EP|LP|record|project)";
      const link = `(?:['’]s?[ \\t]+|[ \\t]+(?:(?:over here|here)[ \\t]+)?(?:with|released|dropped|recorded)[ \\t]+)`;
      const afterArtist = new RegExp(
        `^${link}(?:(?:their|his|her|the|new|debut)[ \\t]+){0,2}(?:${work}[ \\t]+)?[“\"]?${name}(?![\\p{L}\\p{N}])`,
        "iu",
      );
      const beforeArtist = new RegExp(
        `(?<![\\p{L}\\p{N}])${name}[”\"]?[ \\t]+(?:${work}[ \\t]+)?(?:by|from)[ \\t]+$`,
        "iu",
      );
      if (afterArtist.test(after) || beforeArtist.test(before)) return `${a.type}: ${a.name}`;
    }
  }
  if (
    closeNameParts(p.heard, identity.name) &&
    !identity.otherResultNames.some((name) => compact(name) === compact(p.heard)) &&
    explicitlyCreditsPerformer(before, after, identity)
  )
    return "explicit performer credit for a verified two-part artist name";

  const exactAlias = identity.aliases.some((alias) => surface(alias) === surface(p.heard));
  const distinctive = /[\s\d$]|[A-Z][a-z]+[A-Z]/.test(p.heard) && compact(p.heard).length >= 6;
  if (exactAlias && distinctive && (roleBefore.test(before) || roleAfter.test(after)))
    return "registered artist alias at an explicit performer credit";
}

function grammaticalArtistName(p: ArtistProposal, canonical: string): string | undefined {
  const heard = p.heard.match(/['’]s?$/iu)?.[0];
  const proposed = p.artist.match(/['’]s?$/iu)?.[0];
  if (!heard && !proposed) return canonical;
  if (!heard || !proposed) return;
  if (canonical === p.artist) return canonical;
  if (compact(p.artist.slice(0, -proposed.length)) !== compact(canonical)) return;
  if (proposed.length === 1 && !/s$/iu.test(canonical)) return;
  return canonical + heard[0] + proposed.slice(1);
}

export async function verifyTranscriptArtistLookups(
  transcript: string,
  proposals: unknown,
  env: { DB: D1Database; MUSICBRAINZ_USER_AGENT?: string; PUBLIC_BASE_URL?: string },
  options: ArtistContext = {},
): Promise<{ text: string; applied: ArtistEdit[]; unresolved: ArtistMiss[]; requests: number }> {
  const max = Math.max(0, Math.min(6, Math.floor(options.maxRequests ?? 4)));
  let requests = 0;
  const known = new Set((options.knownArtists || []).map(compact));
  const identities = new Map<string, Identity | undefined>();
  const applied: ArtistEdit[] = [],
    unresolved: ArtistMiss[] = [];
  const candidates: ArtistProposal[] = [],
    seen = new Set<string>();
  const possible = Array.isArray(proposals) ? proposals.slice(0, 80) : [];
  for (const raw of possible) {
    const p = readProposal(raw);
    if (
      !p ||
      !plausible(p.heard, p.artist) ||
      known.has(compact(p.artist)) ||
      !offsets(transcript, p.heard).length
    )
      continue;
    const key = JSON.stringify([p.heard, p.artist]);
    if (!seen.has(key)) {
      seen.add(key);
      candidates.push(p);
    }
  }
  for (const p of candidates) {
    const key = compact(p.artist);
    if (!identities.has(key)) {
      if (requests >= max) {
        unresolved.push({ find: p.heard, replace: p.artist, reason: "artist_query_budget" });
        continue;
      }
      let identity: Identity | undefined;
      try {
        const quote = p.artist.replace(/([+\-!(){}\[\]^"~*?:\\/&|])/g, "\\$1");
        requests++;
        const search = await musicBrainzGet("artist", { query: `artist:"${quote}"`, limit: "10" }, env);
        const id = artistId(search, p.artist);
        if (id && requests < max) {
          requests++;
          const data = await musicBrainzGet(
            `artist/${id}`,
            { inc: "aliases+release-groups+recordings+artist-rels" },
            env,
          );
          identity = catalogIdentity(data, id, p.artist, search);
        }
      } catch {
        /* An unavailable source cannot authorize the proposed spelling. */
      }
      identities.set(key, identity);
    }
    const identity = identities.get(key);
    if (!identity) {
      unresolved.push({ find: p.heard, replace: p.artist, reason: "artist_identity_unverified" });
      continue;
    }
    const replacement = grammaticalArtistName(p, identity.name);
    if (!replacement) {
      unresolved.push({ find: p.heard, replace: p.artist, reason: "artist_grammatical_suffix_unverified" });
      continue;
    }
    let found = false;
    for (const at of offsets(transcript, p.heard).slice(0, 20)) {
      const why = corroboration(transcript, at, p, identity, options.title || "");
      if (!why || p.heard === replacement) continue;
      applied.push({
        offset: at,
        find: p.heard,
        replace: replacement,
        kind: "artist",
        artistId: identity.id,
        reason: why,
      });
      found = true;
    }
    if (!found) unresolved.push({ find: p.heard, replace: p.artist, reason: "artist_context_unverified" });
  }
  const safe = applied.filter(
    (a) =>
      !applied.some(
        (b) =>
          b !== a &&
          a.offset < b.offset + b.find.length &&
          b.offset < a.offset + a.find.length &&
          (a.offset !== b.offset || a.find !== b.find || a.replace !== b.replace),
      ),
  );
  const edits = [...new Map(safe.map((e) => [e.offset, e])).values()].sort((a, b) => a.offset - b.offset);
  let cursor = 0,
    text = "";
  for (const e of edits) {
    text += transcript.slice(cursor, e.offset) + e.replace;
    cursor = e.offset + e.find.length;
  }
  return { text: text + transcript.slice(cursor), applied: edits, unresolved, requests };
}
