// Isolated Lambgoat YouTube -> Facebook Page native video 30-video test logic.
//
// Reuses Scribe's FacebookVideoContainer and Graph API helpers without sharing
// TND's D1 database, workflows, Ghost drafts, Discord channels, or rate limits.

import {
  findExistingPageVideo,
  graphVersion,
  PUBLISH_LEASE_MS,
  redactError,
  type FacebookPageVideo,
  type FacebookVideoEnv,
} from "./facebook_video.ts";

export const LAMBGOAT_TIMEZONE = "America/New_York";
export const DEFAULT_SLOTS_ET = ["13:30", "19:30"] as const;
export const DEFAULT_DISCORD_CHANNEL_ID = "1580066487157268541"; // Lambgoat Media #social-media
export const DEFAULT_EARNINGS_DIVISOR = 100_000_000;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const MAX_ATTEMPTS = 3;
const LATEST_ET_HOUR = 22;
const LATEST_ET_MINUTE = 30;
const DEFER_STEP_MS = 15 * MINUTE;

export type LambgoatControlState = "preview" | "live" | "paused" | "completed";
export type LambgoatVideoCategory = "comment_reaction" | "editorial" | "interview" | "vanflip";
export type CopyrightVerdict = "clear" | "low_risk" | "quarantined" | "rejected";
export type QueueStatus = "queued" | "publishing" | "posted" | "failed" | "skipped" | "quarantined";
export type MetricWindow = "24h" | "7d" | "30d";

export interface LambgoatVideoEnv extends FacebookVideoEnv {
  DB: D1Database;
  AUTOMATION_SECRET?: string;
  YOUTUBE_COOKIES?: string;
  YOUTUBE_COOKIES_BASE64?: string;
  FACEBOOK_VIDEO_CONTAINER_VERSION?: string;
  FACEBOOK_VIDEO_MAX_TOTAL_POSTS?: string;
  FACEBOOK_VIDEO_MAX_DAILY_POSTS?: string;
  FACEBOOK_VIDEO_MIN_PAGE_SPACING_MINUTES?: string;
  FACEBOOK_VIDEO_MIN_SECONDS?: string;
  FACEBOOK_VIDEO_SLOTS_ET?: string;
  FACEBOOK_VIDEO_TEST_BATCH_TAG?: string;
  FACEBOOK_VIDEO_EARNINGS_DIVISOR?: string;
  FACEBOOK_VIDEO_ERROR_SPIKE_LIMIT?: string;
  DISCORD_BOT_TOKEN?: string;
  DISCORD_PREVIEW_CHANNEL_ID?: string;
  DISCORD_PROXY_URL?: string;
  DISCORD_PROXY_TOKEN?: string;
}

export interface LambgoatControlRow {
  id: number;
  state: LambgoatControlState;
  test_batch_tag: string;
  max_total_posts: number;
  max_daily_posts: number;
  min_page_spacing_minutes: number;
  consecutive_error_limit: number;
  consecutive_errors: number;
  pause_reason: string | null;
  paused_at: number | null;
  preview_posted_at: number | null;
  preview_message_ids: string | null;
  updated_at: number;
}

export interface LambgoatQueueRow {
  video_id: string;
  test_batch_tag: string;
  queue_order: number;
  title: string;
  video_url: string;
  category: LambgoatVideoCategory;
  duration_seconds: number;
  youtube_views: number;
  youtube_published_at: string | null;
  copyright_verdict: CopyrightVerdict;
  copyright_notes: string;
  caption: string;
  scheduled_date: string;
  scheduled_slot: string;
  scheduled_at: number;
  status: QueueStatus;
  attempts: number;
  lease_until: number | null;
  workflow_id: string | null;
  kind: string | null;
  facebook_video_id: string | null;
  facebook_post_id: string | null;
  permalink_url: string | null;
  meta_status: string | null;
  meta_status_checked_at: number | null;
  meta_copyright_flag: number;
  last_error: string | null;
  posted_at: number | null;
  created_at: number;
  updated_at: number;
}

export interface LambgoatSeedItem {
  videoId: string;
  queueOrder?: number;
  title: string;
  videoUrl: string;
  category: LambgoatVideoCategory;
  durationSeconds: number;
  youtubeViews?: number;
  youtubePublishedAt?: string | null;
  hasYouTubeMusicCard?: boolean;
  licensedTracks?: string[];
  ytTrack?: string | null;
  ytArtist?: string | null;
  captionMusicCues?: number;
  caption: string;
  copyrightNotes?: string;
  scheduledDate?: string;
  scheduledSlot?: string;
  scheduledAt?: number;
}

export interface CopyrightScreenInput {
  title: string;
  description?: string | null;
  durationSeconds: number;
  hasYouTubeMusicCard?: boolean;
  licensedTracks?: string[];
  ytTrack?: string | null;
  ytArtist?: string | null;
  captionMusicCues?: number | null;
  minDurationSeconds?: number;
  maxDurationSeconds?: number;
}

export interface CopyrightScreenResult {
  verdict: CopyrightVerdict;
  reasons: string[];
  notes: string;
}

export interface MetaVideoStatusPayload {
  id?: string;
  published?: boolean;
  permalink_url?: string;
  status?: {
    video_status?: string;
    uploading_phase?: { status?: string; errors?: unknown[] };
    processing_phase?: { status?: string; errors?: unknown[] };
    publishing_phase?: { status?: string; publish_status?: string; errors?: unknown[] };
    copyright_check_status?: { status?: string; matches_found?: boolean; [key: string]: unknown };
  };
}

export interface MetaStatusEvaluation {
  statusLabel: string;
  flagged: boolean;
  reason: string | null;
}

export interface LambgoatConfig {
  enabled: boolean;
  pageId: string;
  batchTag: string;
  maxTotalPosts: number;
  maxDailyPosts: number;
  minPageSpacingMs: number;
  minSeconds: number;
  maxSeconds: number;
  slotsEt: string[];
  errorSpikeLimit: number;
  earningsDivisor: number;
  discordChannelId: string;
  discordBotToken: string | null;
  discordProxyUrl: string | null;
  discordProxyToken: string | null;
}

function intSetting(value: string | undefined, fallback: number, min = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= min ? Math.floor(parsed) : fallback;
}

export function parseSlotsEt(value: string | undefined): string[] {
  const raw = (value || DEFAULT_SLOTS_ET.join(","))
    .split(",")
    .map((slot) => slot.trim())
    .filter(Boolean);
  const valid = raw.filter((slot) => /^([01]\d|2[0-3]):[0-5]\d$/.test(slot));
  return valid.length > 0 ? valid : [...DEFAULT_SLOTS_ET];
}

