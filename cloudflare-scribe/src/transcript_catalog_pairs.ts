import { MusicBrainzError, musicBrainzGet } from "./musicbrainz_client.ts";

type CatalogKind = "track" | "release";
interface CatalogProposal {
  kind: CatalogKind;
  artist: string;
  title: string;
  heardArtist: string;
  heardTitle: string;
}
interface VerifiedPair { entityId: string; artistId: string; artist: string; title: string }
interface CatalogEdit { offset: number; find: string; replace: string; kind: CatalogKind | "artist"; reason: string }
interface LocatedPair { artist: number; title: number }
interface UnresolvedPair extends Partial<CatalogProposal> { index: number; reason: string }

const MBID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const GENERIC = /^(?:a|an|the|it|me|he|she|they|we|you|i|my|our|his|her|their|artist|album|song|track|singer|band|the band|the artist|the album|this album|the song|this song|their album|his album|her album)$/i;

function proposalFrom(value: unknown): CatalogProposal | undefined {
  if (!value || typeof value !== "object") return;
  const p = value as Record<string, unknown>;
  const literal = (field: unknown): field is string => typeof field === "string" && field === field.trim() &&
    field.length >= 2 && field.length <= 100 && !/[\x00-\x1f\x7f<>*`]/.test(field) &&
    /[\p{L}\p{N}]/u.test(field) && !GENERIC.test(field) && field.split(/\s+/u).length <= 10;
  if ((p.kind !== "track" && p.kind !== "release") || !literal(p.artist) || !literal(p.title) ||
      !literal(p.heardArtist) || !literal(p.heardTitle)) return;
  return { kind: p.kind, artist: p.artist, title: p.title, heardArtist: p.heardArtist, heardTitle: p.heardTitle };
}

const canonical = (s: string) => s.normalize("NFC").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/gu, " ").trim().toLowerCase();
const letters = (s: string) => canonical(s).normalize("NFKD").replace(/\p{M}/gu, "").replace(/\$/g, "s").replace(/[^\p{L}\p{N}]/gu, "");

function closeEntitySpelling(heard: string, proposed: string) {
  if (canonical(heard) === canonical(proposed)) return true;
  const a = letters(heard), b = letters(proposed);
  if (!a || !b || a[0] !== b[0] || Math.min(a.length, b.length) < 4) return false;
  if (a === b) return true;
  // Whole common words are especially prone to incidental matches in commentary.
  if (!/\s/.test(heard) && !/\s/.test(proposed) && !/[\d$]|(.)\1\1/iu.test(proposed)) return false;
  const maximum = Math.min(2, Math.floor(Math.max(a.length, b.length) / 5));
  if (maximum < 1 || Math.abs(a.length - b.length) > maximum) return false;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + Number(a[i - 1] !== b[j - 1]));
    row = next;
  }
  return row[b.length] <= maximum;
}

function adjacentPair(text: string, p: CatalogProposal): LocatedPair | undefined {
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const artist = esc(p.heardArtist), title = esc(p.heardTitle);
  const kind = p.kind === "track" ? "(?:track|song|single|recording)" : "(?:album|record|release|project|EP|LP|mixtape)";
  const spaces = "[ \\t]+";
  const openQuote = '["“‘]?', closeQuote = '["”’]?';
  const connectors = [
    { first: "artist" as const, a: artist, b: title,
      join: `(?:['’]s?${spaces}(?:${kind}${spaces})?|${spaces}(?:(?:with${spaces})?(?:the|their|his|her)${spaces})?${kind}(?:,|${spaces}(?:called|titled))?${spaces}|${spaces}[-–—]${spaces})` },
    { first: "title" as const, a: title, b: artist,
      join: `${closeQuote},?${spaces}(?:${kind}${spaces})?(?:by|from)${spaces}` },
  ];
  const matches: LocatedPair[] = [];
  for (const { first, a, b, join } of connectors) {
    const pattern = new RegExp(`(?<![\\p{L}\\p{M}\\p{N}$])(?<![\\p{L}\\p{N}]['’])(${a})(${join}${openQuote})(${b})(?![\\p{L}\\p{M}\\p{N}$]|['’][\\p{L}\\p{N}])`, "giu");
    for (const match of text.matchAll(pattern)) {
      const start = match.index;
      const second = start + match[1].length + match[2].length;
      // Proposals specify the literal source surface, including case. Case folding is for connector words only.
      if (match[1] !== (first === "artist" ? p.heardArtist : p.heardTitle) ||
        match[3] !== (first === "artist" ? p.heardTitle : p.heardArtist)) continue;
      matches.push(first === "artist" ? { artist: start, title: second } : { artist: second, title: start });
      if (matches.length > 1) return;
    }
  }
  return matches[0];
}

const DESCRIPTIVE_WORDS = new Set(("a an the of for to in on and or by at with my your their we it is this that new some all " +
  "good great nice bad best worst next perfect favorite favourite local famous popular little big weird small long short other " +
  "track song album record single music artist group band singer man woman people day night time").split(" "));

function spokenCatalogPairs(text: string): CatalogProposal[] {
  // Without a model, require written proper-name cues and an explicit work type and attribution.
  const word = String.raw`[\p{Lu}\p{Lt}\d$][\p{L}\p{M}\p{N}$]*(?:[-'’][\p{L}\p{M}\p{N}$]+)*`;
  const name = `${word}(?:[ \\t]+(?:(?:of|the|and|in|on|for|to)[ \\t]+)?${word}){1,3}`;
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}'’])(${name})["”’]?[ \\t]+(album|record|EP|LP|mixtape|track|song|single)[ \\t]+(?:by|from)[ \\t]+(${name})(?![\\p{L}\\p{N}'’])`, "gu");
  const out: CatalogProposal[] = [];
  for (const match of text.matchAll(pattern)) {
    const [, heardTitle, type, heardArtist] = match;
    if (/^(?:And|But|So|This|That|I|My|You|We|It|In|On)\b/.test(heardTitle) || /['’](?:s|re|ve|ll|d|m|t)$/i.test(heardArtist)) continue;
    const titleKeys = heardTitle.toLowerCase().split(/\s+/).filter((word) => !DESCRIPTIVE_WORDS.has(word));
    const artistKeys = heardArtist.toLowerCase().split(/\s+/).filter((word) => !DESCRIPTIVE_WORDS.has(word));
    if (!titleKeys.length || !artistKeys.length || new Set([...titleKeys, ...artistKeys]).size < 3) continue;
    const kind = /^(?:track|song|single)$/.test(type) ? "track" : "release";
    const p = proposalFrom({ kind, title: heardTitle, artist: heardArtist, heardTitle, heardArtist });
    if (p) out.push(p);
    if (out.length === 3) break;
  }
  return out;
}

function fuzzyField(value: string) {
  const terms = value.normalize("NFKC").match(/[\p{L}\p{N}]+/gu) || [];
  return `(${terms.map((term) => term.length >= 4 ? `${term}~1` : `"${term}"`).join(" AND ")})`;
}

function fuzzyIdentityAgrees(heard: string, catalog: string) {
  if (!closeEntitySpelling(heard, catalog)) return false;
  if (canonical(heard) === canonical(catalog)) return true;
  // Keep one independently matching whole word on each changed side of a fuzzy query.
  const a = canonical(heard).split(/\s+/u), b = canonical(catalog).split(/\s+/u);
  return a.length === b.length && a.filter((w, i) => w !== b[i]).length === 1 &&
    a.some((w, i) => w === b[i] && w.length >= 3 && !["the", "and", "for"].includes(w));
}

function catalogIdentity(data: Record<string, unknown>, p: CatalogProposal, discovered: boolean): VerifiedPair | undefined {
  const rows = data[p.kind === "track" ? "recordings" : "release-groups"];
  // Incomplete pages cannot rule out a second identity sharing this title and credit.
  if (!Array.isArray(rows) || !Number.isInteger(data.count) || Number(data.count) !== rows.length) return;
  const matches = new Map<string, VerifiedPair>();
  const qualified = new Set<string>();
  for (const row of rows) {
    if (!row || !MBID.test(row.id) || typeof row.title !== "string" || row.title.length > 100 || /[\x00-\x1f<>*`]/.test(row.title)) continue;
    const agrees = discovered ? fuzzyIdentityAgrees : (heard: string, catalog: string) => canonical(heard) === canonical(catalog);
    if (!agrees(p.title, row.title)) continue;
    if (p.kind === "release" && row["primary-type"] !== "Album" && row["primary-type"] !== "EP") continue;
    const credits = row["artist-credit"];
    if (!Array.isArray(credits)) continue;
    for (const c of credits) {
      if (!c?.artist || !MBID.test(c.artist.id)) continue;
      const name = [c.name, c.artist.name].find((n) => typeof n === "string" && n.length <= 100 && !/[\x00-\x1f<>*`]/.test(n) && agrees(p.artist, n));
      if (!name) continue;
      const key = `${row.id}/${c.artist.id}`;
      matches.set(key, { entityId: row.id, artistId: c.artist.id, artist: name, title: row.title });
      if (!discovered || Number(row.score) >= 95) qualified.add(key);
    }
  }
  return matches.size === 1 && qualified.size === 1 ? matches.values().next().value : undefined;
}

export function catalogPairQueryBudget() {
  return { queried: new Map<string, VerifiedPair | undefined>(), lookupErrors: new Map<string, string>() };
}

export async function verifyTranscriptCatalogPairs(
  transcript: string,
  proposals: unknown,
  env: { DB: D1Database; MUSICBRAINZ_USER_AGENT?: string; PUBLIC_BASE_URL?: string },
  budget = catalogPairQueryBudget(),
): Promise<{ text: string; applied: CatalogEdit[]; unresolved: UnresolvedPair[] }> {
  const unresolved: UnresolvedPair[] = [];
  const proposed: Array<{ edits: CatalogEdit[]; index: number }> = [];
  const model = Array.isArray(proposals) ? proposals.slice(0, 12) : [];
  const candidates = [...model, ...spokenCatalogPairs(transcript)];
  const note = (index: number, reason: string) => unresolved.push({ ...proposalFrom(candidates[index]), index, reason });
  if (Array.isArray(proposals) && proposals.length > 12) unresolved.push({ index: 12, reason: "proposal_limit" });
  const verifiedLocations = new Set<string>();
  const { queried, lookupErrors } = budget;
  for (const [index, raw] of candidates.entries()) {
    const discovered = index >= model.length;
    const p = proposalFrom(raw);
    if (!p) { note(index, "invalid_proposal"); continue; }
    if (!discovered && canonical(p.heardArtist) === canonical(p.artist) && canonical(p.heardTitle) === canonical(p.title)) continue;
    const location = adjacentPair(transcript, p);
    if (!location || !closeEntitySpelling(p.heardArtist, p.artist) || !closeEntitySpelling(p.heardTitle, p.title)) {
      note(index, "spoken_pair_missing_ambiguous_or_dissimilar"); continue;
    }
    const span = `${p.kind}:${location.artist}:${location.title}`;
    if (discovered && verifiedLocations.has(span)) continue;
    const key = JSON.stringify([discovered, p.kind, canonical(p.artist), canonical(p.title)]);
    if (!queried.has(key)) {
      if (queried.size >= 3) { note(index, "query_budget"); continue; }
      const quote = (s: string) => s.replace(/([+\-!(){}\[\]^"~*?:\\/&|])/g, "\\$1");
      const field = p.kind === "track" ? "recording" : "releasegroup";
      const query = discovered
        ? `${field}:${fuzzyField(p.heardTitle)} AND artist:${fuzzyField(p.heardArtist)}`
        : `${field}:"${quote(p.title)}" AND artist:"${quote(p.artist)}"`;
      try {
        const data = await musicBrainzGet(p.kind === "track" ? "recording" : "release-group", { query, limit: "10" }, env);
        queried.set(key, catalogIdentity(data, p, discovered));
      } catch (error) {
        queried.set(key, undefined);
        lookupErrors.set(key, "catalog_lookup_" + (error instanceof MusicBrainzError ? error.code : "unavailable"));
      }
    }
    const identity = queried.get(key);
    if (!identity) { note(index, lookupErrors.get(key) || "catalog_identity_unverified"); continue; }
    verifiedLocations.add(span);
    const reason = `${discovered ? "Explicit spoken pair" : "Verified proposed pair"}, MusicBrainz ${p.kind === "track" ? "recording" : "release-group"} ${identity.entityId}, artist ${identity.artistId}`;
    const edits: CatalogEdit[] = [];
    if (canonical(p.heardArtist) !== canonical(identity.artist)) edits.push({ offset: location.artist, find: p.heardArtist, replace: identity.artist, kind: "artist", reason });
    if (canonical(p.heardTitle) !== canonical(identity.title)) edits.push({ offset: location.title, find: p.heardTitle, replace: identity.title, kind: p.kind, reason });
    if (edits.length) proposed.push({ index, edits });
  }
  // Reject both sets involved in a disagreement, preserving the verified pair as a unit.
  const conflicted = new Set<number>();
  for (const a of proposed) for (const b of proposed) {
    if (a.index >= b.index) continue;
    if (a.edits.some((x) => b.edits.some((y) => x.offset < y.offset + y.find.length && y.offset < x.offset + x.find.length &&
        (x.offset !== y.offset || x.find !== y.find || x.replace !== y.replace)))) {
      conflicted.add(a.index); conflicted.add(b.index);
    }
  }
  const unique = new Map<number, CatalogEdit>();
  for (const group of proposed) {
    if (conflicted.has(group.index)) { note(group.index, "overlapping_catalog_pairs"); continue; }
    for (const e of group.edits) unique.set(e.offset, e);
  }
  const applied = [...unique.values()].sort((a, b) => a.offset - b.offset);
  let cursor = 0, text = "";
  for (const e of applied) { text += transcript.slice(cursor, e.offset) + e.replace; cursor = e.offset + e.find.length; }
  return { text: text + transcript.slice(cursor), applied, unresolved };
}
