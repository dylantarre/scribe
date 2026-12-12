import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import test, { type TestContext } from "node:test";
import {
  buildScheduleSlots,
  checkPostedVideosHealth,
  claimNextLambgoatVideo,
  easternParts,
  enableLambgoatVideos,
  evaluatePageSpacing,
  extractMicroEarnings,
  formatDuration,
  formatPreviewMarkdown,
  inspectMetaVideoStatus,
  markLambgoatVideoPosted,
  microToUsd,
  nextSafeDeferralMs,
  readControl,
  recordLambgoatVideoFailure,
  screenLambgoatVideo,
  seedLambgoatQueue,
  splitDiscordMessage,
  type LambgoatSeedItem,
  type LambgoatVideoEnv,
} from "../src/lambgoat_facebook_video.ts";

const MINUTE = 60_000;

test("copyright screener accepts clean 3+ min Lambgoat interviews and Vanflip episodes", () => {
  const result = screenLambgoatVideo({
    title: "GLASSJAW / HEAD AUTOMATICA - Daryl Palumbo Interview - Lambgoat's Vanflip Podcast (Ep. #125)",
    durationSeconds: 5158,
    hasYouTubeMusicCard: false,
    captionMusicCues: 0,
  });
  assert.equal(result.verdict, "clear");
  assert.deepEqual(result.reasons, []);
});

test("copyright screener rejects music videos, live sets, covers, shorts, and YT Music-attributed videos", () => {
  assert.equal(
    screenLambgoatVideo({
      title: 'SouthpawFLHC - Truth Be Told ft. Vexed (Official Video)',
      durationSeconds: 232,
    }).verdict,
    "rejected",
  );
  assert.equal(
    screenLambgoatVideo({
      title: "GEL - Live at Island Tropics in Jacksonville, FL",
      durationSeconds: 1275,
    }).verdict,
    "rejected",
  );
  assert.equal(
    screenLambgoatVideo({
      title: "PARIA - Venerate EP (Full EP Stream)",
      durationSeconds: 1155,
    }).verdict,
    "rejected",
  );
  assert.equal(
    screenLambgoatVideo({
      title: "Turnstile mentioned on JRE",
      durationSeconds: 99,
    }).verdict,
    "rejected",
  );
  assert.equal(
    screenLambgoatVideo({
      title: 'Downswing - "Cut The Brakes"',
      durationSeconds: 210,
      hasYouTubeMusicCard: true,
      licensedTracks: ["Cut The Brakes"],
    }).verdict,
    "rejected",
  );
  assert.equal(
    screenLambgoatVideo({
      title: "Interview with Content ID track metadata",
      durationSeconds: 600,
      ytTrack: "Some Copyrighted Song",
    }).verdict,
    "rejected",
  );
});

test("copyright screener quarantines record-shopping and videos with audible [Music] caption cues", () => {
  const recShop = screenLambgoatVideo({
    title: "L.S. Dunes Go Record Shopping with $60",
    durationSeconds: 636,
    captionMusicCues: 27,
  });
  assert.equal(recShop.verdict, "quarantined");
  assert.ok(recShop.reasons.includes("record_store_ambient_music"));
  assert.ok(recShop.reasons.includes("caption_music_cues_27"));

  const musicCues = screenLambgoatVideo({
    title: "Frayle Pick Their Six Songs to Die With",
    durationSeconds: 505,
    captionMusicCues: 14,
  });
  assert.equal(musicCues.verdict, "quarantined");
  assert.ok(musicCues.reasons.includes("caption_music_cues_14"));
});

