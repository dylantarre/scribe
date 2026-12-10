interface MusicBrainzEnv {
  DB: D1Database;
  MUSICBRAINZ_USER_AGENT?: string;
  PUBLIC_BASE_URL?: string;
}

export class MusicBrainzError extends Error {
  code: string;

  constructor(code: string) {
    super(`MusicBrainz request failed (${code})`);
    this.name = "MusicBrainzError";
    this.code = code;
  }
}

const MBID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ORIGIN = "https://musicbrainz.org";
const DEFAULT_USER_AGENT = "scribe-automation/1.0 (https://github.com/dylantarre/scribe)";
const DATABASE_NOW_MS = "CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)";
const FETCH_TIMEOUT_MS = 4500;
const COOLDOWN_MS = 1100;

// D1 serializes conditional updates on its primary. Hold the lease through receipt of
// the response, then start the cooldown, so delayed or overlapping workflows cannot burst.
async function acquireRequest(db: D1Database, owner: string) {
  const claim = db.prepare(`UPDATE musicbrainz_rate_limit SET owner = ?, available_at_ms = ${DATABASE_NOW_MS} + ?
    WHERE id = 1 AND available_at_ms <= ${DATABASE_NOW_MS} RETURNING id`);
  if (await claim.bind(owner, FETCH_TIMEOUT_MS + 5000).first()) return;
  const row = await db.prepare(`SELECT available_at_ms - ${DATABASE_NOW_MS} AS wait_ms
    FROM musicbrainz_rate_limit WHERE id = 1`).first<{ wait_ms: number }>();
  if (row && row.wait_ms <= COOLDOWN_MS + 50) {
    await new Promise((resolve) => setTimeout(resolve, Math.max(0, row.wait_ms) + 10));
    if (await claim.bind(owner, FETCH_TIMEOUT_MS + 5000).first()) return;
  }
  throw new MusicBrainzError("busy");
}

function retryCooldown(response: Response) {
  const raw = response.headers.get("retry-after")?.trim();
  if (!raw) return 10_000;
  const millis = /^\d+$/.test(raw) ? Number(raw) * 1000 : Date.parse(raw) - Date.now();
  return Number.isFinite(millis) ? Math.min(300_000, Math.max(COOLDOWN_MS, millis)) : 10_000;
}

export async function musicBrainzGet(entity: string, params: Record<string, string>, env: MusicBrainzEnv) {
  const url = new URL(`/ws/2/${entity}`, ORIGIN);
  const [kind, id, ...extra] = entity.split("/");
  if (!["release", "artist", "release-group", "recording"].includes(kind) || extra.length || (id !== undefined && !MBID.test(id))) {
    throw new MusicBrainzError("invalid_entity");
  }
  url.search = new URLSearchParams({ ...params, fmt: "json" }).toString();
  url.searchParams.sort();
  const cacheBase = env.PUBLIC_BASE_URL || "https://scribe-automation.dylan-fef.workers.dev";
  const key = new Request(new URL(`/__musicbrainz_cache/v1${url.pathname}${url.search}`, cacheBase));
  const cache = typeof caches === "undefined" ? undefined : caches.default;
  try {
    const hit = await cache?.match(key);
    if (hit) return await hit.json<Record<string, unknown>>();
  } catch { /* Cache availability does not affect catalog correctness. */ }

  const owner = crypto.randomUUID();
  await acquireRequest(env.DB, owner);
  let cooldown = COOLDOWN_MS;
  try {
    const response = await fetch(url, {
      headers: { "User-Agent": env.MUSICBRAINZ_USER_AGENT || DEFAULT_USER_AGENT, Accept: "application/json" },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      redirect: "manual",
    });
    if (!response.ok) {
      if (response.status === 429 || response.status === 503) cooldown = retryCooldown(response);
      throw new MusicBrainzError(`http_${response.status}`);
    }
    const data = await response.json<Record<string, unknown>>();
    if (!data || Array.isArray(data) || typeof data !== "object") throw new MusicBrainzError("invalid_json_object");
    const ttl = id ? 86400 : 21600;
    try {
      await cache?.put(key, Response.json(data, { headers: { "Cache-Control": `public, max-age=${ttl}` } }));
    } catch { /* Return the verified network response on cache write failure. */ }
    return data;
  } finally {
    // On a failed release the short lease expires. Retain the successful lookup result.
    await env.DB.prepare(`UPDATE musicbrainz_rate_limit SET owner = NULL, available_at_ms = ${DATABASE_NOW_MS} + ?
      WHERE id = 1 AND owner = ?`).bind(cooldown, owner).run().catch(() => undefined);
  }
}

export interface ArtistReleaseGroup {
  id: string;
  title: string;
  primaryType: "Album" | "EP";
}

export async function browseArtistReleaseGroups(artistMbid: string, env: MusicBrainzEnv): Promise<ArtistReleaseGroup[]> {
  if (!MBID.test(artistMbid)) return [];
  const data = await musicBrainzGet("release-group", { artist: artistMbid, type: "album|ep", inc: "artist-credits", limit: "100" }, env);
  if (!Array.isArray(data["release-groups"])) return [];
  const seen = new Set<string>();
  const groups: ArtistReleaseGroup[] = [];
  for (const entry of data["release-groups"].slice(0, 100)) {
    if (!entry || typeof entry !== "object") continue;
    const { id, title, "primary-type": primaryType } = entry;
    if (typeof id !== "string" || !MBID.test(id) || seen.has(id) || typeof title !== "string" || !title.trim() || title.length > 140) continue;
    if (primaryType !== "Album" && primaryType !== "EP") continue;
    const credits: unknown = entry["artist-credit"];
    if (!Array.isArray(credits) || !credits.some((credit) => credit?.artist?.id === artistMbid)) continue;
    seen.add(id);
    groups.push({ id, title: title.trim(), primaryType });
  }
  return groups;
}
