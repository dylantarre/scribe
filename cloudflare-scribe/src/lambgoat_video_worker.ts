// Strictly isolated Cloudflare Worker for Lambgoat's YouTube -> Facebook native video 30-video test.
//
// Never touches The Needle Drop's scribe-automation Worker, D1 queue, Ghost drafts,
// Discord channels, or Facebook Page (152124549777). Reuses Scribe's FacebookVideoContainer
// (container/Dockerfile + container/extractor.py) for yt-dlp downloads and resumable Meta uploads.

import { Buffer } from "node:buffer";
import { Container, getContainer } from "@cloudflare/containers";
import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep, type WorkflowStepConfig } from "cloudflare:workers";
import { graphVersion, redactError } from "./facebook_video.ts";
import {
  buildMetricsReport,
  buildQueueSummary,
  checkPostedVideosHealth,
  claimNextLambgoatVideo,
  collectNextVideoMetricJob,
  enableLambgoatVideos,
  fetchFacebookVideoDetails,
  findDuplicatePageVideo,
  formatPreviewMarkdown,
  lambgoatConfig,
  loadLambgoatVideo,
  markLambgoatVideoPosted,
  pauseLambgoatVideos,
  quarantineLambgoatVideo,
  readControl,
  recentLambgoatPageVideos,
  recordLambgoatVideoFailure,
  screenLambgoatVideo,
  seedLambgoatQueue,
  sendDiscordText,
  type LambgoatQueueRow,
  type LambgoatSeedItem,
  type LambgoatVideoEnv,
} from "./lambgoat_facebook_video.ts";

interface LambgoatWorkerEnv extends LambgoatVideoEnv {
  FACEBOOK_VIDEO_WORKFLOW: Workflow<LambgoatWorkflowPayload>;
  FACEBOOK_VIDEO_CONTAINER: DurableObjectNamespace<FacebookVideoContainer>;
}

interface LambgoatWorkflowPayload {
  videoId: string;
}

const CONTAINER_NAME = "lambgoat-facebook-video-publisher";

/** Reuses Scribe's video download/upload container in an isolated standard-1 instance. */
export class FacebookVideoContainer extends Container {
  defaultPort = 8080;
  sleepAfter = "10m";

  override async onActivityExpired() {
    await this.destroy();
  }
}

function videoContainer(env: LambgoatWorkerEnv) {
  const version = (env.FACEBOOK_VIDEO_CONTAINER_VERSION || "").replace(/[^a-zA-Z0-9_-]/g, "");
  return getContainer(env.FACEBOOK_VIDEO_CONTAINER as never, version ? `${CONTAINER_NAME}-${version}` : CONTAINER_NAME);
}

