// Native Facebook Page video posting for videos discovered on the monitored YouTube channels.
//
// The heavy work (YouTube download and the Facebook upload) runs in FacebookVideoContainer.
// This module owns the queue: which videos are posted, when, and how failures are retried
// without publishing the same video twice.

export interface FacebookVideoEnv {
  DB: D1Database;
  FACEBOOK_VIDEO_ENABLED?: string;
  FACEBOOK_PAGE_ID?: string;
  FACEBOOK_PAGE_ACCESS_TOKEN?: string;
  FACEBOOK_GRAPH_VERSION?: string;
  FACEBOOK_VIDEO_START_AT?: string;
  FACEBOOK_VIDEO_BACKFILL_AFTER_HOURS?: string;
  FACEBOOK_VIDEO_BACKFILL_GAP_MINUTES?: string;
  FACEBOOK_VIDEO_MIN_GAP_MINUTES?: string;
  FACEBOOK_VIDEO_LONG_DELAY_HOURS?: string;
  FACEBOOK_VIDEO_SHORT_MAX_SECONDS?: string;
  FACEBOOK_VIDEO_MAX_SECONDS?: string;
  FACEBOOK_VIDEO_MAX_ATTEMPTS?: string;
  FACEBOOK_VIDEO_MESSAGE_TEMPLATE?: string;
}

export interface FacebookVideoConfig {
  startAtMs: number;
  backfillAfterMs: number;
  backfillGapMs: number;
  minGapMs: number;
  longDelayMs: number;
  shortMaxSeconds: number;
  maxSeconds: number;
  maxAttempts: number;
}

export interface FacebookVideoRow {
  video_id: string;
  title: string;
  video_url: string;
  channel_title: string | null;
  published_at: string | null;
  scheduled_at: number;
  status: "pending" | "publishing" | "posted" | "failed" | "skipped";
  attempts: number;
  lease_until: number | null;
  workflow_id: string | null;
}

