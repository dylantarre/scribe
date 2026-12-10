import assert from "node:assert/strict";
import test from "node:test";
import {
  facebookMessage,
  facebookVideoConfig,
  findExistingPageVideo,
  initialScheduleMs,
  probeDecision,
  redactError,
  retryAfterFailure,
} from "../src/facebook_video.ts";

const HOUR = 3_600_000;
const config = facebookVideoConfig({ DB: undefined as never, FACEBOOK_VIDEO_START_AT: "2026-11-14T02:12:24Z" });
const now = Date.parse("2026-12-10T21:00:00Z");

test("recent videos are attempted immediately", () => {
  assert.equal(initialScheduleMs(now - 2 * HOUR, now, null, config), now);
  assert.equal(initialScheduleMs(now - 2 * HOUR, now, now + 10 * HOUR, config), now);
});

test("missed videos are spaced an hour apart behind pending work", () => {
  const old = now - 20 * 24 * HOUR;
  const first = initialScheduleMs(old, now, null, config);
  assert.equal(first, now);
  const second = initialScheduleMs(old + HOUR, now, first, config);
  assert.equal(second, now + HOUR);
  const third = initialScheduleMs(old + 2 * HOUR, now, second, config);
  assert.equal(third, now + 2 * HOUR);
});

test("full-length videos wait a day after YouTube publication; shorts do not", () => {
  const published = now - 3 * HOUR;
  assert.deepEqual(probeDecision({ duration: 55 }, published, now, config), { action: "publish" });
  assert.deepEqual(probeDecision({ duration: 597 }, published, now, config), {
    action: "defer",
    untilMs: published + 24 * HOUR,
    reason: "full_length_delay",
  });
  assert.deepEqual(probeDecision({ duration: 597 }, now - 30 * HOUR, now, config), { action: "publish" });
});

test("live streams are deferred and very long videos are skipped", () => {
  assert.equal(probeDecision({ duration: 0, live_status: "is_live" }, now, now, config).action, "defer");
  assert.equal(probeDecision({ duration: 5 * 3600 }, now - 30 * HOUR, now, config).action, "skip");
  assert.equal(probeDecision({ duration: null }, now, now, config).action, "publish");
});

test("an existing Page video with the same title prevents a second upload", () => {
  const published = Date.parse("2026-12-09T04:49:22Z");
  const videos = [
    { id: "1", title: "Older Review", created_time: "2026-12-01T00:00:00+0000" },
    { id: "2", title: "Don Toliver -  NITROUS ALBUM REVIEW", created_time: "2026-12-10T05:00:00+0000" },
    { id: "3", description: "HOLY GLAZE 😭", created_time: "2026-12-10T05:00:00+0000" },
  ];
  assert.equal(findExistingPageVideo(videos, "Don Toliver - NITROUS ALBUM REVIEW", published)?.id, "2");
  assert.equal(findExistingPageVideo(videos, "HOLY GLAZE 😭", published)?.id, "3");
  assert.equal(findExistingPageVideo(videos, "Older Review", published), undefined);
  assert.equal(findExistingPageVideo(videos, "Something else", published), undefined);
});

test("the Facebook message defaults to the YouTube title", () => {
  const row = { title: "Slayyyter - wor$t man in america ALBUM REVIEW", video_url: "https://www.youtube.com/watch?v=x", channel_title: "theneedledrop" };
  assert.equal(facebookMessage({ DB: undefined as never }, row), row.title);
  assert.equal(facebookMessage({ DB: undefined as never, FACEBOOK_VIDEO_MESSAGE_TEMPLATE: "{title}\n\n{url}" }, row), `${row.title}\n\nhttps://www.youtube.com/watch?v=x`);
});

test("failures back off and stop after the attempt limit", () => {
  assert.deepEqual(retryAfterFailure(1, now, config), { status: "pending", scheduledAt: now + 30 * 60_000 });
  assert.deepEqual(retryAfterFailure(2, now, config), { status: "pending", scheduledAt: now + 60 * 60_000 });
  assert.equal(retryAfterFailure(3, now, config).status, "failed");
});

test("access tokens never reach stored errors", () => {
  const env = { DB: undefined as never, FACEBOOK_PAGE_ACCESS_TOKEN: "EAAsecret123" };
  const message = redactError("failed with EAAsecret123 at https://graph.facebook.com/x?access_token=EAAother&a=1", env);
  assert.ok(!message.includes("EAAsecret123"));
  assert.ok(!message.includes("EAAother"));
});