function youtubeCookies(env: LambgoatWorkerEnv): string | undefined {
  if (env.YOUTUBE_COOKIES?.trim()) return env.YOUTUBE_COOKIES.trim();
  if (env.YOUTUBE_COOKIES_BASE64?.trim()) {
    try {
      return Buffer.from(env.YOUTUBE_COOKIES_BASE64.trim(), "base64").toString("utf8").trim() || undefined;
    } catch {
      return undefined;
    }
  }
  return undefined;
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

function requireAuth(request: Request, env: LambgoatWorkerEnv): Response | null {
  const expected = env.AUTOMATION_SECRET?.trim();
  if (!expected) return json({ error: "AUTOMATION_SECRET is not configured" }, 503);
  const auth = request.headers.get("Authorization") || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (!token || token !== expected) return json({ error: "unauthorized" }, 401);
  return null;
}

/** Publishes one screened Lambgoat YouTube video natively to the Lambgoat Facebook Page. */
export class LambgoatFacebookVideoWorkflow extends WorkflowEntrypoint<LambgoatWorkerEnv, LambgoatWorkflowPayload> {
  async run(event: WorkflowEvent<LambgoatWorkflowPayload>, step: WorkflowStep) {
    const { videoId } = event.payload;
    const workflowStep = step as unknown as {
      do<T>(name: string, configOrCallback: WorkflowStepConfig | (() => Promise<T>), callback?: () => Promise<T>): Promise<T>;
    };

    try {
      const row = await workflowStep.do("load queued lambgoat video", async () => {
        const found = await loadLambgoatVideo(this.env, videoId);
        if (!found) throw new Error(`Lambgoat video ${videoId} is not queued`);
        if (found.copyright_verdict !== "clear" && found.copyright_verdict !== "low_risk") {
          throw new Error(`Refusing to publish ${videoId} with copyright_verdict=${found.copyright_verdict}`);
        }
        return found;
      });

      const control = await workflowStep.do("verify live control state", async () => {
        const current = await readControl(this.env);
        const cfg = lambgoatConfig(this.env);
        if (!cfg.enabled || current.state !== "live") {
          throw new Error(`Aborted before upload: enabled=${cfg.enabled}, state=${current.state}`);
        }
        return current;
      });

      const probe = await workflowStep.do(
        "probe youtube metadata",
        { retries: { limit: 2, delay: "30 seconds", backoff: "linear" }, timeout: "5 minutes" },
        async () => {
          const response = await videoContainer(this.env).fetch(
            new Request("http://facebook-video/probe", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ url: row.video_url, videoId, youtubeCookies: youtubeCookies(this.env) }),
              signal: AbortSignal.timeout(4 * 60 * 1000),
            }),
          );
          if (!response.ok) {
            throw new Error(`YouTube probe failed: ${response.status} ${(await response.text()).slice(0, 400)}`);
          }
          return response.json<{
            duration?: number | null;
            live_status?: string | null;
            track?: string | null;
            artist?: string | null;
          }>();
        },
      );

      // Re-run copyright & duration screen against live YouTube probe metadata before downloading.
      const cfg = lambgoatConfig(this.env);
      const liveScreen = screenLambgoatVideo({
        title: row.title,
        durationSeconds: Number(probe.duration ?? row.duration_seconds),
        ytTrack: probe.track ?? null,
        ytArtist: probe.artist ?? null,
        minDurationSeconds: cfg.minSeconds,
        maxDurationSeconds: cfg.maxSeconds,
      });
      if (liveScreen.verdict === "rejected" || liveScreen.verdict === "quarantined") {
        await workflowStep.do("quarantine video after live probe", async () => {
          await quarantineLambgoatVideo(this.env, videoId, liveScreen.notes);
          return { quarantined: liveScreen.notes };
        });
        return { videoId, quarantined: liveScreen.reasons };
      }

      // Deduplication check: never upload if the Lambgoat Page already carries this title.
      const existing = await workflowStep.do(
        "check lambgoat page for duplicate video",
        { retries: { limit: 3, delay: "30 seconds", backoff: "exponential" } },
        async () => {
          const match = findDuplicatePageVideo(await recentLambgoatPageVideos(this.env), row.title);
          return match ? { id: match.id, permalink_url: match.permalink_url ?? null } : null;
        },
      );
      if (existing) {
        await workflowStep.do("record existing lambgoat video", async () => {
          await markLambgoatVideoPosted(this.env, row, {
            kind: "existing",
            facebookVideoId: existing.id,
            permalinkUrl: existing.permalink_url ? new URL(existing.permalink_url, "https://www.facebook.com").toString() : null,
            durationSeconds: probe.duration ?? row.duration_seconds,
            note: "already on the Lambgoat Facebook Page",
          });
          return { existing: existing.id };
        });
        return { videoId, existing: existing.id };
      }

      // Single-attempt upload step (no automatic retry so a lost response cannot double-publish).
      const published = await workflowStep.do(
        "download and publish to lambgoat facebook page",
        { retries: { limit: 0, delay: "1 second" }, timeout: "60 minutes" },
        async () => {
          const response = await videoContainer(this.env).fetch(
            new Request("http://facebook-video/facebook-video", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                url: row.video_url,
                videoId,
                title: row.title,
                message: row.caption,
                pageId: cfg.pageId,
                accessToken: this.env.FACEBOOK_PAGE_ACCESS_TOKEN,
                graphVersion: graphVersion(this.env),
                youtubeCookies: youtubeCookies(this.env),
              }),
              signal: AbortSignal.timeout(58 * 60 * 1000),
            }),
          );
          const text = await response.text();
          if (!response.ok) {
            throw new Error(redactError(`Facebook publish failed: ${response.status} ${text.slice(0, 900)}`, this.env));
          }
          const payload = JSON.parse(text) as {
            kind: string;
            facebookVideoId?: string | null;
            postId?: string | null;
            duration?: number | null;
          };
          const normalizedPostId = payload.postId
            ? String(payload.postId).includes("_")
              ? String(payload.postId)
              : `${cfg.pageId}_${payload.postId}`
            : null;
          await markLambgoatVideoPosted(this.env, row, {
            kind: payload.kind,
            facebookVideoId: payload.facebookVideoId,
            postId: normalizedPostId,
            durationSeconds: payload.duration ?? probe.duration ?? row.duration_seconds,
          });
          return payload;
        },
      );

      if (published.facebookVideoId) {
        await workflowStep
          .do(
            "record facebook permalink and post id",
            { retries: { limit: 3, delay: "1 minute", backoff: "linear" } },
            async () => {
              const details = await fetchFacebookVideoDetails(this.env, String(published.facebookVideoId));
              const permalink = details.permalink_url
                ? new URL(details.permalink_url, "https://www.facebook.com").toString()
                : null;
              const fullPostId = details.post_id
                ? details.post_id.includes("_")
                  ? details.post_id
                  : `${cfg.pageId}_${details.post_id}`
                : null;
              const now = Date.now();
              await this.env.DB.prepare(
                `UPDATE lambgoat_video_queue
                    SET permalink_url = COALESCE(?, permalink_url),
                        facebook_post_id = COALESCE(facebook_post_id, ?),
                        updated_at = ?
                  WHERE video_id = ?`,
              )
                .bind(permalink, fullPostId, now, videoId)
                .run();
              if (fullPostId) {
                await this.env.DB.prepare(
                  `UPDATE lambgoat_video_metrics
                      SET facebook_post_id = COALESCE(facebook_post_id, ?), updated_at = ?
                    WHERE video_id = ?`,
                )
                  .bind(fullPostId, now, videoId)
                  .run();
              }
              return { permalink, fullPostId };
            },
          )
          .catch(() => undefined);
      }

      return { videoId, batch: control.test_batch_tag, published: published.kind };
    } catch (error) {
      await recordLambgoatVideoFailure(this.env, videoId, errorMessage(error));
      throw error;
    }
  }
}

