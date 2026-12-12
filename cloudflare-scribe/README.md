# Scribe Cloudflare Automation

Cloudflare-native replacement for the Zapier + HappyScribe path.

## What It Runs

- Cron trigger every 2 minutes.
- YouTube channel feed discovery for `@fantano` and `@theneedledrop`.
- D1 duplicate tracking in `scribe-automation`.
- Cloudflare Container running `yt-dlp` + `ffmpeg` for audio extraction.
- R2 artifact storage in `scribe-assets`.
- Workers AI Whisper transcription.
- OpenRouter patch-first entity correction with a word-shape validation fallback.
- OpenRouter article-formatting pass that classifies exact pre-built blocks as paragraph/quote with source metadata, using audio + VTT when possible, timed audio segments for long files, deterministic fallback, and deterministic interview-boundary repair. Interview guests render as normal labeled Ghost paragraphs, not blockquotes.
- Independent editorial classification for Fantano opinion transcripts, including literal source quotes, Anthony's hypothetical/counterargument voice, direct livestream-chat interaction, housekeeping, and unrelated tangents. This still runs when the earlier formatting pass uses its deterministic fallback.
- Anthony's clearly invented "doing a voice" passages render as italic host paragraphs. Actual sourced words remain blockquotes.
- Independent editorial metadata for livestream opinion posts can still identify main argument, source quotes, chat, housekeeping, and tangents. Ghost public/paid transcript splitting is disabled by default; when explicitly enabled, exact main-argument/source-quote blocks remain public, then Ghost's native paid-members divider precedes the complete transcript with chat and digressions.
- Conservative rogue-comma repair after transcript formatting. It removes pause-driven commas only from high-confidence grammatical positions—after conjunctions, inside verb phrases, and between relative words, verbs, selected prepositions, or determiners and the phrases they govern—while preserving lists, direct address, introductory clauses, and paired parentheticals. Every repair category is counted in the cleanup audit.
- A human-edit learning loop that snapshots Scribe output and the released Ghost article, classifies the editor's changes, and evaluates a challenger on held-out articles. Human insertions, reordered wording, non-filler cuts, and semantic rewrites are recorded but cannot become automatic rules. Production changes only after the challenger improves alignment to human edits with zero word-safety violations.
- Needle Drop transcript style and editorial audit artifacts using style-guide version `the-needle-drop-2026-08-04.3`.
- Speaker/source publication-readiness review that tags uncertain Ghost drafts as `Needs Transcript Review`.
- Request timeouts around OpenRouter calls, plus raw-transcript correction fallback when patch correction fails.
- Existing raw transcript/VTT reuse on reprocess runs.
- Ghost Admin API draft creation.
- Persistent two-way draft completion state between Ghost and Discord: a human `✅`, `✔️`, or `☑️` reaction produces one canonical `[DONE]` title prefix, and a Ghost done marker produces the bot-owned Discord check. Reopening clears both; scheduling or publishing strips the marker before the headline becomes public.
- Cloudflare thumbnail endpoint for Ghost feature images:
  `https://scribe-automation.dylan-fef.workers.dev/thumbnail/<video_id>/ghost.jpg`

The first cron/manual `/run` seeds existing uploads as `seen` so deployment does not backfill old videos. New uploads after that are queued automatically.

## Livestream Editorial Split

Ghost public/paid transcript splitting is disabled by default. When `ENABLE_LIVESTREAM_EDITORIAL_SPLIT=1` is explicitly set, the public section is extractive: it keeps exact transcript blocks in their original order and never asks a model to summarize or rewrite Anthony. A split is permitted only for non-interview Fantano-channel posts when editorial classification covers every block, at least 250 public words remain across three blocks, at least 250 words are withheld, at least 20 withheld words are direct chat interaction, and the public edit is between 35% and 90% of the transcript. The complete transcript is always stored in R2 and included below Ghost's native `<!--members-only-->` divider when a split passes.

Every run stores `transcripts/<video_id>.editorial.json`. The audit records classifier coverage, role counts, word counts, thresholds, selected public block indexes, and the exact reason the split did or did not activate.

## Human-Edit Learning Loop