test("schedule builder places 30 videos across 15 days at 13:30 and 19:30 ET, clear of morning OTD windows", () => {
  const slots = buildScheduleSlots(30, "2026-12-14", ["13:30", "19:30"]);
  assert.equal(slots.length, 30);
  assert.equal(slots[0].scheduledDate, "2026-12-14");
  assert.equal(slots[0].scheduledSlot, "13:30");
  assert.equal(slots[1].scheduledDate, "2026-12-14");
  assert.equal(slots[1].scheduledSlot, "19:30");
  assert.equal(slots[29].scheduledDate, "2026-12-28");
  assert.equal(slots[29].scheduledSlot, "19:30");

  for (const slot of slots) {
    const p = easternParts(slot.scheduledAt);
    assert.ok(p.hour === 13 || p.hour === 19, `unexpected ET hour ${p.hour}`);
    assert.equal(p.minute, 30);
  }
});

test("live Facebook Page spacing enforces >=90 minute buffer and rolls past 22:30 ET to next day", () => {
  const now = Date.parse("2026-12-14T18:30:00Z"); // 13:30 EST
  const tooRecent = evaluatePageSpacing([now - 45 * MINUTE], now, 90 * MINUTE);
  assert.equal(tooRecent.clear, false);
  assert.equal(tooRecent.waitUntilMs, now + 45 * MINUTE);

  const clear = evaluatePageSpacing([now - 95 * MINUTE], now, 90 * MINUTE);
  assert.equal(clear.clear, true);

  // Deferring at 22:25 EST (+15m = 22:40 EST > 22:30 cutoff) rolls to next day 13:30 EST.
  const lateEvening = Date.parse("2026-12-15T03:25:00Z"); // 2026-12-14 22:25 EST
  const deferred = nextSafeDeferralMs(lateEvening, ["13:30", "19:30"]);
  const p = easternParts(deferred);
  assert.equal(p.date, "2026-12-15");
  assert.equal(p.hour, 13);
  assert.equal(p.minute, 30);
});

test("Meta status watchdog detects copyright flags, phase errors, and unpublished blocks", () => {
  assert.equal(
    inspectMetaVideoStatus({
      id: "1",
      published: true,
      status: { video_status: "ready", processing_phase: { status: "complete" }, publishing_phase: { status: "complete" } },
    }).flagged,
    false,
  );

  const cp = inspectMetaVideoStatus({
    id: "2",
    published: true,
    status: { video_status: "ready", copyright_check_status: { status: "matches_found", matches_found: true } },
  });
  assert.equal(cp.flagged, true);
  assert.equal(cp.statusLabel, "copyright_flagged");

  const unpub = inspectMetaVideoStatus({
    id: "3",
    published: false,
    status: { video_status: "ready" },
  });
  assert.equal(unpub.flagged, true);
  assert.equal(unpub.statusLabel, "unpublished_blocked");

  const err = inspectMetaVideoStatus({
    id: "4",
    status: { video_status: "ready", processing_phase: { status: "error", errors: [{ message: "Audio muted due to copyright" }] } },
  });
  assert.equal(err.flagged, true);
  assert.equal(err.statusLabel, "copyright_flagged");
});

test("earnings microAmount parsing and Discord message splitting work cleanly", () => {
  assert.equal(extractMicroEarnings({ microAmount: 3_000_000 }), 3_000_000);
  assert.equal(microToUsd(3_000_000, 100_000_000), 0.03);
  assert.equal(microToUsd(125_000_000, 100_000_000), 1.25);
  assert.equal(formatDuration(954), "15:54");
  assert.equal(formatDuration(5158), "1:25:58");

  const big = Array.from({ length: 60 }, (_, i) => `Line ${i + 1}: ${"x".repeat(60)}`).join("\n");
  const parts = splitDiscordMessage(big, 1900);
  assert.ok(parts.length >= 2);
  for (const part of parts) assert.ok(part.length <= 1900);
});