export interface FacebookPageVideo {
  id: string;
  title?: string;
  description?: string;
  created_time?: string;
  permalink_url?: string;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
// Longer than the publish step timeout, so a live workflow keeps its lease.
export const PUBLISH_LEASE_MS = 90 * MINUTE;

function numberSetting(value: string | undefined, fallback: number) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

export function facebookVideoConfig(env: FacebookVideoEnv): FacebookVideoConfig {
  const startAtMs = Date.parse(env.FACEBOOK_VIDEO_START_AT || "");
  return {
    // Without an explicit start, never reach further back than the deploy itself.
    startAtMs: Number.isFinite(startAtMs) ? startAtMs : Date.now(),
    backfillAfterMs: numberSetting(env.FACEBOOK_VIDEO_BACKFILL_AFTER_HOURS, 48) * HOUR,
    backfillGapMs: numberSetting(env.FACEBOOK_VIDEO_BACKFILL_GAP_MINUTES, 60) * MINUTE,
    minGapMs: numberSetting(env.FACEBOOK_VIDEO_MIN_GAP_MINUTES, 20) * MINUTE,
    longDelayMs: numberSetting(env.FACEBOOK_VIDEO_LONG_DELAY_HOURS, 24) * HOUR,
    shortMaxSeconds: numberSetting(env.FACEBOOK_VIDEO_SHORT_MAX_SECONDS, 180),
    maxSeconds: numberSetting(env.FACEBOOK_VIDEO_MAX_SECONDS, 4 * 3600),
    maxAttempts: Math.max(1, numberSetting(env.FACEBOOK_VIDEO_MAX_ATTEMPTS, 3)),
  };
}

export function facebookVideoReady(env: FacebookVideoEnv) {
  return env.FACEBOOK_VIDEO_ENABLED === "1" && Boolean(env.FACEBOOK_PAGE_ID) && Boolean(env.FACEBOOK_PAGE_ACCESS_TOKEN);
}

export function graphVersion(env: FacebookVideoEnv) {
  const version = (env.FACEBOOK_GRAPH_VERSION || "v25.0").trim();
  return /^v\d+\.\d+$/.test(version) ? version : "v25.0";
}

/**
 * When a newly queued video should first be attempted.
 *
 * Recent videos are attempted as soon as they are queued. The publish step then defers
 * full-length videos until `longDelayMs` after YouTube publication, matching the old reposter.
 * Videos older than `backfillAfterMs` were missed and are spaced out behind any other pending
 * work so a backfill does not flood the Page.
 */
export function initialScheduleMs(publishedAtMs: number, nowMs: number, latestPendingMs: number | null, config: FacebookVideoConfig) {
  if (!Number.isFinite(publishedAtMs) || nowMs - publishedAtMs <= config.backfillAfterMs) return nowMs;
  const cursor = Math.max(nowMs - config.backfillGapMs, latestPendingMs ?? Number.NEGATIVE_INFINITY);
  return cursor + config.backfillGapMs;
}

export type ProbeDecision =
  | { action: "publish" }
  | { action: "defer"; untilMs: number; reason: string }
  | { action: "skip"; reason: string };

export function probeDecision(
  probe: { duration?: number | null; live_status?: string | null },
  publishedAtMs: number,
  nowMs: number,
  config: FacebookVideoConfig,
): ProbeDecision {
  const live = probe.live_status || "";
  if (live === "is_live" || live === "is_upcoming" || live === "post_live") {
    return { action: "defer", untilMs: nowMs + 2 * HOUR, reason: `youtube_${live}` };
  }
  const duration = Number(probe.duration);
  if (!Number.isFinite(duration) || duration <= 0) return { action: "publish" };
  if (duration > config.maxSeconds) return { action: "skip", reason: "too_long" };
  if (duration > config.shortMaxSeconds && Number.isFinite(publishedAtMs)) {
    const due = publishedAtMs + config.longDelayMs;
    if (nowMs < due) return { action: "defer", untilMs: due, reason: "full_length_delay" };
  }
  return { action: "publish" };
}

export function normalizedTitle(value: string | undefined | null) {
  return (value || "").normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();
}

/** A Page video already carrying this YouTube title, created no earlier than a day before YouTube publication. */
export function findExistingPageVideo(videos: FacebookPageVideo[], title: string, publishedAtMs: number) {
  const wanted = normalizedTitle(title);
  if (!wanted) return undefined;
  const earliest = Number.isFinite(publishedAtMs) ? publishedAtMs - 24 * HOUR : Number.NEGATIVE_INFINITY;
  return videos.find((video) => {
    const created = Date.parse(video.created_time || "");
    if (Number.isFinite(created) && created < earliest) return false;
    return normalizedTitle(video.title) === wanted || normalizedTitle(video.description) === wanted;
  });
}

export function facebookMessage(env: FacebookVideoEnv, row: Pick<FacebookVideoRow, "title" | "video_url" | "channel_title">) {
  const template = env.FACEBOOK_VIDEO_MESSAGE_TEMPLATE || "{title}";
  return template
    .replaceAll("{title}", row.title)
    .replaceAll("{url}", row.video_url)
    .replaceAll("{channel}", row.channel_title || "")
    .trim();
}

export function retryAfterFailure(attempts: number, nowMs: number, config: FacebookVideoConfig) {
  if (attempts >= config.maxAttempts) return { status: "failed" as const, scheduledAt: nowMs };
  return { status: "pending" as const, scheduledAt: nowMs + 30 * MINUTE * attempts };
}

/** Never let an access token reach a stored error message. */
export function redactError(message: string, env: FacebookVideoEnv) {
  let text = message;
  const token = env.FACEBOOK_PAGE_ACCESS_TOKEN;
  if (token) text = text.split(token).join("[token]");
  return text.replace(/access_token=[^&\s"]+/gi, "access_token=[token]").slice(0, 1000);
}

/** Queue discovered videos that have not been considered for Facebook yet. */
export async function enqueueFacebookVideos(env: FacebookVideoEnv, nowMs = Date.now()) {
  const config = facebookVideoConfig(env);
  const candidates = await env.DB.prepare(
    `SELECT v.video_id, v.video_url, v.title, v.channel_title, v.published_at
       FROM videos v
       LEFT JOIN facebook_video_posts f ON f.video_id = v.video_id
      WHERE f.video_id IS NULL AND v.published_at IS NOT NULL AND v.published_at >= ?
      ORDER BY v.published_at ASC
      LIMIT 200`,
  ).bind(new Date(config.startAtMs).toISOString().replace(/\.\d{3}Z$/, "+00:00")).all<{ video_id: string; video_url: string; title: string | null; channel_title: string | null; published_at: string }>();

  let queued = 0;
  for (const video of candidates.results ?? []) {
    const publishedAtMs = Date.parse(video.published_at);
    if (!Number.isFinite(publishedAtMs) || publishedAtMs < config.startAtMs) continue;
    if (!video.title || !video.video_url) continue;
    const latest = await env.DB.prepare("SELECT MAX(scheduled_at) AS latest FROM facebook_video_posts WHERE status = 'pending'")
      .first<{ latest: number | null }>();
    const scheduledAt = initialScheduleMs(publishedAtMs, nowMs, latest?.latest ?? null, config);
    const result = await env.DB.prepare(
      `INSERT OR IGNORE INTO facebook_video_posts
         (video_id, title, video_url, channel_title, published_at, scheduled_at, status, attempts, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'pending', 0, ?, ?)`,
    ).bind(video.video_id, video.title, video.video_url, video.channel_title, video.published_at, scheduledAt, nowMs, nowMs).run();
    if (result.meta?.changes) queued += 1;
  }
  return queued;
}

/**
 * Claim the next due video, at most one at a time and never sooner than `minGapMs`
 * after the previous post. Returns the claimed row, or undefined.
 */
export async function claimNextFacebookVideo(env: FacebookVideoEnv, workflowId: (row: FacebookVideoRow) => string, nowMs = Date.now()) {
  const config = facebookVideoConfig(env);
  // A lease only expires if its workflow died without recording an outcome. The next
  // attempt checks the Page for the video before uploading, so a lost success is not repeated.
  await env.DB.prepare(
    `UPDATE facebook_video_posts
        SET status = 'pending', attempts = attempts + 1, lease_until = NULL,
            last_error = 'publish lease expired', updated_at = ?
      WHERE status = 'publishing' AND lease_until < ?`,
  ).bind(nowMs, nowMs).run();
  await env.DB.prepare(
    `UPDATE facebook_video_posts SET status = 'failed', updated_at = ? WHERE status = 'pending' AND attempts >= ?`,
  ).bind(nowMs, config.maxAttempts).run();

  const active = await env.DB.prepare("SELECT COUNT(*) AS n FROM facebook_video_posts WHERE status = 'publishing'").first<{ n: number }>();
  if ((active?.n ?? 0) > 0) return undefined;
  const last = await env.DB.prepare("SELECT MAX(posted_at) AS last FROM facebook_video_posts WHERE status = 'posted'").first<{ last: number | null }>();
  if (last?.last && nowMs - last.last < config.minGapMs) return undefined;

  const row = await env.DB.prepare(
    `SELECT * FROM facebook_video_posts WHERE status = 'pending' AND scheduled_at <= ? ORDER BY scheduled_at ASC LIMIT 1`,
  ).bind(nowMs).first<FacebookVideoRow>();
  if (!row) return undefined;
  const id = workflowId(row);
  const claimed = await env.DB.prepare(
    `UPDATE facebook_video_posts SET status = 'publishing', lease_until = ?, workflow_id = ?, updated_at = ?
      WHERE video_id = ? AND status = 'pending'`,
  ).bind(nowMs + PUBLISH_LEASE_MS, id, nowMs, row.video_id).run();
  if (!claimed.meta?.changes) return undefined;
  return { ...row, status: "publishing" as const, workflow_id: id };
}

export async function loadFacebookVideo(env: FacebookVideoEnv, videoId: string) {
  return env.DB.prepare("SELECT * FROM facebook_video_posts WHERE video_id = ?").bind(videoId).first<FacebookVideoRow>();
}

export async function deferFacebookVideo(env: FacebookVideoEnv, videoId: string, untilMs: number, reason: string, durationSeconds?: number | null) {
  await env.DB.prepare(
    `UPDATE facebook_video_posts
        SET status = 'pending', scheduled_at = ?, lease_until = NULL, last_error = ?, duration_seconds = COALESCE(?, duration_seconds), updated_at = ?
      WHERE video_id = ?`,
  ).bind(untilMs, `deferred: ${reason}`, durationSeconds ?? null, Date.now(), videoId).run();
}

export async function skipFacebookVideo(env: FacebookVideoEnv, videoId: string, reason: string, durationSeconds?: number | null) {
  await env.DB.prepare(
    `UPDATE facebook_video_posts
        SET status = 'skipped', lease_until = NULL, last_error = ?, duration_seconds = COALESCE(?, duration_seconds), updated_at = ?
      WHERE video_id = ?`,
  ).bind(`skipped: ${reason}`, durationSeconds ?? null, Date.now(), videoId).run();
}

export async function markFacebookVideoPosted(
  env: FacebookVideoEnv,
  videoId: string,
  result: { kind: string; facebookVideoId?: string | null; postId?: string | null; permalinkUrl?: string | null; durationSeconds?: number | null; note?: string | null },
) {
  const now = Date.now();
  await env.DB.prepare(
    `UPDATE facebook_video_posts
        SET status = 'posted', lease_until = NULL, kind = ?, facebook_video_id = ?, facebook_post_id = ?, permalink_url = ?,
            duration_seconds = COALESCE(?, duration_seconds), last_error = ?, posted_at = ?, updated_at = ?
      WHERE video_id = ?`,
  ).bind(result.kind, result.facebookVideoId ?? null, result.postId ?? null, result.permalinkUrl ?? null,
    result.durationSeconds ?? null, result.note ?? null, now, now, videoId).run();
}

export async function recordFacebookVideoFailure(env: FacebookVideoEnv, videoId: string, error: string) {
  const config = facebookVideoConfig(env);
  const row = await loadFacebookVideo(env, videoId);
  const attempts = (row?.attempts ?? 0) + 1;
  const next = retryAfterFailure(attempts, Date.now(), config);
  await env.DB.prepare(
    `UPDATE facebook_video_posts
        SET status = ?, attempts = ?, scheduled_at = ?, lease_until = NULL, last_error = ?, updated_at = ?
      WHERE video_id = ?`,
  ).bind(next.status, attempts, next.scheduledAt, redactError(error, env), Date.now(), videoId).run();
}

async function graphGet<T>(env: FacebookVideoEnv, path: string, params: Record<string, string>) {
  const url = new URL(`https://graph.facebook.com/${graphVersion(env)}/${path}`);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  const response = await fetch(url.toString(), { headers: { Authorization: `Bearer ${env.FACEBOOK_PAGE_ACCESS_TOKEN}` } });
  const body = await response.text();
  if (!response.ok) throw new Error(redactError(`Facebook Graph ${path} failed: ${response.status} ${body.slice(0, 400)}`, env));
  return JSON.parse(body) as T;
}

export async function recentPageVideos(env: FacebookVideoEnv) {
  const payload = await graphGet<{ data?: FacebookPageVideo[] }>(env, `${env.FACEBOOK_PAGE_ID}/videos`, {
    fields: "id,title,description,created_time,permalink_url",
    limit: "100",
  });
  return payload.data ?? [];
}

export async function facebookVideoDetails(env: FacebookVideoEnv, facebookVideoId: string) {
  return graphGet<{ id: string; post_id?: string; permalink_url?: string }>(env, facebookVideoId, { fields: "id,post_id,permalink_url" });
}

export async function facebookVideoQueueSummary(env: FacebookVideoEnv) {
  const counts = await env.DB.prepare("SELECT status, COUNT(*) AS n FROM facebook_video_posts GROUP BY status").all<{ status: string; n: number }>();
  const recent = await env.DB.prepare(
    `SELECT video_id, title, channel_title, published_at, status, attempts, kind, scheduled_at, posted_at, permalink_url, last_error
       FROM facebook_video_posts ORDER BY COALESCE(posted_at, scheduled_at) DESC LIMIT 60`,
  ).all();
  return { enabled: facebookVideoReady(env), counts: counts.results ?? [], videos: recent.results ?? [] };
}
