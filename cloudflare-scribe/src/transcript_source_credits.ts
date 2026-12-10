import { catalogKey, uniqueMusicReferences, type MusicReference } from "./transcript_music_catalog.ts";

const needleDropChannel = "UCt7fwAhXDy3oNFTAzF2o8Pw";

export function monthlyAlbumCredits(
  channel: string | undefined,
  title: string,
  description: string,
): MusicReference[] {
  if (channel !== needleDropChannel || !/^great albums\s*[:–-]/i.test(title)) return [];
  const lines = description.split(/\r?\n/).map((line) => line.trim());
  const refs: MusicReference[] = [];
  for (let i = 0; i + 1 < lines.length && refs.length < 100; i++) {
    if (/^={4,}/.test(lines[i])) break;
    if (!/^(?:Review|Listen):\s*https?:\/\//i.test(lines[i + 1])) continue;
    const pair = /^([^<>:\n]{1,100}?)\s+[-–—]\s+([^<>\n]{1,140})$/u.exec(lines[i]);
    if (!pair || pair[0].includes("://")) continue;
    const [, artist, name] = pair;
    refs.push(
      { kind: "artist", name: artist, origin: "video_album_list" },
      { kind: "release", name, artist, origin: "video_album_list" },
    );
  }
  return uniqueMusicReferences(refs);
}

export function pastReviewReferences(
  rows: readonly { title?: string; description?: string }[],
  artist: string,
): MusicReference[] {
  const refs: MusicReference[] = [];
  for (const row of rows) {
    const pair = /^(.{1,100}?)\s+[-–—]\s+(.{1,170})$/.exec(row.title || "");
    if (!pair || catalogKey(pair[1]) !== catalogKey(artist)) continue;
    const tagged = /\s+(?:ALBUM|EP|MIXTAPE|PROJECT|CLASSIC) REVIEW\s*$/i;
    if (
      !tagged.test(pair[2]) &&
      (!/^\s*(?:least\s+)?fav(?:ou?rite)? tracks?:/im.test(row.description || "") ||
        /\b(?:track|song|single) review\b/i.test(pair[2]))
    )
      continue;
    const name = pair[2].replace(tagged, "").trim();
    if (name && !/[<>]/u.test(name))
      refs.push({ kind: "release", name, artist, origin: "earlier_video_review" });
  }
  return uniqueMusicReferences(refs);
}

export async function previousArtistReviews(
  db: D1Database,
  channelId: string,
  artist: string,
  before: string,
) {
  if (channelId !== needleDropChannel || !Number.isFinite(Date.parse(before))) return [];
  const escaped = artist.replace(/[\\%_]/g, "\\$&");
  const rows = await db
    .prepare(
      `SELECT title, description FROM videos WHERE channel_id = ?
    AND published_at < ? AND datetime(discovered_at) < datetime(?) AND title LIKE ? ESCAPE '\\'
    ORDER BY published_at DESC LIMIT 60`,
    )
    .bind(channelId, before, before, escaped + " %")
    .all<{ title: string; description: string }>();
  return pastReviewReferences(rows.results, artist);
}

export function artistAlbumLink(description: string) {
  const match =
    /^\s*Listen:\s*(https:\/\/[a-z0-9-]+\.bandcamp\.com\/album\/[a-z0-9-]+)\/?(?:\?[^\s]*)?\s*$/im.exec(
      description,
    );
  return match?.[1];
}

export function creditedAlbumTracks(
  html: string,
  link: string,
  artist: string,
  title: string,
): MusicReference[] {
  const refs: MusicReference[] = [];
  for (const match of html.matchAll(
    /<script\b[^>]*\btype\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script\s*>/gi,
  )) {
    let album;
    try {
      album = JSON.parse(match[1]);
    } catch {
      continue;
    }
    if (
      album?.["@type"] !== "MusicAlbum" ||
      album["@id"] !== link ||
      typeof album.name !== "string" ||
      !catalogKey(title) ||
      catalogKey(album.name) !== catalogKey(title) ||
      typeof album.byArtist?.name !== "string" ||
      catalogKey(album.byArtist.name) !== catalogKey(artist)
    )
      continue;
    const tracks = album.track?.itemListElement;
    if (!Array.isArray(tracks) || tracks.length > 150) continue;
    for (const entry of tracks) {
      const item = entry?.item;
      if (
        item?.["@type"] !== "MusicRecording" ||
        typeof item.name !== "string" ||
        /[<>\x00-\x1f]/u.test(item.name) ||
        typeof item["@id"] !== "string" ||
        !item["@id"].startsWith(new URL(link).origin + "/track/")
      )
        continue;
      refs.push({ kind: "track", name: item.name, artist, origin: "artist_release_page" });
    }
  }
  return uniqueMusicReferences(refs);
}

export async function fetchCreditedAlbumTracks(description: string, artist: string, title: string) {
  const link = artistAlbumLink(description);
  if (!link) return [];
  const response = await fetch(link, {
    redirect: "manual",
    signal: AbortSignal.timeout(4500),
    headers: { Accept: "text/html", "User-Agent": "TheNeedleDropScribe/1.0 (+https://theneedledrop.com)" },
    cf: { cacheEverything: true, cacheTtlByStatus: { "200-299": 86400, "400-599": 0 } },
  });
  if (!response.ok || !response.body || !/text\/html/i.test(response.headers.get("Content-Type") || "")) {
    await response.body?.cancel();
    return [];
  }
  const reader = response.body.getReader(),
    decoder = new TextDecoder();
  let bytes = 0,
    html = "";
  for (;;) {
    const data = await reader.read();
    if (data.done) break;
    bytes += data.value.byteLength;
    if (bytes > 1024 * 1024) {
      await reader.cancel();
      return [];
    }
    html += decoder.decode(data.value, { stream: true });
    // Album identity and tracks are in one structured metadata block.
    if (/<script[^>]+application\/ld\+json[^>]*>[\s\S]*?<\/script>/i.test(html)) {
      const tracks = creditedAlbumTracks(html, link, artist, title);
      if (tracks.length) {
        await reader.cancel();
        return tracks;
      }
    }
  }
  return creditedAlbumTracks(html + decoder.decode(), link, artist, title);
}

// Link unseparated monthly-list entries back to the channel's own dated review.
export function unseparatedReviewIds(channel: string, title: string, description: string) {
  if (channel !== needleDropChannel || !/^great albums\s*[:–-]/i.test(title)) return [];
  const lines = description.split(/^={4,}/m)[0].split(/\r?\n/);
  const ids = new Set<string>();
  for (let i = 1; i < lines.length; i++) {
    const m = /^Review:\s*https:\/\/(?:www\.)?youtube\.com\/watch\?v=([\w-]{11})\s*$/.exec(lines[i].trim());
    if (m && lines[i - 1].trim() && !/\s[-–—]\s|https?:\/\//.test(lines[i - 1])) ids.add(m[1]);
  }
  return [...ids].slice(0, 20);
}

export function linkedListReviewReferences(rows: readonly { title?: string; description?: string }[]) {
  return uniqueMusicReferences(
    rows.flatMap((row) => {
      const artist = row.title?.split(/\s+[-–—]\s+/)[0];
      const releases = artist ? pastReviewReferences([row], artist) : [];
      return !artist || !releases.length
        ? []
        : [
            { kind: "artist" as const, name: artist, origin: "video_album_list" as const },
            ...releases.map((ref) => ({ ...ref, origin: "video_album_list" as const })),
          ];
    }),
  );
}
export async function linkedListReviews(db: D1Database, channel: string, ids: string[], before: string) {
  if (channel !== needleDropChannel || !ids.length || !Number.isFinite(Date.parse(before))) return [];
  const rows = await db
    .prepare(
      `SELECT title, description FROM videos WHERE channel_id=? AND published_at < ?
    AND datetime(discovered_at) < datetime(?) AND video_id IN (${ids.map(() => "?").join(",")})`,
    )
    .bind(channel, before, before, ...ids)
    .all<{ title: string; description: string }>();
  return linkedListReviewReferences(rows.results);
}