async function runScheduledPass(env: LambgoatWorkerEnv) {
  // 1. Watchdog: check recently posted videos for Meta copyright/mute/block flags first.
  const health = await checkPostedVideosHealth(env).catch((error) => {
    console.error("Lambgoat Meta video health check failed", redactError(errorMessage(error), env));
    return { checked: 0, flagged: 0 };
  });

  // 2. Collect one due 24h / 7d / 30d ROI metric snapshot.
  await collectNextVideoMetricJob(env).catch((error) => {
    console.error("Lambgoat video metrics collection failed", redactError(errorMessage(error), env));
  });

  // 3. If anything was just flagged, stop before claiming new work.
  if (health.flagged > 0) return;

  // 4. Attempt to claim next due video (strictly gated by preview/live state, caps, and >=90m Page spacing).
  const claim = await claimNextLambgoatVideo(env, (row: LambgoatQueueRow) =>
    `lg-fbv-${row.video_id}-${row.attempts + 1}-${Date.now()}`.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 100),
  );
  if (!claim.claimed?.workflow_id) return;

  try {
    await env.FACEBOOK_VIDEO_WORKFLOW.create({
      id: claim.claimed.workflow_id,
      params: { videoId: claim.claimed.video_id },
    });
  } catch (error) {
    await recordLambgoatVideoFailure(env, claim.claimed.video_id, `workflow create failed: ${errorMessage(error)}`);
  }
}