export function lambgoatConfig(env: LambgoatVideoEnv): LambgoatConfig {
  return {
    enabled: env.FACEBOOK_VIDEO_ENABLED === "1",
    pageId: (env.FACEBOOK_PAGE_ID || "57429962915").trim(),
    batchTag: (env.FACEBOOK_VIDEO_TEST_BATCH_TAG || "lg-yt-fb-30-test-v1").trim(),
    maxTotalPosts: intSetting(env.FACEBOOK_VIDEO_MAX_TOTAL_POSTS, 30, 1),
    maxDailyPosts: Math.min(2, intSetting(env.FACEBOOK_VIDEO_MAX_DAILY_POSTS, 2, 1)),
    minPageSpacingMs: intSetting(env.FACEBOOK_VIDEO_MIN_PAGE_SPACING_MINUTES, 90, 30) * MINUTE,
    minSeconds: intSetting(env.FACEBOOK_VIDEO_MIN_SECONDS, 180, 0),
    maxSeconds: intSetting(env.FACEBOOK_VIDEO_MAX_SECONDS, 4 * 3600, 180),
    slotsEt: parseSlotsEt(env.FACEBOOK_VIDEO_SLOTS_ET),
    errorSpikeLimit: intSetting(env.FACEBOOK_VIDEO_ERROR_SPIKE_LIMIT, 2, 1),
    earningsDivisor: intSetting(env.FACEBOOK_VIDEO_EARNINGS_DIVISOR, DEFAULT_EARNINGS_DIVISOR, 1),
    discordChannelId: (env.DISCORD_PREVIEW_CHANNEL_ID || DEFAULT_DISCORD_CHANNEL_ID).trim(),
    discordBotToken: env.DISCORD_BOT_TOKEN?.trim() || null,
    discordProxyUrl: env.DISCORD_PROXY_URL?.trim() || null,
    discordProxyToken: env.DISCORD_PROXY_TOKEN?.trim() || null,
  };
}

// ---------------------------------------------------------------------------
// Copyrighted-music screening (pre-queue & pre-publish)
// ---------------------------------------------------------------------------

