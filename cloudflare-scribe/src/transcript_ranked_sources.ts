import type { MusicReference } from "./transcript_music_catalog.ts";

// Only explicitly linked public music publishers. Never follow a link on the
// publisher's page or a redirect to another origin.
const publishers = new Set(["pastemagazine.com", "pitchfork.com", "rollingstone.com", "billboard.com", "stereogum.com", "nme.com"]);
const songList = /\b(?:songs?|tracks?|singles?)\b/i;
const listCue = /\b(?:lists?|rank(?:ed|ing|ings)?|best|greatest|favou?rite|top|countdown|every|essential)\b/i;
const maxEntries = 200;
const maxBytes = 2 * 1024 * 1024;

function supportedUrl(raw: string) {
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.username || url.password || url.port ||
        !publishers.has(url.hostname.replace(/^www\./, "")) || url.pathname.length < 2) return;
    // The query on editorial links can contain tracking parameters; keep
    // the path that identifies the article in the correction audit.
    url.search = "";
    url.hash = "";
    return url.href;
  } catch { return; }
}

export function rankedSourceLinks(description: string) {
  const introduction = description.split(/^\s*={4,}\s*$/m, 1)[0];
  const links = new Set<string>();
  for (const m of introduction.matchAll(/https:\/\/[^\s<>"']+/gi)) {
    const url = supportedUrl(m[0].replace(/[.,;:!?)\]]+$/g, ""));
    if (!url) continue;
    const path = new URL(url).pathname.replace(/[-_/]/g, " ");
    const before = introduction.slice(Math.max(0, m.index - 230), m.index);
    if ((songList.test(path) && listCue.test(path)) || (listCue.test(before) && songList.test(before))) links.add(url);
    if (links.size === 2) break;
  }
  return [...links];
}

const entities: Record<string, string> = {
  amp: "&", quot: '"', apos: "'", ldquo: "“", rdquo: "”", lsquo: "‘", rsquo: "’", nbsp: " ",
  ndash: "–", mdash: "—", lt: "<", gt: ">",
};
function plain(value: string) {
  return value.replace(/<br\b[^>]*>/gi, " ").replace(/<[^>]+>/g, "")
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, entity: string) => {
      if (!entity.startsWith("#")) return entities[entity.toLowerCase()] ?? all;
      const n = entity[1].toLowerCase() === "x" ? parseInt(entity.slice(2), 16) : Number(entity.slice(1));
      return n >= 32 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : "";
    }).replace(/\s+/g, " ").trim();
}
function validField(value: string) {
  return value.length > 0 && value.length <= 150 && /[\p{L}\p{N}]/u.test(value) &&
    !/[<>\u0000-\u001f]|https?:\/\/|&(?:#|[a-z]+\;)/i.test(value);
}

export function parseRankedSongList(html: string, sourceUrl: string): MusicReference[] {
  const url = supportedUrl(sourceUrl);
  if (!url) return [];
  const content = html.replace(/<!--[\s\S]*?-->|<(script|style|nav|aside|footer)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "");
  const article = /<article\b[^>]*>([\s\S]*?)<\/article\s*>/i.exec(content)?.[1] || content;
  const heading = plain(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(article)?.[1] || "");
  if (!songList.test(heading) || !listCue.test(heading)) return [];

  const refs: MusicReference[] = [];
  const ranks = new Set<number>();
  for (const item of article.matchAll(/<(h[2-6]|li)\b[^>]*>([\s\S]*?)<\/\1\s*>/gi)) {
    if (item[2].length > 1000) continue;
    const entry = /^#?(\d{1,4})[.):\s–-]+\s*(.+)$/u.exec(plain(item[2]));
    if (!entry) continue;
    const rank = Number(entry[1]);
    if (rank < 1 || rank > 1000) continue;
    const name = entry[2].replace(/\s+\(\d{4}\)\s*$/u, "").trim();
    // Accept an explicitly attributed heading. Ignore the writer's prose,
    // free-form snippets and single bare names elsewhere on the page.
    const artistFirst = /^(.{1,150}?)(?:\s*:\s*|\s+[-–—]\s+|,\s+)[“"](.{1,150})[”"]$/u.exec(name);
    const titleFirst = /^[“"](.{1,150}?)[”"],?\s+(?:by\s+|[-–—]\s+)(.{1,150})$/u.exec(name);
    const artist = (artistFirst?.[1] || titleFirst?.[2] || "").trim();
    const title = (artistFirst?.[2] || titleFirst?.[1] || "").trim();
    if (!validField(artist) || !validField(title)) continue;
    if (ranks.has(rank) || refs.length >= maxEntries) return [];
    ranks.add(rank);
    refs.push({ kind: "track", name: title, artist, rank, sourceUrl: url, origin: "linked_ranked_list" });
  }
  if (refs.length < 3) return [];
  const direction = Math.sign(refs[1].rank! - refs[0].rank!);
  return refs.every((r, i) => !i || Math.sign(r.rank! - refs[i - 1].rank!) === direction) ? refs : [];
}

async function readRankedSource(url: string) {
  const response = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(6500),
    headers: { Accept: "text/html", "User-Agent": "TheNeedleDropScribe/1.0 (+https://theneedledrop.com)" },
    cf: { cacheEverything: true, cacheTtlByStatus: { "200-299": 86400, "400-599": 0 } } });
  if (!response.ok || !response.body || !/\btext\/html\b/i.test(response.headers.get("Content-Type") || "") ||
      Number(response.headers.get("Content-Length")) > maxBytes) {
    await response.body?.cancel();
    return { refs: [], status: response.ok ? "unsupported_response" : "http_" + response.status };
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let size = 0, html = "";
  for (;;) {
    const packet = await reader.read();
    if (packet.done) break;
    size += packet.value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      return { refs: [], status: "too_large" };
    }
    html += decoder.decode(packet.value, { stream: true });
  }
  const refs = parseRankedSongList(html + decoder.decode(), url);
  return { refs, status: refs.length ? "verified" : "no_ranked_credits" };
}

