export interface MusicReference {
  kind: "artist" | "release" | "track";
  name: string;
  artist?: string;
  sourceUrl?: string;
  rank?: number;
  origin: "video_review" | "video_roundup" | "musicbrainz_release" | "musicbrainz_catalog" | "video_album_list" | "earlier_video_review" | "artist_release_page" | "linked_ranked_list";
}

export function catalogKey(value: string) {
  return value.normalize("NFKC").toLowerCase().replace(/[‘’]/g, "'").replace(/[^\p{L}\p{N}$]+/gu, " ").trim();
}

export function uniqueMusicReferences(references: readonly MusicReference[]) {
  const seen = new Set<string>();
  return references.filter(({ kind, name, artist, origin, sourceUrl, rank }) => {
    if (!name.trim() || name.length > 150) return false;
    const key = [kind, name.toLowerCase(), artist?.toLowerCase() ?? "", origin, sourceUrl, rank].join("\n");
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function reviewTrackHints(description: string) {
  const hints = new Set<string>();
  for (const line of description.split(/\r?\n/)) {
    const match = /^\s*(?:least\s+)?fav(?:ou?rite)?\s+tracks?\s*:\s*(.+)$/i.exec(line);
    if (!match) continue;
    for (const item of match[1].split(/,\s+/)) {
      const term = item.trim();
      if (term && term.length <= 140 && !/https?:\/\/|[<>]/i.test(term)) hints.add(term);
    }
  }
  return [...hints].slice(0, 50);
}

export function retrospectiveArtist(title: string) {
  return /^All My (.{1,80}?) (?:Album )?Ratings(?: So Far)?[.!]?$/i.exec(title.trim())?.[1];
}

export function metadataReferences(
  title: string,
  artist: string | undefined,
  work: string | undefined,
  roundup: ReadonlyArray<{ artist: string; track: string }>,
): MusicReference[] {
  const references: MusicReference[] = [];
  if (artist) {
    references.push({ kind: "artist", name: artist, origin: "video_review" });
    if (work) {
      const single = /\b(?:song|single|track)\s+review\b/i.test(title);
      references.push({ kind: single ? "track" : "release", name: work, artist, origin: "video_review" });
    }
  }
  for (const credit of roundup) {
    references.push({ kind: "artist", name: credit.artist, origin: "video_roundup" });
    const [track, feature] = credit.track.split(/\s+(?:ft\.|feat\.|featuring)\s+/i, 2);
    references.push({ kind: "track", name: track, artist: credit.artist, origin: "video_roundup" });
    if (feature && !/[;()[\]]/.test(feature)) {
      for (const name of feature.split(/,\s+/)) {
        if (name.trim()) references.push({kind:"artist", name:name.trim(), origin:"video_roundup"});
      }
    }
  }
  return uniqueMusicReferences(references);
}

function records(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter((item) => item && typeof item === "object") : [];
}

export function creditedArtistId(credits: unknown, expected: string) {
  const ids = new Set<string>();
  for (const credit of records(credits)) {
    const artist = credit.artist as Record<string, unknown> | undefined;
    if (typeof artist?.id !== "string") continue;
    if ([credit.name, artist.name].some((name) => typeof name === "string" && catalogKey(name) === catalogKey(expected))) ids.add(artist.id);
  }
  return ids.size === 1 ? [...ids][0] : undefined;
}

export function matchingCatalogRelease(results: Record<string, unknown>[], artist: string, album: string) {
  const exact = results.filter((release) => typeof release.title === "string" && catalogKey(release.title) === catalogKey(album)
    && typeof release.id === "string" && creditedArtistId(release["artist-credit"], artist));
  const ids = new Set(exact.map((release) => creditedArtistId(release["artist-credit"], artist)));
  return ids.size === 1 ? exact[0] : undefined;
}

export function releaseReferences(release: Record<string, unknown>, expectedArtist: string): MusicReference[] {
  const refs: MusicReference[] = [];
  const addArtists = (credits: unknown) => {
    for (const credit of records(credits)) {
      const artist = credit.artist as Record<string, unknown> | undefined;
      const name = typeof credit.name === "string" ? credit.name : artist?.name;
      if (typeof name === "string") refs.push({ kind: "artist", name, origin: "musicbrainz_release" });
    }
  };
  if (typeof release.title === "string") refs.push({ kind: "release", name: release.title, artist: expectedArtist, origin: "musicbrainz_release" });
  addArtists(release["artist-credit"]);
  for (const medium of records(release.media)) {
    for (const track of records(medium.tracks)) {
      const recording = track.recording as Record<string, unknown> | undefined;
      const credits = records(track["artist-credit"]);
      const recordingCredits = records(recording?.["artist-credit"]);
      const primary = (credits[0] || recordingCredits[0])?.name;
      const name = typeof track.title === "string" ? track.title : recording?.title;
      if (typeof name === "string") refs.push({ kind: "track", name, artist: typeof primary === "string" ? primary : expectedArtist, origin: "musicbrainz_release" });
      addArtists(credits);
      addArtists(recordingCredits);
    }
  }
  return uniqueMusicReferences(refs);
}

// Some artists spell two different releases as all-consonant abbreviations.
// Require the speaker to name both in a list of that artist's projects.
export function applyPairedCatalogAbbreviations(text: string, artist: string | undefined, refs: readonly MusicReference[]) {
  const applied: Array<{offset: number; find: string; replace: string; kind: "release"; reason: string}> = [];
  if (!artist) return {text, applied};
  const skeleton = (value: string) => value.toLowerCase().replace(/ck/g, "k").replace(/[aeiou]/g, "");
  const candidates = refs.filter(ref => ref.kind === "release" && ref.origin === "musicbrainz_catalog"
    && ref.artist === artist && /^[B-DF-HJ-NP-TV-Z]{2,6} [B-DF-HJ-NP-TV-Z]{2,6}$/.test(ref.name));
  if (candidates.length < 2) return {text, applied};
  const phrase = /\b(their|his|her) ([A-Z][a-z]{2,12} [A-Z][a-z]{2,12}) and ([A-Z][a-z]{2,12} [A-Z][a-z]{2,12})(?:\s+(?:kind of|bootleg|early|earlier|solo|previous|independent|collaborative|studio|debut)){0,2}\s+(?:projects|records|albums|EPs|releases)\b/g;
  for (const m of text.matchAll(phrase)) {
    const heardTitles = [m[2], m[3]];
    const pair = heardTitles.map(heard => candidates.filter(ref => skeleton(heard) === ref.name.toLowerCase()));
    if (pair.some(hits => hits.length !== 1) || pair[0][0].name === pair[1][0].name) continue;
    for (const [i, find] of heardTitles.entries()) applied.push({
      offset: m.index + m[1].length + 1 + (i === 0 ? 0 : m[2].length + 5), find, replace: pair[i][0].name,
      kind: "release", reason: "two_spoken_projects_match_two_verified_artist_release_titles",
    });
  }
  let next = text;
  for (const e of [...applied].reverse()) next = next.slice(0,e.offset) + e.replace + next.slice(e.offset + e.find.length);
  return {text:next, applied};
}