const REJECT_MUSIC_TITLE_RULES: Array<[string, RegExp]> = [
  ["official_music_video", /\b(official\s+(?:music\s+)?video|music\s+video|lyric\s+video|visuali[sz]er)\b/i],
  ["official_audio_stream", /\b(official\s+audio|full\s+(?:ep|album)\s+stream|audio\s+stream|debut\s+new\s+single)\b/i],
  ["live_performance", /\b(live\s+(?:at|in|from)\b|\b-\s*live\s*-|\bhouse\s+show\b|multi-?cam|fan\s+footage|drum\s*cam|guitar\s*cam|playthrough)\b/i],
  ["song_performance_or_cover", /\b(performing\s+["'“]|plays\s+["'“]|closing\s+out\s+their\s+set|cover\s+of\b|\bcovers?\s+[A-Z])\b/i],
  ["track_by_track_audio", /\btrack-by-track\b/i],
  ["concert_show_footage", /\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/],
];

const QUARANTINE_SERIES_RULES: Array<[string, RegExp]> = [
  ["record_store_ambient_music", /\brecord\s+shopping\b/i],
];

export function screenLambgoatVideo(input: CopyrightScreenInput): CopyrightScreenResult {
  const minSeconds = input.minDurationSeconds ?? 180;
  const maxSeconds = input.maxDurationSeconds ?? 4 * 3600;
  const rejectReasons: string[] = [];
  const quarantineReasons: string[] = [];

  if (!Number.isFinite(input.durationSeconds) || input.durationSeconds < minSeconds) {
    rejectReasons.push(`duration_under_${minSeconds}s`);
  }
  if (Number.isFinite(input.durationSeconds) && input.durationSeconds > maxSeconds) {
    rejectReasons.push(`duration_over_${maxSeconds}s`);
  }

  const title = input.title || "";
  for (const [code, regex] of REJECT_MUSIC_TITLE_RULES) {
    if (regex.test(title)) rejectReasons.push(code);
  }

  if (input.hasYouTubeMusicCard || (input.licensedTracks && input.licensedTracks.length > 0)) {
    rejectReasons.push("youtube_music_attribution");
  }
  if (input.ytTrack || input.ytArtist) {
    rejectReasons.push("youtube_content_id_track_metadata");
  }

  for (const [code, regex] of QUARANTINE_SERIES_RULES) {
    if (regex.test(title)) quarantineReasons.push(code);
  }

  const musicCues = input.captionMusicCues ?? 0;
  if (musicCues > 0) {
    quarantineReasons.push(`caption_music_cues_${musicCues}`);
  }

  if (rejectReasons.length > 0) {
    return {
      verdict: "rejected",
      reasons: [...rejectReasons, ...quarantineReasons],
      notes: `Rejected (copyright/eligibility): ${[...rejectReasons, ...quarantineReasons].join(", ")}`,
    };
  }
  if (quarantineReasons.length > 0) {
    return {
      verdict: "quarantined",
      reasons: quarantineReasons,
      notes: `Quarantined (possible background/clip music): ${quarantineReasons.join(", ")}`,
    };
  }
  return {
    verdict: "clear",
    reasons: [],
    notes: "Clear: 3+ min original talk/interview, 0 YouTube Music cards, 0 [Music] caption cues.",
  };
}

// ---------------------------------------------------------------------------
// Eastern time scheduling & collision avoidance (America/New_York)
// ---------------------------------------------------------------------------

const ET_FORMATTER = new Intl.DateTimeFormat("en-US", {
  timeZone: LAMBGOAT_TIMEZONE,
  hourCycle: "h23",
  weekday: "short",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

export function easternParts(epochMs: number) {
  const parts: Record<string, string> = {};
  for (const part of ET_FORMATTER.formatToParts(new Date(epochMs))) {
    parts[part.type] = part.value;
  }
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour),
    minute: Number(parts.minute),
    second: Number(parts.second),
    weekday: parts.weekday,
    date: `${parts.year}-${parts.month}-${parts.day}`,
  };
}

export function easternEpochMs(year: number, month: number, day: number, hour: number, minute: number): number {
  const targetUtc = Date.UTC(year, month - 1, day, hour, minute, 0);
  let guess = targetUtc;
  for (let i = 0; i < 4; i++) {
    const p = easternParts(guess);
    const shownUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
    const delta = targetUtc - shownUtc;
    if (delta === 0) break;
    guess += delta;
  }
  return guess;
}

export function addCalendarDays(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

export function formatEasternDisplay(epochMs: number): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: LAMBGOAT_TIMEZONE,
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(new Date(epochMs));
}

/**
 * Assign afternoon/evening ET slots (default 13:30 & 19:30 ET) across consecutive days,
 * avoiding On This Day (06:45-10:15 ET) and weekend morning holds (07:00-11:00 ET).
 */
export function buildScheduleSlots(count: number, startDateEt: string, slotsEt: readonly string[] = DEFAULT_SLOTS_ET) {
  const slots = slotsEt.length > 0 ? slotsEt : DEFAULT_SLOTS_ET;
  const out: Array<{ scheduledDate: string; scheduledSlot: string; scheduledAt: number }> = [];
  for (let i = 0; i < count; i++) {
    const dayOffset = Math.floor(i / slots.length);
    const slot = slots[i % slots.length];
    const date = addCalendarDays(startDateEt, dayOffset);
    const [y, m, d] = date.split("-").map(Number);
    const [hour, minute] = slot.split(":").map(Number);
    out.push({
      scheduledDate: date,
      scheduledSlot: slot,
      scheduledAt: easternEpochMs(y, m, d, hour, minute),
    });
  }
  return out;
}

export function nextSafeDeferralMs(nowMs: number, slotsEt: readonly string[] = DEFAULT_SLOTS_ET): number {
  const candidate = nowMs + DEFER_STEP_MS;
  const p = easternParts(candidate);
  const candidateMinutes = p.hour * 60 + p.minute;
  const cutoffMinutes = LATEST_ET_HOUR * 60 + LATEST_ET_MINUTE;
  if (candidateMinutes <= cutoffMinutes) return candidate;
  const nextDate = addCalendarDays(p.date, 1);
  const [y, m, d] = nextDate.split("-").map(Number);
  const firstSlot = slotsEt[0] || DEFAULT_SLOTS_ET[0];
  const [hour, minute] = firstSlot.split(":").map(Number);
  return easternEpochMs(y, m, d, hour, minute);
}

/** Check whether the Lambgoat Facebook Page has been quiet for at least minSpacingMs. */
export function evaluatePageSpacing(
  recentPostTimestampsMs: number[],
  nowMs: number,
  minSpacingMs: number,
): { clear: boolean; newestPostMs: number | null; waitUntilMs: number | null } {
  const valid = recentPostTimestampsMs.filter((ts) => Number.isFinite(ts) && ts <= nowMs + 5 * MINUTE);
  if (valid.length === 0) return { clear: true, newestPostMs: null, waitUntilMs: null };
  const newest = Math.max(...valid);
  if (nowMs - newest >= minSpacingMs) {
    return { clear: true, newestPostMs: newest, waitUntilMs: null };
  }
  return { clear: false, newestPostMs: newest, waitUntilMs: newest + minSpacingMs };
}

// ---------------------------------------------------------------------------
// Meta Rights Manager / mute / block / copyright status inspector
// ---------------------------------------------------------------------------

const META_FLAG_PATTERN = /\b(copyright|rights\s*manager|mute[sd]?|audio\s+removed|blocked|restricted|claim(?:ed)?|strike|policy\s+violation|intellectual\s+property)\b/i;

export function inspectMetaVideoStatus(payload: MetaVideoStatusPayload): MetaStatusEvaluation {
  const status = payload.status || {};
  const videoStatus = String(status.video_status || "unknown").toLowerCase();
  const copyrightStatus = status.copyright_check_status;

  if (copyrightStatus) {
    const cs = String(copyrightStatus.status || "").toLowerCase();
    if (copyrightStatus.matches_found === true || /match|block|mute|claim|error|fail/.test(cs)) {
      return {
        statusLabel: "copyright_flagged",
        flagged: true,
        reason: `Meta copyright check flagged video (${cs || "matches_found"})`,
      };
    }
  }

  const allErrors = [
    ...(Array.isArray(status.uploading_phase?.errors) ? status.uploading_phase.errors : []),
    ...(Array.isArray(status.processing_phase?.errors) ? status.processing_phase.errors : []),
    ...(Array.isArray(status.publishing_phase?.errors) ? status.publishing_phase.errors : []),
  ];
  if (allErrors.length > 0) {
    const serialized = JSON.stringify(allErrors).slice(0, 300);
    const isCopyright = META_FLAG_PATTERN.test(serialized);
    return {
      statusLabel: isCopyright ? "copyright_flagged" : "error",
      flagged: true,
      reason: `Meta video phase error: ${serialized}`,
    };
  }

  if (videoStatus === "error" || videoStatus === "blocked" || videoStatus === "deleted") {
    return {
      statusLabel: videoStatus,
      flagged: true,
      reason: `Meta video_status=${videoStatus}`,
    };
  }

  if (videoStatus === "ready" && payload.published === false) {
    return {
      statusLabel: "unpublished_blocked",
      flagged: true,
      reason: "Meta marked ready video as unpublished (possible Rights Manager block)",
    };
  }

  const serializedStatus = JSON.stringify(status);
  if (META_FLAG_PATTERN.test(serializedStatus)) {
    return {
      statusLabel: "copyright_flagged",
      flagged: true,
      reason: `Meta status matched copyright/mute/block signal: ${serializedStatus.slice(0, 240)}`,
    };
  }

  return {
    statusLabel: videoStatus,
    flagged: false,
    reason: null,
  };
}

// ---------------------------------------------------------------------------
// Graph API calls
// ---------------------------------------------------------------------------

async function graphGet<T>(env: LambgoatVideoEnv, path: string, params: Record<string, string> = {}): Promise<T> {
  const url = new URL(`https://graph.facebook.com/${graphVersion(env)}/${path}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const response = await fetch(url.toString(), {
    headers: { Authorization: `Bearer ${env.FACEBOOK_PAGE_ACCESS_TOKEN}` },
  });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(redactError(`Facebook Graph ${path} failed: ${response.status} ${text.slice(0, 400)}`, env));
  }
  return JSON.parse(text) as T;
}

export async function recentPagePostTimestamps(env: LambgoatVideoEnv): Promise<number[]> {
  const config = lambgoatConfig(env);
  const payload = await graphGet<{ data?: Array<{ id: string; created_time?: string }> }>(
    env,
    `${config.pageId}/posts`,
    { fields: "id,created_time", limit: "5" },
  );
  return (payload.data ?? [])
    .map((p) => Date.parse(p.created_time || ""))
    .filter((ts) => Number.isFinite(ts));
}

export async function recentLambgoatPageVideos(env: LambgoatVideoEnv): Promise<FacebookPageVideo[]> {
  const config = lambgoatConfig(env);
  const payload = await graphGet<{ data?: FacebookPageVideo[] }>(env, `${config.pageId}/videos`, {
    fields: "id,title,description,created_time,permalink_url",
    limit: "100",
  });
  return payload.data ?? [];
}

export async function fetchMetaVideoStatus(env: LambgoatVideoEnv, facebookVideoId: string): Promise<MetaVideoStatusPayload> {
  return graphGet<MetaVideoStatusPayload>(env, facebookVideoId, {
    fields: "id,published,permalink_url,status",
  });
}

export async function fetchFacebookVideoDetails(env: LambgoatVideoEnv, facebookVideoId: string) {
  return graphGet<{ id: string; post_id?: string; permalink_url?: string }>(env, facebookVideoId, {
    fields: "id,post_id,permalink_url",
  });
}

export function findDuplicatePageVideo(videos: FacebookPageVideo[], title: string): FacebookPageVideo | undefined {
  // Back catalog videos may have been uploaded years ago; compare normalized title across recent Page videos.
  return findExistingPageVideo(videos, title, Number.NaN);
}

// ---------------------------------------------------------------------------
// D1 Control, Kill Switch, Queue Seeding & Claiming
// ---------------------------------------------------------------------------

export async function readControl(env: LambgoatVideoEnv): Promise<LambgoatControlRow> {
  const config = lambgoatConfig(env);
  const row = await env.DB.prepare("SELECT * FROM lambgoat_video_control WHERE id = 1").first<LambgoatControlRow>();
  if (row) return row;
  const now = Date.now();
  await env.DB.prepare(
    `INSERT OR IGNORE INTO lambgoat_video_control
       (id, state, test_batch_tag, max_total_posts, max_daily_posts, min_page_spacing_minutes, consecutive_error_limit, updated_at)
     VALUES (1, 'preview', ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      config.batchTag,
      config.maxTotalPosts,
      config.maxDailyPosts,
      Math.round(config.minPageSpacingMs / MINUTE),
      config.errorSpikeLimit,
      now,
    )
    .run();
  return (await env.DB.prepare("SELECT * FROM lambgoat_video_control WHERE id = 1").first<LambgoatControlRow>())!;
}

export async function pauseLambgoatVideos(env: LambgoatVideoEnv, reason: string, nowMs = Date.now()): Promise<boolean> {
  const result = await env.DB.prepare(
    `UPDATE lambgoat_video_control
        SET state = 'paused', pause_reason = ?, paused_at = ?, updated_at = ?
      WHERE id = 1 AND state != 'paused'`,
  )
    .bind(redactError(reason, env), nowMs, nowMs)
    .run();
  const changed = Number(result.meta?.changes || 0) > 0;
  if (changed) {
    await sendDiscordText(
      env,
      `**Lambgoat Facebook video test auto-paused:** ${redactError(reason, env)}\nNo further YouTube -> Facebook videos will publish until an operator clears the pause. Regular news and On This Day posting are unaffected.`,
    ).catch(() => undefined);
  }
  return changed;
}

export async function enableLambgoatVideos(
  env: LambgoatVideoEnv,
  options: { clearPause?: boolean } = {},
  nowMs = Date.now(),
): Promise<{ ok: boolean; error?: string; state?: LambgoatControlState }> {
  const config = lambgoatConfig(env);
  if (!config.enabled) {
    return {
      ok: false,
      error: "FACEBOOK_VIDEO_ENABLED is not '1' on this Worker; set FACEBOOK_VIDEO_ENABLED=1 before enabling live posting.",
    };
  }
  if (!env.FACEBOOK_PAGE_ACCESS_TOKEN) {
    return { ok: false, error: "FACEBOOK_PAGE_ACCESS_TOKEN secret is not set." };
  }
  const control = await readControl(env);
  if (control.state === "paused" && !options.clearPause) {
    return { ok: false, error: `Worker is paused (${control.pause_reason || "manual pause"}). Pass clearPause=true to resume.` };
  }
  if (control.state === "completed") {
    return { ok: false, error: "30-video test batch is already completed." };
  }
  await env.DB.prepare(
    `UPDATE lambgoat_video_control
        SET state = 'live', consecutive_errors = 0, pause_reason = NULL, paused_at = NULL, updated_at = ?
      WHERE id = 1`,
  )
    .bind(nowMs)
    .run();
  return { ok: true, state: "live" };
}

export async function seedLambgoatQueue(
  env: LambgoatVideoEnv,
  items: LambgoatSeedItem[],
  options: { startDateEt?: string; replaceQueued?: boolean } = {},
  nowMs = Date.now(),
) {
  const config = lambgoatConfig(env);
  const control = await readControl(env);
  const cap = control.max_total_posts || config.maxTotalPosts;
  if (items.length > cap) {
    throw new Error(`Seed batch has ${items.length} videos, exceeding test cap of ${cap}`);
  }

  const startDateEt = options.startDateEt || addCalendarDays(easternParts(nowMs).date, 1);
  const schedule = buildScheduleSlots(items.length, startDateEt, config.slotsEt);

  if (options.replaceQueued) {
    await env.DB.prepare("DELETE FROM lambgoat_video_queue WHERE test_batch_tag = ? AND status = 'queued'")
      .bind(control.test_batch_tag)
      .run();
  }

  let queued = 0;
  let quarantined = 0;
  let rejected = 0;

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const slot = schedule[i];
    const screen = screenLambgoatVideo({
      title: item.title,
      durationSeconds: item.durationSeconds,
      hasYouTubeMusicCard: item.hasYouTubeMusicCard,
      licensedTracks: item.licensedTracks,
      ytTrack: item.ytTrack,
      ytArtist: item.ytArtist,
      captionMusicCues: item.captionMusicCues,
      minDurationSeconds: config.minSeconds,
      maxDurationSeconds: config.maxSeconds,
    });

    const status: QueueStatus =
      screen.verdict === "clear" || screen.verdict === "low_risk"
        ? "queued"
        : screen.verdict === "quarantined"
          ? "quarantined"
          : "skipped";

    if (status === "queued") queued++;
    else if (status === "quarantined") quarantined++;
    else rejected++;

    const notes = item.copyrightNotes ? `${screen.notes} ${item.copyrightNotes}` : screen.notes;
    const useOverrideSchedule = Boolean(options.startDateEt);
    const scheduledDate = useOverrideSchedule ? slot.scheduledDate : item.scheduledDate || slot.scheduledDate;
    const scheduledSlot = useOverrideSchedule ? slot.scheduledSlot : item.scheduledSlot || slot.scheduledSlot;
    const scheduledAt = useOverrideSchedule ? slot.scheduledAt : item.scheduledAt ?? slot.scheduledAt;
    const queueOrder = item.queueOrder ?? i + 1;

    await env.DB.prepare(
      `INSERT INTO lambgoat_video_queue (
         video_id, test_batch_tag, queue_order, title, video_url, category,
         duration_seconds, youtube_views, youtube_published_at,
         copyright_verdict, copyright_notes, caption,
         scheduled_date, scheduled_slot, scheduled_at,
         status, attempts, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
       ON CONFLICT(video_id) DO UPDATE SET
         queue_order = excluded.queue_order,
         title = excluded.title,
         category = excluded.category,
         duration_seconds = excluded.duration_seconds,
         youtube_views = excluded.youtube_views,
         youtube_published_at = excluded.youtube_published_at,
         copyright_verdict = excluded.copyright_verdict,
         copyright_notes = excluded.copyright_notes,
         caption = excluded.caption,
         scheduled_date = excluded.scheduled_date,
         scheduled_slot = excluded.scheduled_slot,
         scheduled_at = excluded.scheduled_at,
         status = CASE WHEN lambgoat_video_queue.status = 'posted' THEN 'posted' ELSE excluded.status END,
         updated_at = excluded.updated_at`,
    )
      .bind(
        item.videoId,
        control.test_batch_tag,
        queueOrder,
        item.title,
        item.videoUrl,
        item.category,
        item.durationSeconds,
        item.youtubeViews ?? 0,
        item.youtubePublishedAt ?? null,
        screen.verdict,
        notes,
        item.caption,
        scheduledDate,
        scheduledSlot,
        scheduledAt,
        status,
        nowMs,
        nowMs,
      )
      .run();
  }

  return { batchTag: control.test_batch_tag, total: items.length, queued, quarantined, rejected, startDateEt };
}

export async function claimNextLambgoatVideo(
  env: LambgoatVideoEnv,
  workflowId: (row: LambgoatQueueRow) => string,
  nowMs = Date.now(),
): Promise<{ claimed?: LambgoatQueueRow; reason?: string }> {
  const config = lambgoatConfig(env);
  if (!config.enabled) return { reason: "env_disabled_preview_mode" };
  if (!env.FACEBOOK_PAGE_ACCESS_TOKEN) return { reason: "missing_page_token" };

  const control = await readControl(env);
  if (control.state !== "live") return { reason: `control_state_${control.state}` };

  // Reclaim any expired publish lease before checking concurrency.
  await env.DB.prepare(
    `UPDATE lambgoat_video_queue
        SET status = 'queued', attempts = attempts + 1, lease_until = NULL,
            last_error = 'publish lease expired', updated_at = ?
      WHERE status = 'publishing' AND lease_until < ?`,
  )
    .bind(nowMs, nowMs)
    .run();

  await env.DB.prepare(
    `UPDATE lambgoat_video_queue SET status = 'failed', updated_at = ? WHERE status = 'queued' AND attempts >= ?`,
  )
    .bind(nowMs, MAX_ATTEMPTS)
    .run();

  // Hard cap: 30 posted videos for the test batch.
  const postedTotal = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM lambgoat_video_queue WHERE test_batch_tag = ? AND status = 'posted'",
  )
    .bind(control.test_batch_tag)
    .first<{ n: number }>();

  if ((postedTotal?.n ?? 0) >= control.max_total_posts) {
    await env.DB.prepare("UPDATE lambgoat_video_control SET state = 'completed', updated_at = ? WHERE id = 1")
      .bind(nowMs)
      .run();
    return { reason: "test_cap_reached" };
  }

  // Only one upload workflow active at a time.
  const active = await env.DB.prepare("SELECT COUNT(*) AS n FROM lambgoat_video_queue WHERE status = 'publishing'")
    .first<{ n: number }>();
  if ((active?.n ?? 0) > 0) return { reason: "already_publishing" };

  // Daily cap (1-2/day in America/New_York).
  const todayEt = easternParts(nowMs);
  const dayStartMs = easternEpochMs(todayEt.year, todayEt.month, todayEt.day, 0, 0);
  const postedToday = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM lambgoat_video_queue WHERE test_batch_tag = ? AND status = 'posted' AND posted_at >= ?",
  )
    .bind(control.test_batch_tag, dayStartMs)
    .first<{ n: number }>();
  if ((postedToday?.n ?? 0) >= control.max_daily_posts) {
    return { reason: "daily_cap_reached" };
  }

  // Find next due clear video.
  const row = await env.DB.prepare(
    `SELECT * FROM lambgoat_video_queue
      WHERE test_batch_tag = ? AND status = 'queued'
        AND copyright_verdict IN ('clear', 'low_risk')
        AND scheduled_at <= ?
      ORDER BY scheduled_at ASC, queue_order ASC
      LIMIT 1`,
  )
    .bind(control.test_batch_tag, nowMs)
    .first<LambgoatQueueRow>();

  if (!row) return { reason: "none_due" };

  // Live Page collision guard: never publish within min_page_spacing_minutes (90m)
  // of ANY post on the Lambgoat Facebook Page (news, On This Day, recap, or video).
  const spacingMs = Math.max(config.minPageSpacingMs, control.min_page_spacing_minutes * MINUTE);
  let recentPosts: number[];
  try {
    recentPosts = await recentPagePostTimestamps(env);
  } catch (error) {
    return { reason: `spacing_check_failed:${redactError(String(error), env).slice(0, 120)}` };
  }

  const spacing = evaluatePageSpacing(recentPosts, nowMs, spacingMs);
  if (!spacing.clear) {
    const deferTo = nextSafeDeferralMs(nowMs, config.slotsEt);
    await env.DB.prepare(
      `UPDATE lambgoat_video_queue
          SET scheduled_at = ?, last_error = ?, updated_at = ?
        WHERE video_id = ? AND status = 'queued'`,
    )
      .bind(deferTo, `deferred: within ${Math.round(spacingMs / MINUTE)}m of recent Lambgoat FB Page post`, nowMs, row.video_id)
      .run();
    return { reason: "deferred_page_spacing" };
  }

  const id = workflowId(row);
  const claimed = await env.DB.prepare(
    `UPDATE lambgoat_video_queue
        SET status = 'publishing', lease_until = ?, workflow_id = ?, updated_at = ?
      WHERE video_id = ? AND status = 'queued'`,
  )
    .bind(nowMs + PUBLISH_LEASE_MS, id, nowMs, row.video_id)
    .run();

  if (!claimed.meta?.changes) return { reason: "claim_race" };
  return { claimed: { ...row, status: "publishing", workflow_id: id } };
}

export async function loadLambgoatVideo(env: LambgoatVideoEnv, videoId: string): Promise<LambgoatQueueRow | null> {
  return env.DB.prepare("SELECT * FROM lambgoat_video_queue WHERE video_id = ?").bind(videoId).first<LambgoatQueueRow>();
}

export async function markLambgoatVideoPosted(
  env: LambgoatVideoEnv,
  row: Pick<LambgoatQueueRow, "video_id" | "test_batch_tag">,
  result: {
    kind: string;
    facebookVideoId?: string | null;
    postId?: string | null;
    permalinkUrl?: string | null;
    durationSeconds?: number | null;
    note?: string | null;
  },
  nowMs = Date.now(),
) {
  await env.DB.prepare(
    `UPDATE lambgoat_video_queue
        SET status = 'posted', lease_until = NULL, kind = ?,
            facebook_video_id = ?, facebook_post_id = ?, permalink_url = ?,
            duration_seconds = COALESCE(?, duration_seconds),
            meta_status = 'published', meta_status_checked_at = ?,
            last_error = ?, posted_at = ?, updated_at = ?
      WHERE video_id = ?`,
  )
    .bind(
      result.kind,
      result.facebookVideoId ?? null,
      result.postId ?? null,
      result.permalinkUrl ?? null,
      result.durationSeconds ?? null,
      nowMs,
      result.note ?? null,
      nowMs,
      nowMs,
      row.video_id,
    )
    .run();

  // Reset consecutive error streak on success.
  await env.DB.prepare("UPDATE lambgoat_video_control SET consecutive_errors = 0, updated_at = ? WHERE id = 1")
    .bind(nowMs)
    .run();

  if (result.facebookVideoId) {
    await registerVideoMetricJobs(env, row.video_id, result.facebookVideoId, result.postId ?? null, row.test_batch_tag, nowMs);
  }
}

export async function recordLambgoatVideoFailure(
  env: LambgoatVideoEnv,
  videoId: string,
  error: string,
  nowMs = Date.now(),
) {
  const row = await loadLambgoatVideo(env, videoId);
  const attempts = (row?.attempts ?? 0) + 1;
  const terminal = attempts >= MAX_ATTEMPTS;
  const nextScheduled = terminal ? nowMs : nowMs + 30 * MINUTE * attempts;
  const cleanErr = redactError(error, env);

  await env.DB.prepare(
    `UPDATE lambgoat_video_queue
        SET status = ?, attempts = ?, scheduled_at = ?, lease_until = NULL, last_error = ?, updated_at = ?
      WHERE video_id = ?`,
  )
    .bind(terminal ? "failed" : "queued", attempts, nextScheduled, cleanErr, nowMs, videoId)
    .run();

  // Increment consecutive errors & check error-spike kill switch.
  const control = await readControl(env);
  const nextStreak = (control.consecutive_errors || 0) + 1;
  await env.DB.prepare("UPDATE lambgoat_video_control SET consecutive_errors = ?, updated_at = ? WHERE id = 1")
    .bind(nextStreak, nowMs)
    .run();

  const recentErrors = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM lambgoat_video_queue WHERE last_error IS NOT NULL AND last_error NOT LIKE 'deferred:%' AND updated_at >= ? AND status IN ('failed', 'queued') AND attempts > 0",
  )
    .bind(nowMs - DAY)
    .first<{ n: number }>();

  const isMetaPolicyError = META_FLAG_PATTERN.test(cleanErr);
  if (isMetaPolicyError) {
    await pauseLambgoatVideos(env, `Meta copyright/policy error during upload of ${videoId}: ${cleanErr}`, nowMs);
  } else if (nextStreak >= control.consecutive_error_limit) {
    await pauseLambgoatVideos(env, `${nextStreak} consecutive upload errors (latest ${videoId}: ${cleanErr})`, nowMs);
  } else if ((recentErrors?.n ?? 0) >= 3) {
    await pauseLambgoatVideos(env, `Upload error spike (${recentErrors?.n} videos errored in 24h; latest ${videoId})`, nowMs);
  }
}