type SnapshotStore = Pick<R2Bucket, "get" | "put">;
const dayMs = 24 * 60 * 60 * 1000;

export async function rankedSnapshotKey(url: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(url));
  const hash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  return "music-sources/ranked/v1/" + hash + ".json";
}

export function rankedSnapshot(sourceUrl: string, refs: readonly MusicReference[], capturedAt: string) {
  return { version: 1, sourceUrl, capturedAt, entries: refs.map(({rank, artist, name}) => ({rank, artist, title: name})) };
}

async function savedCredits(store: SnapshotStore, key: string, url: string) {
  const object = await store.get(key);
  if (!object || object.size > 200_000) return;
  const snapshot = await object.json<ReturnType<typeof rankedSnapshot>>();
  const age = Date.now() - Date.parse(snapshot?.capturedAt);
  if (snapshot?.version !== 1 || snapshot.sourceUrl !== url || !Number.isFinite(age) || age < 0 || age > 30 * dayMs ||
      !Array.isArray(snapshot.entries) || snapshot.entries.length < 3 || snapshot.entries.length > maxEntries) return;
  const refs: MusicReference[] = [];
  let direction = 0;
  for (const entry of snapshot.entries) {
    if (!entry || !Number.isInteger(entry.rank) || entry.rank! < 1 || entry.rank! > 1000 ||
        typeof entry.artist !== "string" || typeof entry.title !== "string" || !validField(entry.artist) || !validField(entry.title)) return;
    if (refs.length) {
      const next = Math.sign(entry.rank! - refs[refs.length - 1].rank!);
      if (!next || (direction && next !== direction)) return;
      direction = next;
    }
    refs.push({kind:"track", name:entry.title, artist:entry.artist, rank:entry.rank, sourceUrl:url, origin:"linked_ranked_list"});
  }
  return { refs, age, capturedAt: snapshot.capturedAt };
}

async function creditsForUrl(url: string, store?: SnapshotStore) {
  const key = await rankedSnapshotKey(url);
  let saved: Awaited<ReturnType<typeof savedCredits>>;
  if (store) {
    try { saved = await savedCredits(store,key,url); }
    catch { /* An unavailable cache must not prevent a live lookup. */ }
  }
  if (saved && saved.age < dayMs) return {url, refs:saved.refs, status:"verified_snapshot", capturedAt:saved.capturedAt};
  let live: Awaited<ReturnType<typeof readRankedSource>>;
  try { live = await readRankedSource(url); }
  catch (error) { live = {refs:[],status:error instanceof Error ? error.name : "unavailable"}; }
  if (live.refs.length) {
    const capturedAt = new Date().toISOString();
    if (store) {
      try { await store.put(key,JSON.stringify(rankedSnapshot(url,live.refs,capturedAt)), {httpMetadata:{contentType:"application/json"}}); }
      catch { /* Valid publisher credits can still be used in this run. */ }
    }
    return {url,...live,capturedAt};
  }
  if (saved && /^(?:http_(?:403|408|429|5\d\d)|TypeError|TimeoutError|AbortError|unavailable)$/.test(live.status))
    return {url, refs:saved.refs, status:"verified_snapshot_after_" + live.status, capturedAt:saved.capturedAt};
  return {url,...live};
}

export async function linkedRankedSongCredits(description: string, store?: SnapshotStore) {
  return Promise.all(rankedSourceLinks(description).map(url => creditsForUrl(url, store)));
}