export default {
  async fetch(request: Request, env: LambgoatWorkerEnv): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === "GET" && url.pathname === "/health") {
      const control = await readControl(env);
      const cfg = lambgoatConfig(env);
      const posted = await env.DB.prepare(
        "SELECT COUNT(*) AS n FROM lambgoat_video_queue WHERE test_batch_tag = ? AND status = 'posted'",
      )
        .bind(control.test_batch_tag)
        .first<{ n: number }>();
      const queued = await env.DB.prepare(
        "SELECT COUNT(*) AS n FROM lambgoat_video_queue WHERE test_batch_tag = ? AND status = 'queued'",
      )
        .bind(control.test_batch_tag)
        .first<{ n: number }>();
      return json({
        ok: true,
        service: "lambgoat-facebook-video",
        pageId: cfg.pageId,
        envEnabled: cfg.enabled,
        state: control.state,
        batchTag: control.test_batch_tag,
        postedCount: posted?.n ?? 0,
        queuedCount: queued?.n ?? 0,
        maxTotalPosts: control.max_total_posts,
        pauseReason: control.pause_reason,
      });
    }

    const authError = requireAuth(request, env);
    if (authError) return authError;

    if (request.method === "GET" && url.pathname === "/status") {
      return json(await buildQueueSummary(env));
    }

    if (request.method === "GET" && url.pathname === "/preview") {
      const summary = await buildQueueSummary(env);
      const markdown = formatPreviewMarkdown(summary.control, summary.queue);
      if (url.searchParams.get("format") === "markdown") {
        return new Response(markdown, { headers: { "Content-Type": "text/markdown; charset=utf-8" } });
      }
      return json({
        batchTag: summary.control.test_batch_tag,
        state: summary.control.state,
        envEnabled: summary.envEnabled,
        count: summary.queue.length,
        markdown,
        videos: summary.queue,
      });
    }

    if (request.method === "GET" && url.pathname === "/metrics") {
      return json(await buildMetricsReport(env));
    }

    if (request.method === "POST" && url.pathname === "/queue/seed") {
      const body = await request.json<{
        items?: LambgoatSeedItem[];
        startDateEt?: string;
        replaceQueued?: boolean;
      }>();
      if (!Array.isArray(body.items) || body.items.length === 0) {
        return json({ error: "items array is required" }, 400);
      }
      const result = await seedLambgoatQueue(env, body.items, {
        startDateEt: body.startDateEt,
        replaceQueued: body.replaceQueued === true,
      });
      return json({ ok: true, ...result });
    }

    if (request.method === "POST" && url.pathname === "/preview/discord") {
      const summary = await buildQueueSummary(env);
      if (summary.queue.length === 0) {
        return json({ error: "Queue is empty; seed the 30-video test first" }, 400);
      }
      const markdown = formatPreviewMarkdown(summary.control, summary.queue);
      const messageIds = await sendDiscordText(env, markdown);
      const now = Date.now();
      await env.DB.prepare(
        "UPDATE lambgoat_video_control SET preview_posted_at = ?, preview_message_ids = ?, updated_at = ? WHERE id = 1",
      )
        .bind(now, JSON.stringify(messageIds), now)
        .run();
      return json({ ok: true, channelId: lambgoatConfig(env).discordChannelId, messageIds, parts: messageIds.length });
    }

    if (request.method === "POST" && url.pathname === "/control/enable") {
      const body = await request.json<{ clearPause?: boolean }>().catch(() => ({} as { clearPause?: boolean }));
      const result = await enableLambgoatVideos(env, { clearPause: body.clearPause === true });
      return json(result, result.ok ? 200 : 409);
    }

    if (request.method === "POST" && url.pathname === "/control/pause") {
      const body = await request.json<{ reason?: string }>().catch(() => ({} as { reason?: string }));
      const reason = body.reason?.trim() || "Paused by operator";
      const changed = await pauseLambgoatVideos(env, reason);
      return json({ ok: true, paused: true, changed, reason });
    }

    if (request.method === "POST" && url.pathname === "/control/check-health") {
      const result = await checkPostedVideosHealth(env);
      return json({ ok: true, ...result });
    }

    return json({ error: "not found" }, 404);
  },

  async scheduled(_controller: ScheduledController, env: LambgoatWorkerEnv, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(runScheduledPass(env));
  },
};