export async function quarantineLambgoatVideo(env: LambgoatVideoEnv, videoId: string, reason: string, nowMs = Date.now()) {
  await env.DB.prepare(
    `UPDATE lambgoat_video_queue
        SET status = 'quarantined', copyright_verdict = 'quarantined', lease_until = NULL,
            last_error = ?, updated_at = ?
      WHERE video_id = ?`,
  )
    .bind(redactError(`quarantined: ${reason}`, env), nowMs, videoId)
    .run();
}

// ---------------------------------------------------------------------------
// Post-publish Meta status & copyright watchdog (auto-pause kill switch)
// ---------------------------------------------------------------------------

export async function checkPostedVideosHealth(env: LambgoatVideoEnv, nowMs = Date.now()) {
  if (!env.FACEBOOK_PAGE_ACCESS_TOKEN) return { checked: 0, flagged: 0 };
  const control = await readControl(env);
  // Check up to 3 recently posted videos whose status hasn't been checked in 30m (first 24h) or 6h (days 2-7).
  const rows = (
    await env.DB.prepare(
      `SELECT * FROM lambgoat_video_queue
        WHERE test_batch_tag = ? AND status = 'posted' AND facebook_video_id IS NOT NULL
          AND posted_at >= ?
          AND (
            meta_status_checked_at IS NULL
            OR (posted_at >= ? AND meta_status_checked_at <= ?)
            OR (posted_at < ? AND meta_status_checked_at <= ?)
          )
        ORDER BY COALESCE(meta_status_checked_at, 0) ASC
        LIMIT 3`,
    )
      .bind(control.test_batch_tag, nowMs - 7 * DAY, nowMs - DAY, nowMs - 30 * MINUTE, nowMs - DAY, nowMs - 6 * HOUR)
      .all<LambgoatQueueRow>()
  ).results ?? [];

  let checked = 0;
  let flagged = 0;
  for (const row of rows) {
    if (!row.facebook_video_id) continue;
    try {
      const payload = await fetchMetaVideoStatus(env, row.facebook_video_id);
      const evalResult = inspectMetaVideoStatus(payload);
      checked++;
      await env.DB.prepare(
        `UPDATE lambgoat_video_queue
            SET meta_status = ?, meta_status_checked_at = ?, meta_copyright_flag = ?,
                permalink_url = COALESCE(permalink_url, ?), updated_at = ?
          WHERE video_id = ?`,
      )
        .bind(
          evalResult.statusLabel,
          nowMs,
          evalResult.flagged ? 1 : 0,
          payload.permalink_url ? new URL(payload.permalink_url, "https://www.facebook.com").toString() : null,
          nowMs,
          row.video_id,
        )
        .run();

      if (evalResult.flagged) {
        flagged++;
        await pauseLambgoatVideos(
          env,
          `Meta flagged posted video ${row.video_id} (FB ${row.facebook_video_id}, "${row.title}"): ${evalResult.reason}`,
          nowMs,
        );
      }
    } catch (error) {
      const msg = redactError(String(error), env);
      await env.DB.prepare("UPDATE lambgoat_video_queue SET meta_status_checked_at = ?, updated_at = ? WHERE video_id = ?")
        .bind(nowMs, nowMs, row.video_id)
        .run();
      if (META_FLAG_PATTERN.test(msg)) {
        flagged++;
        await pauseLambgoatVideos(env, `Meta status check flagged ${row.video_id}: ${msg}`, nowMs);
      }
    }
  }
  return { checked, flagged };
}