When Ghost first reports a transcript post as published, the Worker stores an immutable pair under `learning/<video_id>/`: the transcript extracted from the last acknowledged Ghost body write, released Ghost HTML, extracted human transcript text, and a structured comparison. The Worker looks up the delivery HTML by post ID and Ghost write timestamp. Legacy posts or a missing snapshot fall back to the formatted text. The comparison records the baseline source. The full transcript below `Full transcript` is used for paid/public split posts; ordinary posts are read after the generated YouTube source link.

The published article is the quality reference, but it is not blanket permission to rewrite speech. Each difference is classified as punctuation, an allowlisted filler removal, a short plausible transcription correction, inserted prose, a non-filler deletion, or a broad/reordered edit. Unsafe examples remain in D1/R2 for process review and are excluded from automatic learning.

After ten eligible articles exist, the first five supply prior human correction examples and the next five form a held-out benchmark. Thereafter, each five new eligible articles starts another benchmark. The current champion is compared against `google/gemini-2.5-pro` using only rules from articles earlier than the holdout. Promotion requires all of the following:

- At least `0.01` higher average alignment to the human reference.
- Wins on at least 60% of held-out articles.
- No individual regression greater than `0.01`.
- Zero attempts to insert words, remove non-fillers, apply unobserved word substitutions, or exceed the additional 3% filler-removal ceiling.

Until the first challenger passes, the learned proofreader is disabled and the existing pipeline remains the production champion. A passing challenger is promoted in D1 without discarding the previous profile, and the authenticated rollback endpoint swaps back to it immediately. New production proofreader patches must match whole words. Punctuation preserves word order and spelling corrections require an exact earlier correction from an article eligible for automatic learning. Filler removal stays in the speaker-aware deterministic cleanup. An invalid proofreader response fails the benchmark. The automatic scheduler gives a failed cohort a day before trying it again.

Authenticated operator endpoints:

- `GET /transcript-learning/status`
- `POST /transcript-learning/capture` with `videoId` or `ghostPostId`
- `POST /transcript-learning/evaluate`
- `POST /transcript-learning/rollback`

D1 migration `0011_transcript_learning.sql` creates the example, change, configuration, benchmark-run, and per-case tables. Benchmark and proofreader audits are retained in R2; each future transcript also receives `transcripts/<video_id>.learning-proofread.json` even when the champion is not yet enabled.

## Deployed Resources

- Worker: `scribe-automation`
- URL: `https://scribe-automation.dylan-fef.workers.dev`
- Workflow: `scribe-automation-workflow`
- Container app: `scribe-automation-mediaextractorcontainer`
- D1: `scribe-automation`
- R2: `scribe-assets`

## Secrets

Secrets are synced from Ansible vault into Wrangler:

```bash
npm run secret:sync
```

Mapped vault vars:

- `OPENROUTER_API_KEY` from `vault_scribe_openrouter_api_key` or `vault_drake_openrouter_api_key`
- `GHOST_ADMIN_API_KEY` from `vault_theneedledrop_ghost_admin_api_key`
- `AUTOMATION_SECRET` from `vault_scribe_automation_secret`
- `YOUTUBE_COOKIES_BASE64` from `vault_scribe_youtube_cookies_base64` when configured

Do not put these values in `.env`, shell history, or `wrangler.toml`.

