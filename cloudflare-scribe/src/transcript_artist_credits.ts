interface VideoMusicMetadata {
  title?: string;
  description?: string;
  channelId?: string;
  channelTitle?: string;
}

export function roundupTrackCredits(metadata: VideoMusicMetadata) {
  const needleDrop = metadata.channelId
    ? metadata.channelId === "UCt7fwAhXDy3oNFTAzF2o8Pw"
    : /^(?:the ?needle ?drop|@theneedledrop)$/i.test(metadata.channelTitle || "");
  if (!needleDrop || !/\bweekly track roundup\b/i.test(metadata.title || "")) return [];
  const lines = (metadata.description || "").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const start = lines.findIndex((line) => /^!*\s*BEST TRACKS THIS WEEK\s*!*$/i.test(line));
  if (start < 0) return [];

  const credits: Array<{ artist: string; track: string }> = [];
  for (let index = start + 1; index + 1 < lines.length && credits.length < 60; index++) {
    if (/^={3,}$/.test(lines[index])) break;
    if (!/^https?:\/\/\S+$/i.test(lines[index + 1])) continue;
    const entry = /^(.{1,100}?)\s+[-–—]\s+(.{1,140})$/u.exec(lines[index]);
    if (!entry || /https?:\/\/|[<>]/i.test(entry[0])) continue;
    credits.push({ artist: entry[1].trim(), track: entry[2].trim() });
  }
  return credits;
}

// Each complete name was corrected in at least two published transcripts. A
// title credit must independently confirm the spelling on the current video.
const artistAliases: ReadonlyArray<readonly [string, RegExp]> = [
  ["Protomartyr", /proto martyr/giu],
  ["2hollis", /two hollis/giu],
  ["Gilla Band", /gilliband/giu],
  ["Ninajirachi", /nina jirachi/giu],
  ["Fontaines D.C.", /fontaine['’]s dc/giu],
  ["JPEGMAFIA", /jpeg mafia/giu],
  ["Westside Gunn", /west side gun/giu],
  ["Fenix Flexin", /phoenix flexen/giu],
  ["Swaggerboyz", /swagger boys/giu],
];

export function editorVerifiedArtistPatches(transcript: string, creditedArtists: readonly string[]) {
  const names = new Set(creditedArtists.map((name) => name.toLowerCase()));
  const patches = [];
  for (const [artist, pattern] of artistAliases) {
    if (!names.has(artist.toLowerCase())) continue;
    const found = new Set<string>();
    for (const match of transcript.matchAll(pattern)) {
      const end = match.index + match[0].length;
      if (/[\p{L}\p{N}\p{M}$]$/u.test(transcript.slice(0, match.index)) ||
          /^[\p{L}\p{N}\p{M}$]/u.test(transcript.slice(end))) continue;
      found.add(match[0]);
    }
    for (const find of found) {
      patches.push({
        find,
        replace: artist,
        occurrences: "all" as const,
        source: "editor_verified_artist" as const,
        reason: "Published writers corrected this name in multiple transcripts; the current video credits the artist.",
      });
    }
  }
  return patches;
}