// ---------------------------------------------------------------------------
// 30-Day ROI Metrics Collection (views + content_monetization_earnings)
// ---------------------------------------------------------------------------

const METRIC_WINDOWS: Record<MetricWindow, number> = {
  "24h": DAY,
  "7d": 7 * DAY,
  "30d": 30 * DAY,
};

export async function registerVideoMetricJobs(
  env: LambgoatVideoEnv,
  videoId: string,
  facebookVideoId: string,
  facebookPostId: string | null,
  batchTag: string,
  postedAtMs: number,
) {
  for (const [win, offsetMs] of Object.entries(METRIC_WINDOWS) as Array<[MetricWindow, number]>) {
    await env.DB.prepare(
      `INSERT OR IGNORE INTO lambgoat_video_metrics
         (video_id, facebook_video_id, facebook_post_id, test_batch_tag, target_window, due_at, status, attempts, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'pending', 0, ?, ?)`,
    )
      .bind(videoId, facebookVideoId, facebookPostId, batchTag, win, postedAtMs + offsetMs, postedAtMs, postedAtMs)
      .run();
  }
}

export function extractMicroEarnings(raw: unknown): number | null {
  if (typeof raw === "number" && Number.isFinite(raw)) return Math.round(raw);
  if (raw && typeof raw === "object") {
    const obj = raw as Record<string, unknown>;
    if (typeof obj.microAmount === "number" && Number.isFinite(obj.microAmount)) return Math.round(obj.microAmount);
    if (typeof obj.micro_amount === "number" && Number.isFinite(obj.micro_amount)) return Math.round(obj.micro_amount);
    if (typeof obj.value === "number" && Number.isFinite(obj.value)) return Math.round(obj.value);
  }
  return null;
}