For YouTube bot-wall recovery, export only `youtube.com` cookies from a fresh private/incognito session using the [yt-dlp recommended procedure](https://github.com/yt-dlp/yt-dlp/wiki/Extractors#exporting-youtube-cookies), then close that session permanently. Use a dedicated account because authenticated downloading carries account risk. Import the Netscape cookie file without opening or pasting it:

```bash
npm run youtube-cookie:refresh -- "$HOME/Downloads/www.youtube.com_cookies.txt"
```

The refresh command discards non-YouTube domains, validates locally, stores only a base64 value encrypted by Ansible Vault in `inventory/group_vars/all/scribe_youtube_cookies.yml`, installs the Cloudflare secret over stdin, validates it through the deployed extractor container, and wakes paused YouTube-auth jobs. It retries short Cloudflare propagation responses after the secret change. Its filtered working copy is mode 0600 and is deleted automatically. Keep the original export outside the repo and delete it after a successful import. Do not use a normal browser-profile export for this durable secret: YouTube rotates cookies from sessions that are opened again, and yt-dlp's browser export includes cookies for unrelated sites.

The extractor image installs `yt-dlp[default]` plus Deno so yt-dlp can run YouTube's current EJS player challenge solver. `MEDIA_EXTRACTOR_INSTANCE_VERSION=archive-v3` gives this image a fresh Durable Object container namespace. The refresh script also selects an installed Deno or Node runtime during its local validation instead of accepting a cookie after a storyboard-only response.

## Deploy

```bash
npm install
npm run check
npm run migrate:remote
npm run secret:sync
npm run deploy
```

## Manual Pilot

Manual endpoints require `AUTOMATION_SECRET`.

```bash
curl -X POST "https://scribe-automation.dylan-fef.workers.dev/videos" \
  -H "Authorization: Bearer $AUTOMATION_SECRET" \
  -H "Content-Type: application/json" \
  --data '{"url":"https://www.youtube.com/watch?v=VIDEO_ID"}'
```

Check status:

```bash
curl "https://scribe-automation.dylan-fef.workers.dev/jobs/VIDEO_ID"
npx wrangler workflows instances describe scribe-automation-workflow yt-VIDEO_ID
npx wrangler d1 execute scribe-automation --remote --command "SELECT status, COUNT(*) FROM videos GROUP BY status"
```

## Verified Pilots

On 2026-08-04, Worker version `d02f61d4-5797-4088-a6d8-160fc6f587bd` completed the human-edit learning-loop acceptance:

- D1 migrations `0011_transcript_learning.sql` and `0012_transcript_learning_safety.sql` applied successfully.
- Nineteen unit tests, TypeScript, Worker/container build, health, failed-row inventory, and active-without-Ghost inventory passed.
- Fifteen released articles were read from Ghost without modification and paired with their immutable Scribe artifacts; 13 were sufficiently aligned to serve as benchmark truth.
- Benchmark `learning-1785880391082-f47eb357` compared Gemini 2.5 Pro with the Flash Lite baseline on five held-out articles. Both scored `0.9228876391`; the challenger had zero safety violations and zero regressions, but no improvement, so it was correctly not promoted.
- Production remains on Flash Lite with the learned proofreader disabled. The next evaluation will use the next five new eligible human comparisons and may promote only if every configured improvement and safety gate passes.

On 2026-07-06, `CytAUiTzOdw` completed the quote-heavy Tom MacDonald acceptance test on Worker version `f8a4a795-c7b2-4f27-a26f-856e14b771c0`:

- Workflow `yt-CytAUiTzOdw-1783378482325` published a Ghost draft for verification; that draft was deleted during cleanup after acceptance.
- Raw, corrected, and formatted artifacts all had 2,109 normalized words.
- Correction used `openrouter_patch`, accepted 1 local entity spelling correction, rejected 15 unsafe/unknown/duplicate patches, and accepted no presentation styling patches.
- Formatted output used `openrouter_audio`, produced 49 blocks, and separated 14 music quote blocks from 35 host paragraphs. Longer files can use `openrouter_audio_chunked`.
- `transcripts/CytAUiTzOdw.style.json` passed style validation with zero issues and `publicationReady: true`.
- No double spaces, paragraph indentation, or split decimal-number patterns were present.
- Acceptance explicitly verified quote/music classification for `Remember who you are`, `I'm a wretch`, `The race in your past`, `Before they put your kids`, and `It's for the guys who gonna fight`.

Also on 2026-07-06, `SP9f6n-apcA` completed the short interview speaker/source acceptance test on Worker version `f8a4a795-c7b2-4f27-a26f-856e14b771c0`:

- Workflow `yt-SP9f6n-apcA-1783378582657` published a Ghost draft for verification; that draft was deleted during cleanup after acceptance.
- Raw, corrected, and formatted artifacts all had 2,872 normalized words and matched exactly after whitespace collapse.
- Formatted output used `openrouter_audio`, produced 51 blocks, and separated 26 guest blocks from 25 Anthony/host paragraphs. This predates the final interview renderer; current Ghost HTML uses TND Q&A style with bold host questions, normal guest answers, and only one visible label per side.

On 2026-07-06, `VtEme1PjO6A` completed the long-interview filler-cleanup, interview-renderer, and interview-boundary verification on Worker version `c2aef797-f367-4009-900a-290b56197014`:

- Workflow `yt-VtEme1PjO6A-1783391126262` published the kept verification draft at `https://theneedledrop.com/p/e9ccf77a-06ea-471b-9835-64f184116aaf/`; older exact-title Denzel verification drafts were deleted.
- Formatting used `openrouter_audio_segments`, passed style validation, and stayed `publicationReady: true`.
- The deterministic publication cleanup removed 858 filler words from 137 host/guest paragraph blocks, a 7.67% removal ratio under the 12% rollback ceiling.
- The Ghost draft uses TND Q&A rendering: `Anthony Fantano @ TND:` appears only on the first bold host/question paragraph, `Denzel Curry:` appears only on the first guest/answer paragraph, later host questions are bold without repeated names, and later guest answers are normal text.
- Cleanup is audited in `transcripts/VtEme1PjO6A.cleanup.json`; raw and corrected transcript artifacts remain unchanged for word-shape audit.
- Speaker/source metadata had 114 speaker switches after smoothing and deterministic boundary repair, with final source counts `host: 67`, `guest: 128`, `quoted_audio: 6`, `music: 4`, and `publicationReady: true`.
- No double spaces, paragraph indentation, or split decimal-number patterns were present.
- Acceptance verified the opening boundary (`How are you?` with Anthony, Denzel starts at `I'm pretty good`), answer-tail handling (`So thank you for asking.` remains in Denzel's answer), non-orphaned host questions (`or any of your previous records?`, `Attached to this record, in your opinion?`), guest continuation repair (`everything I was doing`), and zero same-speaker mid-sentence paragraph breaks.

Long interview acceptance: `VtEme1PjO6A` / `Talking to Denzel Curry` completed on Worker version `aafea29c-6304-4bdf-a2c3-037e67b2d3f5` with workflow `yt-VtEme1PjO6A-1783386142149`. Videos above the long-form threshold are extracted through one bulk container call that downloads source audio once, splits valid one-minute M4A/MP3 segments locally, returns `manifest.json` plus segments as a tar archive, and stores the result through `audio/<video_id>.segments.json`. `MEDIA_EXTRACTOR_INSTANCE_VERSION=archive-v1` forces a fresh Durable Object container namespace after extractor changes. Container digest for this archive extractor deploy: `sha256:b6238361658040d22bac38c86aa0156acb2fabe37aee26627ae558929d5fe9b1`.

Final Denzel interview-boundary artifacts used `openrouter_audio_segments`, produced 205 blocks, passed style validation with `publicationReady: true`, and had source counts `host: 67`, `guest: 128`, `quoted_audio: 6`, `music: 4`. The latest verification draft kept for inspection is `https://theneedledrop.com/p/e9ccf77a-06ea-471b-9835-64f184116aaf/`; older exact-title Denzel test drafts were deleted after acceptance.

Ghost cleanup note: all exact-title test drafts from the Tom and short-interview acceptance runs were deleted after verification on 2026-07-06. Keep R2 transcript/style artifacts for audit, but do not leave repeated Ghost draft clutter behind after future acceptance runs.

Also on 2026-07-06, `kvlX6iWXebc` completed end-to-end:

- Audio stored in R2.
- Transcript and VTT stored in R2.
- OpenRouter correction completed.
- Article formatting completed with a no-word-change validation guard.
- The formatting pass can mark obvious quoted source audio or music snippets as `blockquote` in Ghost. Interviews render as Q&A: host/question blocks are bold, guest/answer blocks are normal text, and the renderer adds each visible speaker name only once. It classifies local block IDs so the model cannot replace transcript text. Deterministic interview-boundary repair can split/merge blocks and adjust host/guest metadata while preserving words, but it is still not dedicated diarization.
- If the formatting model errors or changes non-whitespace content, the Worker falls back to deterministic sentence grouping.
- The Needle Drop style guide is applied structurally to transcript bodies: no double spaces, no paragraph indents, readable paragraphs, blockquotes for quoted/music material, and Q&A styling for interviews. Correction patches are limited to entity spelling/capitalization/official stylization; Ghost can render known glossary metadata as HTML without altering stored plain text artifacts.
- Each formatted run stores `transcripts/<video_id>.style.json`; hard style failures prevent the formatted output from being stored or published.
- The style audit also stores `publicationReady` and speaker/source review reasons. Unknown source blocks, low-confidence non-host blocks, text-only non-host detection, or interview-like metadata without guest speaker detection add the Ghost tag `Needs Transcript Review`.
- Ghost draft created.

The earlier `saOSp-ejvSE` pilot was terminated after exposing an R2 streaming-length issue; the code now buffers extracted audio before writing to R2.

## Lambgoat YouTube → Facebook Native Video Test (`lambgoat-facebook-video`)

Strictly isolated from The Needle Drop's `scribe-automation` Worker (`wrangler.toml`), D1 database, Ghost drafts, and Discord channels. It reuses Scribe's `container/Dockerfile` (`FacebookVideoContainer`, `standard-1`, max 1 instance) via a separate Wrangler config (`wrangler.lambgoat.toml`), dedicated Worker entrypoint (`src/lambgoat_video_worker.ts`), and dedicated D1 database (`lambgoat-facebook-video`, migrations in `migrations-lambgoat/`).

- **Target Page:** Lambgoat (`57429962915`, Graph `v25.0`), verified token in `~/dev/statscode/.env` (`FB_LAMBGOAT_ACCESS_TOKEN`).
- **Default State:** Ships disabled (`FACEBOOK_VIDEO_ENABLED = "0"` and D1 `state = 'preview'`). Nothing posts until approved and flipped live.
- **Cadence & Collision Guard:** Hard cap of 30 videos (`lg-yt-fb-30-test-v1`), max 2/day at `13:30` and `19:30` `America/New_York` (clear of On This Day `06:45–10:15 ET` and weekend morning holds `07:00–11:00 ET`), plus a live `>=90` minute spacing check against `GET /57429962915/posts` before every upload.
- **Copyright Screening & Kill Switch:** Pre-screened 30-video catalog in `catalogs/lambgoat_30_video_test.json` (preview in `docs/lambgoat-30-video-preview.md`) with 0 YouTube Music attribution cards, 0 Content ID track tags, and 0 `[Music]` caption cues. Re-screens live probe metadata before downloading and auto-pauses immediately if Meta flags/mutes/blocks/unpublishes a video or upload errors spike (`>=2` consecutive or `>=3` in 24h).
- **30-Day ROI Tracking:** Collects `24h`, `7d`, and `30d` snapshots (`total_video_views`, `total_video_10s_views`, `total_video_60s_excludes_shorter_views`, `post_media_view`, `content_monetization_earnings` with `100000000` microAmount divisor, and engagement) in `lambgoat_video_metrics` (`GET /metrics`).

### Deploy, Seed & Go-Live Sequence

```bash
# 1. Authenticate Wrangler (if OAuth expired) and create the isolated D1 database
npx wrangler login
npx wrangler d1 create lambgoat-facebook-video
# Put the returned database_id into wrangler.lambgoat.toml, then apply migrations:
npm run migrate:lambgoat:remote

# 2. Deploy in preview mode (FACEBOOK_VIDEO_ENABLED="0"; Docker required for container image)
npm run deploy:lambgoat

# 3. Sync secrets (FB Page token, YouTube cookies, AUTOMATION_SECRET, optional Discord proxy token)
python3 scripts/sync_lambgoat_secrets.py --generate-automation-secret

# 4. Seed the screened 30-video queue and inspect preview (or push to Discord #social-media)
LAMBGOAT_VIDEO_AUTOMATION_SECRET=... python3 scripts/seed_lambgoat_queue.py --start-date-et 2026-12-14
curl -H "Authorization: Bearer $LAMBGOAT_VIDEO_AUTOMATION_SECRET" \
  https://lambgoat-facebook-video.dylan-fef.workers.dev/preview?format=markdown

# 5. After Dylan approves: set FACEBOOK_VIDEO_ENABLED="1" in wrangler.lambgoat.toml, redeploy, and enable
curl -X POST -H "Authorization: Bearer $LAMBGOAT_VIDEO_AUTOMATION_SECRET" \
  https://lambgoat-facebook-video.dylan-fef.workers.dev/control/enable
```