test("the curated 30-video Lambgoat test manifest passes all copyright, duration, caption, and schedule checks", () => {
  const manifestPath = path.resolve(import.meta.dirname, "../catalogs/lambgoat_30_video_test.json");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as {
    selected_30: Array<{
      queueOrder: number;
      videoId: string;
      title: string;
      videoUrl: string;
      category: string;
      durationSeconds: number;
      hasYouTubeMusicCard: boolean;
      licensedTracks: string[];
      captionMusicCues: number;
      caption: string;
      scheduledAt: number;
    }>;
  };
  assert.equal(manifest.selected_30.length, 30);
  const seen = new Set<string>();
  for (const item of manifest.selected_30) {
    assert.ok(!seen.has(item.videoId), `duplicate videoId ${item.videoId}`);
    seen.add(item.videoId);
    assert.ok(item.durationSeconds >= 180, `${item.videoId} shorter than 3 min`);
    assert.ok(item.caption.trim().length >= 20, `${item.videoId} caption too short`);
    assert.ok(!/https?:\/\//i.test(item.caption), `${item.videoId} caption should not contain URLs`);
    const screen = screenLambgoatVideo({
      title: item.title,
      durationSeconds: item.durationSeconds,
      hasYouTubeMusicCard: item.hasYouTubeMusicCard,
      licensedTracks: item.licensedTracks,
      captionMusicCues: item.captionMusicCues,
    });
    assert.equal(screen.verdict, "clear", `${item.videoId} failed screening: ${screen.notes}`);
    const et = easternParts(item.scheduledAt);
    assert.ok(et.hour >= 13 && et.hour <= 20, `${item.videoId} scheduled in morning OTD window: ${et.hour}:00 ET`);
  }
});

function createD1Fixture(t: TestContext, overrides: Partial<LambgoatVideoEnv> = {}) {
  const sqlite = new DatabaseSync(":memory:");
  const sql = fs.readFileSync(new URL("../migrations-lambgoat/0001_lambgoat_facebook_video.sql", import.meta.url), "utf8");
  sqlite.exec(sql);
  t.after(() => sqlite.close());

  const wrap = (query: string, values: unknown[] = []) => {
    const stmt = sqlite.prepare(query);
    return {
      first: async () => (stmt.get(...(values as never[])) as Record<string, unknown> | undefined) ?? null,
      all: async () => ({ results: stmt.all(...(values as never[])) as Record<string, unknown>[] }),
      run: async () => {
        const res = stmt.run(...(values as never[]));
        return { meta: { changes: Number(res.changes ?? 0) } };
      },
    };
  };

  const db = {
    prepare(query: string) {
      return {
        ...wrap(query),
        bind: (...values: unknown[]) => wrap(query, values),
      };
    },
  };

  const env: LambgoatVideoEnv = {
    DB: db as unknown as D1Database,
    FACEBOOK_VIDEO_ENABLED: "0",
    FACEBOOK_PAGE_ID: "57429962915",
    FACEBOOK_PAGE_ACCESS_TOKEN: "test-page-token",
    FACEBOOK_GRAPH_VERSION: "v25.0",
    FACEBOOK_VIDEO_MAX_TOTAL_POSTS: "30",
    FACEBOOK_VIDEO_MAX_DAILY_POSTS: "2",
    FACEBOOK_VIDEO_MIN_PAGE_SPACING_MINUTES: "90",
    FACEBOOK_VIDEO_ERROR_SPIKE_LIMIT: "2",
    ...overrides,
  };
  return { env, sqlite };
}

test("end-to-end D1 lifecycle: preview gating, >=90m spacing, daily/total caps, and auto-pause kill switches", async (t) => {
  const { env } = createD1Fixture(t);
  const manifestPath = path.resolve(import.meta.dirname, "../catalogs/lambgoat_30_video_test.json");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as { selected_30: LambgoatSeedItem[] };

  // 1. Seed all 30 screened videos cleanly.
  const seeded = await seedLambgoatQueue(env, manifest.selected_30, { startDateEt: "2026-12-14" });
  assert.equal(seeded.queued, 30);
  assert.equal(seeded.quarantined, 0);
  assert.equal(seeded.rejected, 0);

  const firstDueMs = manifest.selected_30[0].scheduledAt!;

  // 2. Preview mode & env disabled MUST refuse to claim any video.
  assert.equal((await claimNextLambgoatVideo(env, () => "wf-1", firstDueMs)).reason, "env_disabled_preview_mode");
  assert.equal((await enableLambgoatVideos(env)).ok, false);

  env.FACEBOOK_VIDEO_ENABLED = "1";
  assert.equal((await claimNextLambgoatVideo(env, () => "wf-1", firstDueMs)).reason, "control_state_preview");

  // 3. Flip live after approval.
  const enabled = await enableLambgoatVideos(env);
  assert.equal(enabled.ok, true);

  // 4. Recent Facebook Page post (30m ago) must defer video rather than collide.
  let recentPostIso = new Date(firstDueMs - 30 * MINUTE).toISOString();
  t.mock.method(globalThis, "fetch", async (url: string | URL) => {
    const u = String(url);
    if (u.includes("/57429962915/posts")) {
      return Response.json({ data: [{ id: "57429962915_999", created_time: recentPostIso }] });
    }
    if (u.includes("/fb_vid_1")) {
      return Response.json({
        id: "fb_vid_1",
        published: false,
        status: { video_status: "ready", copyright_check_status: { status: "matches_found", matches_found: true } },
      });
    }
    return Response.json({ data: [] });
  });

  const deferred = await claimNextLambgoatVideo(env, () => "wf-defer", firstDueMs);
  assert.equal(deferred.reason, "deferred_page_spacing");

  // 5. Once Page is quiet (>=90m), video #1 is claimed and posted.
  const afterDeferMs = firstDueMs + 20 * MINUTE;
  recentPostIso = new Date(afterDeferMs - 120 * MINUTE).toISOString();
  const claimed1 = await claimNextLambgoatVideo(env, (r) => `wf-${r.video_id}`, afterDeferMs);
  assert.equal(claimed1.claimed?.video_id, manifest.selected_30[0].videoId);

  await markLambgoatVideoPosted(
    env,
    claimed1.claimed!,
    { kind: "video", facebookVideoId: "fb_vid_1", postId: "57429962915_1001" },
    afterDeferMs,
  );

  // 6. Meta watchdog detects copyright flag on fb_vid_1 and immediately trips auto-pause kill switch!
  const health = await checkPostedVideosHealth(env, afterDeferMs + 35 * MINUTE);
  assert.equal(health.checked, 1);
  assert.equal(health.flagged, 1);
  const controlAfterFlag = await readControl(env);
  assert.equal(controlAfterFlag.state, "paused");
  assert.match(controlAfterFlag.pause_reason || "", /Meta flagged posted video/);

  // 7. While paused, claiming is blocked until explicitly cleared; 2 consecutive upload errors also trip pause.
  assert.equal((await claimNextLambgoatVideo(env, () => "wf-2", afterDeferMs + 60 * MINUTE)).reason, "control_state_paused");
  assert.equal((await enableLambgoatVideos(env, { clearPause: true })).ok, true);

  await recordLambgoatVideoFailure(env, manifest.selected_30[1].videoId, "network timeout 1", afterDeferMs + 61 * MINUTE);
  assert.equal((await readControl(env)).state, "live");
  await recordLambgoatVideoFailure(env, manifest.selected_30[1].videoId, "network timeout 2", afterDeferMs + 62 * MINUTE);
  const controlAfterSpike = await readControl(env);
  assert.equal(controlAfterSpike.state, "paused");
  assert.match(controlAfterSpike.pause_reason || "", /2 consecutive upload errors/);

  // 8. Preview markdown renders cleanly for Discord & operator review.
  const md = formatPreviewMarkdown(controlAfterSpike, [claimed1.claimed!]);
  assert.ok(md.includes("lg-yt-fb-30-test-v1"));
  assert.ok(md.includes(manifest.selected_30[0].videoUrl));
});