export function microToUsd(micro: number | null, divisor = DEFAULT_EARNINGS_DIVISOR): number | null {
  if (micro === null || !Number.isFinite(micro) || divisor <= 0) return null;
  return Number((micro / divisor).toFixed(4));
}

export async function collectNextVideoMetricJob(env: LambgoatVideoEnv, nowMs = Date.now()) {
  if (!env.FACEBOOK_PAGE_ACCESS_TOKEN) return { collected: 0 };
  const config = lambgoatConfig(env);
  const job = await env.DB.prepare(
    `SELECT m.*, q.facebook_post_id AS queue_post_id
       FROM lambgoat_video_metrics m
       JOIN lambgoat_video_queue q ON q.video_id = m.video_id
      WHERE m.status = 'pending' AND m.due_at <= ? AND m.attempts < 4
      ORDER BY m.due_at ASC
      LIMIT 1`,
  )
    .bind(nowMs)
    .first<{
      video_id: string;
      facebook_video_id: string;
      facebook_post_id: string | null;
      queue_post_id: string | null;
      target_window: MetricWindow;
      attempts: number;
    }>();

  if (!job) return { collected: 0 };

  let postId = job.facebook_post_id || job.queue_post_id;
  if (!postId) {
    try {
      const details = await fetchFacebookVideoDetails(env, job.facebook_video_id);
      if (details.post_id) {
        postId = details.post_id.includes("_") ? details.post_id : `${config.pageId}_${details.post_id}`;
        await env.DB.prepare("UPDATE lambgoat_video_queue SET facebook_post_id = ?, updated_at = ? WHERE video_id = ?")
          .bind(postId, nowMs, job.video_id)
          .run();
      }
    } catch {
      // Continue with video-level insights even if post_id isn't available yet.
    }
  }

  const raw: Record<string, unknown> = {};
  const errors: string[] = [];

  let videoViews: number | null = null;
  let videoViews10s: number | null = null;
  let videoViews60s: number | null = null;
  try {
    const vi = await graphGet<{ data?: Array<{ name: string; values?: Array<{ value?: number }> }> }>(
      env,
      `${job.facebook_video_id}/video_insights`,
      { metric: "total_video_views,total_video_10s_views,total_video_60s_excludes_shorter_views" },
    );
    raw.video_insights = vi;
    for (const entry of vi.data ?? []) {
      const val = entry.values?.[0]?.value;
      if (typeof val !== "number") continue;
      if (entry.name === "total_video_views") videoViews = val;
      if (entry.name === "total_video_10s_views") videoViews10s = val;
      if (entry.name === "total_video_60s_excludes_shorter_views") videoViews60s = val;
    }
  } catch (error) {
    errors.push(`video_insights:${redactError(String(error), env).slice(0, 120)}`);
  }

  let postMediaViews: number | null = null;
  let postMediaViewsUnique: number | null = null;
  let earningsMicro: number | null = null;
  let reactions: number | null = null;
  let comments: number | null = null;
  let shares: number | null = null;

  if (postId) {
    for (const metric of ["post_media_view", "post_total_media_view_unique", "content_monetization_earnings"]) {
      try {
        const res = await graphGet<{ data?: Array<{ name: string; values?: Array<{ value?: unknown }> }> }>(
          env,
          `${postId}/insights`,
          { metric, period: "lifetime" },
        );
        raw[metric] = res;
        const val = res.data?.[0]?.values?.[0]?.value;
        if (metric === "post_media_view" && typeof val === "number") postMediaViews = val;
        if (metric === "post_total_media_view_unique" && typeof val === "number") postMediaViewsUnique = val;
        if (metric === "content_monetization_earnings") earningsMicro = extractMicroEarnings(val);
      } catch (error) {
        errors.push(`${metric}:${redactError(String(error), env).slice(0, 100)}`);
      }
    }
    try {
      const eng = await graphGet<{
        reactions?: { summary?: { total_count?: number } };
        comments?: { summary?: { total_count?: number } };
        shares?: { count?: number };
      }>(env, postId, { fields: "id,reactions.limit(0).summary(true),comments.limit(0).summary(true),shares" });
      raw.engagement = eng;
      reactions = eng.reactions?.summary?.total_count ?? null;
      comments = eng.comments?.summary?.total_count ?? null;
      shares = eng.shares?.count ?? null;
    } catch (error) {
      errors.push(`engagement:${redactError(String(error), env).slice(0, 100)}`);
    }
  }

  const nextAttempts = job.attempts + 1;
  const hasCore = videoViews !== null || postMediaViews !== null;
  const status = hasCore && errors.length === 0 ? "complete" : nextAttempts >= 4 ? (hasCore ? "complete" : "incomplete") : "pending";

  await env.DB.prepare(
    `UPDATE lambgoat_video_metrics
        SET facebook_post_id = COALESCE(?, facebook_post_id),
            status = ?, attempts = ?,
            video_views = COALESCE(?, video_views),
            video_views_10s = COALESCE(?, video_views_10s),
            video_views_60s = COALESCE(?, video_views_60s),
            post_media_views = COALESCE(?, post_media_views),
            post_media_views_unique = COALESCE(?, post_media_views_unique),
            earnings_micro = COALESCE(?, earnings_micro),
            earnings_usd = COALESCE(?, earnings_usd),
            reactions = COALESCE(?, reactions),
            comments = COALESCE(?, comments),
            shares = COALESCE(?, shares),
            raw_json = ?,
            collected_at = ?,
            last_error = ?,
            updated_at = ?
      WHERE video_id = ? AND target_window = ?`,
  )
    .bind(
      postId ?? null,
      status,
      nextAttempts,
      videoViews,
      videoViews10s,
      videoViews60s,
      postMediaViews,
      postMediaViewsUnique,
      earningsMicro,
      microToUsd(earningsMicro, config.earningsDivisor),
      reactions,
      comments,
      shares,
      JSON.stringify(raw).slice(0, 16_000),
      nowMs,
      errors.length ? errors.join("; ").slice(0, 500) : null,
      nowMs,
      job.video_id,
      job.target_window,
    )
    .run();

  return { collected: 1, videoId: job.video_id, window: job.target_window, status };
}

// ---------------------------------------------------------------------------
// Preview Formatting & Discord Delivery (#social-media)
// ---------------------------------------------------------------------------

export function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function splitDiscordMessage(text: string, max = 1900): string[] {
  const parts: string[] = [];
  let current = "";
  for (const line of text.split("\n")) {
    if (current && current.length + 1 + line.length > max) {
      parts.push(current);
      current = "";
    }
    current = current ? `${current}\n${line}` : line.slice(0, max);
  }
  if (current) parts.push(current);
  return parts;
}

export function formatPreviewMarkdown(control: LambgoatControlRow, rows: LambgoatQueueRow[]): string {
  const header = [
    `**Lambgoat YouTube -> Facebook Native Video Test — ${rows.length}-Video Preview** (\`${control.test_batch_tag}\`)`,
    `Status: **${control.state.toUpperCase()}** (nothing publishes until approved & flipped live)`,
    `Cadence: up to **${control.max_daily_posts}/day** (hard cap **${control.max_total_posts} videos**), **1:30 PM & 7:30 PM ET** slots, **>=${control.min_page_spacing_minutes} min** live Page spacing from news & On This Day.`,
    `Auto-pause kill switch: trips immediately on Meta copyright/mute/block flags or ${control.consecutive_error_limit} consecutive upload errors.`,
    "",
  ];
  const lines = rows.map((row) => {
    const slot = formatEasternDisplay(row.scheduled_at);
    const dur = formatDuration(row.duration_seconds);
    return [
      `**#${row.queue_order}** (${slot}) — **${row.title}** [${dur}, \`${row.category}\`, copyright: \`${row.copyright_verdict}\`]`,
      `YouTube: <${row.video_url}>`,
      `Caption: ${row.caption.replace(/\s+/g, " ").trim()}`,
      `Screening: ${row.copyright_notes}`,
    ].join("\n");
  });
  return [...header, ...lines].join("\n\n");
}

export async function sendDiscordText(env: LambgoatVideoEnv, text: string): Promise<string[]> {
  const config = lambgoatConfig(env);
  if (!config.discordBotToken && !(config.discordProxyUrl && config.discordProxyToken)) {
    throw new Error("Discord delivery is not configured (set DISCORD_BOT_TOKEN or DISCORD_PROXY_URL + DISCORD_PROXY_TOKEN)");
  }
  const parts = splitDiscordMessage(text, 1900);
  const messageIds: string[] = [];
  const path = `/channels/${config.discordChannelId}/messages`;

  for (const part of parts) {
    const body = { content: part, allowed_mentions: { parse: [] }, flags: 4 };
    let response: Response;
    if (config.discordBotToken) {
      response = await fetch(`https://discord.com/api/v10${path}`, {
        method: "POST",
        headers: {
          Authorization: `Bot ${config.discordBotToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      });
    } else {
      response = await fetch(`${config.discordProxyUrl!.replace(/\/$/, "")}/_ops/archive-discord`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${config.discordProxyToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ method: "POST", path, body }),
      });
    }
    const respText = await response.text();
    if (!response.ok) {
      throw new Error(`Discord post failed: ${response.status} ${respText.slice(0, 200)}`);
    }
    const parsed = respText ? (JSON.parse(respText) as { id?: string }) : {};
    if (parsed.id) messageIds.push(String(parsed.id));
  }
  return messageIds;
}

export async function buildQueueSummary(env: LambgoatVideoEnv) {
  const control = await readControl(env);
  const config = lambgoatConfig(env);
  const counts = await env.DB.prepare(
    "SELECT status, COUNT(*) AS n FROM lambgoat_video_queue WHERE test_batch_tag = ? GROUP BY status",
  )
    .bind(control.test_batch_tag)
    .all<{ status: string; n: number }>();
  const queue = await env.DB.prepare(
    "SELECT * FROM lambgoat_video_queue WHERE test_batch_tag = ? ORDER BY queue_order ASC",
  )
    .bind(control.test_batch_tag)
    .all<LambgoatQueueRow>();
  return {
    service: "lambgoat-facebook-video",
    pageId: config.pageId,
    envEnabled: config.enabled,
    tokenConfigured: Boolean(env.FACEBOOK_PAGE_ACCESS_TOKEN),
    control,
    counts: counts.results ?? [],
    queue: queue.results ?? [],
  };
}

export async function buildMetricsReport(env: LambgoatVideoEnv) {
  const control = await readControl(env);
  const rows = (
    await env.DB.prepare(
      `SELECT q.queue_order, q.video_id, q.title, q.category, q.duration_seconds,
              q.facebook_video_id, q.facebook_post_id, q.permalink_url, q.posted_at, q.meta_status,
              m.target_window, m.status AS metric_status, m.video_views, m.video_views_10s, m.video_views_60s,
              m.post_media_views, m.post_media_views_unique, m.earnings_usd, m.reactions, m.comments, m.shares
         FROM lambgoat_video_queue q
         LEFT JOIN lambgoat_video_metrics m ON m.video_id = q.video_id
        WHERE q.test_batch_tag = ? AND q.status = 'posted'
        ORDER BY q.queue_order ASC, m.target_window ASC`,
    )
      .bind(control.test_batch_tag)
      .all<Record<string, unknown>>()
  ).results ?? [];

  const byCategory = (
    await env.DB.prepare(
      `SELECT q.category, m.target_window,
              COUNT(*) AS videos,
              ROUND(AVG(m.video_views), 1) AS avg_video_views,
              ROUND(AVG(m.post_media_views), 1) AS avg_post_media_views,
              ROUND(SUM(COALESCE(m.earnings_usd, 0)), 4) AS total_earnings_usd,
              ROUND(AVG(COALESCE(m.earnings_usd, 0)), 4) AS avg_earnings_usd
         FROM lambgoat_video_queue q
         JOIN lambgoat_video_metrics m ON m.video_id = q.video_id
        WHERE q.test_batch_tag = ? AND m.status = 'complete'
        GROUP BY q.category, m.target_window
        ORDER BY q.category, m.target_window`,
    )
      .bind(control.test_batch_tag)
      .all<Record<string, unknown>>()
  ).results ?? [];

  return {
    batchTag: control.test_batch_tag,
    controlState: control.state,
    byCategory,
    videos: rows,
  };
}
