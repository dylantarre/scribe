import { applyTracklistMentions } from "./transcript_tracklist_mentions";
import { openRouterFetch } from "./ai_gateway";
import { readTranscriptPatchResponse } from "./transcript_patch_response";
import { applyCitedMentions } from "./transcript_cited_mentions";
import { applyCreditAlignment } from "./transcript_credit_alignment";
import { verifyTranscriptArtistLookups } from "./transcript_artist_lookup";
import { linkedRankedSongCredits } from "./transcript_ranked_sources";
import { fetchCreditedAlbumTracks, linkedListReviews, monthlyAlbumCredits, previousArtistReviews, unseparatedReviewIds } from "./transcript_source_credits";
import { applyReleaseMentions } from "./transcript_release_mentions";
import { applyContextualEntityCorrections } from "./transcript_entity_matcher";
import { applyRankedMentions } from "./transcript_ranked_mentions";
import { correctSectionBoundaries, correctionSections, sectionPromptContext, wholeTranscriptEdits, type CorrectionSection } from "./transcript_correction_sections";
import { catalogPairQueryBudget, verifyTranscriptCatalogPairs } from "./transcript_catalog_pairs";
import { applyCatalogPatchProposals } from "./transcript_catalog_patches";
import { browseArtistReleaseGroups, musicBrainzGet, MusicBrainzError } from "./musicbrainz_client";
import { applyPairedCatalogAbbreviations, catalogKey, creditedArtistId, matchingCatalogRelease, metadataReferences, releaseReferences, retrospectiveArtist, reviewTrackHints, uniqueMusicReferences, type MusicReference } from "./transcript_music_catalog";
import { editorVerifiedArtistPatches, roundupTrackCredits } from "./transcript_artist_credits";
import { Buffer } from "node:buffer";
import {
  claimNextFacebookVideo,
  deferFacebookVideo,
  enqueueFacebookVideos,
  facebookMessage,
  facebookVideoConfig,
  facebookVideoDetails,
  facebookVideoQueueSummary,
  facebookVideoReady,
  findExistingPageVideo,
  graphVersion,
  loadFacebookVideo,
  markFacebookVideoPosted,
  probeDecision,
  recentPageVideos,
  recordFacebookVideoFailure,
  redactError,
  skipFacebookVideo,
  type FacebookVideoEnv,
} from "./facebook_video";
import { Container, getContainer } from "@cloudflare/containers";
import { DurableObject, WorkflowEntrypoint, WorkflowEvent, WorkflowStep, WorkflowStepConfig } from "cloudflare:workers";
import { detectRogueTranscriptCommaRules, repairRogueTranscriptCommas } from "./transcript_cleanup";
import {
  compareTranscriptVersions,
  extractGhostTranscriptText,
  applyTranscriptLearningPatch,
  transcriptLearningWords,
  parseTranscriptLearningPatches,
  type TranscriptLearningPatch,
  type TranscriptLearningChange,
  type TranscriptLearningComparison,
} from "./transcript_learning";
import { entityPattern, escapeRegExp, isAlreadyWrapped, quoteEscapedTrackTitle } from "./transcript_track_titles";
import { ghostAutomationWriteDecision } from "./ghost_automation_ownership";
import {
  buildEditorialSplitDecision,
  buildTranscriptPublicationSections,
  mergeEditorialSentenceContinuations,
  wrapTranscriptDeliveryHtml,
  type EditorialSplitDecision,
  type TranscriptDelivery,
  type TranscriptEditorialRole,
} from "./transcript_editorial";
import {
  isDiscordCompletionEmoji,
  parseGhostDoneTitle,
  summarizeDiscordCompletionReactions,
  type DiscordCompletionState,
} from "./transcript_completion";
import {
  findGhostEditorCreditTag,
  ghostEditorCreditTagFirstName,
  ghostEditorCreditTagName,
  ghostEditorCreditTagSlug,
  ghostEditorFirstName,
  isGhostEditorCreditScope,
  reconcileGhostEditorCreditTags,
  type GhostEditorCreditTag,
} from "./ghost_editor_credits";
import { syncInstagramToX } from "./instagram_x_bridge";
import {
  discordReactionRemovalTarget,
  LEGACY_TRANSCRIPT_TARGET_MARKER,
  publishedTranscriptClaimMarkers,
  TRANSCRIPT_QUEUE_STATUS_EMOJIS,
  transcriptQueueStatusEmoji,
  type DiscordReactionMarker,
  type TranscriptQueueStatusEmoji,
} from "./discord_transcript_reactions";
import { configuredDiscordGhostWriterEmails, resolveDiscordGhostAuthor } from "./discord_writer_mapping";

type Maybe<T> = T | null | undefined;
type AudioFormat = "mp3" | "m4a";
type WorkflowFailureType = "container_capacity" | "youtube_auth" | "style_validation" | "transient" | "permanent";

interface Env extends FacebookVideoEnv {
  DB: D1Database;
  ASSETS: R2Bucket;
  AI: {
    run(model: string, input: Record<string, unknown>): Promise<Record<string, unknown>>;
  };
  SCRIBE_WORKFLOW: Workflow<VideoPayload>;
  TRANSCRIPT_LEARNING_WORKFLOW: Workflow<TranscriptLearningWorkflowPayload>;
  MEDIA_EXTRACTOR: DurableObjectNamespace<MediaExtractorContainer>;
  DISCORD_GATEWAY: DurableObjectNamespace<DiscordGateway>;
  FACEBOOK_VIDEO_WORKFLOW: Workflow<FacebookVideoWorkflowPayload>;
  FACEBOOK_VIDEO_CONTAINER: DurableObjectNamespace<FacebookVideoContainer>;
  FACEBOOK_VIDEO_CONTAINER_VERSION?: string;
  CHANNELS?: string;
  GHOST_URL?: string;
  GHOST_ADMIN_API_KEY?: string;
  GHOST_API_VERSION?: string;
  GHOST_POST_STATUS?: string;
  GHOST_POST_TAGS?: string;
  GHOST_CUSTOM_TEMPLATE?: string;
  MUSICBRAINZ_USER_AGENT?: string;
  OPENROUTER_API_KEY?: string;
  OPENROUTER_API_URL?: string;
  AI_GATEWAY_TOKEN?: string;
  OPENROUTER_APP_NAME?: string;
  OPENROUTER_SITE_URL?: string;
  OPENROUTER_REQUEST_TIMEOUT_MS?: string;
  TRANSCRIPT_CORRECTION_MODEL?: string;
  TRANSCRIPT_CORRECTION_PATCH_MODEL?: string;
  TRANSCRIPT_CORRECTION_MAX_OUTPUT_TOKENS?: string;
  TRANSCRIPT_CORRECTION_MAX_WORDS?: string;
  ENABLE_TRANSCRIPT_CORRECTION?: string;
  ENABLE_TRANSCRIPT_PUNCTUATION?: string;
  TRANSCRIPT_PUNCTUATION_MODEL?: string;
  TRANSCRIPT_PUNCTUATION_MAX_WORDS?: string;
  TRANSCRIPT_PUNCTUATION_MAX_OUTPUT_TOKENS?: string;
  TRANSCRIPT_PUNCTUATION_ATTEMPTS?: string;
  TRANSCRIPT_FORMATTING_MODEL?: string;
  ENABLE_TRANSCRIPT_FORMATTING?: string;
  TRANSCRIPT_EDITORIAL_MODEL?: string;
  ENABLE_TRANSCRIPT_EDITORIAL_CLASSIFICATION?: string;
  ENABLE_LIVESTREAM_EDITORIAL_SPLIT?: string;
  EDITORIAL_PUBLIC_MIN_WORDS?: string;
  EDITORIAL_HIDDEN_MIN_WORDS?: string;
  EDITORIAL_CHAT_MIN_WORDS?: string;
  EDITORIAL_PUBLIC_MIN_BLOCKS?: string;
  EDITORIAL_PUBLIC_MIN_RATIO?: string;
  EDITORIAL_PUBLIC_MAX_RATIO?: string;
  AUDIO_SEGMENTATION_MODEL?: string;
  ENABLE_AUDIO_SEGMENTATION?: string;
  AUDIO_SEGMENTATION_MAX_BYTES?: string;
  AUDIO_SEGMENTATION_CHUNK_BYTES?: string;
  AUDIO_SEGMENTATION_MAX_VTT_CHARS?: string;
  AUDIO_SEGMENTATION_CONCURRENCY?: string;
  AUDIO_SEGMENTATION_SEGMENT_ATTEMPTS?: string;
  AUDIO_SEGMENTATION_SEGMENT_TIMEOUT_MS?: string;
  ENABLE_TRANSCRIPT_FILLER_CLEANUP?: string;
  TRANSCRIPT_FILLER_CLEANUP_MAX_REMOVAL_RATIO?: string;
  ENABLE_TRANSCRIPT_LEARNING?: string;
  TRANSCRIPT_LEARNING_EVALUATION_INTERVAL?: string;
  TRANSCRIPT_LEARNING_MIN_EXAMPLES?: string;
  TRANSCRIPT_LEARNING_CHAMPION_MODEL?: string;
  TRANSCRIPT_LEARNING_CHALLENGER_MODEL?: string;
  TRANSCRIPT_LEARNING_AUTO_PROMOTE?: string;
  TRANSCRIPT_LEARNING_MIN_IMPROVEMENT?: string;
  TRANSCRIPT_LEARNING_MIN_WIN_RATE?: string;
  TRANSCRIPT_LEARNING_MAX_CASE_REGRESSION?: string;
  TRANSCRIPT_LEARNING_MAX_RULES?: string;
  TRANSCRIPT_LEARNING_MAX_PATCHES?: string;
  TRANSCRIPT_LEARNING_MAX_WORDS?: string;
  TRANSCRIPT_LEARNING_MAX_REMOVAL_RATIO?: string;
  TRANSCRIPT_MENTIONED_RELEASE_LOOKUP?: string;
  WHISPER_MODEL?: string;
  AUDIO_CHUNK_BYTES?: string;
  REUSE_EXISTING_TRANSCRIPTS?: string;
  AUDIO_EXTRACTION_TIMEOUT_MS?: string;
  AUDIO_EXTRACT_SEGMENT_SECONDS?: string;
  AUDIO_EXTRACT_SEGMENT_THRESHOLD_SECONDS?: string;
  AUDIO_EXTRACT_SEGMENT_TIMEOUT_MS?: string;
  AUDIO_EXTRACT_SEGMENT_FALLBACK?: string;
  TRANSIENT_FAILURE_RETRY_MINUTES?: string;
  TRANSIENT_FAILURE_RETRY_LIMIT?: string;
  TRANSIENT_FAILURE_RETRY_MAX_ATTEMPTS?: string;
  YOUTUBE_AUTH_RETRY_MAX_ATTEMPTS?: string;
  STYLE_VALIDATION_RETRY_MAX_ATTEMPTS?: string;
  WORKFLOW_ACTIVE_LIMIT?: string;
  YOUTUBE_COOKIES?: string;
  YOUTUBE_COOKIES_BASE64?: string;
  MEDIA_EXTRACTOR_INSTANCE_VERSION?: string;
  PUBLIC_BASE_URL?: string;
  THUMBNAIL_WIDTH?: string;
  THUMBNAIL_HEIGHT?: string;
  THUMBNAIL_UPSCALE?: string;
  REQUIRE_GHOST_FOR_AUTOMATION?: string;
  AUTOMATION_SECRET?: string;
  DISCORD_PUBLIC_KEY?: string;
  DISCORD_APPLICATION_ID?: string;
  DISCORD_BOT_TOKEN?: string;
  DISCORD_TRANSCRIPT_CHANNEL_ID?: string;
  DISCORD_RELEASE_HIGHLIGHTS_CHANNEL_ID?: string;
  DISCORD_GHOST_AUTHOR_MAP?: string;
  DISCORD_GHOST_AUTHOR_MAP_OVERRIDES?: string;
  DISCORD_GHOST_AUTHOR_USERNAME_MAP?: string;
  DISCORD_GHOST_AUTHOR_USERNAME_MAP_OVERRIDES?: string;
  DISCORD_GHOST_AUTHOR_VERIFIED_MAP?: string;
  DISCORD_GHOST_AUTHOR_DISABLED_EMAILS?: string;
  DISCORD_CLAIM_EMOJI_NAME?: string;
  DISCORD_CLAIM_EMOJI_ID?: string;
  DISCORD_EDITOR_USER_ID?: string;
  GHOST_RELEASE_HIGHLIGHTS_FEATURE_IMAGE?: string;
  GHOST_RELEASE_HIGHLIGHTS_EDITOR_EMAIL?: string;
  GHOST_TRANSCRIPT_QUEUE_TAG?: string;
  GHOST_TRANSCRIPT_CLAIMED_TAG?: string;
  INSTAGRAM_X_BRIDGE_ENABLED?: string;
  INSTAGRAM_X_BRIDGE_BACKFILL?: string;
  INSTAGRAM_BUSINESS_ACCOUNT_ID?: string;
  INSTAGRAM_GRAPH_ACCESS_TOKEN?: string;
  X_USER_ACCESS_TOKEN?: string;
  X_LONG_FORM_ENABLED?: string;
}

interface VideoPayload {
  videoId: string;
  videoUrl: string;
  title?: string;
  description?: string;
  channelId?: string;
  channelTitle?: string;
  publishedAt?: string;
  thumbnailUrl?: string;
}

interface TranscriptLearningWorkflowPayload {
  runId: string;
}

interface TranscriptLearningRule {
  changeType: "correction" | "filler_removal" | "punctuation";
  find: string;
  replace: string;
  examples: number;
}

interface AppliedTranscriptLearningPatch extends TranscriptLearningPatch {
  applied: number;
}

interface RejectedTranscriptLearningPatch extends TranscriptLearningPatch {
  rejectedReason: string;
  safetyViolation: boolean;
}

interface TranscriptLearningProofreadResult {
  blocks: Array<{ id: string; text: string }>;
  applied: AppliedTranscriptLearningPatch[];
  rejected: RejectedTranscriptLearningPatch[];
  model: string;
  rulesThroughExampleId: number;
  originalWords: number;
  finalWords: number;
  removedWords: number;
  removalRatio: number;
}

interface GlossaryResult {
  terms: string[];
  inferredArtist?: string;
  inferredAlbum?: string;
  creditedArtists?: string[];
  references?: MusicReference[];
  trackHints?: string[];
  musicbrainzReleases: Array<Record<string, unknown>>;
  sources: string[];
}

interface ArtifactResult {
  key: string;
  bytes?: number;
  contentType: string;
}

interface AudioSegmentArtifact extends ArtifactResult {
  index: number;
  startSeconds: number;
  endSeconds: number;
  format: AudioFormat;
}

interface AudioArtifactResult extends ArtifactResult {
  durationSeconds?: number;
  format?: AudioFormat;
  segments?: AudioSegmentArtifact[];
}

interface FetchedAudio {
  data: ArrayBuffer;
  contentType: string;
  format: AudioFormat;
}

interface TranscriptBlock {
  type: "paragraph" | "quote";
  text: string;
  speaker?: string;
  source?: "host" | "music" | "quoted_audio" | "guest" | "unknown";
  confidence?: number;
  delivery?: TranscriptDelivery;
  editorialRole?: TranscriptEditorialRole;
  start?: string;
  end?: string;
}

interface EntityCorrectionPatch {
  source?: "editor_verified_artist";
  find: string;
  replace: string;
  occurrences?: "first" | "all" | number;
  reason?: string;
  confidence?: number;
}

interface AppliedEntityCorrectionPatch extends EntityCorrectionPatch {
  applied: number;
}

interface RejectedEntityCorrectionPatch extends EntityCorrectionPatch {
  rejectedReason: string;
}

interface InlineStyleContext {
  mainArtist?: string;
  mainArtistBolded: boolean;
  albumTitles: string[];
  trackTitles: string[];
}

interface FormattingContext {
  audioKey?: string;
  audioFormat?: AudioFormat;
  audioSegments?: AudioSegmentArtifact[];
  vttText?: string;
  maxVttChars?: number;
}

interface AudioFormattingResult {
  blocks: TranscriptBlock[];
  source: string;
}

interface FormattedTranscriptResult {
  key?: string;
  blocksKey?: string;
  styleKey?: string;
  cleanupKey?: string;
  editorialKey?: string;
  learningKey?: string;
  text: string;
  html: string;
  publicHtml?: string;
  source: string;
  styleAudit: TranscriptStyleAudit;
  cleanupAudit: TranscriptCleanupAudit;
  editorialAudit: TranscriptEditorialAudit;
  learningAudit?: TranscriptLearningProofreadAudit;
}

interface TranscriptLearningProofreadAudit {
  pipelineVersion: string;
  enabled: boolean;
  source: "human_benchmark_champion";
  model?: string;
  rulesThroughExampleId: number;
  applied: AppliedTranscriptLearningPatch[];
  rejected: RejectedTranscriptLearningPatch[];
  originalWords: number;
  finalWords: number;
  removedWords: number;
  removalRatio: number;
  skippedReason?: string;
}

interface TranscriptEditorialAudit {
  styleGuideVersion: string;
  source: string;
  enabled: boolean;
  eligible: boolean;
  classificationComplete: boolean;
  appliedBlocks: number;
  totalBlocks: number;
  decision: EditorialSplitDecision;
}

interface TranscriptCleanupAudit {
  source: "deterministic_filler_cleanup";
  enabled: boolean;
  applied: boolean;
  skippedReason?: string;
  originalWords: number;
  finalWords: number;
  removedWords: number;
  removalRatio: number;
  maxRemovalRatio: number;
  cleanedBlocks: number;
  skippedBlocks: number;
  replacements: Record<string, number>;
  rules: string[];
}

interface TranscriptStyleAuditIssue {
  rule: string;
  severity: "error" | "warning";
  detail: string;
}

interface TranscriptStyleAudit {
  styleGuideVersion: string;
  source: string;
  passed: boolean;
  publicationReady: boolean;
  checkedRules: string[];
  transcriptOnlyRules: string[];
  generatedProseRules: string[];
  issues: TranscriptStyleAuditIssue[];
  review: TranscriptPublicationReview;
  stats: {
    blocks: number;
    paragraphBlocks: number;
    quoteBlocks: number;
    timedBlocks: number;
    sourceCounts: Record<string, number>;
    speakerCounts: Record<string, number>;
    deliveryCounts: Record<string, number>;
    editorialRoleCounts: Record<string, number>;
    speakerSwitches: number;
    unknownSourceBlocks: number[];
    lowConfidenceSourceBlocks: number[];
    rogueCommaBlocks: number[];
    midSentenceParagraphBreaks: number[];
  };
}

interface TranscriptPublicationReview {
  needsReview: boolean;
  reasons: string[];
}

const STYLE_GUIDE_VERSION = "the-needle-drop-2026-08-04.3";
const TRANSCRIPT_LEARNING_PIPELINE_VERSION = "human-benchmark-v2";

const TRANSCRIPT_ENTITY_STYLE_RULES = [
  "Album, book, movie, TV show, and podcast titles use italic markers in plain text and <em> in Ghost HTML.",
  "Track, song, TV episode, and podcast episode titles use straight double quotes, with punctuation inside the closing quote when punctuation is part of the title/entity.",
  "Only the first mention of the main artist/story subject may be bolded.",
  "Do not bold secondary artists unless they are part of the headline subject.",
];

const TRANSCRIPT_ENTITY_CORRECTION_RULES = [
  "Correct only entity spelling, capitalization, and official stylization.",
  "Do not add title quotes, italic markers, bold markers, Markdown, HTML, or other presentation formatting in correction patches.",
  "Use the video metadata, glossary, and MusicBrainz data as the authority; prefer no correction over an unverified proper noun guess.",
];

const TRANSCRIPT_STRUCTURAL_STYLE_RULES = [
  "No double spaces.",
  "No paragraph indentation.",
  "Use readable paragraph breaks, leaning toward more short paragraphs instead of one large blob.",
  "Prefer coherent 2-3 sentence paragraphs when possible; keep adjacent setup and payoff sentences in the same paragraph.",
  "Never split a same-speaker paragraph in the middle of a sentence.",
  "Never split initials, acronyms, or names such as AI, A.I., J.R.R. Tolkien, or Louis C.K. across spaces or paragraphs.",
  "Remove narrow spoken fillers such as standalone ums/uhs, comma-bracketed or sentence-leading you know, discourse-tag you know what I mean / you know what I'm saying, and obvious filler like cases during publication cleanup only; do not paraphrase.",
  "Remove only high-confidence rogue commas after conjunctions, inside verb phrases, and between relative words, verbs, prepositions, or determiners and the phrases they grammatically govern; preserve lists, direct address, and paired parentheticals.",
  "Use blockquotes for long or clear quoted material, lyrics/music clips, and non-interview quoted source audio.",
  "Anthony's invented hypothetical or counterargument voice remains a host paragraph and is italicized; it is not a quotation or blockquote unless he is reading actual sourced words.",
  "For livestream-derived opinion pieces, keep direct chat interaction and unrelated stream detours in the complete transcript but exclude them from the public main-argument edit.",
  "Do not use blockquotes for interview guest speech; render interview questions as bold paragraphs and interview answers as normal paragraphs.",
  "Do not add visible speaker labels to the stored transcript text; the Ghost HTML renderer may add interview labels as presentation only.",
];

const GENERATED_PROSE_STYLE_RULES = [
  "Use Oxford commas.",
  "Do not use ampersands in prose or headlines unless they are part of an official title.",
  "Spell out one through nine; use figures for 10 and above, except at the start of a sentence.",
  "Use 12-hour time like 10am and keep date formats consistent.",
  "Use accents in foreign names.",
  "Keep first/last name usage consistent after first full mention.",
  "Use first person sparingly; state the point directly when writing editorial prose.",
];

function styleGuideBullets(rules: string[]) {
  return rules.map((rule) => `- ${rule}`).join("\n");
}

export class MediaExtractorContainer extends Container {
  defaultPort = 8080;
  sleepAfter = "5m";

  override async onActivityExpired() {
    // Media extraction requests are self-contained. Forcefully release an idle
    // instance so a stuck SIGTERM cannot leave the 10-instance pool exhausted.
    await this.destroy();
  }
}

/** Downloads full YouTube videos and uploads them to the Facebook Page. Larger disk than audio extraction. */
export class FacebookVideoContainer extends Container {
  defaultPort = 8080;
  sleepAfter = "10m";

  override async onActivityExpired() {
    await this.destroy();
  }
}

interface FacebookVideoWorkflowPayload {
  videoId: string;
}

const FACEBOOK_VIDEO_CONTAINER_NAME = "facebook-video-publisher";

// A running instance keeps its image until it stops. Bump FACEBOOK_VIDEO_CONTAINER_VERSION
// with each container change so the next publish starts a fresh instance on the new image.
function facebookVideoContainer(env: Env) {
  const version = (env.FACEBOOK_VIDEO_CONTAINER_VERSION || "").replace(/[^a-zA-Z0-9_-]/g, "");
  return getContainer(env.FACEBOOK_VIDEO_CONTAINER as never, version ? `${FACEBOOK_VIDEO_CONTAINER_NAME}-${version}` : FACEBOOK_VIDEO_CONTAINER_NAME);
}

/** Publishes one queued YouTube video natively to the Facebook Page. */
export class FacebookVideoWorkflow extends WorkflowEntrypoint<Env, FacebookVideoWorkflowPayload> {
  async run(event: WorkflowEvent<FacebookVideoWorkflowPayload>, step: WorkflowStep) {
    const { videoId } = event.payload;
    const workflowStep = step as unknown as {
      do<T>(name: string, configOrCallback: WorkflowStepConfig | (() => Promise<T>), callback?: () => Promise<T>): Promise<T>;
    };
    try {
      const row = await workflowStep.do("load queued video", async () => {
        const found = await loadFacebookVideo(this.env, videoId);
        if (!found) throw new Error(`Facebook video ${videoId} is not queued`);
        return found;
      });
      const publishedAtMs = Date.parse(row.published_at || "");

      const probe = await workflowStep.do(
        "probe youtube video",
        { retries: { limit: 2, delay: "30 seconds", backoff: "linear" }, timeout: "5 minutes" },
        async () => {
          const response = await facebookVideoContainer(this.env).fetch(new Request("http://facebook-video/probe", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ url: row.video_url, videoId, youtubeCookies: youtubeCookies(this.env) }),
            signal: AbortSignal.timeout(4 * 60 * 1000),
          }));
          if (!response.ok) throw new Error(`YouTube probe failed: ${response.status} ${(await response.text()).slice(0, 400)}`);
          const payload = await response.json<{ duration?: number | null; live_status?: string | null }>();
          return { duration: payload.duration ?? null, live_status: payload.live_status ?? null };
        },
      );

      const decision = probeDecision(probe, publishedAtMs, Date.now(), facebookVideoConfig(this.env));
      if (decision.action === "defer") {
        await workflowStep.do("defer video", async () => {
          await deferFacebookVideo(this.env, videoId, decision.untilMs, decision.reason, probe.duration);
          return { deferredUntil: decision.untilMs };
        });
        return { videoId, deferred: decision.reason };
      }
      if (decision.action === "skip") {
        await workflowStep.do("skip video", async () => {
          await skipFacebookVideo(this.env, videoId, decision.reason, probe.duration);
          return { skipped: decision.reason };
        });
        return { videoId, skipped: decision.reason };
      }

      // A previous attempt can publish and still fail before recording it. Never upload twice.
      const existing = await workflowStep.do(
        "check page for existing video",
        { retries: { limit: 3, delay: "30 seconds", backoff: "exponential" } },
        async () => {
          const match = findExistingPageVideo(await recentPageVideos(this.env), row.title, publishedAtMs);
          return match ? { id: match.id, permalink_url: match.permalink_url ?? null } : null;
        },
      );
      if (existing) {
        await workflowStep.do("record existing facebook video", async () => {
          await markFacebookVideoPosted(this.env, videoId, {
            kind: "existing",
            facebookVideoId: existing.id,
            permalinkUrl: existing.permalink_url ? new URL(existing.permalink_url, "https://www.facebook.com").toString() : null,
            durationSeconds: probe.duration,
            note: "already on the Page",
          });
          return { existing: existing.id };
        });
        return { videoId, existing: existing.id };
      }

      // No automatic retry: a repeated upload could publish twice. Failures are rescheduled
      // by the queue and re-checked against the Page first.
      const published = await workflowStep.do(
        "download and publish to facebook",
        { retries: { limit: 0, delay: "1 second" }, timeout: "60 minutes" },
        async () => {
          const response = await facebookVideoContainer(this.env).fetch(new Request("http://facebook-video/facebook-video", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              url: row.video_url,
              videoId,
              title: row.title,
              message: facebookMessage(this.env, row),
              pageId: this.env.FACEBOOK_PAGE_ID,
              accessToken: this.env.FACEBOOK_PAGE_ACCESS_TOKEN,
              graphVersion: graphVersion(this.env),
              youtubeCookies: youtubeCookies(this.env),
            }),
            signal: AbortSignal.timeout(58 * 60 * 1000),
          }));
          const text = await response.text();
          if (!response.ok) throw new Error(redactError(`Facebook publish failed: ${response.status} ${text.slice(0, 900)}`, this.env));
          const payload = JSON.parse(text) as { kind: string; facebookVideoId?: string | null; postId?: string | null; duration?: number | null };
          await markFacebookVideoPosted(this.env, videoId, {
            kind: payload.kind,
            facebookVideoId: payload.facebookVideoId,
            postId: payload.postId,
            durationSeconds: payload.duration ?? probe.duration,
          });
          return payload;
        },
      );

      if (published.facebookVideoId) {
        await workflowStep.do(
          "record facebook permalink",
          { retries: { limit: 3, delay: "1 minute", backoff: "linear" } },
          async () => {
            const details = await facebookVideoDetails(this.env, String(published.facebookVideoId));
            const permalink = details.permalink_url ? new URL(details.permalink_url, "https://www.facebook.com").toString() : null;
            await this.env.DB.prepare(
              "UPDATE facebook_video_posts SET permalink_url = ?, facebook_post_id = COALESCE(facebook_post_id, ?), updated_at = ? WHERE video_id = ?",
            ).bind(permalink, details.post_id ?? null, Date.now(), videoId).run();
            return { permalink };
          },
        ).catch(() => undefined);
      }
      return { videoId, published: published.kind };
    } catch (error) {
      await recordFacebookVideoFailure(this.env, videoId, workflowFailureMessage(error));
      throw error;
    }
  }
}

async function runFacebookVideoQueue(env: Env) {
  if (!facebookVideoReady(env)) return;
  await enqueueFacebookVideos(env);
  const claimed = await claimNextFacebookVideo(env, (row) => `fbv-${row.video_id}-${row.attempts + 1}-${Date.now()}`.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 100));
  if (!claimed?.workflow_id) return;
  try {
    await env.FACEBOOK_VIDEO_WORKFLOW.create({ id: claimed.workflow_id, params: { videoId: claimed.video_id } });
  } catch (error) {
    await recordFacebookVideoFailure(env, claimed.video_id, `workflow create failed: ${workflowFailureMessage(error)}`);
  }
}

/** Keeps the one Discord Gateway connection needed for queue reaction events. */
export class DiscordGateway extends DurableObject<Env> {
  private socket?: WebSocket;
  private heartbeat?: ReturnType<typeof setInterval>;
  private reconnect?: ReturnType<typeof setTimeout>;

  async fetch(request: Request): Promise<Response> {
    if (new URL(request.url).pathname !== "/start") return new Response("Not found", { status: 404 });
    if (!this.env.DISCORD_BOT_TOKEN) return new Response("Discord bot token is not configured", { status: 503 });
    try {
      if (!this.socket || this.socket.readyState === 3) await this.connectGateway();
    } catch (error) {
      await recordDiscordGatewayEvent(this.env, "connect_error", workflowFailureMessage(error));
      throw error;
    }
    return json({ ok: true, connected: this.socket?.readyState === 1 });
  }

  private async connectGateway() {
    if (this.socket && this.socket.readyState < 2) return;
    const response = await fetch("https://gateway.discord.gg/?v=10&encoding=json", {
      headers: { Upgrade: "websocket" },
    });
    if (response.status !== 101 || !response.webSocket) throw new Error(`Discord Gateway connection failed: ${response.status}`);
    const socket = response.webSocket;
    socket.accept();
    this.socket = socket;
    socket.addEventListener("message", (event) => { void this.onMessage(String(event.data)); });
    socket.addEventListener("close", () => this.scheduleReconnect());
    socket.addEventListener("error", () => this.scheduleReconnect());
  }

  private async onMessage(raw: string) {
    let payload: Record<string, unknown>;
    try { payload = JSON.parse(raw) as Record<string, unknown>; } catch { return; }
    const op = Number(payload.op);
    const data = recordValue(payload.d);
    if (op === 10) {
      await recordDiscordGatewayEvent(this.env, "hello", "Discord Gateway handshake received");
      const interval = Number(data?.heartbeat_interval) || 45_000;
      this.startHeartbeat(interval);
      this.socket?.send(JSON.stringify({
        op: 2,
        d: {
          token: this.env.DISCORD_BOT_TOKEN,
          intents: 1 << 10,
          properties: { os: "cloudflare", browser: "the-needle-drop-scribe", device: "the-needle-drop-scribe" },
        },
      }));
      return;
    }
    if (op === 1) { this.sendHeartbeat(); return; }
    if (op === 7 || op === 9) {
      await recordDiscordGatewayEvent(this.env, op === 7 ? "reconnect" : "invalid_session", "Discord requested a new Gateway connection");
      this.socket?.close();
      return;
    }
    if (op !== 0 || !data) return;
    if (payload.t === "READY") await recordDiscordGatewayEvent(this.env, "ready", "Discord Gateway authenticated");
    if (payload.t === "MESSAGE_REACTION_ADD" || payload.t === "MESSAGE_REACTION_REMOVE") {
      await recordDiscordGatewayEvent(this.env, String(payload.t), `${stringValue(data.message_id) || "unknown-message"}:${stringValue(data.user_id) || "unknown-user"}`);
    }
    if (payload.t === "MESSAGE_REACTION_ADD" || payload.t === "MESSAGE_REACTION_REMOVE") {
      try {
        await handleDiscordReaction(this.env, data, payload.t === "MESSAGE_REACTION_REMOVE");
      } catch (error) {
        await recordDiscordGatewayEvent(this.env, "reaction_workflow_error", workflowFailureMessage(error));
      }
    }
  }

  private startHeartbeat(interval: number) {
    if (this.heartbeat) clearInterval(this.heartbeat);
    this.heartbeat = setInterval(() => this.sendHeartbeat(), interval);
  }

  private sendHeartbeat() { this.socket?.send(JSON.stringify({ op: 1, d: null })); }

  private scheduleReconnect() {
    if (this.heartbeat) clearInterval(this.heartbeat);
    this.heartbeat = undefined;
    if (this.reconnect) return;
    this.reconnect = setTimeout(() => {
      this.reconnect = undefined;
      void this.connectGateway().catch(() => this.scheduleReconnect());
    }, 5_000);
  }
}

export class ScribeWorkflow extends WorkflowEntrypoint<Env, VideoPayload> {
  async run(event: WorkflowEvent<VideoPayload>, step: WorkflowStep) {
    const video = event.payload;
    let activeVideoId = video.videoId;
    const workflowStep = step as unknown as {
      do<T>(
        name: string,
        configOrCallback: WorkflowStepConfig | (() => Promise<T>),
        callback?: () => Promise<T>,
      ): Promise<T>;
    };

    try {
      await workflowStep.do("mark workflow running", async () => {
        await updateVideoStatus(this.env, video.videoId, "running");
        return { ok: true };
      });

      const metadata = await workflowStep.do(
        "fetch youtube metadata",
        { retries: { limit: 3, delay: "20 seconds", backoff: "exponential" } },
        async () => {
          const enriched = await enrichVideoMetadata(video);
          await upsertVideo(this.env, enriched, "metadata");
          return enriched;
        },
      ) as VideoPayload;
      activeVideoId = metadata.videoId;

      const glossary = await workflowStep.do(
        "build music glossary",
        { retries: { limit: 2, delay: "30 seconds", backoff: "linear" } },
        async () => buildMusicGlossary(metadata, this.env),
      ) as GlossaryResult;

      const audio = await workflowStep.do(
        "extract audio to r2",
        { retries: { limit: 4, delay: "5 minutes", backoff: "linear" }, timeout: "30 minutes" },
        async () => extractAudioToR2(this.env, metadata),
      ) as AudioArtifactResult;

      const transcript = await workflowStep.do(
        "transcribe with workers ai",
        { retries: { limit: 2, delay: "1 minute", backoff: "linear" }, timeout: "30 minutes" },
        async () => transcribeAudio(this.env, metadata.videoId, audio, glossary),
      ) as { key: string; text: string; vttKey?: string; vttText?: string };

      const transcriptGlossary = await workflowStep.do(
        "enrich glossary from transcript mentions",
        { retries: { limit: 1, delay: "30 seconds", backoff: "linear" }, timeout: "2 minutes" },
        async () => enrichGlossaryFromTranscriptMentions(this.env, metadata, glossary, transcript.text),
      ) as GlossaryResult;

      const corrected = await workflowStep.do(
        "correct entity spellings",
        { retries: { limit: 2, delay: "1 minute", backoff: "linear" }, timeout: "30 minutes" },
        async () => correctTranscriptIfEnabled(this.env, metadata, transcript.text, transcriptGlossary),
      ) as { key?: string; text: string; skipped: boolean };

      const punctuated = await workflowStep.do(
        "restore transcript punctuation",
        { retries: { limit: 2, delay: "1 minute", backoff: "linear" }, timeout: "10 minutes" },
        async () => restoreTranscriptPunctuationIfEnabled(this.env, metadata, corrected.text, transcriptGlossary),
      ) as { key?: string; text: string; skipped: boolean };

      const formatted = await workflowStep.do(
        "format transcript paragraphs",
        { retries: { limit: 2, delay: "1 minute", backoff: "linear" }, timeout: "30 minutes" },
        async () => formatTranscriptForReadability(this.env, metadata, punctuated.text, {
          audioKey: audio.key,
          audioFormat: audio.format,
          audioSegments: audio.segments,
          vttText: transcript.vttText,
          maxVttChars: Number(this.env.AUDIO_SEGMENTATION_MAX_VTT_CHARS || "") || undefined,
        }, transcriptGlossary),
      ) as FormattedTranscriptResult;

      const publish = await workflowStep.do(
        "publish ghost draft",
        { retries: { limit: 3, delay: "2 minutes", backoff: "exponential" } },
        async () => publishToGhost(this.env, metadata, formatted, punctuated.text),
      ) as { skipped: boolean; postId?: string; postUrl?: string };

      await workflowStep.do(
        "announce transcript queue in discord",
        { retries: { limit: 3, delay: "30 seconds", backoff: "exponential" } },
        async () => announceTranscriptQueue(this.env, metadata, publish),
      );

      await workflowStep.do("mark workflow complete", async () => {
        await this.env.DB.prepare(
          `UPDATE videos
           SET status = ?, ghost_post_id = ?, ghost_post_url = ?, error = NULL,
               retry_count = 0, last_failure_type = NULL, next_retry_at = NULL,
               updated_at = CURRENT_TIMESTAMP
           WHERE video_id = ?`,
        )
          .bind("queued", publish.postId ?? null, publish.postUrl ?? null, metadata.videoId)
          .run();
        return { ok: true };
      });

      return {
        videoId: metadata.videoId,
        transcriptKey: transcript.key,
        correctedTranscriptKey: corrected.key,
        punctuatedTranscriptKey: punctuated.key,
        formattedTranscriptKey: formatted.key,
        formattedBlocksKey: formatted.blocksKey,
        formattedStyleKey: formatted.styleKey,
        formattedEditorialKey: formatted.editorialKey,
        formattedLearningKey: formatted.learningKey,
        ghostPostId: publish.postId,
        ghostPostUrl: publish.postUrl,
      };
    } catch (error) {
      const message = workflowFailureMessage(error);
      await workflowStep.do("mark workflow failed", async () => {
        await updateVideoStatus(this.env, activeVideoId, "failed", message);
        return { ok: true };
      });
      throw error;
    }
  }
}

export class TranscriptLearningWorkflow extends WorkflowEntrypoint<Env, TranscriptLearningWorkflowPayload> {
  async run(event: WorkflowEvent<TranscriptLearningWorkflowPayload>, step: WorkflowStep) {
    const runId = event.payload.runId;
    const workflowStep = step as unknown as {
      do<T>(
        name: string,
        configOrCallback: WorkflowStepConfig | (() => Promise<T>),
        callback?: () => Promise<T>,
      ): Promise<T>;
    };

    try {
      const holdoutIds = await workflowStep.do("load learning benchmark", async () => {
        const run = await this.env.DB.prepare(
          "SELECT holdout_example_ids FROM transcript_learning_runs WHERE run_id = ?",
        ).bind(runId).first<{ holdout_example_ids: string }>();
        if (!run) throw new Error(`Transcript learning run not found: ${runId}`);
        const ids = JSON.parse(run.holdout_example_ids) as unknown;
        if (!Array.isArray(ids) || !ids.length || !ids.every((id) => Number.isInteger(id))) {
          throw new Error(`Transcript learning run has no valid holdout cases: ${runId}`);
        }
        await this.env.DB.prepare("UPDATE transcript_learning_runs SET status = 'running' WHERE run_id = ?")
          .bind(runId).run();
        return ids as number[];
      }) as number[];

      for (const exampleId of holdoutIds) {
        await workflowStep.do(
          `evaluate learning case ${exampleId}`,
          { retries: { limit: 2, delay: "1 minute", backoff: "linear" }, timeout: "15 minutes" },
          async () => evaluateTranscriptLearningCase(this.env, runId, exampleId),
        );
      }

      return await workflowStep.do("finalize learning benchmark", async () => (
        finalizeTranscriptLearningRun(this.env, runId)
      ));
    } catch (error) {
      await workflowStep.do("mark learning benchmark failed", async () => {
        await this.env.DB.prepare(
          "UPDATE transcript_learning_runs SET status = 'failed', error = ?, completed_at = CURRENT_TIMESTAMP WHERE run_id = ?",
        ).bind(workflowFailureMessage(error), runId).run();
        return { ok: true };
      });
      throw error;
    }
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === "GET" && url.pathname === "/health") {
      await ensureDiscordGateway(env).catch(() => undefined);
      return json({ ok: true, service: "scribe-automation" });
    }

    if (request.method === "POST" && url.pathname === "/discord/interactions") {
      return handleDiscordInteraction(request, env);
    }

    if (request.method === "POST" && url.pathname === "/discord/gateway/start") {
      const auth = requireAutomationSecret(request, env);
      if (auth) return auth;
      return ensureDiscordGateway(env);
    }

    if (request.method === "GET" && url.pathname === "/facebook/videos") {
      const auth = requireAutomationSecret(request, env);
      if (auth) return auth;
      return json(await facebookVideoQueueSummary(env));
    }

    if (request.method === "GET" && url.pathname === "/discord/writers/search") {
      const auth = requireAutomationSecret(request, env);
      if (auth) return auth;
      return searchDiscordWritersFromRequest(env, url);
    }

    if (request.method === "GET" && url.pathname === "/discord/transcripts/audit") {
      const auth = requireAutomationSecret(request, env);
      if (auth) return auth;
      return auditDiscordTranscriptMessageFromRequest(env, url);
    }

    if (request.method === "POST" && url.pathname === "/discord/transcripts/mark-published") {
      const auth = requireAutomationSecret(request, env);
      if (auth) return auth;
      return markTranscriptPublishedFromRequest(request, env, url);
    }

    if (request.method === "GET" && url.pathname === "/transcript-learning/status") {
      const auth = requireAutomationSecret(request, env);
      if (auth) return auth;
      return json(await transcriptLearningStatus(env));
    }

    if (request.method === "POST" && url.pathname === "/transcript-learning/capture") {
      const auth = requireAutomationSecret(request, env);
      if (auth) return auth;
      return captureTranscriptLearningFromRequest(request, env, url);
    }

    if (request.method === "POST" && url.pathname === "/transcript-learning/evaluate") {
      const auth = requireAutomationSecret(request, env);
      if (auth) return auth;
      return json(await maybeQueueTranscriptLearningEvaluation(env, true));
    }

    if (request.method === "POST" && url.pathname === "/transcript-learning/rollback") {
      const auth = requireAutomationSecret(request, env);
      if (auth) return auth;
      return json(await rollbackTranscriptLearningChampion(env));
    }

    if (request.method === "POST" && url.pathname === "/weekly-release-highlights/add-author") {
      const auth = requireAutomationSecret(request, env);
      if (auth) return auth;
      return addWeeklyReleaseHighlightAuthorFromRequest(request, env, url);
    }

    if (request.method === "GET" && url.pathname.startsWith("/jobs/")) {
      const videoId = url.pathname.split("/").filter(Boolean)[1];
      return json(await getJob(env, videoId));
    }

    if ((request.method === "GET" || request.method === "HEAD") && url.pathname.startsWith("/thumbnail/")) {
      const videoId = url.pathname.split("/").filter(Boolean)[1];
      return serveThumbnail(videoId, env, request.method === "HEAD");
    }

    if (request.method === "POST" && url.pathname === "/run") {
      const auth = requireAutomationSecret(request, env);
      if (auth) return auth;
      return json(await discoverAndQueue(env));
    }

    if (request.method === "POST" && url.pathname === "/recover-failed") {
      const auth = requireAutomationSecret(request, env);
      if (auth) return auth;
      return json(await recoverFailedWorkflows(env));
    }

    if (request.method === "POST" && url.pathname === "/youtube-auth-check") {
      const auth = requireAutomationSecret(request, env);
      if (auth) return auth;
      return verifyYoutubeAuthentication(request, env, url);
    }

    if (request.method === "POST" && url.pathname === "/videos") {
      const auth = requireAutomationSecret(request, env);
      if (auth) return auth;
      const body: Record<string, unknown> = await request.json<Record<string, unknown>>().catch(() => ({}));
      const inputUrl = String(body.url ?? url.searchParams.get("url") ?? "");
      if (!inputUrl) return json({ error: "url is required" }, 400);
      if (requiresGhost(env) && !ghostPublishingReady(env)) {
        return json({ error: "Ghost publishing is not configured; refusing to queue transcription-only job" }, 409);
      }
      const videoId = extractVideoId(inputUrl);
      if (!videoId) return json({ error: "could not determine YouTube video id" }, 400);
      const force = body.force === true || url.searchParams.get("force") === "1";
      const instanceId = force ? `${workflowId(videoId)}-${Date.now()}` : workflowId(videoId);

      const payload: VideoPayload = {
        videoId,
        videoUrl: canonicalVideoUrl(videoId),
        title: stringValue(body.title),
        description: stringValue(body.description),
        thumbnailUrl: await selectBestThumbnail(videoId),
      };
      await upsertVideo(env, payload, "queued");
      const [instance] = await env.SCRIBE_WORKFLOW.createBatch([
        { id: instanceId, params: payload },
      ]);
      await setWorkflowId(env, videoId, instance?.id ?? instanceId);
      return json({ queued: Boolean(instance), videoId, workflowId: instance?.id ?? instanceId, force });
    }

    return json({ error: "not found" }, 404);
  },

  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(recoverFailedWorkflows(env).then(() => discoverAndQueue(env)));
    ctx.waitUntil(ensureDiscordGateway(env));
    ctx.waitUntil(syncGhostPublicationStates(env).then(() => reconcileQueuedTranscriptClaims(env)));
    ctx.waitUntil(maybeQueueTranscriptLearningEvaluation(env));
    ctx.waitUntil(createWeeklyReleaseHighlightsDraft(env).then(() => reconcileWeeklyReleaseHighlightClaims(env)));
    ctx.waitUntil(syncWeeklyReleaseHighlightsStates(env));
    ctx.waitUntil(syncInstagramToX(env).catch((error) => console.error("Instagram-to-X bridge failed", error)));
    ctx.waitUntil(runFacebookVideoQueue(env).catch((error) => console.error("Facebook video queue failed", error)));
  },
};

function pacificClock(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    weekday: "short",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    hourCycle: "h23",
  }).formatToParts(now);
  const value = (type: string) => Number(parts.find((part) => part.type === type)?.value || 0);
  return { weekday: parts.find((part) => part.type === "weekday")?.value, year: value("year"), month: value("month"), day: value("day"), hour: value("hour"), minute: value("minute") };
}

function fridayAfterWednesday(clock: ReturnType<typeof pacificClock>) {
  const friday = new Date(Date.UTC(clock.year, clock.month - 1, clock.day + 2));
  return { year: friday.getUTCFullYear(), month: friday.getUTCMonth() + 1, day: friday.getUTCDate() };
}

function releaseHighlightsTitle(date: { year: number; month: number; day: number }) {
  return `Today's Release Highlights (${date.month}/${date.day}/${String(date.year).slice(-2)})`;
}

function releaseHighlightsWeekKey(date: { year: number; month: number; day: number }) {
  return `${date.year}-${String(date.month).padStart(2, "0")}-${String(date.day).padStart(2, "0")}`;
}

function releaseHighlightsSlug(date: { year: number; month: number; day: number }) {
  return `todays-release-highlights-${date.month}-${date.day}-${String(date.year).slice(-2)}`;
}

function releaseHighlightsStarterHtml() {
  return [
    "<p>Welcome to another installment of <strong>Today's Release Highlights</strong>, where the TND writers room gathers up some brand new projects they want to draw your eyes and ears to.</p>",
    "<p>This week, we have new releases we'd like to key you into as you head into the weekend. Check them all out below.</p>",
    "<p>Ba bam!</p>",
    "<hr>",
  ].join("\n");
}

async function createWeeklyReleaseHighlightsDraft(env: Env) {
  if (!env.DISCORD_RELEASE_HIGHLIGHTS_CHANNEL_ID || !ghostPublishingReady(env)) return;
  const clock = pacificClock();
  // The two-minute cron can arrive slightly late. The database key makes this safely idempotent.
  if (clock.weekday !== "Wed" || clock.hour !== 9 || clock.minute > 4) return;

  const friday = fridayAfterWednesday(clock);
  const weekKey = releaseHighlightsWeekKey(friday);
  const title = releaseHighlightsTitle(friday);
  const existing = await env.DB.prepare("SELECT ghost_post_id, discord_message_id FROM weekly_release_highlights WHERE week_key = ?")
    .bind(weekKey).first<{ ghost_post_id: string; discord_message_id: string | null }>();
  let postId = existing?.ghost_post_id;

  if (!postId) {
    const slug = releaseHighlightsSlug(friday);
    const found = await findGhostPostBySlug(env, slug);
    if (found) {
      postId = found;
    } else {
      const post: Record<string, unknown> = {
        title,
        slug,
        html: releaseHighlightsStarterHtml(),
        status: "draft",
        tags: ["Editorial", "Today's Release Highlights"],
        feature_image: env.GHOST_RELEASE_HIGHLIGHTS_FEATURE_IMAGE,
      };
      if (env.GHOST_RELEASE_HIGHLIGHTS_EDITOR_EMAIL) post.authors = [env.GHOST_RELEASE_HIGHLIGHTS_EDITOR_EMAIL];
      const response = await fetch(new URL("/ghost/api/admin/posts/?source=html", env.GHOST_URL).toString(), {
        method: "POST", headers: await ghostAdminHeaders(env), body: JSON.stringify({ posts: [post] }),
      });
      if (!response.ok) throw new Error(`Weekly release highlights creation failed: ${response.status} ${await response.text()}`);
      const payload = await response.json<Record<string, unknown>>();
      postId = stringValue((Array.isArray(payload.posts) ? payload.posts[0] : undefined as unknown as Record<string, unknown>)?.id);
      if (!postId) throw new Error("Ghost did not return a weekly release highlights post ID");
    }
    await env.DB.prepare(
      `INSERT INTO weekly_release_highlights(week_key, title, ghost_post_id, status)
       VALUES (?, ?, ?, 'draft')
       ON CONFLICT(week_key) DO UPDATE SET title = excluded.title, ghost_post_id = excluded.ghost_post_id, updated_at = CURRENT_TIMESTAMP`,
    ).bind(weekKey, title, postId).run();
  }

  const row = await env.DB.prepare("SELECT discord_message_id FROM weekly_release_highlights WHERE week_key = ?").bind(weekKey)
    .first<{ discord_message_id: string | null }>();
  if (row?.discord_message_id || !postId) return;
  const editorUrl = new URL(`/ghost/#/editor/post/${encodeURIComponent(postId)}`, env.GHOST_URL).toString();
  const message = await sendDiscordMessageToChannel(
    env,
    env.DISCORD_RELEASE_HIGHLIGHTS_CHANNEL_ID,
    `🎵 **New Release Highlights draft is open**\n**${escapeDiscordMarkdown(title)}**\nReact with ${discordCustomEmoji(env.DISCORD_CLAIM_EMOJI_NAME || "fantano", env.DISCORD_CLAIM_EMOJI_ID)} to add yourself as a Ghost author.\nOpen in Ghost: ${editorUrl}`,
  );
  const messageId = stringValue(message.id);
  if (!messageId) throw new Error("Discord did not return a weekly release highlights message ID");
  await env.DB.prepare("UPDATE weekly_release_highlights SET discord_message_id = ?, updated_at = CURRENT_TIMESTAMP WHERE week_key = ?")
    .bind(messageId, weekKey).run();
}

async function findGhostPostBySlug(env: Env, slug: string) {
  if (!env.GHOST_URL) return undefined;
  const filter = `slug:'${slug.replace(/'/g, "\\'")}'`;
  const response = await fetch(new URL(`/ghost/api/admin/posts/?filter=${encodeURIComponent(filter)}&fields=id`, env.GHOST_URL).toString(), { headers: await ghostAdminHeaders(env) });
  if (!response.ok) throw new Error(`Ghost weekly release highlights lookup failed: ${response.status}`);
  const payload = await response.json<Record<string, unknown>>();
  return stringValue((Array.isArray(payload.posts) ? payload.posts[0] : undefined as unknown as Record<string, unknown>)?.id);
}

async function discoverAndQueue(env: Env) {
  if (requiresGhost(env) && !ghostPublishingReady(env)) {
    return {
      queued: [],
      skipped: [],
      disabled: "Ghost publishing is not configured; set GHOST_ADMIN_API_KEY to enable automation.",
      checkedAt: new Date().toISOString(),
    };
  }

  const channels = (env.CHANNELS || "@fantano,@theneedledrop")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);

  const queued: Array<Record<string, unknown>> = [];
  const skipped: Array<Record<string, unknown>> = [];
  let availableSlots = await availableWorkflowSlots(env);

  for (const channel of channels) {
    const resolved = await resolveChannel(channel, env);
    const entries = await fetchChannelFeed(resolved.channelId);
    const knownChannel = await env.DB.prepare("SELECT channel_key FROM channels WHERE channel_key = ?")
      .bind(channel)
      .first<{ channel_key: string }>();
    await env.DB.prepare(
      `INSERT INTO channels(channel_key, channel_id, title, last_checked_at, updated_at)
       VALUES (?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
       ON CONFLICT(channel_key) DO UPDATE SET
         channel_id = excluded.channel_id,
         title = excluded.title,
         last_checked_at = excluded.last_checked_at,
         updated_at = excluded.updated_at`,
    )
      .bind(channel, resolved.channelId, resolved.title ?? null)
      .run();

    if (!knownChannel) {
      for (const entry of entries.slice(0, 3)) {
        const payload: VideoPayload = {
          videoId: entry.videoId,
          videoUrl: canonicalVideoUrl(entry.videoId),
          title: entry.title,
          description: entry.description,
          channelId: resolved.channelId,
          channelTitle: entry.channelTitle || resolved.title,
          publishedAt: entry.publishedAt,
          thumbnailUrl: entry.thumbnailUrl || (await selectBestThumbnail(entry.videoId)),
        };
        await upsertVideo(env, payload, "seen");
        skipped.push({ videoId: entry.videoId, status: "seen", reason: "initial_channel_seed" });
      }
      continue;
    }

    for (const entry of entries.slice(0, 3)) {
      const existing = await env.DB.prepare("SELECT video_id, status FROM videos WHERE video_id = ?")
        .bind(entry.videoId)
        .first<{ video_id: string; status: string }>();
      if (existing) {
        skipped.push({ videoId: entry.videoId, status: existing.status });
        continue;
      }
      if (availableSlots <= 0) {
        skipped.push({ videoId: entry.videoId, reason: "active_workflow_limit" });
        continue;
      }

      const payload: VideoPayload = {
        videoId: entry.videoId,
        videoUrl: canonicalVideoUrl(entry.videoId),
        title: entry.title,
        description: entry.description,
        channelId: resolved.channelId,
        channelTitle: entry.channelTitle || resolved.title,
        publishedAt: entry.publishedAt,
        thumbnailUrl: entry.thumbnailUrl || (await selectBestThumbnail(entry.videoId)),
      };

      await upsertVideo(env, payload, "queued");
      const [instance] = await env.SCRIBE_WORKFLOW.createBatch([
        { id: workflowId(entry.videoId), params: payload },
      ]);
      await setWorkflowId(env, entry.videoId, instance?.id ?? workflowId(entry.videoId));
      queued.push({ videoId: entry.videoId, title: entry.title, workflowId: instance?.id ?? workflowId(entry.videoId) });
      availableSlots -= 1;
    }
  }

  return { queued, skipped, checkedAt: new Date().toISOString() };
}

async function recoverFailedWorkflows(env: Env) {
  if (requiresGhost(env) && !ghostPublishingReady(env)) return { retried: [], skipped: [], disabled: "Ghost publishing is not configured" };
  const batchLimit = transientFailureRetryLimit(env);
  if (batchLimit <= 0) return { retried: [], skipped: [], disabled: "Automatic failure recovery is disabled" };

  const stale = await markStaleWorkflowRowsFailed(env);
  let availableSlots = await availableWorkflowSlots(env);
  if (availableSlots <= 0) {
    return { retried: [], skipped: [], stale, deferred: "active_workflow_limit", checkedAt: new Date().toISOString() };
  }

  const failed = await env.DB.prepare(
    `SELECT video_id, video_url, title, description, channel_id, channel_title, published_at, thumbnail_url,
            error, retry_count, last_failure_type
     FROM videos
     WHERE status = 'failed' AND error IS NOT NULL
       AND (next_retry_at IS NULL OR next_retry_at <= CURRENT_TIMESTAMP)
     ORDER BY updated_at ASC
     LIMIT 50`,
  ).all<{
    video_id: string;
    video_url: string;
    title: string | null;
    description: string | null;
    channel_id: string | null;
    channel_title: string | null;
    published_at: string | null;
    thumbnail_url: string | null;
    error: string | null;
    retry_count: number;
    last_failure_type: string | null;
  }>();

  const retried: Array<Record<string, unknown>> = [];
  const skipped: Array<Record<string, unknown>> = [];
  for (const row of failed.results) {
    if (retried.length >= batchLimit || availableSlots <= 0) break;
    const failureType = workflowFailureTypeValue(row.last_failure_type) || workflowFailureType(row.error);
    const maxAttempts = workflowFailureRetryMaxAttempts(env, failureType);
    if (failureType === "permanent" || maxAttempts <= 0) {
      skipped.push({ videoId: row.video_id, failureType, reason: "not_retryable" });
      continue;
    }
    if (failureType === "youtube_auth" && !youtubeCookies(env)) {
      if (!(await hasReusableAudio(env, row.video_id))) {
        skipped.push({ videoId: row.video_id, failureType, reason: "youtube_cookies_not_configured" });
        continue;
      }
    }
    if (row.retry_count > maxAttempts) {
      skipped.push({ videoId: row.video_id, failureType, retryCount: row.retry_count, reason: "retry_limit_exhausted" });
      continue;
    }

    const payload: VideoPayload = {
      videoId: row.video_id,
      videoUrl: row.video_url || canonicalVideoUrl(row.video_id),
      title: row.title ?? undefined,
      description: row.description ?? undefined,
      channelId: row.channel_id ?? undefined,
      channelTitle: row.channel_title ?? undefined,
      publishedAt: row.published_at ?? undefined,
      thumbnailUrl: row.thumbnail_url ?? undefined,
    };
    const instanceId = `${workflowId(row.video_id)}-retry-${Date.now()}`;
    const reserved = await env.DB.prepare(
      `UPDATE videos
       SET status = 'queued', error = NULL, next_retry_at = NULL, workflow_id = ?, updated_at = CURRENT_TIMESTAMP
       WHERE video_id = ? AND status = 'failed' AND retry_count = ?`,
    ).bind(instanceId, row.video_id, row.retry_count).run();
    if (!reserved.meta.changes) {
      skipped.push({ videoId: row.video_id, failureType, reason: "not_reserved" });
      continue;
    }
    try {
      const [instance] = await env.SCRIBE_WORKFLOW.createBatch([{ id: instanceId, params: payload }]);
      await setWorkflowId(env, row.video_id, instance?.id ?? instanceId);
      retried.push({ videoId: row.video_id, title: row.title, failureType, workflowId: instance?.id ?? instanceId });
      availableSlots -= 1;
    } catch (error) {
      await updateVideoStatus(env, row.video_id, "failed", `Automatic recovery start failed: ${workflowFailureMessage(error)}`);
      skipped.push({ videoId: row.video_id, failureType, reason: "retry_start_failed" });
    }
  }
  return { retried, skipped, stale, availableSlots, checkedAt: new Date().toISOString() };
}

async function markStaleWorkflowRowsFailed(env: Env) {
  const stale = await env.DB.prepare(
    `SELECT video_id FROM videos
     WHERE ghost_post_id IS NULL AND status IN ('queued', 'running', 'metadata')
       AND updated_at <= datetime('now', '-6 hours')
     ORDER BY updated_at ASC
     LIMIT 50`,
  ).all<{ video_id: string }>();
  const marked: string[] = [];
  for (const row of stale.results) {
    const result = await env.DB.prepare(
      `UPDATE videos
       SET status = 'failed', error = 'Error: Stale workflow state exceeded six hours',
           retry_count = retry_count + 1, last_failure_type = 'transient',
           next_retry_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
       WHERE video_id = ? AND ghost_post_id IS NULL AND status IN ('queued', 'running', 'metadata')
         AND updated_at <= datetime('now', '-6 hours')`,
    ).bind(row.video_id).run();
    if (result.meta.changes) marked.push(row.video_id);
  }
  return marked;
}

function workflowFailureType(error: Maybe<string>): WorkflowFailureType {
  const message = error || "";
  if (/Maximum number of running container instances exceeded|container (?:max )?instances exceeded|container.*capacity|Try again later/i.test(message)) {
    return "container_capacity";
  }
  if (/Sign in to confirm you(?:'|’|\\u2019)re not a bot|cookies-from-browser|authentication.*cookies|YouTube.*(?:cookie|auth)/i.test(message)) {
    return "youtube_auth";
  }
  if (/Transcript style validation failed/i.test(message)) return "style_validation";
  if (/stale workflow|timed? ?out|timeout|network|fetch failed|ECONN(?:RESET|REFUSED)|HTTP\s+5\d\d|(?:failed|error):\s+5\d\d/i.test(message)) {
    return "transient";
  }
  return "permanent";
}

function workflowFailureTypeValue(value: Maybe<string>): WorkflowFailureType | undefined {
  return value === "container_capacity" || value === "youtube_auth" || value === "style_validation" ||
    value === "transient" || value === "permanent"
    ? value
    : undefined;
}

function workflowFailureRetryMaxAttempts(env: Env, failureType: WorkflowFailureType) {
  if (failureType === "container_capacity" || failureType === "transient") {
    return boundedNonNegativeInteger(env.TRANSIENT_FAILURE_RETRY_MAX_ATTEMPTS, 12, 100);
  }
  if (failureType === "youtube_auth") return boundedNonNegativeInteger(env.YOUTUBE_AUTH_RETRY_MAX_ATTEMPTS, 3, 20);
  if (failureType === "style_validation") return boundedNonNegativeInteger(env.STYLE_VALIDATION_RETRY_MAX_ATTEMPTS, 1, 10);
  return 0;
}

async function availableWorkflowSlots(env: Env) {
  const limit = boundedNonNegativeInteger(env.WORKFLOW_ACTIVE_LIMIT, 2, 20);
  if (limit <= 0) return 0;
  const row = await env.DB.prepare(
    `SELECT COUNT(*) AS count FROM videos
     WHERE ghost_post_id IS NULL AND status IN ('queued', 'running', 'metadata')
       AND updated_at > datetime('now', '-6 hours')`,
  ).first<{ count: number }>();
  return Math.max(0, limit - Number(row?.count || 0));
}

async function hasReusableAudio(env: Env, videoId: string) {
  const manifest = await env.ASSETS.head(audioSegmentManifestKey(videoId));
  if (manifest) return true;
  return Boolean(await env.ASSETS.head(`audio/${videoId}.mp3`));
}

function boundedNonNegativeInteger(value: Maybe<string>, fallback: number, maximum: number) {
  if (value === null || value === undefined || value.trim() === "") return fallback;
  const configured = Number(value);
  if (!Number.isFinite(configured)) return fallback;
  return Math.max(0, Math.min(maximum, Math.floor(configured)));
}

function transientFailureRetryMinutes(env: Env) {
  const configured = Number(env.TRANSIENT_FAILURE_RETRY_MINUTES || "");
  return Number.isFinite(configured) && configured > 0 ? configured : 20;
}

function transientFailureRetryLimit(env: Env) {
  if (!env.TRANSIENT_FAILURE_RETRY_LIMIT?.trim()) return 2;
  const configured = Number(env.TRANSIENT_FAILURE_RETRY_LIMIT);
  if (!Number.isFinite(configured)) return 2;
  return Math.max(0, Math.min(5, Math.floor(configured)));
}

function sqlTimestamp(date: Date) {
  return date.toISOString().replace("T", " ").slice(0, 19);
}

async function resolveChannel(channel: string, env: Env): Promise<{ channelId: string; title?: string }> {
  if (/^UC[\w-]{20,}$/.test(channel)) return { channelId: channel };

  const cached = await env.DB.prepare("SELECT channel_id, title FROM channels WHERE channel_key = ?")
    .bind(channel)
    .first<{ channel_id: string; title: string | null }>();
  if (cached?.channel_id) return { channelId: cached.channel_id, title: cached.title ?? undefined };

  const handle = channel.startsWith("@") ? channel : `@${channel}`;
  const response = await fetch(`https://www.youtube.com/${handle}`, {
    headers: { "User-Agent": "Mozilla/5.0 scribe-automation" },
  });
  if (!response.ok) throw new Error(`Could not resolve YouTube channel ${channel}: ${response.status}`);

  const html = await response.text();
  const channelId =
    matchFirst(html, /"channelId":"([^"]+)"/) ||
    matchFirst(html, /<meta itemprop="channelId" content="([^"]+)"/) ||
    matchFirst(html, /"externalId":"([^"]+)"/);
  if (!channelId) throw new Error(`Could not find channel id for ${channel}`);

  const title =
    decodeHtml(matchFirst(html, /<meta property="og:title" content="([^"]+)"/)) ||
    decodeHtml(matchFirst(html, /<title>([^<]+)<\/title>/));

  return { channelId, title };
}

async function fetchChannelFeed(channelId: string): Promise<VideoPayload[]> {
  const response = await fetch(`https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(channelId)}`, {
    headers: { "User-Agent": "scribe-automation/0.1" },
  });
  if (!response.ok) throw new Error(`YouTube feed failed for ${channelId}: ${response.status}`);
  const xml = await response.text();
  const entries = [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map((match) => match[1]);

  return entries.map((entry) => {
    const videoId = xmlText(entry, "yt:videoId") || "";
    return {
      videoId,
      videoUrl: canonicalVideoUrl(videoId),
      title: xmlText(entry, "title"),
      description: xmlText(entry, "media:description"),
      channelId: xmlText(entry, "yt:channelId") || channelId,
      channelTitle: xmlText(entry, "name"),
      publishedAt: xmlText(entry, "published"),
      thumbnailUrl: matchFirst(entry, /<media:thumbnail[^>]+url="([^"]+)"/),
    };
  }).filter((entry) => entry.videoId);
}

async function enrichVideoMetadata(video: VideoPayload): Promise<VideoPayload> {
  const videoId = video.videoId;
  const oembed: Record<string, unknown> = await fetch(
    `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(canonicalVideoUrl(videoId))}`,
    { headers: { "User-Agent": "scribe-automation/0.1" } },
  ).then((response) => (response.ok ? response.json<Record<string, unknown>>() : {})).catch(() => ({}));

  return {
    ...video,
    videoUrl: canonicalVideoUrl(videoId),
    title: video.title || stringValue(oembed.title),
    channelTitle: video.channelTitle || stringValue(oembed.author_name),
    thumbnailUrl: await selectBestThumbnail(videoId, video.thumbnailUrl || stringValue(oembed.thumbnail_url)),
  };
}

async function extractAudioToR2(env: Env, video: VideoPayload): Promise<AudioArtifactResult> {
  const existingSegments = await loadAudioSegmentManifest(env, video.videoId);
  if (existingSegments) return existingSegments;

  const key = `audio/${video.videoId}.mp3`;
  const existing = await env.ASSETS.head(key);
  if (existing) {
    await upsertArtifact(env, video.videoId, "audio", key, existing.size, "audio/mpeg");
    return { key, bytes: existing.size, contentType: "audio/mpeg", format: "mp3" };
  }

  const durationSeconds = await probeAudioDuration(env, video).catch((error) => {
    console.warn("Audio duration probe failed; falling back to full-file extraction", error);
    return undefined;
  });
  const segmentThresholdSeconds = Number(env.AUDIO_EXTRACT_SEGMENT_THRESHOLD_SECONDS || "") || 20 * 60;
  if (durationSeconds && durationSeconds > segmentThresholdSeconds) {
    return extractAudioSegmentsToR2(env, video, durationSeconds);
  }

  const audio = await fetchExtractedAudio(env, video);
  const bytes = audio.data.byteLength;
  await env.ASSETS.put(key, audio.data, {
    httpMetadata: { contentType: audio.contentType },
    customMetadata: {
      videoId: video.videoId,
      videoUrl: video.videoUrl,
      createdAt: new Date().toISOString(),
    },
  });
  await upsertArtifact(env, video.videoId, "audio", key, bytes, audio.contentType);
  return { key, bytes, contentType: audio.contentType, durationSeconds, format: audio.format };
}

async function probeAudioDuration(env: Env, video: VideoPayload): Promise<number | undefined> {
  const container = mediaExtractorContainer(env, video.videoId);
  const timeoutMs = Math.min(Number(env.AUDIO_EXTRACTION_TIMEOUT_MS || "") || 28 * 60 * 1000, 90 * 1000);
  const response = await container.fetch(
    new Request("http://media-extractor/probe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: video.videoUrl, videoId: video.videoId, youtubeCookies: youtubeCookies(env) }),
      signal: AbortSignal.timeout(timeoutMs),
    }),
  );
  if (!response.ok) throw new Error(`Audio probe failed: ${response.status} ${await response.text()}`);
  const payload = await response.json<Record<string, unknown>>();
  const duration = Number(payload.duration);
  return Number.isFinite(duration) && duration > 0 ? duration : undefined;
}

async function verifyYoutubeAuthentication(request: Request, env: Env, url: URL) {
  if (!youtubeCookies(env)) {
    return json({ ok: false, error: "YouTube cookies are not configured" }, 409);
  }

  const body: Record<string, unknown> = await request.json<Record<string, unknown>>().catch(() => ({}));
  const inputUrl = String(body.url ?? url.searchParams.get("url") ?? "");
  if (!inputUrl) return json({ ok: false, error: "url is required" }, 400);
  const videoId = extractVideoId(inputUrl);
  if (!videoId) return json({ ok: false, error: "could not determine YouTube video id" }, 400);

  try {
    const durationSeconds = await probeAudioDuration(env, {
      videoId,
      videoUrl: canonicalVideoUrl(videoId),
    });
    if (!durationSeconds) {
      return json({ ok: false, videoId, error: "YouTube probe did not return a duration" }, 502);
    }
    return json({ ok: true, videoId, durationSeconds, checkedAt: new Date().toISOString() });
  } catch (error) {
    const message = workflowFailureMessage(error);
    return json({
      ok: false,
      videoId,
      failureType: workflowFailureType(message),
      error: message,
      checkedAt: new Date().toISOString(),
    }, 502);
  }
}

async function fetchExtractedAudio(
  env: Env,
  video: VideoPayload,
  range?: { startSeconds: number; endSeconds: number },
): Promise<FetchedAudio> {
  const container = mediaExtractorContainer(env, video.videoId);
  const timeoutMs = Number(env.AUDIO_EXTRACTION_TIMEOUT_MS || "") || 28 * 60 * 1000;
  const segmentTimeoutMs = Number(env.AUDIO_EXTRACT_SEGMENT_TIMEOUT_MS || "") || Math.min(timeoutMs, 8 * 60 * 1000);
  const response = await container.fetch(
    new Request("http://media-extractor/extract", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        url: video.videoUrl,
        videoId: video.videoId,
        start: range?.startSeconds,
        end: range?.endSeconds,
        youtubeCookies: youtubeCookies(env),
      }),
      signal: AbortSignal.timeout(range ? segmentTimeoutMs : timeoutMs),
    }),
  );
  if (!response.ok || !response.body) {
    throw new Error(`Audio extraction failed: ${response.status} ${await response.text()}`);
  }
  const contentType = response.headers.get("Content-Type") || "audio/mpeg";
  const format = audioFormatFromResponse(response.headers.get("X-Audio-Format"), contentType);
  return { data: await response.arrayBuffer(), contentType, format };
}

async function extractAudioSegmentsToR2(
  env: Env,
  video: VideoPayload,
  durationSeconds: number,
): Promise<AudioArtifactResult> {
  const manifestKey = audioSegmentManifestKey(video.videoId);
  const segmentSeconds = Math.max(60, Number(env.AUDIO_EXTRACT_SEGMENT_SECONDS || "") || 5 * 60);
  const archived = await extractAudioSegmentArchiveToR2(env, video, durationSeconds, segmentSeconds).catch((error) => {
    if (env.AUDIO_EXTRACT_SEGMENT_FALLBACK === "1") {
      console.warn("Bulk audio segment extraction failed; falling back to per-segment extraction", error);
      return undefined;
    }
    throw error;
  });
  if (archived) return archived;

  const segments: AudioSegmentArtifact[] = [];

  for (let startSeconds = 0, index = 0; startSeconds < durationSeconds; startSeconds += segmentSeconds, index += 1) {
    const endSeconds = Math.min(durationSeconds, startSeconds + segmentSeconds);
    const existing = await findExistingAudioSegment(env, video.videoId, index);
    if (existing) {
      segments.push({
        key: existing.key,
        bytes: existing.size,
        contentType: existing.contentType,
        index,
        startSeconds,
        endSeconds,
        format: existing.format,
      });
      continue;
    }

    const audio = await fetchExtractedAudio(env, video, { startSeconds, endSeconds });
    const key = audioSegmentKey(video.videoId, index, audio.format);
    const bytes = audio.data.byteLength;
    await env.ASSETS.put(key, audio.data, {
      httpMetadata: { contentType: audio.contentType },
      customMetadata: {
        videoId: video.videoId,
        videoUrl: video.videoUrl,
        segmentIndex: String(index),
        startSeconds: String(startSeconds),
        endSeconds: String(endSeconds),
        format: audio.format,
        createdAt: new Date().toISOString(),
      },
    });
    await upsertArtifact(env, video.videoId, audioSegmentArtifactKind(index), key, bytes, audio.contentType);
    segments.push({ key, bytes, contentType: audio.contentType, index, startSeconds, endSeconds, format: audio.format });
  }

  const manifest: AudioArtifactResult = {
    key: manifestKey,
    bytes: undefined,
    contentType: "application/json; charset=utf-8",
    durationSeconds,
    format: segments[0]?.format || "mp3",
    segments,
  };
  const body = JSON.stringify({
    videoId: video.videoId,
    videoUrl: video.videoUrl,
    durationSeconds,
    format: manifest.format,
    segments,
  }, null, 2);
  await env.ASSETS.put(manifestKey, body, {
    httpMetadata: { contentType: "application/json; charset=utf-8" },
    customMetadata: {
      videoId: video.videoId,
      videoUrl: video.videoUrl,
      durationSeconds: String(durationSeconds),
      segmentSeconds: String(segmentSeconds),
      format: manifest.format || "mp3",
      createdAt: new Date().toISOString(),
    },
  });
  await upsertArtifact(env, video.videoId, "audio_manifest", manifestKey, body.length, "application/json; charset=utf-8");
  manifest.bytes = body.length;
  return manifest;
}

async function extractAudioSegmentArchiveToR2(
  env: Env,
  video: VideoPayload,
  durationSeconds: number,
  segmentSeconds: number,
): Promise<AudioArtifactResult | undefined> {
  const timeoutMs = Number(env.AUDIO_EXTRACTION_TIMEOUT_MS || "") || 28 * 60 * 1000;
  const container = mediaExtractorContainer(env, video.videoId);
  const response = await container.fetch(
    new Request("http://media-extractor/extract-segments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        url: video.videoUrl,
        videoId: video.videoId,
        segmentSeconds,
        youtubeCookies: youtubeCookies(env),
      }),
      signal: AbortSignal.timeout(timeoutMs),
    }),
  );
  if (!response.ok || !response.body) {
    throw new Error(`Bulk audio segment extraction failed: ${response.status} ${await response.text()}`);
  }

  const entries = parseTarArchive(await response.arrayBuffer());
  const manifestEntry = entries.get("manifest.json");
  if (!manifestEntry) throw new Error("Bulk audio segment archive did not include manifest.json");

  const decoder = new TextDecoder();
  const archiveManifest = recordValue(JSON.parse(decoder.decode(manifestEntry)));
  const rawSegments = Array.isArray(archiveManifest?.segments) ? archiveManifest.segments : [];
  const segments: AudioSegmentArtifact[] = [];

  for (const rawSegment of rawSegments) {
    const record = recordValue(rawSegment);
    if (!record) continue;
    const filename = stringValue(record.filename);
    const index = Number(record.index);
    const startSeconds = Number(record.startSeconds);
    const endSeconds = Number(record.endSeconds);
    const contentType = stringValue(record.contentType) || "audio/mpeg";
    const format = audioFormatValue(record.format) || audioFormatFromContentType(contentType) || "mp3";
    if (!filename || !Number.isInteger(index) || !Number.isFinite(startSeconds) || !Number.isFinite(endSeconds)) continue;
    const segmentBytes = entries.get(filename);
    if (!segmentBytes) throw new Error(`Bulk audio segment archive missing ${filename}`);

    const key = audioSegmentKey(video.videoId, index, format);
    await env.ASSETS.put(key, segmentBytes, {
      httpMetadata: { contentType },
      customMetadata: {
        videoId: video.videoId,
        videoUrl: video.videoUrl,
        segmentIndex: String(index),
        startSeconds: String(startSeconds),
        endSeconds: String(endSeconds),
        format,
        createdAt: new Date().toISOString(),
      },
    });
    await upsertArtifact(env, video.videoId, audioSegmentArtifactKind(index), key, segmentBytes.byteLength, contentType);
    segments.push({ key, bytes: segmentBytes.byteLength, contentType, index, startSeconds, endSeconds, format });
  }

  if (!segments.length) throw new Error("Bulk audio segment archive did not include usable segments");

  const manifestKey = audioSegmentManifestKey(video.videoId);
  const manifestDuration = Number(archiveManifest?.durationSeconds);
  const manifest: AudioArtifactResult = {
    key: manifestKey,
    contentType: "application/json; charset=utf-8",
    durationSeconds: Number.isFinite(manifestDuration) && manifestDuration > 0 ? manifestDuration : durationSeconds,
    format: segments[0]?.format || "mp3",
    segments,
  };
  const body = JSON.stringify({
    videoId: video.videoId,
    videoUrl: video.videoUrl,
    durationSeconds: manifest.durationSeconds,
    format: manifest.format,
    segmentSeconds,
    source: "bulk_archive",
    segments,
  }, null, 2);
  await env.ASSETS.put(manifestKey, body, {
    httpMetadata: { contentType: "application/json; charset=utf-8" },
    customMetadata: {
      videoId: video.videoId,
      videoUrl: video.videoUrl,
      durationSeconds: String(manifest.durationSeconds || durationSeconds),
      segmentSeconds: String(segmentSeconds),
      format: manifest.format || "mp3",
      createdAt: new Date().toISOString(),
    },
  });
  await upsertArtifact(env, video.videoId, "audio_manifest", manifestKey, body.length, "application/json; charset=utf-8");
  manifest.bytes = body.length;
  return manifest;
}

async function loadAudioSegmentManifest(env: Env, videoId: string): Promise<AudioArtifactResult | undefined> {
  const key = audioSegmentManifestKey(videoId);
  const existing = await env.ASSETS.get(key);
  if (!existing) return undefined;
  const payload = await existing.json<Record<string, unknown>>().catch(() => undefined);
  const rawSegments = Array.isArray(payload?.segments) ? payload.segments : [];
  const segments = rawSegments
    .map((segment): AudioSegmentArtifact | undefined => {
      const record = recordValue(segment);
      if (!record) return undefined;
      const key = stringValue(record.key);
      const index = Number(record.index);
      const startSeconds = Number(record.startSeconds);
      const endSeconds = Number(record.endSeconds);
      const contentType = stringValue(record.contentType) || "audio/mpeg";
      const format = audioFormatValue(record.format) || audioFormatFromContentType(contentType) || "mp3";
      if (!key || !Number.isInteger(index) || !Number.isFinite(startSeconds) || !Number.isFinite(endSeconds)) return undefined;
      return {
        key,
        bytes: Number(record.bytes) || undefined,
        contentType,
        index,
        startSeconds,
        endSeconds,
        format,
      };
    })
    .filter((segment): segment is AudioSegmentArtifact => Boolean(segment));
  if (!segments.length) return undefined;
  return {
    key,
    bytes: existing.size,
    contentType: "application/json; charset=utf-8",
    durationSeconds: Number(payload?.durationSeconds) || undefined,
    format: segments[0]?.format || "mp3",
    segments,
  };
}

function audioSegmentManifestKey(videoId: string) {
  return `audio/${videoId}.segments.json`;
}

function mediaExtractorContainer(env: Env, videoId: string) {
  const version = (env.MEDIA_EXTRACTOR_INSTANCE_VERSION || "").replace(/[^a-zA-Z0-9_-]/g, "");
  return getContainer(env.MEDIA_EXTRACTOR as never, version ? `${videoId}-${version}` : videoId);
}

function youtubeCookies(env: Env) {
  const encoded = env.YOUTUBE_COOKIES_BASE64?.trim();
  if (encoded) {
    try {
      const decoded = Buffer.from(encoded, "base64").toString("utf8").trim();
      if (decoded) return decoded;
    } catch {
      // Fall through to the legacy raw secret when the base64 value is invalid.
    }
  }
  return env.YOUTUBE_COOKIES?.trim() || undefined;
}

async function findExistingAudioSegment(env: Env, videoId: string, index: number) {
  for (const format of ["m4a", "mp3"] as AudioFormat[]) {
    const key = audioSegmentKey(videoId, index, format);
    const existing = await env.ASSETS.head(key);
    if (existing) {
      return {
        key,
        size: existing.size,
        contentType: audioContentTypeForFormat(format),
        format,
      };
    }
  }
  return undefined;
}

function audioSegmentKey(videoId: string, index: number, format: AudioFormat) {
  return `audio/${videoId}/segment-${String(index).padStart(3, "0")}.${format}`;
}

function audioSegmentArtifactKind(index: number) {
  return `audio_segment_${String(index).padStart(3, "0")}`;
}

function audioFormatValue(value: unknown): AudioFormat | undefined {
  return value === "m4a" || value === "mp3" ? value : undefined;
}

function audioFormatFromContentType(contentType: string): AudioFormat | undefined {
  return /audio\/(?:mp4|x-m4a|m4a)/i.test(contentType) ? "m4a" : /audio\/(?:mpeg|mp3)/i.test(contentType) ? "mp3" : undefined;
}

function audioFormatFromResponse(formatHeader: Maybe<string>, contentType: string): AudioFormat {
  return audioFormatValue(formatHeader) || audioFormatFromContentType(contentType) || "mp3";
}

function audioContentTypeForFormat(format: AudioFormat) {
  return format === "m4a" ? "audio/mp4" : "audio/mpeg";
}

function parseTarArchive(buffer: ArrayBuffer) {
  const entries = new Map<string, ArrayBuffer>();
  const bytes = new Uint8Array(buffer);
  const decoder = new TextDecoder();
  let offset = 0;

  while (offset + 512 <= bytes.length) {
    const header = bytes.slice(offset, offset + 512);
    if (header.every((value) => value === 0)) break;

    const name = tarString(decoder.decode(header.slice(0, 100)));
    const prefix = tarString(decoder.decode(header.slice(345, 500)));
    const path = prefix ? `${prefix}/${name}` : name;
    const sizeText = tarString(decoder.decode(header.slice(124, 136))).trim();
    const size = Number.parseInt(sizeText || "0", 8);
    if (!path || !Number.isFinite(size) || size < 0) break;

    const dataStart = offset + 512;
    const dataEnd = dataStart + size;
    entries.set(path, buffer.slice(dataStart, dataEnd));
    offset = dataStart + Math.ceil(size / 512) * 512;
  }

  return entries;
}

function tarString(value: string) {
  return value.replace(/\0.*$/s, "").trim();
}

async function transcribeAudio(env: Env, videoId: string, audio: AudioArtifactResult, glossary: GlossaryResult) {
  const transcriptKey = `transcripts/${videoId}.txt`;
  const vttKey = `transcripts/${videoId}.vtt`;
  const requiresTiming = Boolean(audio.segments?.length);
  if (env.REUSE_EXISTING_TRANSCRIPTS !== "0") {
    const existing = await env.ASSETS.get(transcriptKey);
    if (existing) {
      const text = await existing.text();
      if (text.trim()) {
        const existingVtt = await env.ASSETS.get(vttKey);
        const vttText = existingVtt ? await existingVtt.text() : undefined;
        if (vttText || !requiresTiming) {
          await upsertArtifact(env, videoId, "transcript", transcriptKey, text.length, "text/plain; charset=utf-8");
          if (vttText) await upsertArtifact(env, videoId, "vtt", vttKey, vttText.length, "text/vtt; charset=utf-8");
          return { key: transcriptKey, text, vttKey: vttText ? vttKey : undefined, vttText };
        }
        console.warn(`Existing transcript ${transcriptKey} has no VTT; retranscribing segmented audio for timing metadata`);
      }
    }
  }

  const hintTitles = (glossary.trackHints || []).map(hint => (glossary.references || [])
    .find(ref => ref.kind === "track" && catalogKey(ref.name) === catalogKey(hint))?.name || hint);
  const prompt = makeWhisperInitialPrompt([
    ...(glossary.creditedArtists || []).slice(0, 1), ...(glossary.inferredAlbum ? [glossary.inferredAlbum] : []),
    ...hintTitles, ...glossary.terms,
  ]);
  const texts: string[] = [];
  const vtts: string[] = [];

  if (audio.segments?.length) {
    for (const segment of audio.segments) {
      const object = await env.ASSETS.get(segment.key);
      if (!object) throw new Error(`Missing audio segment object: ${segment.key}`);
      const response = await runWhisper(env, await object.arrayBuffer(), whisperPromptForSegment(prompt, texts));
      const text = stringValue(response.text);
      if (text) texts.push(text.trim());
      const vtt = stringValue(response.vtt);
      if (vtt) vtts.push(offsetVttTimestamps(vtt.trim(), segment.startSeconds));
    }
  } else {
    const object = await env.ASSETS.get(audio.key);
    if (!object) throw new Error(`Missing audio object: ${audio.key}`);
    const audioBytes = await object.arrayBuffer();
    const chunkBytes = Number(env.AUDIO_CHUNK_BYTES || "") || 6 * 1024 * 1024;
    const chunks = splitArrayBuffer(audioBytes, chunkBytes);

    for (const chunk of chunks) {
      const response = await runWhisper(env, chunk, whisperPromptForSegment(prompt, texts));
      const text = stringValue(response.text);
      if (text) texts.push(text.trim());
      const vtt = stringValue(response.vtt);
      if (vtt) vtts.push(vtt.trim());
    }
  }

  const transcript = texts.join("\n\n").trim() + "\n";
  await env.ASSETS.put(transcriptKey, transcript, {
    httpMetadata: { contentType: "text/plain; charset=utf-8" },
    customMetadata: { videoId, source: "workers-ai" },
  });
  await upsertArtifact(env, videoId, "transcript", transcriptKey, transcript.length, "text/plain; charset=utf-8");

  const vtt = vtts.length ? vtts.join("\n\n").trim() + "\n" : undefined;
  if (vtt) {
    await env.ASSETS.put(vttKey, vtt, {
      httpMetadata: { contentType: "text/vtt; charset=utf-8" },
      customMetadata: { videoId, source: "workers-ai" },
    });
    await upsertArtifact(env, videoId, "vtt", vttKey, vtt.length, "text/vtt; charset=utf-8");
  }

  return { key: transcriptKey, text: transcript, vttKey: vtt ? vttKey : undefined, vttText: vtt };
}

async function runWhisper(env: Env, audio: ArrayBuffer, prompt: string) {
  const model = env.WHISPER_MODEL || "@cf/openai/whisper-large-v3-turbo";
  const input = {
    audio: Buffer.from(audio).toString("base64"),
    task: "transcribe",
    language: "en",
    initial_prompt: prompt || undefined,
  };
  // Through the lg-media AI Gateway for one view of all AI usage; never let the gateway block a transcript.
  try {
    return await (env.AI as any).run(model, input, { gateway: { id: "lg-media", metadata: { worker: "scribe-automation" } } });
  } catch (error) {
    console.warn(`Whisper via AI Gateway failed (${String(error).slice(0, 160)}); retrying without the gateway`);
    return env.AI.run(model, input);
  }
}

function whisperPromptForSegment(basePrompt: string, previousTexts: string[]) {
  const previous = previousTexts.at(-1);
  if (!previous) return basePrompt;
  const context = previous.slice(-700);
  return [basePrompt, context ? `Previous transcript context: ${context}` : ""].filter(Boolean).join("\n\n");
}

function offsetVttTimestamps(vttText: string, offsetSeconds: number) {
  if (!offsetSeconds) return vttText;
  return vttText
    .split(/\r?\n/)
    .map((line) => line.replace(
      /^([0-9:.]+)\s+-->\s+([0-9:.]+)(.*)$/,
      (_match, start: string, end: string, suffix: string) => {
        const startSeconds = vttTimestampToSeconds(start);
        const endSeconds = vttTimestampToSeconds(end);
        if (startSeconds === undefined || endSeconds === undefined) return line;
        return `${formatVttSeconds(startSeconds + offsetSeconds)} --> ${formatVttSeconds(endSeconds + offsetSeconds)}${suffix}`;
      },
    ))
    .join("\n");
}

type CorrectionReply = {
  patches: EntityCorrectionPatch[];
  pairs?: unknown;
  creditMentions?: unknown;
  artists: unknown[];
  truncated: boolean;
};
type CorrectionPass = { reply?: CorrectionReply; attempts: number; cached: boolean };
type CorrectionEvidence = { primary: CorrectionPass; credit?: CorrectionPass };

async function correctTranscriptIfEnabled(
  env: Env,
  metadata: VideoPayload,
  transcriptText: string,
  glossary: GlossaryResult,
) {
  const enabled = env.ENABLE_TRANSCRIPT_CORRECTION !== "0" && Boolean(env.OPENROUTER_API_KEY);
  if (!enabled) return { key: undefined, text: transcriptText, skipped: true };

  const model = env.TRANSCRIPT_CORRECTION_MODEL || "google/gemini-2.5-flash-lite";
  const patchModel = env.TRANSCRIPT_CORRECTION_PATCH_MODEL || model;
  const existing = await loadExistingCorrectedTranscript(env, metadata.videoId, transcriptText);
  if (existing) return existing;

  const configuredLimit = Number(env.TRANSCRIPT_CORRECTION_MAX_WORDS);
  const maxWords =
    configuredLimit > 0 && Number.isFinite(configuredLimit) ? Math.max(1, Math.floor(configuredLimit)) : 4500;
  const sections = correctionSections(transcriptText, maxWords);
  const references = glossary.references || [];
  const linked = references.filter((ref) => ref.origin === "linked_ranked_list");
  const ordinary = linked.length
    ? { ...glossary, references: references.filter((ref) => ref.origin !== "linked_ranked_list") }
    : glossary;
  const independentNames = new Set(
    (ordinary.references || []).flatMap((ref) => [ref.name, ref.artist || ""]).map(catalogKey),
  );
  const exclusiveNames = new Set(
    linked
      .flatMap((ref) => [ref.name, ref.artist || ""])
      .map(catalogKey)
      .filter((name) => name && !independentNames.has(name)),
  );
  const checkCredits = references.some(
    (ref) =>
      ref.kind !== "artist" &&
      ["video_review", "video_roundup", "video_album_list", "linked_ranked_list"].includes(ref.origin),
  );
  const evidence: CorrectionEvidence[] = [];
  // At most two sections are in flight, with one primary and one applicable credit request per section.
  for (let i = 0; i < sections.length; i += 2) {
    const batch = await Promise.all(
      sections.slice(i, i + 2).map(async (section) => {
        const passage = transcriptText.slice(section.start, section.end);
        const [primary, credit] = await Promise.all([
          fetchCorrectionPass(env, metadata, passage, ordinary, patchModel, false, section, sections.length > 1),
          checkCredits
            ? fetchCorrectionPass(env, metadata, passage, glossary, patchModel, true, section, sections.length > 1)
            : undefined,
        ]);
        return { primary, credit };
      }),
    );
    evidence.push(...batch);
  }

  const budget = { pairs: catalogPairQueryBudget(), artistRequestsLeft: 4 };
  const results: Awaited<ReturnType<typeof correctEntitySection>>[] = [];
  for (const [i, section] of sections.entries()) {
    results.push(
      await correctEntitySection(
        env,
        metadata,
        transcriptText.slice(section.start, section.end),
        ordinary,
        linked,
        exclusiveNames,
        evidence[i],
        budget,
        sections.length > 1,
      ),
    );
  }

  const bySection = <T,>(read: (r: (typeof results)[number]) => readonly T[]) =>
    results.flatMap((result, i) =>
      read(result).map((item) => (sections.length === 1 ? item : { ...item, section: i + 1 })),
    );
  const stage = <T extends { offset: number }>(
    read: (r: (typeof results)[number]) => { inputLength: number; applied: readonly T[] },
  ) => wholeTranscriptEdits(results.map(read));
  const status = (pass: CorrectionPass | undefined) =>
    !pass ? "skipped" : !pass.reply ? "error" : pass.reply.truncated ? "truncated" : "completed";
  const coverage = sections.map((section, i) => ({
    section: i + 1,
    start: section.start,
    end: section.end,
    words: section.words,
    primary: status(evidence[i].primary),
    primaryAttempts: evidence[i].primary.attempts,
    primaryCached: evidence[i].primary.cached,
    credit: status(evidence[i].credit),
    creditAttempts: evidence[i].credit?.attempts || 0,
    creditCached: evidence[i].credit?.cached || false,
  }));
  const modelStatus = coverage.every((c) => c.primary === "completed")
    ? "completed"
    : coverage.every((c) => c.primary === "error")
      ? "error"
      : "partial";
  const creditPassStatus = !checkCredits
    ? "skipped"
    : coverage.every((c) => c.credit === "completed")
      ? "completed"
      : coverage.every((c) => c.credit === "error")
        ? "unavailable"
        : "partial";
  const incomplete = modelStatus !== "completed" || (checkCredits && creditPassStatus !== "completed");
  const parts = results.map((r) => r.text);
  const boundary =
    parts.length > 1 && linked.length
      ? correctSectionBoundaries(parts, (passage) => applyRankedMentions(passage, linked, []))
      : { text: parts.join(""), applied: [] };
  const result = {
    text: boundary.text,
    applied: bySection((r) => r.legacy.applied),
    rejected: bySection((r) => r.legacy.rejected),
  };
  const catalog = {
    sources: glossary.sources,
    referenceCount: references.length,
    creditPassStatus,
    discovered: stage((r) => r.discovered),
    unresolved: bySection((r) => r.discovered.unresolved),
    abbreviations: stage((r) => r.abbreviated),
    proposed: stage((r) => r.catalog),
    contextual: stage((r) => r.contextual),
    cited: stage((r) => r.cited),
    rejectedCitations: bySection((r) => r.cited.rejected),
    artistLookups: stage((r) => r.artistLookups),
    unresolvedArtists: bySection((r) => r.artistLookups.unresolved),
    artistRequests: 4 - budget.artistRequestsLeft,
    creditAlignment: stage((r) => r.aligned),
    tracklist: stage((r) => r.tracks),
    releaseMentions: stage((r) => r.releases),
    ranked: stage((r) => r.ranked),
    rankedBoundary: boundary.applied,
  };
  const fromCatalog = [
    catalog.discovered,
    catalog.abbreviations,
    catalog.proposed,
    catalog.contextual,
    catalog.cited,
    catalog.artistLookups,
    catalog.creditAlignment,
    catalog.tracklist,
    catalog.releaseMentions,
    catalog.ranked,
    catalog.rankedBoundary,
  ].some((edits) => edits.length);
  const source = fromCatalog
    ? "catalog_verified_corrections"
    : result.applied.length
      ? result.applied.every((patch) => patch.source === "editor_verified_artist")
        ? "editor_verified_artist"
        : "openrouter_patch"
      : modelStatus === "error"
        ? "openrouter_patch_error_fallback"
        : incomplete
          ? "openrouter_patch_partial"
          : "openrouter_patch_noop";
  await storeCorrectionPatchAudit(env, metadata.videoId, result, patchModel, source, modelStatus, {
    ...(sections.length > 1
      ? {
          wordCount: sections.reduce((sum, s) => sum + s.words, 0),
          maxCorrectionWords: maxWords,
          maxSectionWords: Math.min(maxWords, 1000),
          coverage: {
            sections: coverage,
            primaryCompletedWords: coverage.reduce((sum, c) => sum + (c.primary === "completed" ? c.words : 0), 0),
            creditCompletedWords: coverage.reduce((sum, c) => sum + (c.credit === "completed" ? c.words : 0), 0),
          },
        }
      : {}),
    catalog,
  });
  const key = await storeCorrectedTranscript(
    env,
    metadata.videoId,
    result.text,
    patchModel,
    source,
    transcriptText,
    incomplete,
  );
  return {
    key,
    text: result.text,
    skipped: false,
    patchApplied: fromCatalog || result.applied.length > 0,
    patchSkipped: false,
    patchErrorFallback: incomplete,
  };
}

async function correctEntitySection(
  env: Env,
  metadata: VideoPayload,
  text: string,
  glossary: GlossaryResult,
  linked: MusicReference[],
  exclusiveNames: Set<string>,
  evidence: CorrectionEvidence,
  budget: { pairs: ReturnType<typeof catalogPairQueryBudget>; artistRequestsLeft: number },
  sectioned: boolean,
) {
  const primary = evidence.primary.reply,
    credit = evidence.credit?.reply;
  const references = glossary.references || [];
  const inSection = (patch: EntityCorrectionPatch) => !sectioned || text.includes(patch.find);
  const general = (name: unknown) => {
    if (!exclusiveNames.size || typeof name !== "string") return true;
    const normalized = " " + catalogKey(name) + " ";
    return !Array.from(exclusiveNames).some((term) => normalized.includes(" " + term + " "));
  };
  const proposed = (primary?.patches || []).filter(inSection);
  const supplemental = (credit?.patches || []).filter(inSection);
  const modelPatches = proposed.filter((p) => general(p.replace));
  const pairs = arrayOfRecords(primary?.pairs).filter((p) => general(p.artist) && general(p.title));
  const discovered = await verifyTranscriptCatalogPairs(text, pairs, env, budget.pairs);
  const abbreviated = applyPairedCatalogAbbreviations(discovered.text, glossary.inferredArtist, references);
  const originalSources = references.filter(
    (ref) => !["video_album_list", "earlier_video_review", "artist_release_page"].includes(ref.origin),
  );
  const catalog = applyCatalogPatchProposals(abbreviated.text, modelPatches, originalSources);
  const contextual = applyContextualEntityCorrections(catalog.text, originalSources);
  const credited = editorVerifiedArtistPatches(contextual.text, glossary.creditedArtists || []);
  const scoped = [...discovered.applied, ...abbreviated.applied, ...catalog.applied, ...contextual.applied];
  const scopedProposals = new Set(
    scoped.map((edit) => edit.find.trim().toLowerCase() + "\n" + edit.replace.trim().toLowerCase()),
  );
  const patches = !primary
    ? credited
    : [
        ...credited,
        ...deterministicEntityCorrectionPatches(contextual.text, glossary),
        ...modelPatches.filter(
          (patch) => !scopedProposals.has(patch.find.toLowerCase() + "\n" + patch.replace.toLowerCase()),
        ),
      ];
  const legacy = applyEntityCorrectionPatches(contextual.text, patches, glossary);
  const cited = applyCitedMentions(legacy.text, credit?.creditMentions, references);
  const artists = arrayOfRecords(credit?.artists).filter((p) => general(p.artist));
  const artistLookups = await verifyTranscriptArtistLookups(cited.text, [...legacy.rejected, ...artists], env, {
    title: metadata.title,
    knownArtists: references.filter((ref) => ref.kind === "artist").map((ref) => ref.name),
    maxRequests: budget.artistRequestsLeft,
  });
  budget.artistRequestsLeft -= artistLookups.requests;
  const verifiedProposals = [...modelPatches, ...supplemental.filter((p) => general(p.replace))];
  const aligned = applyCreditAlignment(artistLookups.text, references, glossary.trackHints || [], verifiedProposals);
  const artistTracks = references
    .filter((ref) => ref.origin === "artist_release_page" && ref.kind === "track")
    .map((ref) => ref.name);
  const reviewedRelease = glossary.musicbrainzReleases.find(
    (release) =>
      glossary.inferredAlbum &&
      typeof release.title === "string" &&
      catalogKey(release.title) === catalogKey(glossary.inferredAlbum),
  );
  const tracklist = artistTracks.length ? artistTracks : arrayOfStrings(reviewedRelease?.tracks);
  const tracks = applyTracklistMentions(aligned.text, tracklist, verifiedProposals);
  const releases = applyReleaseMentions(tracks.text, references);
  const rankedCitations = arrayOfRecords(credit?.creditMentions).flatMap((c) => {
    if (
      typeof c.name !== "string" ||
      typeof c.find !== "string" ||
      typeof c.context !== "string" ||
      !c.find ||
      !c.context.includes(c.find) ||
      !text.includes(c.context) ||
      text.indexOf(c.context) !== text.lastIndexOf(c.context)
    )
      return [];
    return [{ find: c.find, replace: c.name }];
  });
  const ranked = applyRankedMentions(releases.text, linked, [...proposed, ...supplemental, ...rankedCitations]);
  const auditStage = <T,>(input: string, applied: T[]) => ({ inputLength: input.length, applied });
  return {
    text: ranked.text,
    legacy: { applied: legacy.applied, rejected: legacy.rejected },
    discovered: { ...auditStage(text, discovered.applied), unresolved: discovered.unresolved },
    abbreviated: auditStage(discovered.text, abbreviated.applied),
    catalog: auditStage(abbreviated.text, catalog.applied),
    contextual: auditStage(catalog.text, contextual.applied),
    cited: { ...auditStage(legacy.text, cited.applied), rejected: cited.rejected },
    artistLookups: { ...auditStage(cited.text, artistLookups.applied), unresolved: artistLookups.unresolved },
    aligned: auditStage(artistLookups.text, aligned.applied),
    tracks: auditStage(aligned.text, tracks.applied),
    releases: auditStage(tracks.text, releases.applied),
    ranked: auditStage(releases.text, ranked.applied),
  };
}

class CorrectionRequestError extends Error {
  readonly status: number;
  readonly retryAfterMs: number;
  constructor(response: Response) {
    super(`OpenRouter entity correction failed with HTTP ${response.status}`);
    this.status = response.status;
    const retry = response.headers.get("Retry-After");
    this.retryAfterMs = !retry
      ? 500
      : /^\d+$/.test(retry)
        ? Number(retry) * 1000
        : Math.max(0, Date.parse(retry) - Date.now()) || 500;
  }
}

async function fetchCorrectionPass(
  env: Env,
  metadata: VideoPayload,
  text: string,
  glossary: GlossaryResult,
  model: string,
  credited: boolean,
  section: CorrectionSection,
  sectioned: boolean,
): Promise<CorrectionPass> {
  const hasRanked = glossary.references?.some((ref) => ref.origin === "linked_ranked_list");
  const rankedOnly =
    sectioned &&
    credited &&
    hasRanked &&
    !glossary.references?.some(
      (ref) => ref.kind !== "artist" && ["video_review", "video_roundup", "video_album_list"].includes(ref.origin),
    );
  const limits = sectioned
    ? ` For this section, return compact JSON. Include only substantive changed proper-name spellings. Never list an unchanged spelling, casing-only difference, repeated copy of a proposal, general prose edit, or a correctly spoken credit. Give at most the 20 highest-confidence changes across the whole response. If there are none, return {"patches":[]}. Use short find/replace strings. Omit explanations. Return at most three artist/work pairs and only when their spelling needs verification.`
    : "";
  const prompt = rankedOnly
    ? `This video discusses the following independently verified music ranking. Look only for a misspelled performer or track actually mentioned in the editable passage. Use the numbered credits as spelling evidence. Preserve a partial spoken name, articles and every other spoken word. Return only {"patches":[{"find":"short exact substring","replace":"corrected spelling","confidence":0.95}]}, at most 20 distinct changed names. Omit unchanged and casing-only names, explanations, artists, pairs and creditMentions. Do not quote full sentences.

Video: ${metadata.title || metadata.videoId}
Ranked music credits (rank | performer | track):
${(glossary.references || [])
  .filter((r) => r.origin === "linked_ranked_list" && r.kind === "track")
  .slice(0, 160)
  .map((r) => [r.rank, r.artist, r.name].join(" | "))
  .join("\n")}

<transcript>
${text}
</transcript>`
    : buildEntityPatchPrompt(metadata, glossary, text, credited);
  const body = JSON.stringify({
    model,
    temperature: 0,
    max_tokens: Math.min(Number(env.TRANSCRIPT_CORRECTION_MAX_OUTPUT_TOKENS || "") || 6000, 6000),
    messages: [
      {
        role: "system",
        content: `You identify only local entity correction patches for a music criticism transcript. Return JSON only. Do not return a rewritten transcript. Each patch must contain an exact substring from the transcript and its corrected replacement. Correct only artist names, album titles, track/song titles, labels, people, publications, places, and related proper nouns.

The Needle Drop transcript correction rules (${STYLE_GUIDE_VERSION}):
${styleGuideBullets(TRANSCRIPT_ENTITY_CORRECTION_RULES)}

Never add title quotes, italic markers, bold markers, Markdown, or HTML. Presentation styling is applied later by the Ghost renderer. Do not add, remove, duplicate, reorder, summarize, or rewrite spoken words.${limits}`,
      },
      { role: "user", content: sectionPromptContext(section) + prompt },
    ],
  });
  const endpoint = env.OPENROUTER_API_URL || "https://openrouter.ai/api/v1/chat/completions";
  const key =
    sectioned && env.REUSE_EXISTING_TRANSCRIPTS !== "0"
      ? `transcripts/${metadata.videoId}/entity-sections/v1/${await transcriptDigest(endpoint + "\n" + body)}.json`
      : undefined;
  if (key) {
    try {
      const checkpoint = await env.ASSETS.get(key);
      if (checkpoint) {
        const saved = JSON.parse(await checkpoint.text()) as CorrectionReply;
        if (saved.truncated === false && Array.isArray(saved.patches) && Array.isArray(saved.artists))
          return { reply: saved, attempts: 0, cached: true };
      }
    } catch (error) {
      console.warn("Could not read entity correction checkpoint", error);
    }
  }

  let attempts = 0;
  let recovered: CorrectionReply | undefined;
  const limit = sectioned ? 2 : 1;
  while (attempts < limit) {
    attempts++;
    try {
      const reply = await requestEntityCorrectionPatches(env, endpoint, body);
      if (sectioned) {
        const surface = (s: string) => s.normalize("NFC").replace(/[‘’]/g, "'").toLowerCase();
        reply.patches = reply.patches
          .filter((p) => surface(p.find) !== surface(p.replace) && text.includes(p.find))
          .slice(0, 20);
        if (Array.isArray(reply.pairs)) reply.pairs = reply.pairs.slice(0, 3);
      }
      if (reply.truncated) {
        // The validator salvages complete entries. Keep that evidence if the retry also fails.
        recovered ??= reply;
        continue;
      }
      if (key) {
        try {
          await env.ASSETS.put(key, JSON.stringify(reply), {
            httpMetadata: { contentType: "application/json; charset=utf-8" },
          });
        } catch (error) {
          console.warn("Could not checkpoint completed entity corrections", error);
        }
      }
      return { reply, attempts, cached: false };
    } catch (error) {
      console.warn("Entity correction request failed; preserving available section evidence", error);
      if (error instanceof CorrectionRequestError) {
        if ((error.status < 500 && ![408, 425, 429].includes(error.status)) || error.retryAfterMs > 30000) break;
        if (attempts < limit) await new Promise((resolve) => setTimeout(resolve, error.retryAfterMs));
      }
    }
  }
  return { reply: recovered, attempts, cached: false };
}

async function requestEntityCorrectionPatches(env: Env, endpoint: string, body: string): Promise<CorrectionReply> {
  const response = await openRouterFetch(env, {
    method: "POST",
    headers: openRouterHeaders(env),
    signal: AbortSignal.timeout(openRouterRequestTimeoutMs(env)),
    body,
  });
  if (!response.ok) throw new CorrectionRequestError(response);
  const payload = await response.json<Record<string, unknown>>();
  const truncated = arrayOfRecords(payload.choices)[0]?.finish_reason === "length";
  const parsed = readTranscriptPatchResponse(extractOpenRouterText(payload), truncated);
  const record = recordValue(parsed);
  if (
    !Array.isArray(parsed) &&
    ![record?.patches, record?.pairs, record?.creditMentions, record?.artists].some(Array.isArray)
  )
    throw new Error("Entity correction response has no recognized proposal arrays");
  return {
    patches: parseEntityCorrectionPatches(parsed),
    pairs: record?.pairs,
    creditMentions: record?.creditMentions,
    artists: Array.isArray(record?.artists) ? record.artists.slice(0, 8) : [],
    truncated,
  };
}

async function loadExistingCorrectedTranscript(env: Env, videoId: string, transcriptText: string) {
  if (env.REUSE_EXISTING_TRANSCRIPTS === "0") return undefined;
  const key = `transcripts/${videoId}.corrected.txt`;
  const existing = await env.ASSETS.get(key);
  if (!existing) return undefined;
  if (existing.customMetadata?.correctionCoverage === "incomplete" ||
      existing.customMetadata?.source === "openrouter_patch_skipped_long_transcript") return undefined;
  const text = await existing.text();
  if (!text.trim()) return undefined;
  const sourceHash = existing.customMetadata?.sourceSha256;
  if (sourceHash ? sourceHash !== await transcriptDigest(transcriptText) : !correctionPreservesTranscriptShape(text, transcriptText)) return undefined;
  await upsertArtifact(env, videoId, "corrected_transcript", key, text.length, "text/plain; charset=utf-8");
  return { key, text, skipped: false, reused: true };
}

async function restoreTranscriptPunctuationIfEnabled(
  env: Env,
  metadata: VideoPayload,
  transcriptText: string,
  glossary: GlossaryResult,
) {
  const enabled = env.ENABLE_TRANSCRIPT_PUNCTUATION !== "0" && Boolean(env.OPENROUTER_API_KEY);
  const model = env.TRANSCRIPT_PUNCTUATION_MODEL || env.TRANSCRIPT_FORMATTING_MODEL || "google/gemini-2.5-flash-lite";
  const before = transcriptPunctuationStats(transcriptText);

  if (!enabled) {
    await storePunctuationAudit(env, metadata.videoId, model, "disabled", { before });
    return { key: undefined, text: transcriptText, skipped: true };
  }

  const existing = await loadExistingPunctuatedTranscript(env, metadata.videoId, transcriptText);
  if (existing) return existing;

  if (!needsPunctuationRepair(before)) {
    await storePunctuationAudit(env, metadata.videoId, model, "not_needed", { before });
    return { key: undefined, text: transcriptText, skipped: true, notNeeded: true };
  }

  const wordCount = transcriptWords(transcriptText).length;
  const maxWords = Number(env.TRANSCRIPT_PUNCTUATION_MAX_WORDS || "") || 5000;
  if (wordCount > maxWords) {
    await storePunctuationAudit(env, metadata.videoId, model, "skipped_long_transcript", { before, wordCount, maxWords });
    return { key: undefined, text: transcriptText, skipped: true, skippedLong: true };
  }

  let lastAttempt: Record<string, unknown> | undefined;
  const attemptAudits: Record<string, unknown>[] = [];
  const attempts = Math.max(1, Math.min(3, Number(env.TRANSCRIPT_PUNCTUATION_ATTEMPTS || "") || 2));
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const retryContext = lastAttempt ? punctuationRetryContext(lastAttempt) : undefined;
    const punctuated = await requestPunctuationRestoration(env, metadata, glossary, transcriptText, model, retryContext);
    const after = transcriptPunctuationStats(punctuated);
    const validation = punctuationValidationSummary(punctuated, transcriptText);
    const forbiddenOutput = hasForbiddenPunctuationOutput(punctuated);
    const attemptAudit = { attempt, after, validation, forbiddenOutput };
    attemptAudits.push(attemptAudit);

    if (validation.preserved && !forbiddenOutput) {
      if (!punctuationRepairImproved(before, after)) {
        await storePunctuationAudit(env, metadata.videoId, model, "not_improved_fallback", { before, attempts: attemptAudits });
        return { key: undefined, text: transcriptText, skipped: true, notImprovedFallback: true };
      }

      const key = await storePunctuatedTranscript(env, metadata.videoId, punctuated, model, "openrouter_punctuation");
      await storePunctuationAudit(env, metadata.videoId, model, "openrouter_punctuation", { before, after, key, attempts: attemptAudits });
      return { key, text: punctuated, skipped: false };
    }

    lastAttempt = attemptAudit;
  }

  await storePunctuationAudit(env, metadata.videoId, model, "validation_fallback", { before, attempts: attemptAudits });
  return { key: undefined, text: transcriptText, skipped: true, validationFallback: true };
}

async function loadExistingPunctuatedTranscript(env: Env, videoId: string, transcriptText: string) {
  if (env.REUSE_EXISTING_TRANSCRIPTS === "0") return undefined;
  const key = `transcripts/${videoId}.punctuated.txt`;
  const existing = await env.ASSETS.get(key);
  if (!existing) return undefined;
  const text = await existing.text();
  if (!text.trim()) return undefined;
  if (!punctuationPreservesTranscriptWords(text, transcriptText)) return undefined;
  const before = transcriptPunctuationStats(transcriptText);
  const after = transcriptPunctuationStats(text);
  if (!punctuationRepairImproved(before, after)) return undefined;
  await upsertArtifact(env, videoId, "punctuated_transcript", key, text.length, "text/plain; charset=utf-8");
  return { key, text, skipped: false, reused: true };
}

function buildPunctuationPrompt(metadata: VideoPayload, glossary: GlossaryResult, transcriptText: string) {
  const terms = glossary.terms.slice(0, 80).join(", ");
  return `Video title: ${metadata.title || metadata.videoId}
Channel: ${metadata.channelTitle || ""}
Known names/titles for capitalization context: ${terms || "(none)"}

Restore punctuation and readable sentence casing while preserving every spoken word exactly:

<transcript>
${transcriptText}
</transcript>`;
}

async function requestPunctuationRestoration(
  env: Env,
  metadata: VideoPayload,
  glossary: GlossaryResult,
  transcriptText: string,
  model: string,
  retryContext?: string,
) {
  const response = await openRouterFetch(env, {
    method: "POST",
    headers: openRouterHeaders(env),
    signal: AbortSignal.timeout(openRouterRequestTimeoutMs(env)),
    body: JSON.stringify({
      model,
      temperature: 0,
      max_tokens: Number(env.TRANSCRIPT_PUNCTUATION_MAX_OUTPUT_TOKENS || "") || 12000,
      messages: [
        {
          role: "system",
          content: `You restore punctuation for a spoken music criticism transcript. Return only the transcript text.

Allowed changes:
- Add or adjust sentence punctuation, commas, apostrophes, quotation marks, and capitalization.
- Add paragraph breaks only if they already exist in the input or are needed after sentence punctuation.
- Remove pause-driven commas that are grammatically invalid. Do not put a comma immediately after a coordinating conjunction, between a subject and its predicate, between a verb or preposition and its object, after a relative word such as that/who/which before its clause, or inside a verb phrase such as "is, just making" or "kind of, sounds."
- Preserve legitimate list commas, direct address such as "Hi, everyone," introductory-clause commas, and paired parentheticals such as "which, again, is" or "the album, in my opinion, is."

Forbidden changes:
- Do not add, remove, reorder, rewrite, paraphrase, censor, summarize, spell-correct, or entity-correct words.
- Do not add headings, bullets, timestamps, speaker labels, Markdown, or HTML.
- Preserve the same spoken words in the same order.`,
        },
        {
          role: "user",
          content: retryContext
            ? buildPunctuationRetryPrompt(metadata, transcriptText, retryContext)
            : buildPunctuationPrompt(metadata, glossary, transcriptText),
        },
      ],
    }),
  });
  if (!response.ok) throw new Error(`OpenRouter punctuation restoration failed: ${response.status} ${await response.text()}`);

  const payload = await response.json<Record<string, unknown>>();
  return extractOpenRouterText(payload).trim() + "\n";
}

function buildPunctuationRetryPrompt(metadata: VideoPayload, transcriptText: string, retryContext: string) {
  return `Video title: ${metadata.title || metadata.videoId}
Channel: ${metadata.channelTitle || ""}

The previous punctuation attempt failed validation:
${retryContext}

Try again. Restore punctuation and readable sentence casing, but preserve every spoken word token exactly. Do not use metadata or inferred names to correct spellings. Return only the transcript text.

<transcript>
${transcriptText}
</transcript>`;
}

function punctuationRetryContext(attemptAudit: Record<string, unknown>) {
  const validation = attemptAudit.validation as Record<string, unknown> | undefined;
  if (!validation) return "Validation failed.";
  const firstMismatches = Array.isArray(validation.firstMismatches)
    ? validation.firstMismatches.slice(0, 5)
    : [];
  return JSON.stringify({
    reason: validation.reason || "word_sequence_changed",
    originalWords: validation.originalWords,
    candidateWords: validation.candidateWords,
    firstMismatches,
  });
}

async function storePunctuatedTranscript(env: Env, videoId: string, text: string, model: string, source: string) {
  const key = `transcripts/${videoId}.punctuated.txt`;
  await env.ASSETS.put(key, text, {
    httpMetadata: { contentType: "text/plain; charset=utf-8" },
    customMetadata: { videoId, model, source },
  });
  await upsertArtifact(env, videoId, "punctuated_transcript", key, text.length, "text/plain; charset=utf-8");
  return key;
}

async function storePunctuationAudit(env: Env, videoId: string, model: string, source: string, details: Record<string, unknown>) {
  const key = `transcripts/${videoId}.punctuation.json`;
  const body = JSON.stringify({ source, model, ...details }, null, 2);
  await env.ASSETS.put(key, body, {
    httpMetadata: { contentType: "application/json; charset=utf-8" },
    customMetadata: { videoId, source, model },
  });
  await upsertArtifact(env, videoId, "punctuation_audit", key, body.length, "application/json; charset=utf-8");
  return key;
}

function transcriptPunctuationStats(text: string) {
  const wordCount = transcriptWords(text).length;
  const sentencePunctuation = (text.match(/[.!?]/g) || []).length;
  const commaCount = (text.match(/,/g) || []).length;
  const runs = text.split(/[.!?]+/).map((part) => transcriptWords(part).length).filter((count) => count > 0);
  return {
    words: wordCount,
    sentencePunctuation,
    commas: commaCount,
    punctuationPer100Words: wordCount ? Number(((sentencePunctuation / wordCount) * 100).toFixed(2)) : 0,
    maxWordsBetweenSentencePunctuation: runs.length ? Math.max(...runs) : wordCount,
  };
}

function needsPunctuationRepair(stats: ReturnType<typeof transcriptPunctuationStats>) {
  if (!stats.words) return false;
  return stats.punctuationPer100Words < 3 || stats.maxWordsBetweenSentencePunctuation > 90;
}

function punctuationPreservesTranscriptWords(candidate: string, original: string) {
  return punctuationValidationSummary(candidate, original).preserved;
}

function punctuationValidationSummary(candidate: string, original: string) {
  const candidateWords = transcriptWords(candidate);
  const originalWords = transcriptWords(original);
  if (!candidateWords.length || !originalWords.length) {
    return {
      preserved: false,
      reason: "missing_words",
      originalWords: originalWords.length,
      candidateWords: candidateWords.length,
      firstMismatches: [],
    };
  }
  const firstMismatches: Array<{ index: number; expected?: string; candidate?: string }> = [];
  const max = Math.max(candidateWords.length, originalWords.length);
  for (let index = 0; index < max && firstMismatches.length < 8; index += 1) {
    if (candidateWords[index] !== originalWords[index]) {
      firstMismatches.push({ index, expected: originalWords[index], candidate: candidateWords[index] });
    }
  }
  const preserved = candidateWords.length === originalWords.length && firstMismatches.length === 0;
  return {
    preserved,
    reason: preserved ? undefined : candidateWords.length === originalWords.length ? "word_mismatch" : "word_count_changed",
    originalWords: originalWords.length,
    candidateWords: candidateWords.length,
    firstMismatches,
  };
}

function hasForbiddenPunctuationOutput(text: string) {
  return /<\/?[a-z][\s\S]*>/i.test(text) || /^#{1,6}\s/m.test(text) || /^\s*(?:speaker\s*\d+|anthony|host|guest):/im.test(text);
}

function punctuationRepairImproved(
  before: ReturnType<typeof transcriptPunctuationStats>,
  after: ReturnType<typeof transcriptPunctuationStats>,
) {
  if (after.words !== before.words) return false;
  if (after.sentencePunctuation < before.sentencePunctuation) return false;
  return after.maxWordsBetweenSentencePunctuation <= before.maxWordsBetweenSentencePunctuation;
}

function buildEntityPatchPrompt(metadata: VideoPayload, glossary: GlossaryResult, transcriptText: string, credited = false) {
  const ranked = credited ? (glossary.references || []).filter(ref => ref.origin === "linked_ranked_list") : [];
  const rankedPrompt = ranked.length ? "\nRanked song credits from the linked source, in page order (rank, artist, title). Use only locally spoken names. Give exact find/replace patches, including cross-line names, preserving audible repetitions. A partial artist or an unspoken part of a title must not be expanded.\n" +
    ranked.slice(0, 400).map(ref => JSON.stringify([ref.rank, ref.artist, ref.name])).join("\n") + "\n" : "";
  return `Return entity correction patches for this transcript.

Rules:
- Return JSON in this shape only: {"patches":[{"find":"exact text from transcript","replace":"corrected text","occurrences":"first|all","reason":"short audit note","confidence":0.0}],"pairs":[{"kind":"track|release","artist":"candidate canonical artist","title":"candidate canonical title","heardArtist":"exact spoken artist","heardTitle":"exact spoken title"}]${credited ? ',"artists":[{"heardArtist":"exact spoken artist","artist":"proposed artist spelling","work":"optional song or release mentioned nearby"}],"creditMentions":[{"kind":"artist|track|release","find":"exact misheard span","name":"name in the supplied credits","context":"exact unique excerpt containing this occurrence"}]' : ""}}
- "find" must be an exact contiguous substring from the transcript. Keep it as short as possible.
- "replace" must preserve the same spoken words except for entity spelling, capitalization, or official stylization.
- Follow The Needle Drop transcript correction rules (${STYLE_GUIDE_VERSION}):
${styleGuideBullets(TRANSCRIPT_ENTITY_CORRECTION_RULES)}
- Use "occurrences":"first" unless every identical occurrence is the same entity/title.
- Do not patch ordinary grammar, filler words, profanity, jokes, sentence wording, numbers, or paragraphing.
- Do not include title quotes, italics, bold, Markdown, HTML, speaker labels, timestamps, headings, bullets, explanations outside JSON, or patches longer than one short phrase.
${credited ? `- Compare the transcript with the attributed credits below. For a clearly misheard credited name, return one creditMentions entry per occurrence. "context" must quote the original transcript exactly, with enough surrounding words to identify a single occurrence. Include the nearby artist/work credit or the words indicating a performer, album or song when present. Only restore the name actually spoken; skip presenter nicknames and abbreviated references. Prefer creditMentions over duplicate patches for the same occurrence.
- For a suspected misheard artist who lacks a video credit, include the exact heard name and proposed spelling in "artists". Include a song, album or bandmate only when the transcript mentions it. An independent catalog identity and local evidence are required.
` : ""}- For up to three unfamiliar artist and work pairs explicitly linked in one phrase of the transcript, you may propose a catalog search in "pairs". Copy the two heard spans verbatim, give your best proposed artist and work spellings, and use kind "track" or "release". Use [] if no pair qualifies. These suggestions require independent verification.
- Prefer no patch over a risky patch.

Video metadata:
${JSON.stringify({
    title: metadata.title,
    channel: metadata.channelTitle,
    video_id: metadata.videoId,
    video_url: metadata.videoUrl,
    inferred_artist: glossary.inferredArtist,
    inferred_album: glossary.inferredAlbum,
    description_excerpt: metadata.description?.slice(0, 3000),
  }, null, 2)}
${credited ? `
Attributed music credits (change only an occurrence referring to that specific performer or work):
${(glossary.references || []).filter(ref => ref.origin !== "musicbrainz_catalog" && ref.origin !== "linked_ranked_list").slice(0,180)
    .map(ref => [ref.kind,ref.name,ref.artist].filter(Boolean).join(" | ")).join("\n")}
` : ""}
${rankedPrompt}Reviewed artist's other catalog releases (use only for a work actually named):
${(glossary.references || []).filter(ref => ref.origin === "musicbrainz_catalog").map(ref => ref.name).join(" | ")}

Video description track hints (capitalization can be promotional):
${(glossary.trackHints || []).join(" | ")}

Glossary terms:
${glossary.terms.map((term) => `- ${term}`).join("\n")}

Transcript:
<transcript>
${transcriptText}
</transcript>`;
}

function parseEntityCorrectionPatches(parsed: unknown): EntityCorrectionPatch[] {
  const record = recordValue(parsed);
  const rawPatches = Array.isArray(parsed)
    ? parsed
    : Array.isArray(record?.patches)
      ? record.patches
      : [];

  const patches: EntityCorrectionPatch[] = [];
  for (const rawPatch of rawPatches.slice(0, 80)) {
    const item = recordValue(rawPatch);
    const find = typeof item?.find === "string" ? item.find.replace(/\s+/g, " ").trim() : "";
    const replace = typeof item?.replace === "string" ? item.replace.replace(/\s+/g, " ").trim() : "";
    if (!find || !replace || find === replace) continue;

    const occurrenceValue = item?.occurrences;
    const occurrences = occurrenceValue === "all" || occurrenceValue === "first"
      ? occurrenceValue
      : typeof occurrenceValue === "number" && Number.isInteger(occurrenceValue)
        ? Math.max(1, Math.min(20, occurrenceValue))
        : undefined;
    const reason = typeof item?.reason === "string" ? item.reason.replace(/\s+/g, " ").trim().slice(0, 160) : undefined;
    const confidence = typeof item?.confidence === "number" && Number.isFinite(item.confidence)
      ? Math.min(1, Math.max(0, item.confidence))
      : undefined;
    patches.push({ find, replace, occurrences, reason, confidence });
  }
  return patches;
}

function applyEntityCorrectionPatches(transcriptText: string, patches: EntityCorrectionPatch[], glossary: GlossaryResult) {
  let text = transcriptText;
  const applied: AppliedEntityCorrectionPatch[] = [];
  const rejected: RejectedEntityCorrectionPatch[] = [];
  const seenFinds = new Set<string>();
  const seenPatchKeys = new Set<string>();

  for (const patch of patches) {
    const patchKey = `${normalizeEntityPatchTerm(patch.find)}=>${normalizeEntityPatchTerm(patch.replace)}`;
    const findKey = normalizeEntityPatchTerm(patch.find);
    if (!patch.source && seenPatchKeys.has(patchKey)) {
      rejected.push({ ...patch, rejectedReason: "duplicate_patch" });
      continue;
    }
    if (!patch.source && seenFinds.has(findKey)) {
      rejected.push({ ...patch, rejectedReason: "conflicting_patch_for_same_text" });
      continue;
    }

    const rejection = validateEntityCorrectionPatch(patch, glossary);
    if (rejection) {
      rejected.push({ ...patch, rejectedReason: rejection });
      continue;
    }
    seenPatchKeys.add(patchKey);
    seenFinds.add(findKey);

    const limit = entityPatchOccurrenceLimit(patch.occurrences, patch, glossary);
    const result = replaceEntityPatchOccurrences(text, patch.find, patch.replace, limit);
    if (result.count === 0) {
      rejected.push({ ...patch, rejectedReason: "find_not_found" });
      continue;
    }
    text = result.text;
    applied.push({ ...patch, applied: result.count });
  }

  if (!entityPatchCorrectionPreservesTranscriptShape(text, transcriptText, applied)) {
    return { text: transcriptText, applied: [], rejected: patches.map((patch) => ({ ...patch, rejectedReason: "shape_validation_failed" })) };
  }

  return { text, applied, rejected };
}

function deterministicEntityCorrectionPatches(transcriptText: string, glossary: GlossaryResult): EntityCorrectionPatch[] {
  const patches: EntityCorrectionPatch[] = [];
  for (const term of glossary.terms) {
    for (const variant of spokenNumberEntityVariants(term)) {
      const match = findEntityVariantInTranscript(transcriptText, variant);
      if (!match) continue;
      patches.push({
        find: match,
        replace: term,
        occurrences: "all",
        reason: "Deterministic MusicBrainz number-stylized entity correction.",
        confidence: 1,
      });
    }
  }
  return patches;
}

function spokenNumberEntityVariants(term: string) {
  const normalized = term.trim();
  const match = normalized.match(/^([0-9]+)([A-Za-z][\w'’-]*)$/);
  if (!match) return [];
  const numberWord = numberWordForEntityPrefix(match[1]);
  if (!numberWord) return [];
  const tail = match[2].replace(/[_-]+/g, " ");
  return [`${numberWord} ${tail}`];
}

function numberWordForEntityPrefix(value: string) {
  const words: Record<string, string> = {
    "0": "zero",
    "1": "one",
    "2": "two",
    "3": "three",
    "4": "four",
    "5": "five",
    "6": "six",
    "7": "seven",
    "8": "eight",
    "9": "nine",
    "10": "ten",
  };
  return words[value];
}

function findEntityVariantInTranscript(transcriptText: string, variant: string) {
  const pattern = new RegExp(`\\b${escapeRegExp(variant).replace(/\\s+/g, "\\\\s+")}\\b`, "i");
  return transcriptText.match(pattern)?.[0];
}

function validateEntityCorrectionPatch(patch: EntityCorrectionPatch, glossary: GlossaryResult) {
  if (patch.find.length > 180 || patch.replace.length > 220) return "patch_too_long";
  if (/[\n\r]/.test(patch.find) || /[\n\r]/.test(patch.replace)) return "multiline_patch";
  if (/[<>]/.test(patch.replace)) return "html_not_allowed";
  if (/[*_`]/.test(patch.replace)) return "markdown_style_not_allowed";
  if (hasQuotedEntityReplacement(patch.replace) && !hasQuotedEntityReplacement(patch.find)) return "title_quote_style_not_allowed";
  if (!transcriptWords(patch.find).length || !transcriptWords(patch.replace).length) return "missing_words";

  const styleRejection = validateEntityPatchStyle(patch, glossary);
  if (styleRejection) return styleRejection;

  const findWords = transcriptWords(patch.find);
  const replaceWords = transcriptWords(patch.replace);
  if (findWords.length === replaceWords.length) return undefined;
  // Only the local metadata matcher can set source; model JSON never supplies it.
  if (patch.source === "editor_verified_artist") return undefined;
  if (isKnownEntityTokenStylizationPatch(patch, glossary)) return undefined;
  return "word_count_changed";
}

function validateEntityPatchStyle(patch: EntityCorrectionPatch, glossary: GlossaryResult) {
  if (plainEntityPatchSurface(patch.find).toLocaleLowerCase() === plainEntityPatchSurface(patch.replace).toLocaleLowerCase()) {
    return "style_only_patch_not_allowed";
  }
  if (
    patchReplacementMatchesKnownTrackTitle(patch.replace, glossary) &&
    entityStylizationSurface(patch.find) === entityStylizationSurface(patch.replace)
  ) {
    return "track_title_presentation_style_not_allowed";
  }
  if (!patchReplacementMatchesKnownTerm(patch.replace, glossary)) return "replacement_not_in_glossary";
  return undefined;
}

function hasQuotedEntityReplacement(replacement: string) {
  return /"[^"]+"/.test(replacement);
}

function isAllowedQuotedEntityPatch(patch: EntityCorrectionPatch, glossary: GlossaryResult) {
  const reason = patch.reason || "";
  if (/\b(?:track|song|single|title)\b/i.test(reason)) return true;
  return patchReplacementMatchesKnownTerm(patch.replace, glossary);
}

function isReviewedTrack(glossary: GlossaryResult) {
  return glossary.references?.some(ref => ref.origin === "video_review" && ref.kind === "track" && ref.name === glossary.inferredAlbum);
}

function knownAlbumStyleTerms(glossary: GlossaryResult) {
  return dedupeTerms([
    isReviewedTrack(glossary) ? undefined : glossary.inferredAlbum,
    ...glossary.musicbrainzReleases.map((release) => stringValue(release.title)),
  ].filter(Boolean) as string[], 40);
}

function patchReplacementMatchesKnownTerm(replace: string, glossary: GlossaryResult) {
  const normalizedReplace = normalizeEntityPatchTerm(replace);
  if (!normalizedReplace) return false;
  return dedupeTerms([
    glossary.inferredArtist,
    glossary.inferredAlbum,
    ...glossary.terms,
    ...glossary.musicbrainzReleases.map((release) => stringValue(release.title)),
  ].filter(Boolean) as string[], 300)
    .some((term) => normalizeEntityPatchTerm(term) === normalizedReplace);
}

function patchReplacementMatchesKnownTrackTitle(replace: string, glossary: GlossaryResult) {
  const normalizedReplace = normalizeEntityPatchTerm(replace);
  if (!normalizedReplace) return false;
  return knownTrackTitleTerms(glossary).some((term) => normalizeEntityPatchTerm(term) === normalizedReplace);
}

function knownTrackTitleTerms(glossary: GlossaryResult) {
  return dedupeTerms([
    ...(isReviewedTrack(glossary) && glossary.inferredAlbum ? [glossary.inferredAlbum] : []),
    ...glossary.musicbrainzReleases.flatMap((release) => arrayOfStrings(release.tracks)),
  ], 300);
}

function isKnownEntityTokenStylizationPatch(patch: EntityCorrectionPatch, glossary: GlossaryResult) {
  if (!patchReplacementMatchesKnownTerm(patch.replace, glossary)) return false;
  const findSurface = entityStylizationSurface(patch.find);
  const replaceSurface = entityStylizationSurface(patch.replace);
  return Boolean(findSurface && replaceSurface && findSurface === replaceSurface);
}

function entityStylizationSurface(value: string) {
  return value
    .replace(/[‘’`]/g, "'")
    .toLocaleLowerCase()
    .replace(/\bzero\b/g, "0")
    .replace(/\bone\b/g, "1")
    .replace(/\btwo\b/g, "2")
    .replace(/\bthree\b/g, "3")
    .replace(/\bfour\b/g, "4")
    .replace(/\bfive\b/g, "5")
    .replace(/\bsix\b/g, "6")
    .replace(/\bseven\b/g, "7")
    .replace(/\beight\b/g, "8")
    .replace(/\bnine\b/g, "9")
    .replace(/\bten\b/g, "10")
    .replace(/[^a-z0-9]+/g, "");
}

function entityPatchCorrectionPreservesTranscriptShape(
  candidate: string,
  original: string,
  applied: AppliedEntityCorrectionPatch[],
) {
  if (correctionPreservesTranscriptShape(candidate, original)) return true;
  const originalWords = transcriptWords(original);
  const candidateWords = transcriptWords(candidate);
  if (!originalWords.length || !candidateWords.length) return false;
  const expectedDelta = applied.reduce((total, patch) => (
    total + ((transcriptWords(patch.replace).length - transcriptWords(patch.find).length) * patch.applied)
  ), 0);
  if (candidateWords.length !== originalWords.length + expectedDelta) return false;
  const maxAllowedDelta = Math.max(3, Math.ceil(originalWords.length * 0.01));
  if (Math.abs(expectedDelta) > maxAllowedDelta) return false;
  return sampledOrderedSimilarity(originalWords, candidateWords) >= 0.92;
}

function normalizeEntityPatchTerm(value: string) {
  return value
    .replace(/\*+/g, "")
    .replace(/^["'`]+|["'`.,!?;:]+$/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLocaleLowerCase();
}

function plainEntityPatchSurface(value: string) {
  return value
    .replace(/\*+/g, "")
    .replace(/^["'`]+|["'`.,!?;:]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function entityPatchOccurrenceLimit(
  occurrences: EntityCorrectionPatch["occurrences"],
  patch?: EntityCorrectionPatch,
  glossary?: GlossaryResult,
) {
  if (occurrences === "all") return 20;
  if (typeof occurrences === "number") return Math.max(1, Math.min(20, occurrences));
  if ((occurrences === undefined || occurrences === "first") && patch && glossary && shouldAutoRepeatEntityPatch(patch, glossary)) return 20;
  return 1;
}

function shouldAutoRepeatEntityPatch(patch: EntityCorrectionPatch, glossary: GlossaryResult) {
  if (!patchReplacementMatchesKnownTerm(patch.replace, glossary)) return false;
  const findWords = transcriptWords(patch.find);
  const replaceWords = transcriptWords(patch.replace);
  if (findWords.length < 2 || findWords.length !== replaceWords.length) return false;
  return plainEntityPatchSurface(patch.find)
    .split(/\s+/)
    .every((word) => /^[A-Z0-9$]/.test(word));
}

function replaceEntityPatchOccurrences(text: string, find: string, replace: string, limit: number) {
  let output = "";
  let cursor = 0;
  let count = 0;

  while (count < limit) {
    const index = text.indexOf(find, cursor);
    if (index === -1) break;
    if (!hasEntityPatchBoundary(text, index, find.length)) {
      output += text.slice(cursor, index + find.length);
      cursor = index + find.length;
      continue;
    }
    if (hasQuotedEntityReplacement(replace) && isPartOfLongerTitleLikePhrase(text, index, find.length)) {
      output += text.slice(cursor, index + find.length);
      cursor = index + find.length;
      continue;
    }
    if (isAlreadyPlainTextStyled(text, index, find.length)) {
      output += text.slice(cursor, index + find.length);
      cursor = index + find.length;
      continue;
    }
    const following = index + find.length;
    // A sentence-ending period can also be the final dot in an official name.
    const replacement = replace.endsWith(".") && text[following] === "." && text[following + 1] !== "."
      ? replace.slice(0, -1) : replace;
    output += text.slice(cursor, index) + replacement;
    cursor = following;
    count += 1;
  }

  if (count === 0) return { text, count };
  return { text: output + text.slice(cursor), count };
}

function hasEntityPatchBoundary(text: string, index: number, length: number) {
  return !/[\p{L}\p{N}\p{M}$]$/u.test(text.slice(0, index)) &&
    !/^[\p{L}\p{N}\p{M}$]/u.test(text.slice(index + length));
}

function isPartOfLongerTitleLikePhrase(text: string, index: number, length: number) {
  const before = text.slice(0, index).match(/([A-Z][A-Za-z0-9'$-]*)\s+$/);
  const after = text.slice(index + length).match(/^\s+([A-Z][A-Za-z0-9'$-]*)/);
  return Boolean(before || after);
}

function isAlreadyPlainTextStyled(text: string, index: number, length: number) {
  const beforeTwo = text.slice(Math.max(0, index - 2), index);
  const afterTwo = text.slice(index + length, index + length + 2);
  const beforeOne = text.slice(Math.max(0, index - 1), index);
  const afterOne = text.slice(index + length, index + length + 1);
  return (
    (beforeTwo === "**" && afterTwo === "**") ||
    (beforeOne === "*" && afterOne === "*") ||
    (beforeOne === "\"" && afterOne === "\"")
  );
}

async function storeCorrectionPatchAudit(
  env: Env,
  videoId: string,
  result: { text: string; applied: AppliedEntityCorrectionPatch[]; rejected: RejectedEntityCorrectionPatch[] },
  model: string,
  source: string,
  modelStatus: string,
  details: Record<string, unknown>,
) {
  const key = `transcripts/${videoId}.corrections.json`;
  const body = JSON.stringify({ source, model, modelStatus, ...details, applied: result.applied, rejected: result.rejected }, null, 2);
  await env.ASSETS.put(key, body, {
    httpMetadata: { contentType: "application/json; charset=utf-8" },
    customMetadata: { videoId, source, model },
  });
  await upsertArtifact(env, videoId, "correction_patches", key, body.length, "application/json; charset=utf-8");
  return key;
}

async function transcriptDigest(text: string) {
  return Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))).toString("hex");
}

async function storeCorrectedTranscript(env: Env, videoId: string, text: string, model: string, source: string, original: string, incomplete: boolean) {
  const key = `transcripts/${videoId}.corrected.txt`;
  await env.ASSETS.put(key, text, {
    httpMetadata: { contentType: "text/plain; charset=utf-8" },
    customMetadata: { videoId, model, source, sourceSha256: await transcriptDigest(original), correctionCoverage: incomplete ? "incomplete" : "complete" },
  });
  await upsertArtifact(env, videoId, "corrected_transcript", key, text.length, "text/plain; charset=utf-8");
  return key;
}

function correctionPreservesTranscriptShape(candidate: string, original: string) {
  const originalWords = transcriptWords(original);
  const candidateWords = transcriptWords(candidate);
  if (!originalWords.length || !candidateWords.length) return false;
  if (candidateWords.length !== originalWords.length) return false;

  return sampledOrderedSimilarity(originalWords, candidateWords) >= 0.92;
}

function transcriptWords(text: string) {
  return text
    .replace(/[‘’`]/g, "'")
    .replace(/\*+/g, "")
    .toLocaleLowerCase()
    .match(/[a-z0-9$]+(?:'[a-z0-9]+)?/g) || [];
}

const TRANSCRIPT_FILLER_CLEANUP_RULES = [
  "Apply only to host/guest paragraph blocks after formatting validation.",
  "Skip music, lyrics, source-audio quotes, and unknown-source blocks.",
  "Remove standalone uh/um/er/erm tokens, comma-bracketed discourse fillers, and obvious leading discourse fillers only.",
  "Remove terminal and parenthetical I guess hedge fillers while preserving turns of phrase such as I guess you could say.",
  "Remove narrow auxiliary-phrase like fillers such as I'm like not while preserving similes and quotative uses.",
  "Normalize spaced acronyms and personal initials such as A. I. and J. R. R. Tolkien during publication cleanup.",
  "Normalize sentence-start capitalization exposed by deterministic filler removal.",
  "Repair only high-confidence pause-driven comma errors while preserving lists, direct address, and paired parentheticals.",
  "Keep deterministic cleanup below the configured max removed-word ratio; otherwise roll back the cleanup.",
];

function applyTranscriptFillerCleanup(env: Env, blocks: TranscriptBlock[]) {
  const enabled = env.ENABLE_TRANSCRIPT_FILLER_CLEANUP !== "0";
  const maxRemovalRatio = transcriptFillerCleanupMaxRemovalRatio(env);
  const originalWords = transcriptWords(transcriptBlocksToText(blocks)).length;
  const baseAudit = {
    source: "deterministic_filler_cleanup" as const,
    enabled,
    applied: false,
    originalWords,
    finalWords: originalWords,
    removedWords: 0,
    removalRatio: 0,
    maxRemovalRatio,
    cleanedBlocks: 0,
    skippedBlocks: 0,
    replacements: {} as Record<string, number>,
    rules: TRANSCRIPT_FILLER_CLEANUP_RULES,
  };

  if (!enabled) {
    return {
      blocks,
      audit: { ...baseAudit, skippedReason: "disabled" },
    };
  }

  const nextBlocks: TranscriptBlock[] = [];
  let cleanedBlocks = 0;
  let skippedBlocks = 0;
  const replacements: Record<string, number> = {};

  for (const block of blocks) {
    if (!shouldCleanTranscriptFillers(block)) {
      const originalText = formatBlockText(block.text);
      const normalizedText = block.type === "paragraph"
        ? normalizeTranscriptInitialisms(originalText, replacements)
        : originalText;
      if (normalizedText !== originalText) cleanedBlocks += 1;
      if (normalizedText) nextBlocks.push({ ...block, text: normalizedText });
      skippedBlocks += 1;
      continue;
    }

    const originalText = formatBlockText(block.text);
    const cleaned = cleanupSpokenFillers(originalText);
    mergeCleanupReplacementCounts(replacements, cleaned.replacements);

    if (cleaned.text !== originalText) cleanedBlocks += 1;
    if (cleaned.text) nextBlocks.push({ ...block, text: cleaned.text });
  }

  const finalWords = transcriptWords(transcriptBlocksToText(nextBlocks)).length;
  const removedWords = originalWords - finalWords;
  const removalRatio = originalWords ? removedWords / originalWords : 0;
  const replacementApplied = hasFillerCleanup(replacements);
  const audit = {
    ...baseAudit,
    applied: cleanedBlocks > 0 && replacementApplied && removedWords >= 0,
    finalWords,
    removedWords,
    removalRatio,
    cleanedBlocks,
    skippedBlocks,
    replacements,
  };

  if (!cleanedBlocks || !replacementApplied) {
    return {
      blocks,
      audit: { ...audit, applied: false, finalWords: originalWords, removedWords: 0, removalRatio: 0, skippedReason: "no_fillers_found" },
    };
  }

  if (finalWords > originalWords) {
    return {
      blocks,
      audit: { ...audit, applied: false, finalWords: originalWords, removedWords: 0, removalRatio: 0, skippedReason: "word_count_increased" },
    };
  }

  if (removalRatio > maxRemovalRatio) {
    return {
      blocks,
      audit: { ...audit, applied: false, finalWords: originalWords, removedWords: 0, removalRatio: 0, skippedReason: "max_removal_ratio_exceeded" },
    };
  }

  return { blocks: nextBlocks, audit };
}

function transcriptFillerCleanupMaxRemovalRatio(env: Env) {
  const configured = Number(env.TRANSCRIPT_FILLER_CLEANUP_MAX_REMOVAL_RATIO || "");
  if (!Number.isFinite(configured) || configured <= 0) return 0.12;
  return Math.min(configured, 0.25);
}

function shouldCleanTranscriptFillers(block: TranscriptBlock) {
  return block.type === "paragraph" && (block.source === "host" || block.source === "guest");
}

function cleanupSpokenFillers(text: string) {
  let next = formatBlockText(text);
  const replacements: Record<string, number> = {};
  const leadingFiller = startsWithSpokenFiller(next);

  next = applySpokenFillerPattern(
    next,
    "standalone_uh_um",
    /(^|[\s,;:([{"'])\b(?:uh+|um+|erm|er)\b[,.;:!?]*(?=\s|$)/gi,
    (match, prefix: string) => /[,;:]$/.test(prefix) && /\.{2,}/.test(match) ? `${prefix.slice(0, -1)} ` : prefix,
    replacements,
  );
  next = normalizeFillerCleanupPunctuation(next);

  next = applySpokenFillerPattern(
    next,
    "you_know_what_i_mean_discourse",
    /(^|[.?!]\s+|[,;:]\s*)you know what (?:i mean|i'm saying)\??(?=\s|$|[.?!,;:])/gi,
    (_match, leading: string) => leading,
    replacements,
  );
  next = applySpokenFillerPattern(
    next,
    "you_know_comma_bracketed",
    /([,;:])\s*you know\s*([,;:])/gi,
    (_match, leading: string) => leading,
    replacements,
  );
  next = applySpokenFillerPattern(
    next,
    "you_know_terminal",
    /([,;:])\s*you know(?=[.?!])/gi,
    "",
    replacements,
  );
  next = applySpokenFillerPattern(
    next,
    "you_know_leading",
    /^you know[,;:]\s+/i,
    "",
    replacements,
  );
  next = applySpokenFillerPattern(
    next,
    "you_know_sentence_leading",
    /([.?!]\s+)you know[,;:]\s+/gi,
    (_match, leading: string) => leading,
    replacements,
  );
  next = normalizeFillerCleanupPunctuation(next);

  next = applySpokenFillerPattern(
    next,
    "i_guess_terminal_before_because",
    /,\s*i guess\.\s+Because\b/g,
    ", because",
    replacements,
  );
  next = applySpokenFillerPattern(
    next,
    "i_guess_terminal_hedge",
    /,\s*i guess(?=[.?!])/gi,
    "",
    replacements,
  );
  next = applySpokenFillerPattern(
    next,
    "i_guess_parenthetical_hedge",
    /\s*,\s*i guess,?\s+(?=(?:has|have|is|are|was|were|does|do|did|would|will|could|can|should|may|might|must|seems?|sounds?|feels?|looks?|appears?|comes|goes|works|reads|plays|lands)\b)/gi,
    " ",
    replacements,
  );
  next = normalizeFillerCleanupPunctuation(next);

  next = applySpokenFillerPattern(
    next,
    "conjunction_like_leading",
    /(^|[.?!]\s+)(but|and|so|or),?\s+like[,;:]\s+/gi,
    (_match, leading: string, conjunction: string) => `${leading}${conjunction} `,
    replacements,
  );
  next = applySpokenFillerPattern(
    next,
    "like_comma_bracketed",
    /([,;:])\s*like\s*([,;:])/gi,
    (_match, leading: string) => leading,
    replacements,
  );
  next = applySpokenFillerPattern(
    next,
    "like_terminal",
    /([,;:])\s*like(?=[.?!])/gi,
    "",
    replacements,
  );
  next = applySpokenFillerPattern(
    next,
    "like_leading",
    /^like[,;:]\s+/i,
    "",
    replacements,
  );
  next = applySpokenFillerPattern(
    next,
    "like_sentence_leading",
    /([.?!]\s+)like[,;:]\s+/gi,
    (_match, leading: string) => leading,
    replacements,
  );
  next = applySpokenFillerPattern(
    next,
    "like_auxiliary_negation_filler",
    /\b((?:I(?:'m| am| was)|you(?:'re| are| were)|he(?:'s| is| was)|she(?:'s| is| was)|it(?:'s| is| was)|we(?:'re| are| were)|they(?:'re| are| were)|that(?:'s| is| was)|this is|there(?:'s| is| was))\s+)like\s+(?=(?:not|never)\b)/gi,
    (_match, leading: string) => leading,
    replacements,
  );
  next = normalizeFillerCleanupPunctuation(next);

  next = applySpokenFillerPattern(
    next,
    "sort_kind_of_like_comma_bracketed",
    /([,;:])\s*(?:sort|kind) of(?:,\s*)? like\s*([,;:])/gi,
    (_match, leading: string) => leading,
    replacements,
  );
  next = applySpokenFillerPattern(
    next,
    "sort_kind_of_comma_bracketed",
    /([,;:])\s*(?:sort|kind) of\s*([,;:])/gi,
    (_match, leading: string) => leading,
    replacements,
  );
  next = applySpokenFillerPattern(
    next,
    "sort_kind_of_like_leading",
    /^(?:sort|kind) of(?:,\s*like|\s+like)?[,;:]\s+/i,
    "",
    replacements,
  );
  next = applySpokenFillerPattern(
    next,
    "sort_kind_of_like_sentence_leading",
    /([.?!]\s+)(?:sort|kind) of(?:,\s*like|\s+like)?[,;:]\s+/gi,
    (_match, leading: string) => leading,
    replacements,
  );

  let cleaned = normalizeFillerCleanupPunctuation(next);
  const commaRepair = repairRogueTranscriptCommas(cleaned);
  cleaned = commaRepair.text;
  mergeCleanupReplacementCounts(replacements, commaRepair.replacements);
  cleaned = normalizeTranscriptInitialisms(cleaned, replacements);
  if (hasFillerCleanup(replacements)) cleaned = capitalizeAfterSentenceStartFiller(cleaned);
  return { text: leadingFiller ? capitalizeInitialAsciiWord(cleaned) : cleaned, replacements };
}

function normalizeTranscriptInitialisms(text: string, replacements: Record<string, number>) {
  let next = text;
  next = applySpokenFillerPattern(
    next,
    "spaced_ai_interface",
    /\bA\.\s*I\.\s+Interface\b/g,
    "AI interface",
    replacements,
  );
  next = applySpokenFillerPattern(
    next,
    "spaced_ai_acronym",
    /\bA\.\s*I\.(?=\s|$|[,.!?;:])/g,
    "AI",
    replacements,
  );
  next = applySpokenFillerPattern(
    next,
    "spaced_jrr_tolkien",
    /\bJ\.\s*R\.\s*R\.\s+Tolkien\b/g,
    "J.R.R. Tolkien",
    replacements,
  );
  next = applySpokenFillerPattern(
    next,
    "spaced_three_initial_name",
    /\b([A-Z])\.\s+([A-Z])\.\s+([A-Z])\.\s+(?=[A-Z][a-z])/g,
    (_match, first: string, second: string, third: string) => `${first}.${second}.${third}. `,
    replacements,
  );
  next = applySpokenFillerPattern(
    next,
    "spaced_two_initial_name",
    /\b([A-Z])\.\s+([A-Z])\.\s+(?=[A-Z][a-z])/g,
    (_match, first: string, second: string) => `${first}.${second}. `,
    replacements,
  );
  return normalizeFillerCleanupPunctuation(next);
}

function startsWithSpokenFiller(text: string) {
  return /^(?:uh+|um+|erm|er)\b[,.;:!?\s]*/i.test(text) ||
    /^you know(?:,| what (?:i mean|i'm saying)\??)/i.test(text) ||
    /^(?:but|and|so|or),?\s+like[,;:]\s+/i.test(text) ||
    /^like[,;:]\s+/i.test(text) ||
    /^(?:sort|kind) of(?:,\s*like|\s+like)?[,;:]\s+/i.test(text);
}

function applySpokenFillerPattern(
  text: string,
  key: string,
  pattern: RegExp,
  replacement: string | ((match: string, ...captures: string[]) => string),
  replacements: Record<string, number>,
) {
  let count = 0;
  const next = text.replace(pattern, (...args: unknown[]) => {
    count += 1;
    if (typeof replacement !== "function") return replacement;
    const offsetIndex = args.findIndex((arg, index) => index > 0 && typeof arg === "number");
    const captures = (offsetIndex > 1 ? args.slice(1, offsetIndex) : args.slice(1, -2)).map((arg) => String(arg || ""));
    return replacement(String(args[0] || ""), ...captures);
  });
  if (count) replacements[key] = (replacements[key] || 0) + count;
  return next;
}

function normalizeFillerCleanupPunctuation(text: string) {
  let next = text
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/([([{])\s+/g, "$1")
    .replace(/\s+([)\]}])/g, "$1")
    .replace(/,\s*([.?!])/g, "$1")
    .replace(/([,;:])\s*\1+/g, "$1")
    .replace(/([,;:])\s*([,;:])/g, "$1")
    .replace(/^\s*[,;:]\s*/g, "")
    .replace(/\(\s*\)/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  return next;
}

function capitalizeInitialAsciiWord(text: string) {
  return text.replace(/^([a-z])(?=[a-z'])/, (match) => match.toUpperCase());
}

function hasFillerCleanup(replacements: Record<string, number>) {
  return Object.values(replacements).some((count) => count > 0);
}

function capitalizeAfterSentenceStartFiller(text: string) {
  return text.replace(/([.?!]\s+)([a-z])(?=[a-z'])/g, (_match, leading: string, letter: string) => {
    return `${leading}${letter.toUpperCase()}`;
  });
}

function mergeCleanupReplacementCounts(target: Record<string, number>, source: Record<string, number>) {
  for (const [key, count] of Object.entries(source)) {
    target[key] = (target[key] || 0) + count;
  }
}

function sampledOrderedSimilarity(reference: string[], candidate: string[]) {
  const sampleStarts = [0, Math.max(0, Math.floor(reference.length / 2) - 30), Math.max(0, reference.length - 60)];
  const scores = sampleStarts.map((start) => {
    const refWindow = reference.slice(start, start + 60);
    const candidateStart = Math.max(0, Math.min(candidate.length - 60, start - 20));
    const candidateWindow = candidate.slice(candidateStart, candidateStart + 100);
    return orderedOverlapRatio(refWindow, candidateWindow);
  });
  return scores.reduce((sum, score) => sum + score, 0) / scores.length;
}

function orderedOverlapRatio(reference: string[], candidate: string[]) {
  let cursor = 0;
  let matches = 0;
  for (const word of reference) {
    const found = candidate.indexOf(word, cursor);
    if (found === -1) continue;
    matches += 1;
    cursor = found + 1;
  }
  return reference.length ? matches / reference.length : 0;
}

async function formatTranscriptForReadability(
  env: Env,
  metadata: VideoPayload,
  transcriptText: string,
  context: FormattingContext = {},
  glossary?: GlossaryResult,
) {
  const timedSeedBlocks = transcriptBlocksFromVttTiming(context.vttText, transcriptText);
  const baseBlocks = timedSeedBlocks || addVttTimingToTranscriptBlocks(
    deterministicTranscriptBlocks(transcriptText, 1, 360),
    context.vttText,
  );
  const fallbackBlocks = preparePublishBlocks(baseBlocks);
  const enabled = env.ENABLE_TRANSCRIPT_FORMATTING !== "0" && Boolean(env.OPENROUTER_API_KEY);

  if (!enabled) {
    return storeFormattedResult(env, metadata, fallbackBlocks, "deterministic", glossary);
  }

  try {
    const audioResult = await formatTranscriptWithAudioIfEnabled(env, metadata, transcriptText, context, baseBlocks);
    if (audioResult) {
      const blocks = preparePublishBlocks(audioResult.blocks);
      const text = transcriptBlocksToText(blocks);
      if (preservesWords(text, transcriptText)) {
        return storeFormattedResult(env, metadata, blocks, audioResult.source, glossary);
      }
      console.warn("OpenRouter audio formatting changed transcript text, falling back to text formatting");
    }

    const response = await openRouterFetch(env, {
      method: "POST",
      headers: openRouterHeaders(env),
      signal: AbortSignal.timeout(openRouterRequestTimeoutMs(env)),
      body: JSON.stringify({
        model: env.TRANSCRIPT_FORMATTING_MODEL || env.TRANSCRIPT_CORRECTION_MODEL || "google/gemini-2.5-flash-lite",
        temperature: 0,
        max_tokens: Number(env.TRANSCRIPT_CORRECTION_MAX_OUTPUT_TOKENS || "") || 16000,
        messages: [
          {
            role: "system",
            content: `You are formatting a transcript for publication. Return JSON only. You may only group exact transcript text into blocks and mark each block as paragraph or quote. Do not change, add, remove, reorder, correct, or rewrite any words, punctuation, capitalization, symbols, or numbers.

The Needle Drop transcript structural style guide (${STYLE_GUIDE_VERSION}):
${styleGuideBullets(TRANSCRIPT_STRUCTURAL_STYLE_RULES)}`,
          },
          {
            role: "user",
            content: buildClassificationPrompt(metadata, transcriptText, baseBlocks, context),
          },
        ],
      }),
    });
    if (!response.ok) throw new Error(`OpenRouter formatting failed: ${response.status} ${await response.text()}`);

    const payload = await response.json<Record<string, unknown>>();
    const candidateBlocks = parseFormattedTranscriptResult(extractOpenRouterText(payload), baseBlocks);
    const candidateText = transcriptBlocksToText(candidateBlocks);
    const valid = candidateBlocks.length > 0 && preservesWords(candidateText, transcriptText);
    const blocks = valid ? preparePublishBlocks(candidateBlocks) : fallbackBlocks;
    const source = valid ? "openrouter" : "deterministic_validation_fallback";
    return storeFormattedResult(env, metadata, blocks, source, glossary);
  } catch (error) {
    console.warn("OpenRouter transcript formatting failed, using deterministic formatting", error);
    return storeFormattedResult(env, metadata, fallbackBlocks, "deterministic_openrouter_error", glossary);
  }
}

async function formatTranscriptWithAudioIfEnabled(
  env: Env,
  metadata: VideoPayload,
  transcriptText: string,
  context: FormattingContext,
  baseBlocks: TranscriptBlock[],
): Promise<AudioFormattingResult | undefined> {
  if (env.ENABLE_AUDIO_SEGMENTATION === "0" || !context.audioKey) return undefined;

  if (context.audioSegments?.length) {
    return formatTranscriptWithAudioSegments(env, metadata, transcriptText, context, baseBlocks);
  }

  const object = await env.ASSETS.get(context.audioKey);
  if (!object) return undefined;

  const maxBytes = Number(env.AUDIO_SEGMENTATION_MAX_BYTES || "") || 15 * 1024 * 1024;
  if (object.size && object.size > maxBytes) {
    console.warn(`Using chunked audio segmentation; ${context.audioKey} is ${object.size} bytes, max single-pass size is ${maxBytes}`);
    return formatTranscriptWithChunkedAudio(env, metadata, transcriptText, context, baseBlocks, object, maxBytes);
  }

  const audio = await object.arrayBuffer();
  const blocks = await requestAudioSegmentationWithRetries(env, metadata, transcriptText, context, baseBlocks, audio);
  return blocks ? { blocks, source: "openrouter_audio" } : undefined;
}

async function formatTranscriptWithAudioSegments(
  env: Env,
  metadata: VideoPayload,
  transcriptText: string,
  context: FormattingContext,
  baseBlocks: TranscriptBlock[],
): Promise<AudioFormattingResult | undefined> {
  const next = baseBlocks.map((block) => ({ ...block }));
  const paddingSeconds = 2;
  let appliedSegments = 0;
  const segments = [...(context.audioSegments || [])].sort((a, b) => a.index - b.index);
  const concurrency = audioSegmentationConcurrency(env);
  const segmentAttempts = audioSegmentationSegmentAttempts(env);
  const segmentTimeoutMs = audioSegmentationSegmentTimeoutMs(env);

  for (let offset = 0; offset < segments.length; offset += concurrency) {
    const batch = segments.slice(offset, offset + concurrency);
    const results = await Promise.all(batch.map(async (segment) => {
      const blockRefs = timedBlocksForRange(
        baseBlocks,
        segment.startSeconds - paddingSeconds,
        segment.endSeconds + paddingSeconds,
      );
      if (!blockRefs.length) return undefined;

      const object = await env.ASSETS.get(segment.key);
      if (!object) {
        console.warn(`Skipping missing audio segment ${segment.key}`);
        return undefined;
      }

      const localBlocks = blockRefs.map(({ block }) => ({ ...block }));
      const localTranscript = transcriptBlocksToText(localBlocks);
      const localContext: FormattingContext = {
        ...context,
        audioSegments: undefined,
        audioKey: segment.key,
        audioFormat: segment.format,
        vttText: compactVttForRange(context.vttText, segment.startSeconds - paddingSeconds, segment.endSeconds + paddingSeconds),
      };
      const classified = await requestAudioSegmentationWithRetries(
        env,
        metadata,
        localTranscript,
        localContext,
        localBlocks,
        await object.arrayBuffer(),
        `segment ${segment.index} ${formatVttSeconds(segment.startSeconds)}-${formatVttSeconds(segment.endSeconds)}`,
        { attempts: segmentAttempts, timeoutMs: segmentTimeoutMs },
      );
      return classified ? { blockRefs, classified } : undefined;
    }));

    for (const result of results) {
      if (!result) continue;
      const { blockRefs, classified } = result;

      for (let index = 0; index < classified.length; index += 1) {
        const originalIndex = blockRefs[index]?.index;
        if (originalIndex === undefined) continue;
        next[originalIndex] = mergeTranscriptBlockClassification(next[originalIndex], classified[index]);
      }
      appliedSegments += 1;
    }
  }

  if (!appliedSegments) {
    console.warn("Segmented audio formatting produced no usable classified segments");
    return undefined;
  }

  const text = transcriptBlocksToText(preparePublishBlocks(next));
  if (!preservesWords(text, transcriptText)) {
    console.warn("Segmented audio formatting changed transcript text, falling back to text formatting");
    return undefined;
  }

  return { blocks: next, source: "openrouter_audio_segments" };
}

async function formatTranscriptWithChunkedAudio(
  env: Env,
  metadata: VideoPayload,
  transcriptText: string,
  context: FormattingContext,
  baseBlocks: TranscriptBlock[],
  object: R2ObjectBody,
  maxBytes: number,
): Promise<AudioFormattingResult | undefined> {
  const totalDuration = inferTranscriptDurationSeconds(baseBlocks);
  if (!totalDuration) {
    console.warn("Skipping chunked audio segmentation; transcript blocks do not have usable timing metadata");
    return undefined;
  }

  const audio = await object.arrayBuffer();
  const chunkBytes = Math.max(
    512 * 1024,
    Math.min(Number(env.AUDIO_SEGMENTATION_CHUNK_BYTES || "") || 10 * 1024 * 1024, maxBytes),
  );
  const bytes = audio.byteLength;
  const next = baseBlocks.map((block) => ({ ...block }));
  const paddingSeconds = 2;
  let appliedChunks = 0;

  for (let byteStart = 0; byteStart < bytes; byteStart += chunkBytes) {
    const byteEnd = Math.min(bytes, byteStart + chunkBytes);
    const startSeconds = (byteStart / bytes) * totalDuration;
    const endSeconds = (byteEnd / bytes) * totalDuration;
    const blockRefs = timedBlocksForRange(baseBlocks, startSeconds - paddingSeconds, endSeconds + paddingSeconds);
    if (!blockRefs.length) continue;

    const localBlocks = blockRefs.map(({ block }) => ({ ...block }));
    const localTranscript = transcriptBlocksToText(localBlocks);
    const localContext: FormattingContext = {
      ...context,
      vttText: compactVttForRange(context.vttText, startSeconds - paddingSeconds, endSeconds + paddingSeconds),
    };
    const chunk = audio.slice(byteStart, byteEnd);
    const classified = await requestAudioSegmentationWithRetries(
      env,
      metadata,
      localTranscript,
      localContext,
      localBlocks,
      chunk,
      `chunk ${appliedChunks + 1} ${formatVttSeconds(startSeconds)}-${formatVttSeconds(endSeconds)}`,
    );
    if (!classified) continue;

    for (let index = 0; index < classified.length; index += 1) {
      const originalIndex = blockRefs[index]?.index;
      if (originalIndex === undefined) continue;
      next[originalIndex] = mergeTranscriptBlockClassification(next[originalIndex], classified[index]);
    }
    appliedChunks += 1;
  }

  if (!appliedChunks) {
    console.warn("Chunked audio segmentation produced no usable classified chunks");
    return undefined;
  }

  const text = transcriptBlocksToText(preparePublishBlocks(next));
  if (!preservesWords(text, transcriptText)) {
    console.warn("Chunked audio segmentation changed transcript text, falling back to text formatting");
    return undefined;
  }

  return { blocks: next, source: "openrouter_audio_chunked" };
}

async function requestAudioSegmentationWithRetries(
  env: Env,
  metadata: VideoPayload,
  transcriptText: string,
  context: FormattingContext,
  baseBlocks: TranscriptBlock[],
  audio: ArrayBuffer,
  label = "full audio",
  options: { attempts?: number; timeoutMs?: number } = {},
) {
  let lastError: unknown;
  const attempts = Math.max(1, Math.min(options.attempts || 2, 3));
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const blocks = await requestAudioSegmentation(env, metadata, transcriptText, context, baseBlocks, audio, options.timeoutMs);
      const candidateText = transcriptBlocksToText(preparePublishBlocks(blocks));
      if (!preservesWords(candidateText, transcriptText)) {
        throw new Error("OpenRouter audio formatting changed transcript text");
      }
      return blocks;
    } catch (error) {
      lastError = error;
      console.warn(`OpenRouter audio transcript segmentation attempt ${attempt} failed for ${label}`, error);
    }
  }
  console.warn(`OpenRouter audio transcript segmentation failed after retries for ${label}`, lastError);
  return undefined;
}

async function requestAudioSegmentation(
  env: Env,
  metadata: VideoPayload,
  transcriptText: string,
  context: FormattingContext,
  baseBlocks: TranscriptBlock[],
  audio: ArrayBuffer,
  timeoutMs = openRouterRequestTimeoutMs(env),
) {
  const response = await openRouterFetch(env, {
    method: "POST",
    headers: openRouterHeaders(env),
    signal: AbortSignal.timeout(timeoutMs),
    body: JSON.stringify({
      model: env.AUDIO_SEGMENTATION_MODEL || "google/gemini-2.5-flash",
      temperature: 0,
      max_tokens: Number(env.TRANSCRIPT_CORRECTION_MAX_OUTPUT_TOKENS || "") || 16000,
      messages: [
        {
          role: "system",
          content: `You are segmenting a music criticism transcript for publication. Use the audio, timing cues, and transcript together. Return JSON only. You may only group exact corrected transcript text into blocks and mark each block as paragraph or quote. Do not change, add, remove, reorder, correct, or rewrite any words, punctuation, capitalization, symbols, or numbers.

The Needle Drop transcript structural style guide (${STYLE_GUIDE_VERSION}):
${styleGuideBullets(TRANSCRIPT_STRUCTURAL_STYLE_RULES)}`,
        },
        {
          role: "user",
          content: [
            {
              type: "text",
              text: buildClassificationPrompt(metadata, transcriptText, baseBlocks, context, true),
            },
            {
              type: "input_audio",
              input_audio: {
                data: Buffer.from(audio).toString("base64"),
                format: context.audioFormat || "mp3",
              },
            },
          ],
        },
      ],
    }),
  });
  if (!response.ok) throw new Error(`OpenRouter audio formatting failed: ${response.status} ${await response.text()}`);

  const payload = await response.json<Record<string, unknown>>();
  return parseFormattedTranscriptResult(extractOpenRouterText(payload), baseBlocks);
}

async function classifyTranscriptEditorially(
  env: Env,
  metadata: VideoPayload,
  blocks: TranscriptBlock[],
): Promise<{ blocks: TranscriptBlock[]; audit: TranscriptEditorialAudit }> {
  const enabled = env.ENABLE_TRANSCRIPT_EDITORIAL_CLASSIFICATION !== "0" && Boolean(env.OPENROUTER_API_KEY);
  const eligible = isFantanoChannel(metadata) && !looksLikeInterviewContent(metadata);
  const splitEnabled = env.ENABLE_LIVESTREAM_EDITORIAL_SPLIT === "1";
  const thresholds = transcriptEditorialSplitThresholds(env);

  if (!enabled || !eligible) {
    const decision = buildEditorialSplitDecision(blocks, {
      enabled: splitEnabled,
      eligible,
      classificationComplete: false,
      thresholds,
    });
    return {
      blocks,
      audit: {
        styleGuideVersion: STYLE_GUIDE_VERSION,
        source: enabled ? "not_eligible" : "disabled",
        enabled,
        eligible,
        classificationComplete: false,
        appliedBlocks: 0,
        totalBlocks: blocks.length,
        decision,
      },
    };
  }

  const seedBlocks = splitTranscriptBlocksForEditorialClassification(blocks);
  try {
    const response = await openRouterFetch(env, {
      method: "POST",
      headers: openRouterHeaders(env),
      signal: AbortSignal.timeout(openRouterRequestTimeoutMs(env)),
      body: JSON.stringify({
        model: env.TRANSCRIPT_EDITORIAL_MODEL || env.TRANSCRIPT_FORMATTING_MODEL || "google/gemini-2.5-flash",
        temperature: 0,
        max_tokens: Number(env.TRANSCRIPT_CORRECTION_MAX_OUTPUT_TOKENS || "") || 16000,
        messages: [
          {
            role: "system",
            content: `You are the editorial classifier for The Needle Drop's publication transcripts. Return JSON only. Classify every supplied block by ID. Never return or rewrite transcript text.`,
          },
          {
            role: "user",
            content: buildTranscriptEditorialPrompt(metadata, seedBlocks),
          },
        ],
      }),
    });
    if (!response.ok) throw new Error(`OpenRouter editorial classification failed: ${response.status} ${await response.text()}`);

    const payload = await response.json<Record<string, unknown>>();
    const classified = parseTranscriptEditorialClassification(extractOpenRouterText(payload), seedBlocks);
    if (!classified.complete) throw new Error(`Editorial classification covered ${classified.appliedBlocks}/${seedBlocks.length} blocks`);

    const normalized = normalizePublishBlockMetadata(classified.blocks);
    const continuationsMerged = mergeEditorialSentenceContinuations(normalized, isMidSentenceParagraphBreak);
    const merged = mergeAdjacentTranscriptBlocks(continuationsMerged);
    if (!preservesWords(transcriptBlocksToText(merged), transcriptBlocksToText(blocks))) {
      throw new Error("Editorial classification changed transcript words");
    }

    const decision = buildEditorialSplitDecision(merged, {
      enabled: splitEnabled,
      eligible,
      classificationComplete: true,
      thresholds,
    });
    return {
      blocks: merged,
      audit: {
        styleGuideVersion: STYLE_GUIDE_VERSION,
        source: "openrouter_editorial",
        enabled,
        eligible,
        classificationComplete: true,
        appliedBlocks: classified.appliedBlocks,
        totalBlocks: seedBlocks.length,
        decision,
      },
    };
  } catch (error) {
    console.warn("OpenRouter transcript editorial classification failed; publishing the complete transcript without a paywall split", error);
    const decision = buildEditorialSplitDecision(blocks, {
      enabled: splitEnabled,
      eligible,
      classificationComplete: false,
      thresholds,
    });
    return {
      blocks,
      audit: {
        styleGuideVersion: STYLE_GUIDE_VERSION,
        source: "openrouter_editorial_error",
        enabled,
        eligible,
        classificationComplete: false,
        appliedBlocks: 0,
        totalBlocks: blocks.length,
        decision,
      },
    };
  }
}

function buildTranscriptEditorialPrompt(metadata: VideoPayload, blocks: TranscriptBlock[]) {
  return `Classify exact transcript blocks for two publication decisions: semantic transcript styling and an optional public main-argument edit of a livestream opinion piece.

Rules:
- Return one classification for every block ID, exactly once. Do not return transcript text.
- type/source/speaker rules:
  - Anthony's direct commentary is type "paragraph", source "host", speaker "Anthony".
  - Literal words from a statement, article, post, or other source that Anthony reads aloud are type "quote", source "quoted_audio", speaker "quoted_source".
  - Actual music/lyrics are type "quote", source "music", speaker "music_clip".
  - Do not call a paraphrase or a mere mention a source quote.
- delivery rules:
  - "direct" is Anthony speaking in his own normal argumentative voice.
  - "hypothetical_voice" is Anthony acting out an invented objection, imagined committee discussion, mock response, or counterargument in someone else's voice. It remains type "paragraph" and source "host". It will be italicized, never blockquoted.
  - A direct rhetorical question in Anthony's own voice is still "direct". Use "hypothetical_voice" only when he is clearly performing imagined words or a character.
- editorial_role rules:
  - "main_argument": reasoning, evidence, examples, and conclusions that advance the video's central point.
  - "source_quote": literal sourced words needed as evidence for the argument.
  - "chat_interaction": Anthony reads, names, answers, corrects, or banters directly with livestream chat. General address to viewers is not chat interaction.
  - "housekeeping": greetings, stream logistics, promos, subscription requests, transition chatter, and outros that do not advance the argument.
  - "tangent": a coherent aside unrelated to the central premise.
- If a block mixes argument with a brief aside or audience address, choose "main_argument" so the public edit fails open and does not lose necessary context.
- Hypothetical delivery and editorial role are independent. An imagined counterargument that advances the point is delivery "hypothetical_voice" and editorial_role "main_argument".
- The public main-argument edit keeps only "main_argument" and "source_quote" blocks, in original order. Be conservative about excluding context.
- Follow style guide ${STYLE_GUIDE_VERSION} without changing words.

Return JSON only in this exact shape:
{"blocks":[{"id":0,"type":"paragraph","source":"host","speaker":"Anthony","confidence":0.95,"delivery":"direct","editorial_role":"main_argument"}]}

Allowed type: "paragraph", "quote".
Allowed source: "host", "music", "quoted_audio", "guest", "unknown".
Allowed delivery: "direct", "hypothetical_voice".
Allowed editorial_role: "main_argument", "source_quote", "chat_interaction", "housekeeping", "tangent".

Video:
${JSON.stringify({ title: metadata.title, video_id: metadata.videoId, channel: metadata.channelTitle }, null, 2)}

Blocks:
<blocks>
${blocks.map((block, index) => `${index}${blockTimeRangeLabel(block)}. ${block.text}`).join("\n\n")}
</blocks>`;
}

function splitTranscriptBlocksForEditorialClassification(blocks: TranscriptBlock[]) {
  const split: TranscriptBlock[] = [];
  for (const block of blocks) {
    const parts = block.type === "paragraph" ? splitTranscriptSentences(block.text) : [formatBlockText(block.text)];
    for (const [index, text] of parts.entries()) {
      if (!text) continue;
      split.push({
        ...block,
        text,
        start: index === 0 ? block.start : undefined,
        end: index === parts.length - 1 ? block.end : undefined,
      });
    }
  }
  return split;
}

function parseTranscriptEditorialClassification(text: string, baseBlocks: TranscriptBlock[]) {
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "");
  const parsed = JSON.parse(cleaned) as unknown;
  const record = recordValue(parsed);
  const rawBlocks = Array.isArray(parsed) ? parsed : Array.isArray(record?.blocks) ? record.blocks : [];
  const next = baseBlocks.map((block) => ({ ...block }));
  const appliedIds = new Set<number>();

  for (const rawBlock of rawBlocks) {
    const item = recordValue(rawBlock);
    if (!item) continue;
    const id = numericBlockId(item.id ?? item.index ?? item.block_id);
    if (id === undefined || id < 0 || id >= next.length || appliedIds.has(id)) continue;
    const type = normalizeTranscriptBlockType(item.type);
    const source = normalizeTranscriptBlockSource(typeof item.source === "string" ? item.source.toLowerCase() : "");
    const delivery = normalizeTranscriptDelivery(item.delivery);
    const editorialRole = normalizeTranscriptEditorialRole(item.editorial_role ?? item.editorialRole);
    const speaker = typeof item.speaker === "string" ? item.speaker.replace(/\s+/g, " ").trim().slice(0, 80) : undefined;
    const confidence = typeof item.confidence === "number" && Number.isFinite(item.confidence)
      ? Math.min(1, Math.max(0, item.confidence))
      : undefined;
    if (!type || !source || !delivery || !editorialRole || !speaker || confidence === undefined) continue;

    Object.assign(next[id], { type, source, speaker, confidence, delivery, editorialRole });
    if (delivery === "hypothetical_voice") {
      Object.assign(next[id], { type: "paragraph", source: "host", speaker: "Anthony" });
    } else if (editorialRole === "source_quote") {
      next[id].type = "quote";
      if (next[id].source === "host" || next[id].source === "unknown") next[id].source = "quoted_audio";
      if (next[id].source === "quoted_audio") next[id].speaker = "quoted_source";
    }
    appliedIds.add(id);
  }

  return { blocks: next, appliedBlocks: appliedIds.size, complete: appliedIds.size === next.length };
}

function normalizeTranscriptBlockType(value: unknown): TranscriptBlock["type"] | undefined {
  if (typeof value !== "string") return undefined;
  const normalized = value.toLowerCase();
  if (normalized === "paragraph") return "paragraph";
  if (normalized === "quote" || normalized === "blockquote") return "quote";
  return undefined;
}

function normalizeTranscriptDelivery(value: unknown): TranscriptDelivery | undefined {
  if (typeof value !== "string") return undefined;
  const normalized = value.toLowerCase();
  if (normalized === "direct") return "direct";
  if (normalized === "hypothetical_voice" || normalized === "hypothetical" || normalized === "doing_a_voice") {
    return "hypothetical_voice";
  }
  return undefined;
}

function normalizeTranscriptEditorialRole(value: unknown): TranscriptEditorialRole | undefined {
  if (typeof value !== "string") return undefined;
  const normalized = value.toLowerCase();
  if (normalized === "main_argument" || normalized === "argument") return "main_argument";
  if (normalized === "source_quote" || normalized === "quote") return "source_quote";
  if (normalized === "chat_interaction" || normalized === "chat") return "chat_interaction";
  if (normalized === "housekeeping" || normalized === "intro_outro") return "housekeeping";
  if (normalized === "tangent" || normalized === "aside") return "tangent";
  return undefined;
}

function transcriptEditorialSplitThresholds(env: Env) {
  return {
    minimumPublicWords: boundedEnvNumber(env.EDITORIAL_PUBLIC_MIN_WORDS, 250, 1, 100000),
    minimumHiddenWords: boundedEnvNumber(env.EDITORIAL_HIDDEN_MIN_WORDS, 250, 1, 100000),
    minimumChatWords: boundedEnvNumber(env.EDITORIAL_CHAT_MIN_WORDS, 20, 1, 100000),
    minimumPublicBlocks: boundedEnvNumber(env.EDITORIAL_PUBLIC_MIN_BLOCKS, 3, 1, 10000),
    minimumPublicRatio: boundedEnvNumber(env.EDITORIAL_PUBLIC_MIN_RATIO, 0.35, 0, 1),
    maximumPublicRatio: boundedEnvNumber(env.EDITORIAL_PUBLIC_MAX_RATIO, 0.90, 0, 1),
  };
}

function boundedEnvNumber(value: Maybe<string>, fallback: number, minimum: number, maximum: number) {
  const parsed = Number(value || "");
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(maximum, Math.max(minimum, parsed));
}

async function storeFormattedResult(
  env: Env,
  metadata: VideoPayload,
  blocks: TranscriptBlock[],
  source: string,
  glossary?: GlossaryResult,
): Promise<FormattedTranscriptResult> {
  const publicationBlocks = prepareTranscriptBlocksForPublication(blocks, metadata);
  const cleanup = applyTranscriptFillerCleanup(env, publicationBlocks);
  const repairedBlocks = mergeSentenceContinuationBlocks(repairInterviewPublicationBlocks(cleanup.blocks, metadata));
  const initialismMergedBlocks = normalizeInitialismsInBlocks(mergeInitialismContinuationBlocks(repairedBlocks));
  const thoughtMergedBlocks = mergeRelatedShortParagraphBlocks(initialismMergedBlocks);
  const structurallyFormattedBlocks = mergeSentenceContinuationBlocks(balanceReadableParagraphBlocks(thoughtMergedBlocks));
  const learning = await applyTranscriptLearningProofreader(env, metadata, structurallyFormattedBlocks);
  const editorial = await classifyTranscriptEditorially(env, metadata, learning.blocks);
  const finalBlocks = editorial.blocks;
  const text = transcriptBlocksToText(finalBlocks);
  const html = transcriptBlocksToHtml(finalBlocks, glossary, metadata);
  const publicBlocks = editorial.audit.decision.publicBlockIndexes.map((index) => finalBlocks[index]).filter(Boolean);
  const publicHtml = editorial.audit.decision.split
    ? transcriptBlocksToHtml(publicBlocks, glossary, metadata)
    : undefined;
  const audit = buildTranscriptStyleAudit(text, finalBlocks, html, source, metadata);
  assertTranscriptStyleAudit(audit);
  const key = await storeFormattedTranscript(env, metadata.videoId, text, source);
  const blocksKey = await storeFormattedBlocks(env, metadata.videoId, finalBlocks, source, audit, cleanup.audit, editorial.audit, learning.audit);
  const styleKey = await storeTranscriptStyleAudit(env, metadata.videoId, audit);
  const cleanupKey = await storeTranscriptCleanupAudit(env, metadata.videoId, cleanup.audit);
  const editorialKey = await storeTranscriptEditorialAudit(env, metadata.videoId, editorial.audit);
  const learningKey = await storeTranscriptLearningProofreadAudit(env, metadata.videoId, learning.audit);
  return {
    key,
    blocksKey,
    styleKey,
    cleanupKey,
    editorialKey,
    learningKey,
    text,
    html,
    publicHtml,
    source,
    styleAudit: audit,
    cleanupAudit: cleanup.audit,
    editorialAudit: editorial.audit,
    learningAudit: learning.audit,
  };
}

async function storeFormattedTranscript(env: Env, videoId: string, text: string, source: string) {
  const key = `transcripts/${videoId}.formatted.txt`;
  await env.ASSETS.put(key, text, {
    httpMetadata: { contentType: "text/plain; charset=utf-8" },
    customMetadata: { videoId, source },
  });
  await upsertArtifact(env, videoId, "formatted_transcript", key, text.length, "text/plain; charset=utf-8");
  return key;
}

async function storeFormattedBlocks(
  env: Env,
  videoId: string,
  blocks: TranscriptBlock[],
  source: string,
  audit?: TranscriptStyleAudit,
  cleanup?: TranscriptCleanupAudit,
  editorial?: TranscriptEditorialAudit,
  learning?: TranscriptLearningProofreadAudit,
) {
  const key = `transcripts/${videoId}.formatted.json`;
  const body = JSON.stringify({
    source,
    cleanup,
    editorial,
    learning,
    style: audit ? styleAuditSummary(audit) : undefined,
    blocks,
  }, null, 2);
  await env.ASSETS.put(key, body, {
    httpMetadata: { contentType: "application/json; charset=utf-8" },
    customMetadata: { videoId, source },
  });
  await upsertArtifact(env, videoId, "formatted_blocks", key, body.length, "application/json; charset=utf-8");
  return key;
}

async function storeTranscriptEditorialAudit(env: Env, videoId: string, audit: TranscriptEditorialAudit) {
  const key = `transcripts/${videoId}.editorial.json`;
  const body = JSON.stringify(audit, null, 2);
  await env.ASSETS.put(key, body, {
    httpMetadata: { contentType: "application/json; charset=utf-8" },
    customMetadata: {
      videoId,
      source: audit.source,
      styleGuideVersion: audit.styleGuideVersion,
      split: String(audit.decision.split),
    },
  });
  await upsertArtifact(env, videoId, "transcript_editorial_audit", key, body.length, "application/json; charset=utf-8");
  return key;
}

async function storeTranscriptCleanupAudit(env: Env, videoId: string, audit: TranscriptCleanupAudit) {
  const key = `transcripts/${videoId}.cleanup.json`;
  const body = JSON.stringify(audit, null, 2);
  await env.ASSETS.put(key, body, {
    httpMetadata: { contentType: "application/json; charset=utf-8" },
    customMetadata: { videoId, source: audit.source },
  });
  await upsertArtifact(env, videoId, "transcript_cleanup", key, body.length, "application/json; charset=utf-8");
  return key;
}

async function storeTranscriptLearningProofreadAudit(env: Env, videoId: string, audit: TranscriptLearningProofreadAudit) {
  const key = `transcripts/${videoId}.learning-proofread.json`;
  const body = JSON.stringify(audit, null, 2);
  await env.ASSETS.put(key, body, {
    httpMetadata: { contentType: "application/json; charset=utf-8" },
    customMetadata: {
      videoId,
      source: audit.source,
      pipelineVersion: audit.pipelineVersion,
      model: audit.model || "disabled",
    },
  });
  await upsertArtifact(env, videoId, "transcript_learning_proofread", key, body.length, "application/json; charset=utf-8");
  return key;
}

interface TranscriptLearningConfigRow {
  champion_model: string;
  champion_rules_through_example_id: number;
  previous_champion_model: string | null;
  previous_rules_through_example_id: number | null;
  proofreader_enabled: number;
  last_evaluated_example_id: number;
  last_run_id: string | null;
}

async function applyTranscriptLearningProofreader(
  env: Env,
  metadata: VideoPayload,
  blocks: TranscriptBlock[],
): Promise<{ blocks: TranscriptBlock[]; audit: TranscriptLearningProofreadAudit }> {
  const originalWords = transcriptWords(transcriptBlocksToText(blocks)).length;
  const baseAudit: TranscriptLearningProofreadAudit = {
    pipelineVersion: TRANSCRIPT_LEARNING_PIPELINE_VERSION,
    enabled: false,
    source: "human_benchmark_champion",
    rulesThroughExampleId: 0,
    applied: [],
    rejected: [],
    originalWords,
    finalWords: originalWords,
    removedWords: 0,
    removalRatio: 0,
  };

  if (!transcriptLearningEnabled(env)) return { blocks, audit: { ...baseAudit, skippedReason: "disabled" } };
  if (!env.OPENROUTER_API_KEY) return { blocks, audit: { ...baseAudit, skippedReason: "openrouter_not_configured" } };

  try {
    const config = await ensureTranscriptLearningConfig(env);
    if (!config.proofreader_enabled) {
      return {
        blocks,
        audit: {
          ...baseAudit,
          model: config.champion_model,
          rulesThroughExampleId: config.champion_rules_through_example_id,
          skippedReason: "champion_not_yet_validated",
        },
      };
    }

    const maxWords = transcriptLearningMaxWords(env);
    if (originalWords > maxWords) {
      return {
        blocks,
        audit: {
          ...baseAudit,
          enabled: true,
          model: config.champion_model,
          rulesThroughExampleId: config.champion_rules_through_example_id,
          skippedReason: "transcript_exceeds_bounded_learning_size",
        },
      };
    }

    const rules = await loadTranscriptLearningRules(env, config.champion_rules_through_example_id);
    const inputBlocks = blocks.map((block, index) => ({ id: String(index), text: block.text }));
    const result = await runTranscriptLearningProofreader(
      env,
      config.champion_model,
      config.champion_rules_through_example_id,
      inputBlocks,
      rules,
    );
    const byId = new Map(result.blocks.map((block) => [block.id, block.text]));
    const finalBlocks = blocks.map((block, index) => ({ ...block, text: byId.get(String(index)) || block.text }));
    return {
      blocks: finalBlocks,
      audit: {
        pipelineVersion: TRANSCRIPT_LEARNING_PIPELINE_VERSION,
        enabled: true,
        source: "human_benchmark_champion",
        model: result.model,
        rulesThroughExampleId: result.rulesThroughExampleId,
        applied: result.applied,
        rejected: result.rejected,
        originalWords: result.originalWords,
        finalWords: result.finalWords,
        removedWords: result.removedWords,
        removalRatio: result.removalRatio,
      },
    };
  } catch (error) {
    console.warn("Transcript learning proofreader failed closed", metadata.videoId, error);
    return { blocks, audit: { ...baseAudit, skippedReason: "proofreader_error_fallback" } };
  }
}

async function runTranscriptLearningProofreader(
  env: Env,
  model: string,
  rulesThroughExampleId: number,
  blocks: Array<{ id: string; text: string }>,
  rules: TranscriptLearningRule[],
) {
  const batches = chunkTranscriptLearningBlocks(blocks, 1200);
  const patchGroups = await Promise.all(
    batches.map((batch) => requestTranscriptLearningPatches(env, model, batch, rules)),
  );
  const patches = patchGroups.flat().slice(0, transcriptLearningMaxPatches(env));
  return applyTranscriptLearningPatches(env, model, rulesThroughExampleId, blocks, patches, rules);
}

function chunkTranscriptLearningBlocks(blocks: Array<{ id: string; text: string }>, maximumWords: number) {
  const batches: Array<Array<{ id: string; text: string }>> = [];
  let current: Array<{ id: string; text: string }> = [];
  let words = 0;
  for (const block of blocks) {
    const blockWords = transcriptLearningWords(block.text).length;
    if (current.length && words + blockWords > maximumWords) {
      batches.push(current);
      current = [];
      words = 0;
    }
    current.push(block);
    words += blockWords;
  }
  if (current.length) batches.push(current);
  return batches.length ? batches : [blocks];
}

async function requestTranscriptLearningPatches(
  env: Env,
  model: string,
  blocks: Array<{ id: string; text: string }>,
  rules: TranscriptLearningRule[],
) {
  const ruleText = rules.length
    ? rules.map((rule) => `- ${rule.changeType}: ${JSON.stringify(rule.find)} -> ${JSON.stringify(rule.replace)} (${rule.examples} human example${rule.examples === 1 ? "" : "s"})`).join("\n")
    : "- No prior human word-correction examples are authorized yet.";
  const response = await openRouterFetch(env, {
    method: "POST",
    headers: openRouterHeaders(env),
    signal: AbortSignal.timeout(openRouterRequestTimeoutMs(env)),
    body: JSON.stringify({
      model,
      temperature: 0,
      max_tokens: 6000,
      reasoning: { effort: "low", exclude: true },
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content: `You are a conservative transcript proofreader evaluated against published human edits. Return exact local patches only; never return a rewritten transcript.

The spoken-word sequence is immutable. Never insert, paraphrase, reorder, summarize, censor, or remove substantive wording. Allowed patch categories:
- correction: only an exact find -> replace pair listed in the approved human corrections below.
- punctuation: punctuation and capitalization only; every word token must remain identical and in the same order.

Return one JSON object with a "patches" array. Each item requires the string fields "blockId", "category", "find", and "replace". For example: {"patches":[{"blockId":"0","category":"punctuation","find":"is, just","replace":"is just"}]}. Return {"patches":[]} when no patch is warranted.
Use the exact blockId supplied with the text and an exact, uniquely occurring substring from that block. Keep patches local and under 180 characters. Prefer no patch whenever uncertain.`,
        },
        {
          role: "user",
          content: `Approved corrections learned from earlier human-edited articles (not from the held-out article being evaluated):
${ruleText}

Transcript blocks:
${JSON.stringify(blocks)}`,
        },
      ],
    }),
  });
  if (!response.ok) throw new Error(`Transcript learning model failed: ${response.status} ${await response.text()}`);
  const payload = await response.json<Record<string, unknown>>();
  return parseTranscriptLearningPatches(extractOpenRouterText(payload), transcriptLearningMaxPatches(env));
}

function applyTranscriptLearningPatches(
  env: Env,
  model: string,
  rulesThroughExampleId: number,
  inputBlocks: Array<{ id: string; text: string }>,
  patches: TranscriptLearningPatch[],
  rules: TranscriptLearningRule[],
): TranscriptLearningProofreadResult {
  const blocks = inputBlocks.map((block) => ({ ...block }));
  const blockMap = new Map(blocks.map((block) => [block.id, block]));
  const applied: AppliedTranscriptLearningPatch[] = [];
  const rejected: RejectedTranscriptLearningPatch[] = [];
  const originalText = blocks.map((block) => block.text).join("\n\n");
  const originalWords = transcriptLearningWords(originalText).length;

  for (const patch of patches) {
    const block = blockMap.get(patch.blockId);
    if (!block) {
      rejected.push({ ...patch, rejectedReason: "block_not_found", safetyViolation: false });
      continue;
    }
    const result = applyTranscriptLearningPatch(block.text, patch, rules);
    if ("reason" in result) {
      rejected.push({ ...patch, rejectedReason: result.reason, safetyViolation: result.safetyViolation });
      continue;
    }
    block.text = result.text;
    applied.push({ ...patch, applied: 1 });
  }

  const finalText = blocks.map((block) => block.text).join("\n\n");
  const finalWords = transcriptLearningWords(finalText).length;
  const removedWords = originalWords - finalWords;
  const removalRatio = originalWords ? removedWords / originalWords : 0;
  const maxRemovalRatio = transcriptLearningMaxRemovalRatio(env);
  if (finalWords > originalWords || removalRatio > maxRemovalRatio) {
    return {
      blocks: inputBlocks.map((block) => ({ ...block })),
      applied: [],
      rejected: [
        ...rejected,
        ...applied.map((patch) => ({
          ...patch,
          rejectedReason: finalWords > originalWords ? "whole_output_added_words" : "whole_output_removal_ratio_exceeded",
          safetyViolation: true,
        })),
      ],
      model,
      rulesThroughExampleId,
      originalWords,
      finalWords: originalWords,
      removedWords: 0,
      removalRatio: 0,
    };
  }

  return { blocks, applied, rejected, model, rulesThroughExampleId, originalWords, finalWords, removedWords, removalRatio };
}

async function ensureTranscriptLearningConfig(env: Env) {
  const defaultChampion = env.TRANSCRIPT_LEARNING_CHAMPION_MODEL || "google/gemini-2.5-flash-lite";
  await env.DB.prepare(
    `INSERT OR IGNORE INTO transcript_learning_config(id, champion_model)
     VALUES (1, ?)`,
  ).bind(defaultChampion).run();
  const config = await env.DB.prepare("SELECT * FROM transcript_learning_config WHERE id = 1")
    .first<TranscriptLearningConfigRow>();
  if (!config) throw new Error("Could not initialize transcript learning configuration");
  return config;
}

async function loadTranscriptLearningRules(env: Env, throughExampleId: number) {
  if (throughExampleId <= 0) return [];
  const result = await env.DB.prepare(
    `SELECT change_type, find_text, replace_text, COUNT(DISTINCT example_id) AS examples
     FROM transcript_learning_changes AS c
     JOIN transcript_learning_examples AS e ON e.id = c.example_id
     WHERE c.safe = 1 AND e.automatic_learning_eligible = 1 AND c.example_id <= ?
       AND change_type IN ('correction', 'punctuation')
     GROUP BY change_type, find_text, replace_text
     ORDER BY examples DESC, MAX(example_id) DESC
     LIMIT ?`,
  ).bind(throughExampleId, transcriptLearningMaxRules(env)).all<{
    change_type: TranscriptLearningRule["changeType"];
    find_text: string;
    replace_text: string;
    examples: number;
  }>();
  return result.results.map((row) => ({
    changeType: row.change_type,
    find: row.find_text,
    replace: row.replace_text,
    examples: Number(row.examples) || 1,
  }));
}

function transcriptLearningEnabled(env: Env) { return env.ENABLE_TRANSCRIPT_LEARNING !== "0"; }
function transcriptLearningEvaluationInterval(env: Env) { return Math.round(boundedEnvNumber(env.TRANSCRIPT_LEARNING_EVALUATION_INTERVAL, 5, 2, 20)); }
function transcriptLearningMinimumExamples(env: Env) { return Math.round(boundedEnvNumber(env.TRANSCRIPT_LEARNING_MIN_EXAMPLES, 10, 4, 100)); }
function transcriptLearningMaxRules(env: Env) { return Math.round(boundedEnvNumber(env.TRANSCRIPT_LEARNING_MAX_RULES, 80, 10, 300)); }
function transcriptLearningMaxPatches(env: Env) { return Math.round(boundedEnvNumber(env.TRANSCRIPT_LEARNING_MAX_PATCHES, 60, 1, 120)); }
function transcriptLearningMaxWords(env: Env) { return Math.round(boundedEnvNumber(env.TRANSCRIPT_LEARNING_MAX_WORDS, 5000, 500, 10000)); }
function transcriptLearningMaxRemovalRatio(env: Env) { return boundedEnvNumber(env.TRANSCRIPT_LEARNING_MAX_REMOVAL_RATIO, 0.03, 0.001, 0.05); }

async function storeTranscriptStyleAudit(env: Env, videoId: string, audit: TranscriptStyleAudit) {
  const key = `transcripts/${videoId}.style.json`;
  const body = JSON.stringify(audit, null, 2);
  await env.ASSETS.put(key, body, {
    httpMetadata: { contentType: "application/json; charset=utf-8" },
    customMetadata: { videoId, source: audit.source, styleGuideVersion: audit.styleGuideVersion },
  });
  await upsertArtifact(env, videoId, "transcript_style_audit", key, body.length, "application/json; charset=utf-8");
  return key;
}

function styleAuditSummary(audit: TranscriptStyleAudit) {
  return {
    styleGuideVersion: audit.styleGuideVersion,
    passed: audit.passed,
    publicationReady: audit.publicationReady,
    checkedRules: audit.checkedRules,
    issues: audit.issues,
    review: audit.review,
    stats: audit.stats,
  };
}

function buildTranscriptStyleAudit(
  text: string,
  blocks: TranscriptBlock[],
  html: string,
  source: string,
  metadata?: VideoPayload,
): TranscriptStyleAudit {
  const issues: TranscriptStyleAuditIssue[] = [];
  const lines = text.replace(/\n+$/g, "").split("\n");

  if (/ {2,}/.test(text)) {
    issues.push({
      rule: "no_double_spaces",
      severity: "error",
      detail: "Formatted transcript contains consecutive literal spaces.",
    });
  }

  if (lines.some((line) => /^\s+\S/.test(line))) {
    issues.push({
      rule: "no_paragraph_indentation",
      severity: "error",
      detail: "Formatted transcript contains an indented paragraph line.",
    });
  }

  const untrimmedBlocks = blocks.filter((block) => block.text !== formatBlockText(block.text));
  if (untrimmedBlocks.length) {
    issues.push({
      rule: "blocks_trimmed_and_single_spaced",
      severity: "error",
      detail: `${untrimmedBlocks.length} block(s) are not normalized before publication.`,
    });
  }

  const sourceTypeMismatches = blocks.filter(
    (block) => block.type === "paragraph" && (block.source === "music" || block.source === "quoted_audio"),
  );
  if (sourceTypeMismatches.length) {
    issues.push({
      rule: "quoted_sources_use_blockquote",
      severity: "error",
      detail: `${sourceTypeMismatches.length} quoted/music source block(s) are marked as paragraph.`,
    });
  }

  const visibleSpeakerLabels = blocks.filter((block) => /^(?:Anthony|Host|Guest(?:\s+\d+)?|Speaker\s+\d+):\s+/i.test(block.text));
  if (visibleSpeakerLabels.length) {
    issues.push({
      rule: "no_added_visible_speaker_labels",
      severity: "warning",
      detail: `${visibleSpeakerLabels.length} block(s) begin with a speaker-style label; verify it exists in the original transcript.`,
    });
  }

  const midSentenceParagraphBreaks = findMidSentenceParagraphBreaks(blocks);
  if (midSentenceParagraphBreaks.length) {
    issues.push({
      rule: "no_same_speaker_mid_sentence_paragraph_breaks",
      severity: "error",
      detail: `${midSentenceParagraphBreaks.length} same-speaker paragraph break(s) split a sentence.`,
    });
  }

  if (/<(?:p|blockquote)[^>]*>\s+/.test(html)) {
    issues.push({
      rule: "html_no_leading_block_whitespace",
      severity: "error",
      detail: "Ghost HTML contains leading whitespace inside a paragraph or blockquote.",
    });
  }

  if (hasSplitDecimalNumber(text)) {
    issues.push({
      rule: "no_split_decimal_numbers",
      severity: "error",
      detail: "Formatted transcript contains whitespace or paragraph breaks inside decimal-style number tokens.",
    });
  }

  if (hasSplitInitialism(text)) {
    issues.push({
      rule: "no_split_initialisms",
      severity: "error",
      detail: "Formatted transcript contains whitespace or paragraph breaks inside a personal initialism or acronym.",
    });
  }

  const rogueCommaBlocks = blocks
    .map((block, index) => ({ block, index }))
    .filter(({ block }) => shouldCleanTranscriptFillers(block) && detectRogueTranscriptCommaRules(block.text).length > 0)
    .map(({ index }) => index);
  if (rogueCommaBlocks.length) {
    issues.push({
      rule: "no_high_confidence_rogue_commas",
      severity: "warning",
      detail: `${rogueCommaBlocks.length} host/guest paragraph block(s) contain a high-confidence pause-driven comma pattern.`,
    });
  }

  const sourceCounts = countBlockValues(blocks, (block) => block.source || "unset");
  const speakerCounts = countBlockValues(blocks, (block) => block.speaker || "unset");
  const deliveryCounts = countBlockValues(blocks, (block) => block.delivery || "unset");
  const editorialRoleCounts = countBlockValues(blocks, (block) => block.editorialRole || "unset");
  const unknownSourceBlocks = blocks
    .map((block, index) => ({ block, index }))
    .filter(({ block }) => block.source === "unknown" || !block.source || (block.type === "quote" && block.source === "host") || hasContradictorySourceSpeaker(block))
    .map(({ index }) => index);
  const lowConfidenceSourceBlocks = blocks
    .map((block, index) => ({ block, index }))
    .filter(({ block }) => isLowConfidenceSourceBlock(block))
    .map(({ index }) => index);
  const reviewReasons = transcriptPublicationReviewReasons(blocks, source, metadata, {
    unknownSourceBlocks,
    lowConfidenceSourceBlocks,
    visibleSpeakerLabelBlocks: visibleSpeakerLabels.length,
  });
  const stats = {
    blocks: blocks.length,
    paragraphBlocks: blocks.filter((block) => block.type === "paragraph").length,
    quoteBlocks: blocks.filter((block) => block.type === "quote").length,
    timedBlocks: blocks.filter((block) => block.start && block.end).length,
    sourceCounts,
    speakerCounts,
    deliveryCounts,
    editorialRoleCounts,
    speakerSwitches: countSpeakerSwitches(blocks),
    unknownSourceBlocks,
    lowConfidenceSourceBlocks,
    rogueCommaBlocks,
    midSentenceParagraphBreaks,
  };
  const errors = issues.filter((issue) => issue.severity === "error");
  const passed = errors.length === 0;
  const review = {
    needsReview: reviewReasons.length > 0 || issues.some((issue) => issue.severity === "warning"),
    reasons: reviewReasons,
  };

  return {
    styleGuideVersion: STYLE_GUIDE_VERSION,
    source,
    passed,
    publicationReady: passed && !review.needsReview,
    checkedRules: TRANSCRIPT_STRUCTURAL_STYLE_RULES,
    transcriptOnlyRules: TRANSCRIPT_ENTITY_STYLE_RULES,
    generatedProseRules: GENERATED_PROSE_STYLE_RULES,
    issues,
    review,
    stats,
  };
}

function countBlockValues(blocks: TranscriptBlock[], valueForBlock: (block: TranscriptBlock) => string) {
  const counts: Record<string, number> = {};
  for (const block of blocks) {
    const value = valueForBlock(block);
    counts[value] = (counts[value] || 0) + 1;
  }
  return counts;
}

function isLowConfidenceSourceBlock(block: TranscriptBlock) {
  if (block.source === "host") return false;
  if (typeof block.confidence !== "number") return true;
  return block.confidence < 0.6;
}

function hasContradictorySourceSpeaker(block: TranscriptBlock) {
  const speakerSource = sourceForSpeaker(block.speaker);
  if (!speakerSource || !block.source || block.source === "unknown") return false;
  return speakerSource !== block.source;
}

function countSpeakerSwitches(blocks: TranscriptBlock[]) {
  let switches = 0;
  let previous: string | undefined;
  for (const block of blocks) {
    const current = block.speaker || block.source;
    if (previous && current && current !== previous) switches += 1;
    if (current) previous = current;
  }
  return switches;
}

function findMidSentenceParagraphBreaks(blocks: TranscriptBlock[]) {
  const indexes: number[] = [];
  for (let index = 1; index < blocks.length; index += 1) {
    if (isMidSentenceParagraphBreak(blocks[index - 1], blocks[index])) indexes.push(index);
  }
  return indexes;
}

function transcriptPublicationReviewReasons(
  blocks: TranscriptBlock[],
  source: string,
  metadata: Maybe<VideoPayload>,
  checks: { unknownSourceBlocks: number[]; lowConfidenceSourceBlocks: number[]; visibleSpeakerLabelBlocks: number },
) {
  const reasons: string[] = [];
  const guestBlocks = blocks.filter((block) => block.source === "guest");
  const nonHostBlocks = blocks.filter((block) => block.source && block.source !== "host");
  const interviewLike = looksLikeInterviewContent(metadata);

  if (checks.unknownSourceBlocks.length) {
    reasons.push(`${checks.unknownSourceBlocks.length} block(s) have unknown or contradictory source metadata.`);
  }
  if (checks.lowConfidenceSourceBlocks.length) {
    reasons.push(`${checks.lowConfidenceSourceBlocks.length} non-host source block(s) are missing confidence or below the confidence threshold.`);
  }
  if (checks.visibleSpeakerLabelBlocks) {
    reasons.push(`${checks.visibleSpeakerLabelBlocks} block(s) start with visible speaker-label-looking text and need source verification.`);
  }
  if (!isAudioBackedFormattingSource(source) && nonHostBlocks.length) {
    reasons.push("Non-host source blocks were detected without audio-backed segmentation.");
  }
  if (guestBlocks.length && !isAudioBackedFormattingSource(source)) {
    reasons.push("Guest/interview speech was detected without audio-backed segmentation.");
  }
  if (interviewLike && !isAudioBackedFormattingSource(source)) {
    reasons.push("The video metadata looks interview-like, but formatting did not use audio-backed segmentation.");
  }
  if (interviewLike && guestBlocks.length === 0) {
    reasons.push("The video metadata looks interview-like, but no guest speaker blocks were detected.");
  }

  return reasons;
}

function isAudioBackedFormattingSource(source: string) {
  return source === "openrouter_audio" || source === "openrouter_audio_chunked" || source === "openrouter_audio_segments";
}

function looksLikeInterviewContent(metadata: Maybe<VideoPayload>) {
  const text = `${metadata?.title || ""}\n${metadata?.description || ""}`;
  return /\b(?:interview|q\s*&\s*a|q&a|conversation with|talking to|talks? with|speaks? with|chats? with|in conversation)\b/i.test(text);
}

function assertTranscriptStyleAudit(audit: TranscriptStyleAudit) {
  const errors = audit.issues.filter((issue) => issue.severity === "error");
  if (!errors.length) return;
  throw new Error(`Transcript style validation failed: ${errors.map((issue) => issue.rule).join(", ")}`);
}

function hasSplitDecimalNumber(text: string) {
  return /\b\d+\.\s+\d/.test(text) || /\b\d+\.\s*\n\s*\n\s*\d/.test(text);
}

function hasSplitInitialism(text: string) {
  return /\bA\.\s+I\./.test(text) ||
    /\bA\.\s*\n\s*\n\s*I\./.test(text) ||
    /\bJ\.\s+R\.\s+R\.\s+Tolkien\b/.test(text) ||
    /\bJ\.\s*\n\s*\n\s*R\.\s+R\.\s+Tolkien\b/.test(text);
}

function buildClassificationPrompt(
  metadata: VideoPayload,
  transcriptText: string,
  baseBlocks: TranscriptBlock[],
  context: FormattingContext = {},
  audioAttached = false,
) {
  const vttText = compactVttForPrompt(context.vttText, context.maxVttChars);
  return `Classify pre-built transcript blocks for a Ghost article.

Editorial direction:
- The block text is already fixed. Do not return replacement transcript text.
- Mark a block as "quote" when the transcript is Anthony reading someone else's words, a song/clip is being transcribed, or non-interview source audio is speaking.
- Do not mark a block as "quote" just because Anthony mentions another person. Use "quote" only when the words themselves are being quoted or come from another speaker/source in context.
- Use "paragraph" for Anthony's own commentary.
- If audio is attached, use voice, music bed, delivery, timing cues, and transcript context to separate Anthony's commentary from songs, quoted clips, and guest/interview speakers.
- If audio is not attached, use the transcript and VTT timing cues only.
- Pre-built blocks may include approximate VTT time ranges. Use those ranges to map each block to the attached audio.
- Use consistent non-visible speaker labels for the same voice across the whole video: "Anthony" for Anthony, "guest_1", "guest_2", etc. for interview guests, "music_clip" for music, and "quoted_source" for non-music quoted audio.
- For interviews, mark Anthony's turns as paragraph/source "host" and guest turns as paragraph/source "guest"; do not merge different speakers. The Ghost renderer formats interview speaker turns without blockquotes.
- If speaker identity is ambiguous, prefer "paragraph" and source "unknown".
- Do not add headings, bullets, timestamps, summaries, commentary, markdown, quote marks, or speaker labels.
- Follow The Needle Drop transcript structural style guide (${STYLE_GUIDE_VERSION}) without changing words:
${styleGuideBullets(TRANSCRIPT_STRUCTURAL_STYLE_RULES)}
- Preserve fixed entity styling exactly. The correction pass may already have inserted track-title quotes, album italics, and first-main-artist bold markers.
- The Ghost renderer turns accepted markers and glossary metadata into HTML. Do not enforce style-guide rules by rewriting transcript words.
- Generated-prose rules are not transcript rewrite rules: ${GENERATED_PROSE_STYLE_RULES.join(" ")}
- Return JSON only in this exact shape: {"blocks":[{"id":0,"type":"paragraph","source":"host","speaker":"Anthony","confidence":0.9},{"id":1,"type":"quote","source":"music","speaker":"music_clip","confidence":0.8}]}
- Allowed type values: "paragraph", "quote".
- Allowed source values: "host", "music", "quoted_audio", "guest", "unknown".
- Speaker is a short non-visible label for audit metadata only. Do not include speaker labels in text.

Video:
${JSON.stringify({ title: metadata.title, video_id: metadata.videoId, video_url: metadata.videoUrl }, null, 2)}

Audio attached: ${audioAttached ? "yes" : "no"}

VTT timing cues:
<vtt>
${vttText || "not available"}
</vtt>

Full corrected transcript, for context only:
<transcript>
${transcriptText}
</transcript>

Pre-built blocks to classify:
<blocks>
${baseBlocks.map((block, index) => `${index}${blockTimeRangeLabel(block)}. ${block.text}`).join("\n\n")}
</blocks>`;
}

function blockTimeRangeLabel(block: TranscriptBlock) {
  return block.start && block.end ? ` [${block.start} --> ${block.end}]` : "";
}

function compactVttForPrompt(vttText: Maybe<string>, maxChars = 12000) {
  if (!vttText) return "";
  const cleaned = vttText
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && line !== "WEBVTT" && !/^\d+$/.test(line))
    .join("\n");
  if (cleaned.length <= maxChars) return cleaned;
  const head = cleaned.slice(0, Math.floor(maxChars * 0.65));
  const tail = cleaned.slice(-Math.floor(maxChars * 0.25));
  return `${head}\n\n[...VTT truncated for prompt...]\n\n${tail}`;
}

function transcriptBlocksFromVttTiming(vttText: Maybe<string>, transcriptText: string): TranscriptBlock[] | undefined {
  const cues = parseVttCues(vttText);
  if (cues.length < 3) return undefined;

  const wordSpans = transcriptWordSpans(transcriptText);
  if (!wordSpans.length) return undefined;

  const cueRanges: Array<{ startWord: number; endWord: number; start: string; end: string }> = [];
  let cursor = 0;
  for (const cue of cues) {
    const wordCount = transcriptWords(cue.text).length;
    if (!wordCount) continue;
    if (cursor >= wordSpans.length) break;
    const startWord = cursor;
    const endWord = Math.min(wordSpans.length - 1, cursor + wordCount - 1);
    cueRanges.push({ startWord, endWord, start: cue.start, end: cue.end });
    cursor += wordCount;
  }
  if (!cueRanges.length) return undefined;

  const coverage = cursor / wordSpans.length;
  if (coverage < 0.97 || coverage > 1.03) return undefined;

  const groups: Array<{ startWord: number; endWord: number; start: string; end: string }> = [];
  let current: { startWord: number; endWord: number; start: string; end: string } | undefined;
  let currentWords = 0;

  for (const range of cueRanges) {
    if (!current) {
      current = { ...range };
      currentWords = range.endWord - range.startWord + 1;
      continue;
    }

    const currentStart = vttTimestampToSeconds(current.start);
    const rangeEnd = vttTimestampToSeconds(range.end);
    const duration = currentStart !== undefined && rangeEnd !== undefined ? rangeEnd - currentStart : undefined;
    const shouldBreak =
      currentWords >= 32 ||
      (duration !== undefined && duration >= 7) ||
      (currentWords >= 10 && transcriptRangeEndsWithSentencePunctuation(transcriptText, wordSpans, current.endWord));

    if (shouldBreak) {
      groups.push(current);
      current = { ...range };
      currentWords = range.endWord - range.startWord + 1;
    } else {
      current.endWord = range.endWord;
      current.end = range.end;
      currentWords += range.endWord - range.startWord + 1;
    }
  }
  if (current) groups.push(current);

  const blocks = groups.map((group, index) => {
    const startChar = index === 0 ? 0 : wordSpans[group.startWord].start;
    const nextGroup = groups[index + 1];
    const endChar = nextGroup ? wordSpans[nextGroup.startWord].start : transcriptText.length;
    return {
      type: "paragraph" as const,
      text: transcriptText.slice(startChar, endChar).replace(/\s+/g, " ").trim(),
      start: group.start,
      end: group.end,
    };
  }).filter((block) => block.text);

  return preservesWords(transcriptBlocksToText(blocks), transcriptText) ? blocks : undefined;
}

function transcriptWordSpans(text: string) {
  const spans: Array<{ start: number; end: number; text: string }> = [];
  const pattern = /[a-z0-9$]+(?:'[a-z0-9]+)?/gi;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text))) {
    spans.push({ start: match.index, end: match.index + match[0].length, text: match[0] });
  }
  return spans;
}

function transcriptRangeEndsWithSentencePunctuation(
  text: string,
  wordSpans: Array<{ start: number; end: number; text: string }>,
  endWord: number,
) {
  const span = wordSpans[endWord];
  const nextSpan = wordSpans[endWord + 1];
  if (!span) return false;
  const between = text.slice(span.end, nextSpan?.start ?? text.length);
  return /[.!?]["')\]]?\s*$/.test(between);
}

function addVttTimingToTranscriptBlocks(blocks: TranscriptBlock[], vttText: Maybe<string>) {
  const cues = parseVttCues(vttText);
  if (!cues.length) return blocks;

  const spans: Array<{ startWord: number; endWord: number; start: string; end: string }> = [];
  let cueWordCursor = 0;
  for (const cue of cues) {
    const wordCount = transcriptWords(cue.text).length;
    if (!wordCount) continue;
    spans.push({
      startWord: cueWordCursor,
      endWord: cueWordCursor + wordCount - 1,
      start: cue.start,
      end: cue.end,
    });
    cueWordCursor += wordCount;
  }
  if (!spans.length) return blocks;

  let blockWordCursor = 0;
  let spanCursor = 0;
  return blocks.map((block) => {
    const wordCount = transcriptWords(block.text).length;
    if (!wordCount) return block;

    const startWord = blockWordCursor;
    const endWord = blockWordCursor + wordCount - 1;
    blockWordCursor += wordCount;

    while (spanCursor < spans.length - 1 && spans[spanCursor].endWord < startWord) {
      spanCursor += 1;
    }

    const startSpan = findVttSpanForWord(spans, startWord, spanCursor);
    const endSpan = findVttSpanForWord(spans, endWord, spanCursor) || startSpan;
    if (!startSpan || !endSpan) return block;

    return { ...block, start: startSpan.start, end: endSpan.end };
  });
}

function inferTranscriptDurationSeconds(blocks: TranscriptBlock[]) {
  for (let index = blocks.length - 1; index >= 0; index -= 1) {
    const end = blocks[index].end || blocks[index].start;
    const seconds = end ? vttTimestampToSeconds(end) : undefined;
    if (seconds !== undefined && seconds > 0) return seconds;
  }
  return undefined;
}

function timedBlocksForRange(blocks: TranscriptBlock[], startSeconds: number, endSeconds: number) {
  const safeStart = Math.max(0, startSeconds);
  return blocks
    .map((block, index) => ({ block, index }))
    .filter(({ block }) => {
      const blockStart = block.start ? vttTimestampToSeconds(block.start) : undefined;
      const blockEnd = block.end ? vttTimestampToSeconds(block.end) : blockStart;
      if (blockStart === undefined || blockEnd === undefined) return false;
      return blockEnd >= safeStart && blockStart <= endSeconds;
    });
}

function compactVttForRange(vttText: Maybe<string>, startSeconds: number, endSeconds: number) {
  const cues = parseVttCues(vttText)
    .filter((cue) => {
      const start = vttTimestampToSeconds(cue.start);
      const end = vttTimestampToSeconds(cue.end);
      if (start === undefined || end === undefined) return false;
      return end >= Math.max(0, startSeconds) && start <= endSeconds;
    })
    .map((cue) => `${cue.start} --> ${cue.end}\n${cue.text}`);
  return cues.length ? cues.join("\n\n") : undefined;
}

function mergeTranscriptBlockClassification(original: TranscriptBlock, classified: TranscriptBlock) {
  const next = { ...original };
  next.type = classified.type;
  if (classified.source) next.source = classified.source;
  if (classified.speaker) next.speaker = classified.speaker;
  if (typeof classified.confidence === "number") next.confidence = classified.confidence;
  return next;
}

function parseVttCues(vttText: Maybe<string>) {
  if (!vttText) return [];
  const lines = vttText.split(/\r?\n/);
  const cues: Array<{ start: string; end: string; text: string }> = [];
  let offsetSeconds = 0;
  let lastAbsoluteEnd = 0;

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index].trim();
    const match = line.match(/^([0-9:.]+)\s+-->\s+([0-9:.]+)/);
    if (!match) continue;

    const textLines: string[] = [];
    index += 1;
    while (index < lines.length) {
      const textLine = lines[index].trim();
      if (!textLine) break;
      if (/^[0-9:.]+\s+-->\s+[0-9:.]+/.test(textLine)) {
        index -= 1;
        break;
      }
      if (!/^\d+$/.test(textLine)) textLines.push(textLine);
      index += 1;
    }

    const text = textLines
      .join(" ")
      .replace(/<[^>]+>/g, "")
      .replace(/\s+/g, " ")
      .trim();
    if (!text) continue;

    const rawStart = vttTimestampToSeconds(match[1]);
    const rawEnd = vttTimestampToSeconds(match[2]);
    if (rawStart === undefined || rawEnd === undefined) {
      cues.push({ start: match[1], end: match[2], text });
      continue;
    }

    if (cues.length && rawStart + offsetSeconds + 0.25 < lastAbsoluteEnd) {
      offsetSeconds = lastAbsoluteEnd;
    }

    const absoluteStart = rawStart + offsetSeconds;
    const absoluteEnd = Math.max(rawEnd + offsetSeconds, absoluteStart);
    lastAbsoluteEnd = Math.max(lastAbsoluteEnd, absoluteEnd);
    cues.push({
      start: formatVttSeconds(absoluteStart),
      end: formatVttSeconds(absoluteEnd),
      text,
    });
  }

  return cues;
}

function vttTimestampToSeconds(timestamp: string) {
  const parts = timestamp.split(":");
  const secondsText = parts.pop();
  if (!secondsText) return undefined;
  const seconds = Number(secondsText);
  if (!Number.isFinite(seconds)) return undefined;

  let total = seconds;
  let multiplier = 60;
  while (parts.length) {
    const value = Number(parts.pop());
    if (!Number.isFinite(value)) return undefined;
    total += value * multiplier;
    multiplier *= 60;
  }
  return total;
}

function formatVttSeconds(totalSeconds: number) {
  const safeSeconds = Math.max(0, totalSeconds);
  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / 60);
  const seconds = safeSeconds % 60;
  const secondsText = seconds.toFixed(3).padStart(6, "0");
  return hours
    ? `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${secondsText}`
    : `${String(minutes).padStart(2, "0")}:${secondsText}`;
}

function findVttSpanForWord(
  spans: Array<{ startWord: number; endWord: number; start: string; end: string }>,
  wordIndex: number,
  startAt = 0,
) {
  for (let index = Math.max(0, startAt); index < spans.length; index += 1) {
    const span = spans[index];
    if (wordIndex >= span.startWord && wordIndex <= span.endWord) return span;
    if (span.startWord > wordIndex) break;
  }
  return undefined;
}

function deterministicFormattedTranscript(text: string) {
  return transcriptBlocksToText(deterministicTranscriptBlocks(text));
}

function deterministicTranscriptBlocks(text: string, maxSentences = 2, maxChars = 420): TranscriptBlock[] {
  return paragraphizeTranscript(text, maxSentences, maxChars)
    .flatMap(splitDeterministicQuoteFragments)
    .map((paragraph) => ({ type: "paragraph", text: paragraph }));
}

function splitDeterministicQuoteFragments(paragraph: string) {
  const text = paragraph.trim();
  if (!text) return [];

  const pieces: string[] = [];
  let cursor = 0;
  while (cursor < text.length) {
    const start = findDeterministicQuoteStart(text, cursor);
    if (start === undefined) {
      pieces.push(text.slice(cursor));
      break;
    }

    if (start > cursor) pieces.push(text.slice(cursor, start));
    const end = findDeterministicQuoteEnd(text, start);
    pieces.push(text.slice(start, end));
    cursor = end;
  }

  return pieces.map((piece) => piece.replace(/\s+/g, " ").trim()).filter(Boolean);
}

function findDeterministicQuoteStart(text: string, fromIndex: number) {
  const pattern = /\b(?:Remember who you (?:are|were)|We just want to work|It's for the guys who (?:gonna|go) fight|For the guys who (?:gonna|go) fight|I'm a wretch|Let's be like you|The race in your past|Told you it's bad|Before they put your kids|For the only lives that mattered|You got a tag)\b/gi;
  pattern.lastIndex = fromIndex;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text))) {
    const index = match.index;
    if (isLikelyQuotedAudioStartBoundary(text, index)) return index;
  }
  return undefined;
}

function isLikelyQuotedAudioStartBoundary(text: string, index: number) {
  if (index === 0) return true;
  const before = text.slice(Math.max(0, index - 24), index);
  return /(?:^|[.!?]["']?\s+|Hey,\s+)$/i.test(before);
}

function findDeterministicQuoteEnd(text: string, start: number) {
  const rest = text.slice(start);
  const hostCue = rest.match(/\s+(?=(?:Oh my God\.|Oh, God\.|Oh, oh,|Watch out,|Wait,|Leave Shab|God, there's|That shitty|I love how|All right,|Alright,|See,|I'm sorry,|What are we|Are the cops|That's when|That is when|Incredible, Tom|I think I've|Well, that's)\b)/i);
  if (hostCue?.index !== undefined && hostCue.index > 0) return start + hostCue.index;
  return text.length;
}

function normalizeFormattedText(text: string) {
  return text
    .replace(/^```(?:text)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .split(/\n\s*\n/g)
    .map((paragraph) => paragraph.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n\n")
    .trim() + "\n";
}

function parseFormattedTranscriptBlocks(text: string): TranscriptBlock[] {
  const cleaned = text
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "");
  const parsed = JSON.parse(cleaned) as unknown;
  const rawBlocks = Array.isArray(parsed)
    ? parsed
    : Array.isArray(recordValue(parsed)?.blocks)
      ? recordValue(parsed)?.blocks
      : [];
  return normalizeTranscriptBlocks(rawBlocks);
}

function parseFormattedTranscriptResult(text: string, baseBlocks: TranscriptBlock[]) {
  const cleaned = text
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "");
  const parsed = JSON.parse(cleaned) as unknown;
  const record = recordValue(parsed);
  const rawBlocks = Array.isArray(parsed)
    ? parsed
    : Array.isArray(record?.blocks)
      ? record.blocks
      : Array.isArray(record?.classifications)
        ? record.classifications
        : [];

  const next = baseBlocks.map((block) => ({ ...block }));
  let applied = 0;

  for (const rawBlock of rawBlocks) {
    const item = recordValue(rawBlock);
    if (!item) continue;
    const id = numericBlockId(item.id ?? item.index ?? item.block_id);
    if (id === undefined || id < 0 || id >= next.length) continue;

    const rawType = typeof item.type === "string" ? item.type.toLowerCase() : "";
    const rawSource = typeof item.source === "string" ? item.source.toLowerCase() : "";
    const speaker = typeof item.speaker === "string" ? item.speaker.replace(/\s+/g, " ").trim().slice(0, 80) : undefined;
    const confidence = typeof item.confidence === "number" && Number.isFinite(item.confidence)
      ? Math.min(1, Math.max(0, item.confidence))
      : undefined;

    next[id].type = rawType === "quote" || rawType === "blockquote" ? "quote" : "paragraph";
    const source = normalizeTranscriptBlockSource(rawSource);
    if (source) next[id].source = source;
    if (speaker) next[id].speaker = speaker;
    if (confidence !== undefined) next[id].confidence = confidence;
    applied += 1;
  }

  if (applied > 0) return next;

  const legacyBlocks = normalizeTranscriptBlocks(rawBlocks);
  return legacyBlocks.length ? legacyBlocks : next;
}

function numericBlockId(value: unknown) {
  if (typeof value === "number" && Number.isInteger(value)) return value;
  if (typeof value === "string" && /^\d+$/.test(value.trim())) return Number(value);
  return undefined;
}

function normalizeTranscriptBlocks(rawBlocks: unknown): TranscriptBlock[] {
  if (!Array.isArray(rawBlocks)) return [];
  const normalized: TranscriptBlock[] = [];
  for (const block of rawBlocks) {
    const record = recordValue(block);
    const text = typeof record?.text === "string" ? record.text.replace(/\s+/g, " ").trim() : "";
    if (!text) continue;

    const rawType = typeof record?.type === "string" ? record.type.toLowerCase() : "";
    const rawSource = typeof record?.source === "string" ? record.source.toLowerCase() : "";
    const speaker = typeof record?.speaker === "string" ? record.speaker.replace(/\s+/g, " ").trim().slice(0, 80) : undefined;
    const confidence = typeof record?.confidence === "number" && Number.isFinite(record.confidence)
      ? Math.min(1, Math.max(0, record.confidence))
      : undefined;

    const item: TranscriptBlock = {
      type: rawType === "quote" || rawType === "blockquote" ? "quote" : "paragraph",
      text,
    };
    const source = normalizeTranscriptBlockSource(rawSource);
    if (source) item.source = source;
    if (speaker) item.speaker = speaker;
    if (confidence !== undefined) item.confidence = confidence;
    normalized.push(item);
  }
  return normalized;
}

function normalizeTranscriptBlockSource(value: string): TranscriptBlock["source"] {
  if (value === "host" || value === "music" || value === "quoted_audio" || value === "guest" || value === "unknown") {
    return value;
  }
  if (value === "song" || value === "lyrics" || value === "music_clip") return "music";
  if (value === "clip" || value === "quote" || value === "sample") return "quoted_audio";
  if (value === "interview" || value === "guest_speaker") return "guest";
  return undefined;
}

function transcriptBlocksToText(blocks: TranscriptBlock[]) {
  return blocks.map((block) => formatBlockText(block.text)).filter(Boolean).join("\n\n").trim() + "\n";
}

function prepareTranscriptBlocksForPublication(blocks: TranscriptBlock[], metadata?: VideoPayload) {
  const normalized = blocks.map((block) => ({ ...block, text: formatBlockText(block.text) })).filter((block) => block.text);
  return mergeSentenceContinuationBlocks(repairInterviewPublicationBlocks(normalized, metadata));
}

function repairInterviewPublicationBlocks(blocks: TranscriptBlock[], metadata?: VideoPayload) {
  if (!shouldRenderInterviewTranscript(blocks, metadata)) return blocks;
  let repaired = splitEmbeddedInterviewQuestionFragments(blocks);
  repaired = splitLeadingInterviewAnswerTailFragments(repaired);
  repaired = smoothInterviewSpeakerRuns(repaired);
  repaired = splitEmbeddedHostCueFromGuestBlocks(repaired);
  repaired = convertMisclassifiedInterviewGuestQuestionBlocks(repaired);
  repaired = splitLeadingGuestFragmentsFromHostBlocks(repaired);
  repaired = convertMisclassifiedInterviewHostAnswerBlocks(repaired);
  repaired = splitEmbeddedHostCueFromGuestBlocks(repaired);
  repaired = convertMisclassifiedInterviewGuestQuestionBlocks(repaired);
  repaired = splitLeadingGuestFragmentsFromHostBlocks(repaired);
  repaired = smoothInterviewSpeakerRuns(repaired);
  return mergeInterviewSentenceContinuationBlocks(repaired);
}

function splitEmbeddedInterviewQuestionFragments(blocks: TranscriptBlock[]) {
  const next: TranscriptBlock[] = [];

  for (const block of blocks) {
    const previous = next[next.length - 1];
    const split = previous?.source === "host" && block.source === "guest" && block.type === "paragraph"
      ? splitLeadingInterviewQuestion(block.text)
      : undefined;

    if (!split) {
      next.push(block);
      continue;
    }

    next.push({
      ...block,
      text: split.question,
      source: "host",
      speaker: "Anthony",
      confidence: Math.min(block.confidence ?? 0.75, 0.75),
    });
    next.push({
      ...block,
      text: split.answer,
      source: "guest",
      speaker: block.speaker && block.speaker !== "Anthony" ? block.speaker : "guest_1",
    });
  }

  return next;
}

function splitLeadingInterviewQuestion(text: string) {
  const clean = formatBlockText(text);
  const questionEnd = clean.indexOf("?");
  if (questionEnd < 0 || questionEnd > 220) return undefined;

  const question = clean.slice(0, questionEnd + 1).trim();
  const answer = clean.slice(questionEnd + 1).trim();
  if (!question || !answer) return undefined;
  if (/^(?:you know|you get what i'm saying|does that make sense to you)\??$/i.test(question)) return undefined;
  const questionWords = transcriptWords(question).length;
  if (!isShortInterviewQuestion(question) && questionWords < 4) return undefined;
  if (answer.length < 20) return undefined;
  if (!looksLikeInterviewQuestionText(question)) return undefined;
  if (!looksLikeInterviewAnswerStart(answer)) return undefined;

  return { question, answer };
}

function splitLeadingInterviewAnswerTailFragments(blocks: TranscriptBlock[]) {
  const next: TranscriptBlock[] = [];

  for (const block of blocks) {
    const previous = next[next.length - 1];
    const split = previous?.source === "guest" && block.source === "host" && block.type === "paragraph"
      ? splitLeadingInterviewAnswerTail(block.text)
      : undefined;

    if (!split) {
      next.push(block);
      continue;
    }

    next[next.length - 1] = mergeTranscriptBlocks(previous, {
      ...block,
      text: split.answerTail,
      source: "guest",
      speaker: previous.speaker && previous.speaker !== "Anthony" ? previous.speaker : previousGuestSpeaker(next, next.length - 1) || "guest_1",
      confidence: Math.min(block.confidence ?? 0.75, previous.confidence ?? 0.75, 0.75),
    });
    next.push({
      ...block,
      text: split.hostText,
      source: "host",
      speaker: "Anthony",
      confidence: Math.min(block.confidence ?? 0.75, 0.75),
    });
  }

  return next;
}

function splitLeadingGuestFragmentsFromHostBlocks(blocks: TranscriptBlock[]) {
  const next: TranscriptBlock[] = [];

  for (const block of blocks) {
    const previous = next[next.length - 1];
    const split = block.source === "host" && block.type === "paragraph" && hasPriorGuestTurn(next)
      ? splitLeadingGuestFragmentBeforeHostCue(block.text)
      : undefined;

    if (!split || !previous || !hasGuestAnswerContext(previous)) {
      next.push(block);
      continue;
    }

    const guestFragment: TranscriptBlock = {
      ...block,
      type: "paragraph",
      text: split.guestText,
      source: "guest",
      speaker: previousGuestSpeaker(next, next.length - 1) || "guest_1",
      confidence: Math.min(block.confidence ?? 0.75, previous.confidence ?? 0.75, 0.75),
    };
    if (previous.source === "guest" && previous.type === "paragraph") {
      next[next.length - 1] = mergeTranscriptBlocks(previous, guestFragment);
    } else {
      next.push(guestFragment);
    }
    next.push({
      ...block,
      text: split.hostText,
      source: "host",
      speaker: "Anthony",
      confidence: Math.min(block.confidence ?? 0.75, 0.75),
    });
  }

  return next;
}

function splitEmbeddedHostCueFromGuestBlocks(blocks: TranscriptBlock[]) {
  const next: TranscriptBlock[] = [];

  for (const block of blocks) {
    const split = block.source === "guest" && block.type === "paragraph" && hasPriorHostTurn(next)
      ? splitLeadingGuestFragmentBeforeHostCue(block.text)
      : undefined;

    if (!split) {
      next.push(block);
      continue;
    }

    const previous = next[next.length - 1];
    const guestFragment: TranscriptBlock = {
      ...block,
      text: split.guestText,
      source: "guest",
      speaker: previousGuestSpeaker(next, next.length) || block.speaker || "guest_1",
      confidence: Math.min(block.confidence ?? 0.75, 0.75),
    };
    if (previous?.source === "guest" && previous.type === "paragraph") {
      next[next.length - 1] = mergeTranscriptBlocks(previous, guestFragment);
    } else {
      next.push(guestFragment);
    }
    next.push({
      ...block,
      text: split.hostText,
      source: "host",
      speaker: "Anthony",
      confidence: Math.min(block.confidence ?? 0.75, 0.75),
    });
  }

  return next;
}

function splitLeadingGuestFragmentBeforeHostCue(text: string) {
  const clean = formatBlockText(text);
  if (startsWithInterviewHostCue(clean)) return undefined;

  const pattern = /(^|[.!?]\s+)(well|right|now|nice|hmm|no,?\s+(?:that's|it's|it does|it's true)|so\s+(?:i mean|you|you're|the plan|what|when|how|do|did|does|is|are|would|could|should|can|we)|and\s+(?:were|what|when|how|do|did|does|is|are|would|could|should|can|you)|let me|look,?\s+you|before we|as far as|i mean|i guess|i(?:\s+also)?\s+wanted\s+to\s+ask|i\s+want\s+to\s+ask)\b/gi;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(clean))) {
    const cueStart = match.index + match[1].length;
    if (cueStart <= 0) continue;

    const guestText = clean.slice(0, cueStart).trim();
    const hostText = clean.slice(cueStart).trim();
    const guestWords = transcriptWords(guestText).length;
    if (guestWords < 1 || guestWords > 90 || hostText.length < 20) continue;
    if (!looksLikeGuestAnswerFragment(guestText)) continue;
    return { guestText, hostText };
  }
  return undefined;
}

function convertMisclassifiedInterviewHostAnswerBlocks(blocks: TranscriptBlock[]) {
  const next = blocks.map((block) => ({ ...block }));
  let seenGuest = false;

  for (let index = 0; index < next.length; index += 1) {
    const block = next[index];
    if (block.source === "guest") seenGuest = true;
    if (!seenGuest || block.source !== "host" || block.type !== "paragraph") continue;
    if (looksLikeInterviewHostTurnText(block.text)) continue;
    if (!hasNearbyGuestAnswerContext(next, index)) continue;
    if (!looksLikeGuestAnswerFragment(block.text)) continue;

    block.source = "guest";
    block.speaker = previousGuestSpeaker(next, index) || "guest_1";
    block.confidence = Math.min(block.confidence ?? 0.75, 0.75);
    seenGuest = true;
  }

  return next;
}

function convertMisclassifiedInterviewGuestQuestionBlocks(blocks: TranscriptBlock[]) {
  const next = blocks.map((block) => ({ ...block }));

  for (let index = 0; index < next.length; index += 1) {
    const block = next[index];
    if (block.source !== "guest" || block.type !== "paragraph") continue;
    if (!looksLikeGuestBlockIsActuallyHostTurn(block.text)) continue;

    const previous = next[index - 1];
    const nextBlock = next[index + 1];
    if (previous?.source !== "host" && !startsWithInterviewHostCue(block.text)) continue;
    if (previous?.source === "guest" && nextBlock?.source !== "guest") continue;

    block.source = "host";
    block.speaker = "Anthony";
    block.confidence = Math.min(block.confidence ?? 0.75, 0.75);
  }

  return next;
}

function hasPriorGuestTurn(blocks: TranscriptBlock[]) {
  return blocks.some((block) => block.source === "guest");
}

function hasPriorHostTurn(blocks: TranscriptBlock[]) {
  return blocks.some((block) => block.source === "host");
}

function hasGuestAnswerContext(block: TranscriptBlock) {
  return block.source === "guest" || block.source === "music" || block.source === "quoted_audio";
}

function hasNearbyGuestAnswerContext(blocks: TranscriptBlock[], index: number) {
  for (let offset = 1; offset <= 2; offset += 1) {
    const previous = blocks[index - offset];
    const next = blocks[index + offset];
    if (previous && hasGuestAnswerContext(previous)) return true;
    if (next && hasGuestAnswerContext(next)) return true;
  }
  return false;
}

function looksLikeInterviewHostTurnText(text: string) {
  const clean = formatBlockText(text);
  if (!clean) return false;
  if (looksLikeArtistAnswerNarrativeStart(clean)) return false;
  if (looksLikeInterviewQuestionText(clean)) return true;
  if (startsWithInterviewHostCue(clean)) return true;
  if (/\b(?:let me ask|i want to ask|i wanted to ask|i also wanted to ask|talk about|tell me|walk me through)\b/i.test(clean)) return true;
  if (/\bwhat,?\s+(?:is|are|was|were|would|do|does|did|can|could|should)\b/i.test(clean)) return true;
  if (/\b(?:what|how|why|where|when|who|which|do|did|does|is|are|was|were|would|could|should|can)\s+(?:you|your|there|it|that|this)\b/i.test(clean)) return true;
  return /^(?:right|now|nice|hmm|no,?\s+(?:that's|it's|it does|it's true)|let me|look,?\s+you|before we|as far as|i mean|i guess|i(?:\s+also)?\s+wanted\s+to\s+ask|i\s+want\s+to\s+ask|or\s+(?:do|does|did|are|is|were|would|could|should|can|what|how|why|where|when|who|which))\b/i.test(clean);
}

function startsWithInterviewHostCue(text: string) {
  const clean = formatBlockText(text);
  return /^(?:well,?\s+(?:we|we've|i|there|that)|so,?\s+(?:i mean|you|you're|we|the plan|what|when|how|do|did|does|is|are|would|could|should|can)|and\s+(?:you're|you|were|what|when|how|do|did|does|is|are|would|could|should|can)|but\s+to\s+hear|outside\s+of\s+this|attached\s+to\s+this\s+record)\b/i.test(clean);
}

function looksLikeArtistAnswerNarrativeStart(text: string) {
  const clean = formatBlockText(text);
  return /^(?:and then i|so when i|when i|i was like|i did|i wanted|i sent|i gave|all that|son jero|nate\b|tells rico|go in there|they're working)\b/i.test(clean);
}

function looksLikeGuestBlockIsActuallyHostTurn(text: string) {
  const clean = formatBlockText(text);
  if (looksLikeArtistAnswerNarrativeStart(clean)) return false;
  if (startsWithInterviewHostCue(clean)) return true;
  return /^(?:tell me|talk (?:a little )?about|walk me through|let me|i(?:\s+also)?\s+wanted\s+to\s+ask|i\s+want\s+to\s+ask|or\s+(?:do|does|did|are|is|were|would|could|should|can|what|how|why|where|when|who|which)|what|how|why|where|when|who|which)\b/i.test(clean) ||
    /^(?:did|do|does|is|are|was|were|would|could|should|can)\s+(?:you|your|there|it|that|this|we)\b/i.test(clean);
}

function looksLikeGuestAnswerFragment(text: string) {
  const clean = formatBlockText(text);
  if (!clean) return false;
  if (/^[a-z0-9'"]/.test(clean) && !looksLikeInterviewHostTurnText(clean)) return true;
  return /^(?:well,?\s+)?(?:yeah|yes|no|i|i'm|i've|i'd|we|we're|we've|my|me|because|and|but|so|this|that|that's|they|they're|he|she|it|it's|all|go|tells|nate|son jero|rico|black|jid|buddy)\b/i.test(clean);
}

function splitLeadingInterviewAnswerTail(text: string) {
  const clean = formatBlockText(text);
  const match = clean.match(/^(.{1,180}?[.!?])\s+(.+)$/);
  if (!match) return undefined;

  const answerTail = match[1].trim();
  const hostText = match[2].trim();
  const tailWords = transcriptWords(answerTail).length;
  if (tailWords < 2 || tailWords > 12 || hostText.length < 20) return undefined;
  if (!looksLikeInterviewAnswerTailText(answerTail)) return undefined;
  if (!looksLikeInterviewHostSetupStart(hostText)) return undefined;

  return { answerTail, hostText };
}

function looksLikeInterviewAnswerTailText(text: string) {
  const clean = formatBlockText(text);
  return /^(?:so\s+)?thank(?:s| you) for asking[.!?]?$/i.test(clean);
}

function looksLikeInterviewHostSetupStart(text: string) {
  const clean = formatBlockText(text);
  if (looksLikeInterviewQuestionText(clean)) return true;
  return /^(?:well|right|so|now|before we|as far as|let me|let's|i mean|i guess|i wanted|i also wanted|we could|we've|we have|one thing|another thing|the thing|but|and)\b/i.test(clean);
}

function smoothInterviewSpeakerRuns(blocks: TranscriptBlock[]) {
  const next = blocks.map((block) => ({ ...block }));
  const runs: Array<{ source: TranscriptBlock["source"]; start: number; end: number }> = [];

  for (let index = 0; index < next.length; index += 1) {
    const source = next[index].source;
    const previous = runs[runs.length - 1];
    if (previous && previous.source === source) {
      previous.end = index;
    } else {
      runs.push({ source, start: index, end: index });
    }
  }

  for (let runIndex = 1; runIndex < runs.length - 1; runIndex += 1) {
    const run = runs[runIndex];
    const previous = runs[runIndex - 1];
    const following = runs[runIndex + 1];
    if (run.source !== "host" || previous.source !== "guest" || following.source !== "guest") continue;

    const runBlocks = next.slice(run.start, run.end + 1);
    if (looksLikeHostQuestionRun(runBlocks)) continue;

    for (let index = run.start; index <= run.end; index += 1) {
      next[index].source = "guest";
      if (!next[index].speaker || next[index].speaker === "Anthony") next[index].speaker = previousGuestSpeaker(next, index) || "guest_1";
      next[index].confidence = Math.min(next[index].confidence ?? 0.75, 0.75);
    }
  }

  return next;
}

function mergeInterviewSentenceContinuationBlocks(blocks: TranscriptBlock[]) {
  const merged: TranscriptBlock[] = [];

  for (const block of blocks) {
    const previous = merged[merged.length - 1];
    if (previous && canMergeInterviewContinuation(previous, block)) {
      merged[merged.length - 1] = mergeTranscriptBlocks(previous, block);
    } else {
      merged.push(block);
    }
  }

  return merged;
}

function canMergeInterviewContinuation(previous: TranscriptBlock, block: TranscriptBlock) {
  if (previous.type !== "paragraph" || block.type !== "paragraph") return false;
  if (!isInterviewTurnBlock(previous) || !isInterviewTurnBlock(block)) return false;
  if (previous.source !== block.source) return false;
  if (!compatibleInterviewSpeakers(previous.speaker, block.speaker)) return false;
  if (hasVisibleSpeakerLabel(block.text)) return false;

  if (!endsWithSentencePunctuation(previous.text)) return true;
  return previous.source === "host" && isShortInterviewQuestion(block.text);
}

function mergeSentenceContinuationBlocks(blocks: TranscriptBlock[]) {
  const merged: TranscriptBlock[] = [];

  for (const block of blocks) {
    const previous = merged[merged.length - 1];
    if (previous && canMergeSentenceContinuation(previous, block)) {
      merged[merged.length - 1] = mergeTranscriptBlocks(previous, block);
    } else {
      merged.push(block);
    }
  }

  return merged;
}

function mergeInitialismContinuationBlocks(blocks: TranscriptBlock[]) {
  const merged: TranscriptBlock[] = [];

  for (const block of blocks) {
    const previous = merged[merged.length - 1];
    if (previous && isInitialismContinuationBreak(previous, block)) {
      merged[merged.length - 1] = mergeTranscriptBlocks(previous, block);
    } else {
      merged.push(block);
    }
  }

  return merged;
}

function normalizeInitialismsInBlocks(blocks: TranscriptBlock[]) {
  return blocks.map((block) => {
    const normalized = normalizeTranscriptInitialisms(formatBlockText(block.text), {});
    return normalized === block.text ? block : { ...block, text: normalized };
  });
}

function isInitialismContinuationBreak(previous: TranscriptBlock, block: TranscriptBlock) {
  if (previous.type !== block.type) return false;
  const prev = formatBlockText(previous.text);
  const current = formatBlockText(block.text);
  const initialismBreak = /\bA\.$/.test(prev) && /^I\.(?:\s|$)/.test(current) ||
    /\b[A-Z]\.$/.test(prev) && /^(?:[A-Z]\.\s*){1,3}[A-Z][A-Za-z.'’-]*/.test(current);
  if (!initialismBreak) return false;
  if (previous.source === block.source && compatibleTranscriptSpeakers(previous.speaker, block.speaker)) return true;
  return previous.type === "paragraph";
}

function mergeRelatedShortParagraphBlocks(blocks: TranscriptBlock[]) {
  const merged: TranscriptBlock[] = [];

  for (const block of blocks) {
    const previous = merged[merged.length - 1];
    if (previous && canMergeRelatedParagraph(previous, block)) {
      merged[merged.length - 1] = mergeTranscriptBlocks(previous, block);
    } else {
      merged.push(block);
    }
  }

  return merged;
}

function canMergeRelatedParagraph(previous: TranscriptBlock, block: TranscriptBlock) {
  if (previous.type !== "paragraph" || block.type !== "paragraph") return false;
  if (previous.source !== block.source) return false;
  if (!compatibleTranscriptSpeakers(previous.speaker, block.speaker)) return false;
  if (startsLikeAnthonyGreeting(block.text) || hasVisibleSpeakerLabel(block.text)) return false;

  const prev = formatBlockText(previous.text);
  const current = formatBlockText(block.text);
  const combined = `${prev} ${current}`;
  if (combined.length > 1500) return false;
  if (splitTranscriptSentences(current).length > 5) return false;
  if (startsWithThoughtContinuationCue(current)) return true;
  return isShortParagraphFragment(prev) && isShortParagraphFragment(current) && continuesSameThought(current);
}

function startsWithThoughtContinuationCue(text: string) {
  return /^(?:I'm at this point\b|At this point\b|Especially\b|Again\b|But\b|And\b|So\b|Which\b|Because\b|As a result\b|To the point\b|Not only\b|Not that\b|Like this\b|The way\b|This\b|That\b|There\b|It(?:'s| is)\b|What bugs me\b|What the hell\b)/i.test(formatBlockText(text));
}

function isShortParagraphFragment(text: string) {
  const clean = formatBlockText(text);
  return clean.length <= 420 && splitTranscriptSentences(clean).length <= 2;
}

function continuesSameThought(text: string) {
  return /^(?:I|I'm|I've|I'd|He|He's|She|She's|They|They're|We|We're|You|You're|This|That|These|Those|It|It's|There|And|But|So|Which|Because)\b/i.test(formatBlockText(text));
}

function balanceReadableParagraphBlocks(blocks: TranscriptBlock[]) {
  const next: TranscriptBlock[] = [];

  for (const block of blocks) {
    const text = formatBlockText(block.text);
    if (block.type !== "paragraph" || !shouldBalanceParagraphText(text)) {
      next.push(block);
      continue;
    }

    const parts = splitReadableParagraphText(text);
    if (parts.length <= 1) {
      next.push(block);
      continue;
    }

    for (const [index, text] of parts.entries()) {
      next.push({
        ...block,
        text,
        start: index === 0 ? block.start : undefined,
        end: index === parts.length - 1 ? block.end : undefined,
      });
    }
  }

  return next;
}

function shouldBalanceParagraphText(text: string) {
  if (text.length > 950) return true;
  return splitTranscriptSentences(text).length > 3;
}

function splitReadableParagraphText(text: string) {
  const sentences = splitTranscriptSentences(text);
  if (sentences.length <= 1) return [formatBlockText(text)];

  const parts: string[] = [];
  for (let index = 0; index < sentences.length;) {
    let take = readableSentenceGroupSize(sentences.length - index);
    while (take > 1 && sentences.slice(index, index + take).join(" ").length > 760) take -= 1;
    if (sentences[index].length > 1050) take = 1;
    parts.push(sentences.slice(index, index + take).join(" "));
    index += take;
  }
  return parts.filter(Boolean);
}

function readableSentenceGroupSize(remaining: number) {
  if (remaining <= 3) return remaining;
  if (remaining === 4) return 2;
  if (remaining % 3 === 1) return 2;
  return 3;
}

function splitTranscriptSentences(text: string) {
  const clean = formatBlockText(text);
  if (!clean) return [];
  const boundaries = transcriptSentenceBoundaryIndexes(clean);
  const sentences: string[] = [];
  let start = 0;
  for (const boundary of boundaries) {
    sentences.push(clean.slice(start, boundary).trim());
    start = boundary;
  }
  sentences.push(clean.slice(start).trim());
  return sentences.filter(Boolean);
}

function transcriptSentenceBoundaryIndexes(text: string) {
  const indexes: number[] = [];
  const pattern = /[.!?]["')\]]?\s+(?=[A-Z0-9"'])/g;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(text))) {
    const index = pattern.lastIndex;
    if (!isProtectedSentenceBoundary(text, index)) indexes.push(index);
  }

  return indexes;
}

function isProtectedSentenceBoundary(text: string, boundaryIndex: number) {
  const before = text.slice(0, boundaryIndex).trim();
  return /\b(?:Mr|Mrs|Ms|Dr|Prof|Sr|Jr|vs|etc)\.$/i.test(before) ||
    /\b(?:e\.g|i\.e)\.$/i.test(before) ||
    /\b(?:[A-Z]\.){1,4}$/.test(before);
}


function canMergeSentenceContinuation(previous: TranscriptBlock, block: TranscriptBlock) {
  return isMidSentenceParagraphBreak(previous, block);
}

function isMidSentenceParagraphBreak(previous: TranscriptBlock, block: TranscriptBlock) {
  if (previous.type !== "paragraph" || block.type !== "paragraph") return false;
  if (previous.source !== block.source) return false;
  if (!compatibleTranscriptSpeakers(previous.speaker, block.speaker)) return false;
  if (endsWithSentencePunctuation(previous.text)) return false;
  if (startsLikeAnthonyGreeting(block.text)) return false;
  if (hasVisibleSpeakerLabel(block.text)) return false;
  if (isLongParagraphSoftBreak(previous, block)) return false;
  return true;
}

function isLongParagraphSoftBreak(previous: TranscriptBlock, block: TranscriptBlock) {
  return formatBlockText(previous.text).length >= 500 && startsWithSoftParagraphCue(block.text);
}

function startsWithSoftParagraphCue(text: string) {
  return /^(?:Honestly|Actually|Holy|Okay|Alright|Personally|Maybe|I|I'm|I've|I'd|He|He's|She|She's|This|That|There|We|We're|You|You're|But|And|So|Now|Look|Proud|Do you|If|At this point|For no reason|Just|My man|Song|People|Type shit|Yeah)\b/.test(formatBlockText(text));
}

function mergeTranscriptBlocks(previous: TranscriptBlock, block: TranscriptBlock): TranscriptBlock {
  return {
    ...previous,
    text: formatBlockText(`${previous.text} ${block.text}`),
    speaker: previous.speaker || block.speaker,
    confidence: minTranscriptConfidence(previous.confidence, block.confidence),
    end: block.end || previous.end,
  };
}

function minTranscriptConfidence(...values: Array<number | undefined>) {
  const numeric = values.filter((value): value is number => typeof value === "number" && Number.isFinite(value));
  return numeric.length ? Math.min(...numeric) : undefined;
}

function compatibleTranscriptSpeakers(previous: Maybe<string>, current: Maybe<string>) {
  if (!previous || !current) return true;
  if (previous === current) return true;
  return isGenericInterviewSpeaker(previous) || isGenericInterviewSpeaker(current);
}

function compatibleInterviewSpeakers(previous: Maybe<string>, current: Maybe<string>) {
  if (!previous || !current) return true;
  if (isGenericInterviewSpeaker(previous) || isGenericInterviewSpeaker(current)) return true;
  return previous === current;
}

function isGenericInterviewSpeaker(value: string) {
  return /^(?:guest(?:_\d+|\s+\d+)?|host|anthony)$/i.test(value.trim());
}

function hasVisibleSpeakerLabel(text: string) {
  return /^(?:Anthony|Host|Guest(?:\s+\d+)?|Speaker\s+\d+|[A-Z][A-Za-z]+(?:\s+[A-Z][A-Za-z]+){0,3}):\s+/.test(formatBlockText(text));
}

function endsWithSentencePunctuation(text: string) {
  return /[.!?]["')\]]?$/.test(formatBlockText(text));
}

function isShortInterviewQuestion(text: string) {
  const clean = formatBlockText(text).replace(/\?+$/g, "").trim();
  return /^(?:how are you|how are you doing|how's it going|what's up|you good|are you good)$/i.test(clean);
}

function previousGuestSpeaker(blocks: TranscriptBlock[], beforeIndex: number) {
  for (let index = beforeIndex - 1; index >= 0; index -= 1) {
    const block = blocks[index];
    if (block.source === "guest" && block.speaker && block.speaker !== "Anthony") return block.speaker;
  }
  return undefined;
}

function looksLikeHostQuestionRun(blocks: TranscriptBlock[]) {
  const text = blocks.map((block) => block.text).join(" ");
  return looksLikeInterviewHostTurnText(text);
}

function looksLikeInterviewQuestionText(text: string) {
  const clean = formatBlockText(text);
  if (!clean) return false;
  if (/\?/.test(clean) && /\b(?:you|your|what|how|why|where|when|who|which|did|do|does|is|are|was|were|would|could|should|can|tell me|talk about|walk me through)\b/i.test(clean)) {
    return true;
  }
  return /^(?:tell me|talk (?:a little )?about|walk me through|what|how|why|where|when|who|which)\b/i.test(clean) ||
    /^(?:did|do|does|is|are|was|were|would|could|should|can)\s+(?:you|your|there|it|that|this|we)\b/i.test(clean);
}

function looksLikeInterviewAnswerStart(text: string) {
  return /^(?:well|yeah|yea|yes|no|i|it|the|that|that's|because|honestly|for me|my|we|so)\b/i.test(formatBlockText(text));
}

function transcriptBlocksToHtml(blocks: TranscriptBlock[], glossary?: GlossaryResult, metadata?: VideoPayload) {
  const inlineContext = makeInlineStyleContext(glossary);
  const interviewMode = shouldRenderInterviewTranscript(blocks, metadata);
  const labels = interviewMode ? interviewSpeakerLabels(metadata) : undefined;
  let renderedHostLabel = false;
  let renderedGuestLabel = false;

  return blocks.map((block) => {
    const text = formatBlockText(block.text);
    if (!text) return "";

    if (interviewMode && isInterviewTurnBlock(block)) {
      if (block.source === "host") {
        const label = renderedHostLabel ? "" : `${labels?.host || "Anthony Fantano @ TND"}: `;
        renderedHostLabel = true;
        return `<p${transcriptBlockAttributes(block)}><strong>${htmlEscape(label)}${transcriptInlineHtml(text, inlineContext)}</strong></p>`;
      }
      if (block.source === "guest") {
        const label = renderedGuestLabel ? "" : `<strong>${htmlEscape(labels?.guest || "Guest")}:</strong> `;
        renderedGuestLabel = true;
        return `<p${transcriptBlockAttributes(block)}>${label}${transcriptInlineHtml(text, inlineContext)}</p>`;
      }
    }

    const tag = block.type === "quote" ? "blockquote" : "p";
    const inlineHtml = transcriptInlineHtml(text, inlineContext);
    return `<${tag}${transcriptBlockAttributes(block)}>${wrapTranscriptDeliveryHtml(block.delivery, inlineHtml)}</${tag}>`;
  }).filter(Boolean).join("\n");
}

function shouldRenderInterviewTranscript(blocks: TranscriptBlock[], metadata?: VideoPayload) {
  return looksLikeInterviewContent(metadata) || blocks.some((block) => block.source === "guest");
}

function isInterviewTurnBlock(block: TranscriptBlock) {
  return block.source === "host" || block.source === "guest";
}

function interviewSpeakerLabels(metadata?: VideoPayload) {
  return {
    host: "Anthony Fantano @ TND",
    guest: inferInterviewGuestName(metadata) || "Guest",
  };
}

function inferInterviewGuestName(metadata?: VideoPayload) {
  const title = metadata?.title || "";
  const patterns = [
    /\b(?:talking to|talks? with|speaks? with|chats? with|conversation with|interview with)\s+(.+)$/i,
    /^interview:\s+(.+?)\s+(?:on|about|discusses|talks?|with)\b/i,
    /\bft\.?\s+(.+)$/i,
  ];
  for (const pattern of patterns) {
    const match = title.match(pattern);
    const value = cleanInterviewGuestName(match?.[1]);
    if (value) return value;
  }
  return undefined;
}

function cleanInterviewGuestName(value: Maybe<string>) {
  if (!value) return undefined;
  const cleaned = value
    .replace(/\s+\|.*$/g, "")
    .replace(/\s+-\s+.*$/g, "")
    .replace(/\s+on\s+.+$/i, "")
    .replace(/\s+about\s+.+$/i, "")
    .trim();
  return cleaned || undefined;
}

function formatBlockText(text: string) {
  return text
    .replace(/\s+/g, " ")
    .replace(/(\d)\.\s+(?=\d)/g, "$1.")
    .trim();
}

function transcriptInlineHtml(text: string, context?: InlineStyleContext) {
  let html = htmlEscape(text)
    .replace(/\*\*([^*\n]+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\*([^*\n]+?)\*/g, "<em>$1</em>");

  if (!context) return html;

  if (context.mainArtist && !context.mainArtistBolded) {
    const styled = styleFirstEscapedEntity(html, context.mainArtist, "strong");
    html = styled.html;
    context.mainArtistBolded = styled.applied;
  }

  for (const title of context.albumTitles) {
    html = styleAllEscapedEntityOccurrences(html, title, "em", "gi");
  }

  for (const title of context.trackTitles) {
    html = quoteEscapedTrackTitle(html, htmlEscape(title));
  }

  return html;
}

function makeInlineStyleContext(glossary?: GlossaryResult): InlineStyleContext | undefined {
  if (!glossary) return undefined;
  const albumTitles = inlineAlbumStyleTerms(knownAlbumStyleTerms(glossary));
  const albumTitleKeys = new Set(albumTitles.map((title) => normalizeEntityPatchTerm(title)));
  const trackTitles = knownTrackTitleTerms(glossary)
    .filter((title) => title.length > 1 && !albumTitleKeys.has(normalizeEntityPatchTerm(title))).slice(0, 200);
  const mainArtist = glossary.inferredArtist;
  if (!mainArtist && !albumTitles.length && !trackTitles.length) return undefined;
  return { mainArtist, mainArtistBolded: false, albumTitles, trackTitles };
}

function inlineAlbumStyleTerms(titles: string[]) {
  const terms: string[] = [];
  for (const title of titles) {
    terms.push(title);
    const withoutThe = title.replace(/^the\s+/i, "").trim();
    if (withoutThe && withoutThe !== title && transcriptWords(withoutThe).length >= 2) terms.push(withoutThe);
  }
  return dedupeTerms(terms, 40).sort((a, b) => b.length - a.length);
}

function styleFirstEscapedEntity(html: string, entity: string, tag: "strong" | "em") {
  const escaped = htmlEscape(entity);
  if (!escaped) return { html, applied: false };
  if (html.includes(`<${tag}>${escaped}</${tag}>`)) return { html, applied: true };

  const pattern = entityPattern(escaped);
  let applied = false;
  const next = html.replace(pattern, (match, prefix: string, value: string) => {
    applied = true;
    return `${prefix}<${tag}>${value}</${tag}>`;
  });
  return { html: next, applied };
}

function styleAllEscapedEntityOccurrences(html: string, entity: string, tag: "strong" | "em", flags = "g") {
  const escaped = htmlEscape(entity);
  if (!escaped) return html;
  return html.replace(entityPattern(escaped, flags), (match, prefix: string, value: string, offset: number) => {
    const valueOffset = offset + prefix.length;
    if (isAlreadyWrapped(html, valueOffset, value.length, tag)) return match;
    return `${prefix}<${tag}>${value}</${tag}>`;
  });
}

function transcriptBlockAttributes(block: TranscriptBlock) {
  const attrs: string[] = [];
  if (block.source) attrs.push(`data-source="${htmlEscape(block.source)}"`);
  if (block.speaker) attrs.push(`data-speaker="${htmlEscape(block.speaker)}"`);
  if (block.delivery) attrs.push(`data-delivery="${htmlEscape(block.delivery)}"`);
  if (block.editorialRole) attrs.push(`data-editorial-role="${htmlEscape(block.editorialRole)}"`);
  if (typeof block.confidence === "number") attrs.push(`data-confidence="${htmlEscape(block.confidence.toFixed(2))}"`);
  if (block.start) attrs.push(`data-start="${htmlEscape(block.start)}"`);
  if (block.end) attrs.push(`data-end="${htmlEscape(block.end)}"`);
  return attrs.length ? ` ${attrs.join(" ")}` : "";
}

function preparePublishBlocks(blocks: TranscriptBlock[]) {
  return normalizePublishBlockMetadata(applyQuoteHeuristics(mergeAdjacentTranscriptBlocks(applyQuoteHeuristics(blocks))));
}

function mergeAdjacentTranscriptBlocks(blocks: TranscriptBlock[]) {
  const merged: TranscriptBlock[] = [];
  const counts: number[] = [];

  for (const block of blocks) {
    const cleanText = formatBlockText(block.text);
    if (!cleanText) continue;
    const normalized = { ...block, text: cleanText };
    const previous = merged[merged.length - 1];
    const previousCount = counts[counts.length - 1] || 0;
    const canMerge = previous && canMergeTranscriptBlocks(previous, normalized, previousCount);

    if (canMerge) {
      previous.text = `${previous.text} ${normalized.text}`;
      previous.start ||= normalized.start;
      previous.end = normalized.end || previous.end;
      if (previous.confidence !== undefined && normalized.confidence !== undefined) {
        previous.confidence = Math.min(previous.confidence, normalized.confidence);
      }
      counts[counts.length - 1] = previousCount + 1;
    } else {
      merged.push(normalized);
      counts.push(1);
    }
  }

  return merged;
}

function normalizePublishBlockMetadata(blocks: TranscriptBlock[]) {
  return blocks.map((block) => {
    const next = { ...block };
    if (!next.source) next.source = next.type === "quote" ? "unknown" : "host";
    if (next.source === "unknown" && sourceForSpeaker(next.speaker)) next.source = sourceForSpeaker(next.speaker);
    if (next.source === "host" && next.speaker && sourceForSpeaker(next.speaker) && sourceForSpeaker(next.speaker) !== "host") {
      next.source = sourceForSpeaker(next.speaker);
    }
    if (next.source !== "host" && next.speaker === "Anthony") next.source = "host";
    if (next.source === "guest" && next.type === "quote") next.type = "paragraph";
    if (next.type === "paragraph" && isBlockquoteTranscriptSource(next.source)) next.type = "quote";
    if (next.type === "quote" && next.source === "host") next.source = "unknown";
    if (next.type === "quote" && next.source === "unknown") {
      next.source = "quoted_audio";
      if (!next.speaker || next.speaker === "Anthony" || next.speaker === "unknown") next.speaker = "quoted_source";
    }
    if (next.confidence === undefined && next.source && next.source !== "unknown") {
      if (next.source === "guest") next.confidence = 0.75;
      if (next.source === "music" || next.source === "quoted_audio") next.confidence = 0.7;
    }
    if (!next.speaker) {
      if (next.source === "host") next.speaker = "Anthony";
      if (next.source === "music") next.speaker = "music_clip";
      if (next.source === "quoted_audio") next.speaker = "quoted_source";
      if (next.source === "guest") next.speaker = "guest_1";
      if (next.source === "unknown") next.speaker = "unknown";
    }
    return next;
  });
}

function sourceForSpeaker(speaker: Maybe<string>): TranscriptBlock["source"] | undefined {
  if (!speaker) return undefined;
  if (/^anthony$/i.test(speaker)) return "host";
  if (/^guest(?:[_\s-]?\d+)?$/i.test(speaker)) return "guest";
  if (/^music(?:[_\s-]?clip)?$/i.test(speaker)) return "music";
  if (/^quoted(?:[_\s-]?source)?$/i.test(speaker)) return "quoted_audio";
  return undefined;
}

function isBlockquoteTranscriptSource(source: Maybe<TranscriptBlock["source"]>) {
  return source === "music" || source === "quoted_audio";
}

function canMergeTranscriptBlocks(previous: TranscriptBlock, current: TranscriptBlock, previousCount: number) {
  if (previous.type !== current.type) return false;
  if (previous.source !== current.source) return false;
  if (previous.speaker !== current.speaker) return false;
  if (previous.delivery !== current.delivery) return false;
  if (previous.editorialRole !== current.editorialRole) return false;
  if (startsLikeAnthonyGreeting(current.text)) return false;
  if (canMergeSentenceContinuation(previous, current)) return true;

  const budget = transcriptMergeBudget(current);
  if (previousCount >= budget.maxBlocks) return false;
  if (`${previous.text} ${current.text}`.length > budget.maxChars) return false;

  return true;
}

function transcriptMergeBudget(block: TranscriptBlock) {
  if (block.type === "quote") return { maxBlocks: 4, maxChars: 900 };
  if (block.source === "guest" || block.source === "quoted_audio") return { maxBlocks: 3, maxChars: 760 };
  return { maxBlocks: 4, maxChars: 820 };
}

function applyQuoteHeuristics(blocks: TranscriptBlock[]) {
  const next = blocks.map((block) => ({ ...block }));
  for (const block of next) {
    if (block.type === "quote" && looksLikeHostCommentary(block.text)) {
      block.type = "paragraph";
      block.source = "host";
      block.speaker = "Anthony";
      block.confidence = Math.min(block.confidence ?? 0.75, 0.75);
    } else if (block.type === "paragraph" && looksLikeMusicLyricSnippet(block.text)) {
      block.type = "quote";
      block.source = "music";
      block.speaker = "music_clip";
      block.confidence = Math.max(block.confidence ?? 0.7, 0.7);
    }
  }
  if (looksLikeColdOpenQuote(next)) {
    next[0].type = "quote";
    next[0].source ||= "quoted_audio";
    next[0].speaker ||= "quoted_source";
    next[0].confidence ??= 0.7;
  }
  return next;
}

function looksLikeHostCommentary(text: string) {
  return /^(?:Oh my God|Watch out\b|I'm sorry\b|Motherfucker\b|What the fuck\b|What are we\b|Are the cops\b|That's when\b|I love how\b|I think\b|Actually,?\s+what\b)/i.test(text) ||
    /\b(?:Tom MacDonald|2026|what are we remembering|what are we recalling|I don't get it|you guys|this track|this song|white boy victimhood)\b/i.test(text);
}

function looksLikeMusicLyricSnippet(text: string) {
  const clean = text.replace(/\s+/g, " ").trim();
  if (looksLikeHostCommentary(clean)) return false;
  return /^(?:"?Remember who you (?:are|were)|We just want to work|It's for the guys who (?:gonna|go) fight|For the guys who (?:gonna|go) fight|I'm a wretch\b|Let's be like you\b|The race in your past\b|Told you it's bad\b|To sit in a class\b|Before they put your kids\b|(?:For|Or) the only lives that mattered\b|You got a tag\b)/i.test(clean);
}

function looksLikeColdOpenQuote(blocks: TranscriptBlock[]) {
  if (blocks.length < 2 || blocks[0].type === "quote") return false;
  const first = blocks[0].text.trim();
  const second = blocks[1].text.trim();
  if (!first || !second || first.length > 700) return false;
  if (startsLikeAnthonyGreeting(first)) return false;
  return startsLikeAnthonyGreeting(second);
}

function startsLikeAnthonyGreeting(text: string) {
  return /^(?:Whoa,?\s+hey|Hey,?\s+(?:everyone|everybody|guys)|Hi,?\s+(?:everyone|everybody)|All\s+right,?\s+hey|Alright,?\s+hey|What's\s+up\b|Anthony\s+Fantano\s+here\b)/i.test(text);
}

function preservesWords(candidate: string, original: string) {
  return collapseWhitespace(candidate) === collapseWhitespace(original);
}

function collapseWhitespace(text: string) {
  return text.replace(/\s+/g, " ").trim();
}

async function publishToGhost(
  env: Env,
  metadata: VideoPayload,
  formatted: FormattedTranscriptResult,
  fallbackText: string,
) {
  if (!env.GHOST_URL || !env.GHOST_ADMIN_API_KEY) {
    await updateVideoStatus(env, metadata.videoId, "transcribed");
    return { skipped: true, reason: "ghost credentials missing" };
  }

  const post = buildGhostPost(env, metadata, formatted, fallbackText);
  const existingPostId = await existingGhostPostId(env, metadata.videoId);
  if (existingPostId) {
    const updated = await updateExistingGhostPost(env, metadata.videoId, existingPostId, post);
    if (updated) return updated;
  }

  const existingGhostPost = await findExistingGhostPostForVideo(env, metadata);
  if (existingGhostPost) {
    await recordGhostDraftReference(env, metadata.videoId, existingGhostPost);
    await recordGhostAutomationWrite(env, metadata.videoId, existingGhostPost);
    return {
      skipped: false,
      postId: stringValue(existingGhostPost.id),
      postUrl: stringValue(existingGhostPost.url),
    };
  }

  const response = await fetch(new URL("/ghost/api/admin/posts/?source=html", env.GHOST_URL).toString(), {
    method: "POST",
    headers: await ghostAdminHeaders(env),
    body: JSON.stringify({ posts: [post] }),
  });
  if (!response.ok) throw new Error(`Ghost publish failed: ${response.status} ${await response.text()}`);

  const payload = await response.json<Record<string, unknown>>();
  const posts = Array.isArray(payload.posts) ? payload.posts : [];
  const created = posts[0] as Record<string, unknown> | undefined;
  const postId = stringValue(created?.id);
  if (postId) {
    await recordGhostDraftReference(env, metadata.videoId, created);
    await recordGhostAutomationWrite(env, metadata.videoId, created, stringValue(post.html));
  }
  return {
    skipped: false,
    postId,
    postUrl: stringValue(created?.url),
  };
}

async function existingGhostPostId(env: Env, videoId: string) {
  const row = await env.DB.prepare("SELECT ghost_post_id FROM videos WHERE video_id = ?")
    .bind(videoId)
    .first<{ ghost_post_id: string | null }>();
  return row?.ghost_post_id || undefined;
}

async function findExistingGhostPostForVideo(env: Env, metadata: VideoPayload) {
  if (!env.GHOST_URL) return undefined;
  const canonicalUrls = dedupeTerms([metadata.videoUrl, canonicalVideoUrl(metadata.videoId)], 2);
  for (const canonicalUrl of canonicalUrls) {
    const lookupUrl = new URL("/ghost/api/admin/posts/", env.GHOST_URL);
    lookupUrl.searchParams.set("fields", "id,url,updated_at,canonical_url,status,title");
    lookupUrl.searchParams.set("filter", `canonical_url:'${ghostFilterString(canonicalUrl)}'`);
    lookupUrl.searchParams.set("limit", "1");
    lookupUrl.searchParams.set("order", "updated_at desc");
    const response = await fetch(lookupUrl.toString(), { headers: await ghostAdminHeaders(env) });
    if (!response.ok) {
      console.warn(`Ghost duplicate lookup failed: ${response.status} ${await response.text()}`);
      continue;
    }
    const payload = await response.json<Record<string, unknown>>();
    const posts = Array.isArray(payload.posts) ? payload.posts : [];
    const post = posts[0] as Record<string, unknown> | undefined;
    if (stringValue(post?.id)) return post;
  }
  return undefined;
}

function ghostFilterString(value: string) {
  return value.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

async function updateExistingGhostPost(env: Env, videoId: string, postId: string, post: Record<string, unknown>) {
  if (!env.GHOST_URL) return undefined;
  const currentResponse = await fetch(new URL(`/ghost/api/admin/posts/${encodeURIComponent(postId)}/?fields=id,updated_at,url`, env.GHOST_URL).toString(), {
    headers: await ghostAdminHeaders(env),
  });
  if (currentResponse.status === 404) return undefined;
  if (!currentResponse.ok) throw new Error(`Ghost lookup failed: ${currentResponse.status} ${await currentResponse.text()}`);

  const currentPayload = await currentResponse.json<Record<string, unknown>>();
  const currentPosts = Array.isArray(currentPayload.posts) ? currentPayload.posts : [];
  const current = currentPosts[0] as Record<string, unknown> | undefined;
  const updatedAt = stringValue(current?.updated_at);
  if (!updatedAt) return undefined;

  const ownership = await env.DB.prepare(
    "SELECT ghost_automation_handoff_at, ghost_last_automation_updated_at FROM videos WHERE video_id = ?",
  ).bind(videoId).first<{ ghost_automation_handoff_at: string | null; ghost_last_automation_updated_at: string | null }>();
  const decision = ghostAutomationWriteDecision({
    handoffAt: ownership?.ghost_automation_handoff_at,
    lastAutomationUpdatedAt: ownership?.ghost_last_automation_updated_at,
    currentGhostUpdatedAt: updatedAt,
  });
  if (!decision.allowed) {
    await handoffGhostPostToHuman(env, videoId, decision.handoffReason);
    return { skipped: true, postId, postUrl: stringValue(current?.url) };
  }

  const updateResponse = await fetch(new URL(`/ghost/api/admin/posts/${encodeURIComponent(postId)}/?source=html`, env.GHOST_URL).toString(), {
    method: "PUT",
    headers: await ghostAdminHeaders(env),
    body: JSON.stringify({ posts: [{ ...post, id: postId, updated_at: updatedAt }] }),
  });
  if (updateResponse.status === 404) return undefined;
  if (updateResponse.status === 409) {
    // A person saved after our GET. Never retry into their open editor session.
    await handoffGhostPostToHuman(env, videoId, "ghost_update_conflict");
    return { skipped: true, postId, postUrl: stringValue(current?.url) };
  }
  if (!updateResponse.ok) throw new Error(`Ghost update failed: ${updateResponse.status} ${await updateResponse.text()}`);

  const updatePayload = await updateResponse.json<Record<string, unknown>>();
  const updatedPosts = Array.isArray(updatePayload.posts) ? updatePayload.posts : [];
  const updated = updatedPosts[0] as Record<string, unknown> | undefined;
  await recordGhostDraftReference(env, videoId, updated);
  await recordGhostAutomationWrite(env, videoId, updated, stringValue(post.html));
  return {
    skipped: false,
    postId: stringValue(updated?.id) || postId,
    postUrl: stringValue(updated?.url),
  };
}

async function recordGhostDraftReference(env: Env, videoId: string, post: Record<string, unknown> | undefined) {
  const postId = stringValue(post?.id);
  if (!postId) return;
  await env.DB.prepare(
    `UPDATE videos
     SET ghost_post_id = COALESCE(ghost_post_id, ?),
         ghost_post_url = COALESCE(ghost_post_url, ?),
         updated_at = CURRENT_TIMESTAMP
     WHERE video_id = ?`,
  ).bind(postId, stringValue(post?.url) ?? null, videoId).run();
}

function deliveredTranscriptKey(videoId: string, postId: string, updatedAt: string) {
  return `learning/${videoId}/deliveries/${postId}/${updatedAt}.html`;
}

async function recordGhostAutomationWrite(
  env: Env,
  videoId: string,
  post: Record<string, unknown> | undefined,
  submittedHtml?: string,
) {
  const updatedAt = stringValue(post?.updated_at);
  if (!updatedAt) return;
  await env.DB.prepare(
    `UPDATE videos
     SET ghost_last_automation_updated_at = ?, updated_at = CURRENT_TIMESTAMP
     WHERE video_id = ? AND ghost_automation_handoff_at IS NULL`,
  ).bind(updatedAt, videoId).run();

  const postId = stringValue(post?.id);
  if (!postId || !submittedHtml || !transcriptLearningEnabled(env)) return;
  // Only an acknowledged body write supplies submittedHtml. A lookup, conflict,
  // or human handoff must never identify an edited draft as Scribe's delivery.
  const returnedHtml = stringValue(post?.html);
  try {
    await env.ASSETS.put(deliveredTranscriptKey(videoId, postId, updatedAt), returnedHtml || submittedHtml, {
      httpMetadata: { contentType: "text/html; charset=utf-8" },
      customMetadata: { source: returnedHtml ? "ghost_response_html" : "submitted_ghost_html" },
    });
  } catch {
    console.warn("Could not snapshot Scribe's Ghost delivery", videoId);
  }
}

async function handoffGhostPostToHuman(env: Env, videoId: string, reason: string) {
  await env.DB.prepare(
    `UPDATE videos
     SET ghost_automation_handoff_at = COALESCE(ghost_automation_handoff_at, CURRENT_TIMESTAMP),
         ghost_automation_handoff_reason = COALESCE(ghost_automation_handoff_reason, ?),
         updated_at = CURRENT_TIMESTAMP
     WHERE video_id = ?`,
  ).bind(reason, videoId).run();
}

function buildGhostPost(
  env: Env,
  metadata: VideoPayload,
  formatted: FormattedTranscriptResult,
  fallbackText: string,
) {
  const title = metadata.title || "Untitled YouTube Transcript";
  const transcriptHtml = formatted.html || transcriptTextToHtml(formatted.text || fallbackText);
  const excerpt = extractGhostExcerpt(metadata.description);
  const split = formatted.editorialAudit.decision.split && Boolean(formatted.publicHtml);
  const publication = buildTranscriptPublicationSections({
    embedHtml: youtubeEmbedHtml(metadata.videoId),
    watchLinkHtml: `<p><a href="${htmlEscape(metadata.videoUrl)}">Watch the original video</a></p>`,
    fullTranscriptHtml: transcriptHtml,
    publicTranscriptHtml: formatted.publicHtml,
    split,
  });
  const tags = buildGhostTags(env, metadata, formatted.styleAudit);

  const post: Record<string, unknown> = {
    title,
    slug: defaultSlug(title, metadata.videoId),
    html: publication.html,
    status: env.GHOST_POST_STATUS || "draft",
    tags: dedupeTerms(tags, 20),
    custom_template: env.GHOST_CUSTOM_TEMPLATE || "custom-video-post",
    canonical_url: metadata.videoUrl,
    custom_excerpt: excerpt,
    feature_image: publicThumbnailUrl(env, metadata.videoId) || metadata.thumbnailUrl,
    visibility: publication.visibility,
  };

  return Object.fromEntries(Object.entries(post).filter(([, value]) => value !== undefined && value !== null && value !== ""));
}

function buildGhostTags(env: Env, metadata: VideoPayload, styleAudit?: TranscriptStyleAudit) {
  const inferred = inferGhostTags(metadata);
  const configured = (env.GHOST_POST_TAGS || "")
    .split(",")
    .map((tag) => tag.trim())
    .filter((tag) => tag && !/^(?:transcript|youtube)$/i.test(tag));
  const queueTag = env.GHOST_TRANSCRIPT_QUEUE_TAG?.trim();
  const tags = [...inferred, ...configured, ...(queueTag ? [queueTag] : [])];
  if (styleAudit?.review.needsReview || styleAudit?.publicationReady === false) {
    tags.push("Needs Transcript Review");
  }
  return tags;
}

function inferGhostTags(metadata: VideoPayload) {
  const tags: string[] = [];
  if (isFantanoChannel(metadata)) tags.push("Opinion");
  const contentType = inferGhostContentTypeTag(metadata);
  if (contentType) tags.push(contentType);
  return tags;
}

function isFantanoChannel(metadata: VideoPayload) {
  return metadata.channelId === "UCnxQ8o9RpqxGF2oLHcCn9VQ" || /^fantano$/i.test(metadata.channelTitle || "");
}

function inferGhostContentTypeTag(metadata: VideoPayload) {
  const title = metadata.title || "";
  const description = metadata.description || "";
  const excerpt = extractGhostExcerpt(description) || "";
  const text = `${title}\n${excerpt}\n${description}`;
  if (/\bweekly\s+track\s+roundup\b|\btrack\s+roundup\b/i.test(text)) return "Weekly Track Roundup";
  if (/\b(?:fav(?:orite)?|best|top)\s+albums?\b|\balbums?\s+(?:of\s+\d{4}|so\s+far)\b|\byear[-\s]?end\s+albums?\b/i.test(text)) return "Best Albums";
  if (/\b(?:great|classic)\s+albums?\b/i.test(text)) return "Great Albums";
  if (/\bworst\s+albums?\b/i.test(text)) return "Worst Albums";
  if (/\binterview\b|\btalking\s+to\b/i.test(text)) return "Interview";
  if (/\b(?:album|ep|mixtape|project)\s+review\b/i.test(text)) return "Album Reviews";
  if (extractReviewTarget(title)[1]) return "Album Reviews";
  if (/\bmore\s+[^:\n]*reviews?:/i.test(description) && /\b(?:album|record|project|mixtape|ep)\b/i.test(excerpt)) return "Album Reviews";
  if (/\b(?:track|song|single)\s+review\b|\bmore\s+(?:track|song|single)\s+reviews?:/i.test(text)) return "Track Review";
  if (/\bclassic\s+review\b/i.test(text)) return "Classic Review";
  return undefined;
}

function extractGhostExcerpt(description: Maybe<string>) {
  const decoded = decodeHtml(description);
  if (!decoded) return undefined;
  const paragraphs = decoded
    .replace(/\r\n?/g, "\n")
    .split(/\n{2,}/)
    .map((paragraph) => cleanDescriptionExcerptParagraph(paragraph))
    .filter(Boolean) as string[];
  const candidate = paragraphs[0];
  return candidate ? truncateExcerpt(candidate, 300) : undefined;
}

function cleanDescriptionExcerptParagraph(paragraph: string) {
  const lines = paragraph
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => line.replace(/\s*https?:\/\/\S+/gi, "").trim())
    .filter((line) => line && !isDescriptionBoilerplateLine(line));
  return lines.join(" ").replace(/\s+/g, " ").trim() || undefined;
}

function isDescriptionBoilerplateLine(line: string) {
  return /^={3,}$/.test(line) ||
    /^(?:listen|watch|stream|buy|order|pre[-\s]?order|more\b.*reviews?|subscribe|patreon|follow|merch|website|twitter|x|instagram|tiktok|facebook|discord|twitch|sponsor|contact|thumbnail|edited by|intro|outro|my links?)\b\s*:?\s*$/i.test(line) ||
    /^#\w+/.test(line);
}

function truncateExcerpt(text: string, maxLength: number) {
  if (text.length <= maxLength) return text;
  const sliced = text.slice(0, maxLength + 1);
  const sentence = sliced.match(/^([\s\S]{80,}?[.!?])(?:\s|$)/)?.[1];
  if (sentence && sentence.length <= maxLength) return sentence.trim();
  const boundary = sliced.slice(0, maxLength).replace(/\s+\S*$/, "").trim();
  return boundary || text.slice(0, maxLength).trim();
}

async function buildMusicGlossary(metadata: VideoPayload, env: Env): Promise<GlossaryResult> {
  const [reviewArtist, inferredAlbum] = extractReviewTarget(metadata.title);
  const subjectTerms = extractTitleSubjectTerms(metadata.title);
  const subject = reviewArtist || retrospectiveArtist(metadata.title || "");
  const inferredArtist = subject || subjectTerms[0];
  const roundup = roundupTrackCredits(metadata);
  const references = metadataReferences(metadata.title || "", subject, inferredAlbum, roundup);
  const channel = metadata.channelId || "";
  const title = metadata.title || "";
  const description = metadata.description || "";
  const monthly = monthlyAlbumCredits(channel, title, description);
  const creditedArtists = dedupeTerms(references.filter((ref) => ref.kind === "artist").map((ref) => ref.name));
  const trackHints = reviewArtist && inferredAlbum ? reviewTrackHints(metadata.description || "") : [];
  const rawTerms = [inferredArtist, inferredAlbum, ...references.map((ref) => ref.name),
    ...subjectTerms, metadata.title].filter(Boolean) as string[];
  const result: GlossaryResult = {
    terms: [], inferredArtist, inferredAlbum, creditedArtists, references, trackHints,
    musicbrainzReleases: [],
    sources: metadata.title ? ["youtube_metadata"] : [],
  };
  if (roundup.length) result.sources.push("youtube_roundup_tracklist");
  if (trackHints.length) result.sources.push("youtube_review_tracklist");
  if (subject) {
    try {
      let artistId: string | undefined;
      if (inferredAlbum && references.some((ref) => ref.kind === "release")) {
        const releases = await searchMusicBrainzReleases(subject, inferredAlbum, env);
        const release = matchingCatalogRelease(releases, subject, inferredAlbum);
        if (release) {
          artistId = creditedArtistId(release["artist-credit"], subject);
          await addCatalogRelease(result, release, subject, env);
        } else {
          result.sources.push("musicbrainz_no_matching_release");
        }
      }
      if (!artistId) {
        const hits = await musicBrainzGet("artist", { query: `artist:"${escapeLucene(subject)}"`, limit: "10" }, env);
        const exact = arrayOfRecords(hits.artists).filter((item) => typeof item.name === "string"
          && catalogKey(item.name) === catalogKey(subject) && typeof item.id === "string");
        if (exact.length === 1) artistId = stringValue(exact[0].id);
      }
      if (artistId) {
        const groups = await browseArtistReleaseGroups(artistId, env);
        for (const group of groups) references.push({ kind: "release", name: group.title, artist: subject, origin: "musicbrainz_catalog" });
        if (groups.length) result.sources.push("musicbrainz_artist_release_groups");
      }
    } catch (error) {
      result.sources.push(catalogFailure("musicbrainz", error));
    }
  }
  for (const source of await linkedRankedSongCredits(description, env.ASSETS)) {
    references.push(...source.refs);
    result.sources.push("linked_ranked_list:" + source.status + ":" + source.url);
  }
  references.push(...monthly);
  if (monthly.length) result.sources.push("youtube_monthly_album_list");
  if (metadata.publishedAt) {
    const ids = unseparatedReviewIds(channel, title, description);
    try {
      const linked = await linkedListReviews(env.DB, channel, ids, metadata.publishedAt);
      const previous = subject ? await previousArtistReviews(env.DB, channel, subject, metadata.publishedAt) : [];
      references.push(...linked, ...previous);
      if (linked.length) result.sources.push("linked_review_titles");
      if (previous.length) result.sources.push("previous_youtube_review_titles");
    } catch (error) {
      result.sources.push(catalogFailure("video_review_history", error));
    }
  }
  if (reviewArtist && inferredAlbum && references.some(ref => ref.origin === "video_review" && ref.kind === "release")) {
    try {
      const tracks = await fetchCreditedAlbumTracks(description, reviewArtist, inferredAlbum);
      if (tracks.length) {
        references.push(...tracks);
        result.sources.push("artist_release_page");
      }
    } catch (error) {
      result.sources.push(catalogFailure("artist_release_page", error));
    }
  }
  result.references = uniqueMusicReferences(references);
  result.terms = dedupeTerms([...rawTerms, ...result.terms]);
  return result;
}

function catalogFailure(stage: string, error: unknown) {
  const code = error instanceof MusicBrainzError ? error.code : error instanceof Error ? error.name : "Error";
  return `${stage}_error:${code}`;
}

async function addCatalogRelease(glossary: GlossaryResult, release: Record<string, unknown>, artist: string, env: Env) {
  const id = stringValue(release.id);
  const artistId = creditedArtistId(release["artist-credit"], artist);
  if (!id || !artistId || glossary.musicbrainzReleases.some((known) => known.id === id)) return false;
  const details = await musicBrainzGet(`release/${id}`, { inc: "recordings+artist-credits+labels" }, env);
  if (details.id !== id || typeof details.title !== "string" || catalogKey(details.title) !== catalogKey(String(release.title))
    || creditedArtistId(details["artist-credit"], artist) !== artistId) return false;
  glossary.musicbrainzReleases.push({
    id, title: details.title, date: details.date, score: release.score, tracks: trackTitlesFromMusicBrainzRelease(details),
  });
  glossary.references?.push(...releaseReferences(details, artist));
  glossary.terms.push(...termsFromMusicBrainzRelease(details));
  glossary.sources.push("musicbrainz");
  return true;
}

async function enrichGlossaryFromTranscriptMentions(
  env: Env,
  _metadata: VideoPayload,
  glossary: GlossaryResult,
  transcriptText: string,
): Promise<GlossaryResult> {
  if (env.TRANSCRIPT_MENTIONED_RELEASE_LOOKUP === "0") return glossary;
  const candidates = extractMentionedReleaseCandidates(transcriptText);
  if (!candidates.length) return glossary;
  const next: GlossaryResult = {
    ...glossary, terms: [...glossary.terms], references: [...(glossary.references || [])],
    musicbrainzReleases: [...glossary.musicbrainzReleases], sources: [...glossary.sources],
  };
  for (const candidate of candidates.slice(0, 5)) {
    try {
      const releases = await searchMusicBrainzReleases(candidate.artist, candidate.release, env);
      const exact = matchingCatalogRelease(releases, candidate.artist, candidate.release);
      if (exact && await addCatalogRelease(next, exact, candidate.artist, env)) next.sources.push("transcript_mentioned_musicbrainz");
    } catch (error) {
      next.sources.push(catalogFailure("mentioned_release_musicbrainz", error));
      break;
    }
  }
  next.terms = dedupeTerms(next.terms);
  next.references = uniqueMusicReferences(next.references || []);
  next.sources = dedupeTerms(next.sources, 40);
  return next;
}

interface MentionedReleaseCandidate {
  artist: string;
  release: string;
}

function extractMentionedReleaseCandidates(text: string): MentionedReleaseCandidate[] {
  const clean = formatBlockText(text);
  const candidates: MentionedReleaseCandidate[] = [];
  const artist = "([A-Z0-9$][A-Za-z0-9$'’&-]*(?:\\s+(?:[A-Z0-9$][A-Za-z0-9$'’&-]*|and|&)){0,5})";
  const titleWord = "(?:[A-Z0-9][A-Za-z0-9$'’:-]*|[a-z][a-z0-9'’:-]{1,})";
  const releaseTitle = `((?:the\\s+)?${titleWord}(?:\\s+(?:${titleWord}|of|the|and|to|for|in|on|a|an)){0,6})`;
  const possessivePattern = new RegExp(`\\b${artist}['’]s\\s+${releaseTitle}(?=[,.!?;:]|\\s+(?:is|was|remains|record|album|project|tape|mixtape|ep|lp|$))`, "g");
  const commaPattern = new RegExp(`\\b${artist},\\s+(${titleWord}(?:\\s+(?:${titleWord}|of|the|and|to|for|in|on|a|an)){0,5})(?=[,.!?;:]|\\s+(?:or|and)\\b)`, "g");

  collectMentionedReleaseCandidates(clean, possessivePattern, candidates);
  collectMentionedReleaseCandidates(clean, commaPattern, candidates);

  return dedupeMentionedReleaseCandidates(candidates).slice(0, 12);
}

function collectMentionedReleaseCandidates(text: string, pattern: RegExp, candidates: MentionedReleaseCandidate[]) {
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text))) {
    const artist = cleanMentionedReleasePart(match[1]);
    const release = cleanMentionedReleasePart(match[2]);
    if (artist && release && looksLikeMentionedReleaseCandidate(artist, release)) {
      candidates.push({ artist, release });
    }
  }
}

function cleanMentionedReleasePart(value: Maybe<string>) {
  return value
    ?.replace(/\s+/g, " ")
    .replace(/^[ "'`]+|[ "'`.,!?;:]+$/g, "")
    .trim();
}

function looksLikeMentionedReleaseCandidate(artist: string, release: string) {
  if (artist.length > 80 || release.length > 80) return false;
  if (transcriptWords(artist).length > 6 || transcriptWords(release).length > 8) return false;
  if (/^(?:I|I'm|I've|I'd|It|It's|That|This|There|What|Well|Not|Think|Because|Again|Especially|Maybe|Let|He|She|They|We|You|Sure|So|And|But)$/i.test(artist)) return false;
  if (/^(?:he|she|it|they|we|you|his|her|their|this|that|these|those|some|none|one|another|career|success|business|point|time)$/i.test(release)) return false;
  return /[A-Z0-9]/.test(artist) && /[A-Za-z0-9]/.test(release);
}

function dedupeMentionedReleaseCandidates(candidates: MentionedReleaseCandidate[]) {
  const seen = new Set<string>();
  const out: MentionedReleaseCandidate[] = [];
  for (const candidate of candidates) {
    const key = `${normalizeEntityPatchTerm(candidate.artist)}=>${normalizeEntityPatchTerm(candidate.release)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(candidate);
  }
  return out;
}

async function searchMusicBrainzReleases(artist: Maybe<string>, album: string, env: Env) {
  let query = `release:"${escapeLucene(album)}"`;
  if (artist) query = `artist:"${escapeLucene(artist)}" AND ${query}`;
  const data = await musicBrainzGet("release", { query, limit: "10" }, env);
  const releases = Array.isArray(data.releases) ? data.releases as Array<Record<string, unknown>> : [];
  return releases.sort((a, b) => Number(b.score || 0) - Number(a.score || 0));
}

function termsFromMusicBrainzRelease(release: Record<string, unknown>) {
  const terms: string[] = [];
  terms.push(stringValue(release.title) || "");
  terms.push(...artistCreditNames(release["artist-credit"]));

  for (const labelInfo of arrayOfRecords(release["label-info"])) {
    const label = recordValue(labelInfo.label);
    if (label?.name) terms.push(String(label.name));
  }

  for (const medium of arrayOfRecords(release.media)) {
    for (const track of arrayOfRecords(medium.tracks)) {
      if (track.title) terms.push(String(track.title));
      terms.push(...artistCreditNames(track["artist-credit"]));
      const recording = recordValue(track.recording);
      if (recording?.title) terms.push(String(recording.title));
      terms.push(...artistCreditNames(recording?.["artist-credit"]));
    }
  }
  return terms;
}

function trackTitlesFromMusicBrainzRelease(release: Record<string, unknown>) {
  const titles: string[] = [];
  for (const medium of arrayOfRecords(release.media)) {
    for (const track of arrayOfRecords(medium.tracks)) {
      if (track.title) titles.push(String(track.title));
      const recording = recordValue(track.recording);
      if (recording?.title) titles.push(String(recording.title));
    }
  }
  return dedupeTerms(titles, 200);
}

function artistCreditNames(value: unknown) {
  return arrayOfRecords(value).flatMap((credit) => {
    const artist = recordValue(credit.artist);
    return [stringValue(credit.name), stringValue(artist?.name)].filter(Boolean) as string[];
  });
}

async function selectBestThumbnail(videoId: string, fallback?: string): Promise<string> {
  for (const candidate of thumbnailCandidates(videoId, fallback)) {
    if (await imageExists(candidate)) return candidate;
  }
  return fallback || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
}

async function serveThumbnail(videoId: string, env: Env, head = false) {
  if (!videoId) return json({ error: "video id required" }, 400);
  const source = await selectBestThumbnail(videoId);
  const width = Number(env.THUMBNAIL_WIDTH || "") || 1920;
  const height = Number(env.THUMBNAIL_HEIGHT || "") || 1080;
  const requestInit = {
    headers: { "User-Agent": "scribe-automation/0.1" },
    cf: {
      image: {
        fit: "cover",
        width,
        height,
        gravity: "auto",
        format: "jpeg",
        quality: 90,
        upscale: env.THUMBNAIL_UPSCALE || "interpolate",
      },
    },
  } as unknown as RequestInit;

  const response = await fetch(source, requestInit);
  if (!response.ok) return fetch(source);

  const headers = new Headers(response.headers);
  headers.set("Cache-Control", "public, max-age=86400, s-maxage=604800");
  return new Response(head ? null : response.body, { status: response.status, headers });
}

function publicThumbnailUrl(env: Env, videoId: string) {
  const base = env.PUBLIC_BASE_URL?.replace(/\/+$/, "");
  return base ? `${base}/thumbnail/${encodeURIComponent(videoId)}/ghost.jpg` : undefined;
}

async function imageExists(url: string) {
  try {
    const head = await fetch(url, { method: "HEAD", headers: { "User-Agent": "scribe-automation/0.1" } });
    if (head.ok && (head.headers.get("content-type") || "").startsWith("image/")) return true;
    if (head.status !== 405) return false;
  } catch {
    // Some image origins dislike HEAD. Fall through to a tiny GET.
  }
  const get = await fetch(url, {
    headers: { Range: "bytes=0-1023", "User-Agent": "scribe-automation/0.1" },
  }).catch(() => undefined);
  return Boolean(get?.ok && (get.headers.get("content-type") || "").startsWith("image/"));
}

function thumbnailCandidates(videoId: string, fallback?: string) {
  return dedupeTerms([
    `https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg`,
    `https://i.ytimg.com/vi_webp/${videoId}/maxresdefault.webp`,
    `https://i.ytimg.com/vi/${videoId}/sddefault.jpg`,
    `https://i.ytimg.com/vi_webp/${videoId}/sddefault.webp`,
    `https://i.ytimg.com/vi/${videoId}/hq720.jpg`,
    fallback || "",
    `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
  ], 20);
}

async function upsertVideo(env: Env, video: VideoPayload, status: string) {
  await env.DB.prepare(
    `INSERT INTO videos(video_id, video_url, title, description, channel_id, channel_title, published_at, thumbnail_url, status, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
     ON CONFLICT(video_id) DO UPDATE SET
       video_url = excluded.video_url,
       title = COALESCE(excluded.title, videos.title),
       description = COALESCE(excluded.description, videos.description),
       channel_id = COALESCE(excluded.channel_id, videos.channel_id),
       channel_title = COALESCE(excluded.channel_title, videos.channel_title),
       published_at = COALESCE(excluded.published_at, videos.published_at),
       thumbnail_url = COALESCE(excluded.thumbnail_url, videos.thumbnail_url),
       status = excluded.status,
       updated_at = CURRENT_TIMESTAMP`,
  )
    .bind(
      video.videoId,
      video.videoUrl,
      video.title ?? null,
      video.description ?? null,
      video.channelId ?? null,
      video.channelTitle ?? null,
      video.publishedAt ?? null,
      video.thumbnailUrl ?? null,
      status,
    )
    .run();
}

async function updateVideoStatus(env: Env, videoId: string, status: string, error?: string) {
  if (status === "failed" && error) {
    const failureType = workflowFailureType(error);
    const retryable = workflowFailureRetryMaxAttempts(env, failureType) > 0 &&
      (failureType !== "youtube_auth" || Boolean(youtubeCookies(env)));
    const nextRetryAt = retryable
      ? sqlTimestamp(new Date(Date.now() + transientFailureRetryMinutes(env) * 60_000))
      : null;
    await env.DB.prepare(
      `UPDATE videos
       SET status = ?, error = ?, retry_count = retry_count + 1,
           last_failure_type = ?, next_retry_at = ?, updated_at = CURRENT_TIMESTAMP
       WHERE video_id = ?`,
    )
      .bind(status, error, failureType, nextRetryAt, videoId)
      .run();
    if (failureType === "youtube_auth") {
      await notifyYoutubeAuthFailure(env, videoId).catch((notificationError) => {
        console.error("Could not send YouTube-auth failure notification", notificationError);
      });
    }
    return;
  }
  await env.DB.prepare(
    `UPDATE videos
     SET status = ?, error = ?, next_retry_at = NULL,
         youtube_auth_notified_at = CASE WHEN ? = 'transcribed' THEN NULL ELSE youtube_auth_notified_at END,
         updated_at = CURRENT_TIMESTAMP
     WHERE video_id = ?`,
  )
    .bind(status, error ?? null, status, videoId)
    .run();
}

function workflowFailureMessage(error: unknown) {
  const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  return message.slice(0, 1000);
}

async function notifyYoutubeAuthFailure(env: Env, videoId: string) {
  if (!env.DISCORD_BOT_TOKEN || !env.DISCORD_TRANSCRIPT_CHANNEL_ID) return;
  const reserved = await env.DB.prepare(
    `UPDATE videos SET youtube_auth_notified_at = CURRENT_TIMESTAMP
     WHERE video_id = ? AND youtube_auth_notified_at IS NULL`,
  ).bind(videoId).run();
  if (!reserved.meta.changes) return;

  const row = await env.DB.prepare("SELECT title FROM videos WHERE video_id = ?").bind(videoId)
    .first<{ title: string | null }>();
  const title = escapeDiscordMarkdown(row?.title || videoId);
  const cookieState = youtubeCookies(env) ? "The configured YouTube cookie was rejected or expired." : "No YouTube cookie is configured.";
  try {
    await sendDiscordChannelMessage(
      env,
      `⚠️ Scribe paused **${title}** after YouTube blocked audio extraction. ${cookieState}\n${canonicalVideoUrl(videoId)}\nRefresh with \`npm run youtube-cookie:refresh -- "$HOME/Downloads/www.youtube.com_cookies.txt"\`; successful verification wakes paused jobs automatically.`,
    );
  } catch (error) {
    await env.DB.prepare("UPDATE videos SET youtube_auth_notified_at = NULL WHERE video_id = ?").bind(videoId).run();
    throw error;
  }
}

async function setWorkflowId(env: Env, videoId: string, instanceId: string) {
  await env.DB.prepare("UPDATE videos SET workflow_id = ?, updated_at = CURRENT_TIMESTAMP WHERE video_id = ?")
    .bind(instanceId, videoId)
    .run();
}

async function upsertArtifact(
  env: Env,
  videoId: string,
  kind: string,
  key: string,
  bytes: Maybe<number>,
  contentType: string,
) {
  await env.DB.prepare(
    `INSERT INTO artifacts(video_id, kind, r2_key, bytes, content_type, created_at)
     VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
     ON CONFLICT(video_id, kind) DO UPDATE SET
       r2_key = excluded.r2_key,
       bytes = excluded.bytes,
       content_type = excluded.content_type,
       created_at = excluded.created_at`,
  )
    .bind(videoId, kind, key, bytes ?? null, contentType)
    .run();
}

async function getJob(env: Env, videoId: string) {
  const video = await env.DB.prepare("SELECT * FROM videos WHERE video_id = ?").bind(videoId).first();
  if (!video) return { error: "not found" };
  const artifacts = await env.DB.prepare("SELECT kind, r2_key, bytes, content_type, created_at FROM artifacts WHERE video_id = ?")
    .bind(videoId)
    .all();
  return { video, artifacts: artifacts.results };
}

function makeWhisperInitialPrompt(terms: string[], maxChars = 900) {
  const selected: string[] = [];
  const prefix = "Music names that may appear in this video: ";
  for (const term of dedupeTerms(terms, 80)) {
    const candidate = selected.concat(term).join("; ");
    if (prefix.length + candidate.length > maxChars) break;
    selected.push(term);
  }
  return selected.length ? prefix + selected.join("; ") : "";
}

function openRouterHeaders(env: Env) {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${env.OPENROUTER_API_KEY}`,
    "Content-Type": "application/json",
  };
  if (env.OPENROUTER_SITE_URL) headers["HTTP-Referer"] = env.OPENROUTER_SITE_URL;
  if (env.OPENROUTER_APP_NAME) headers["X-OpenRouter-Title"] = env.OPENROUTER_APP_NAME;
  return headers;
}

function openRouterRequestTimeoutMs(env: Env) {
  return Number(env.OPENROUTER_REQUEST_TIMEOUT_MS || "") || 120000;
}

function audioSegmentationConcurrency(env: Env) {
  return Math.max(1, Math.min(Number(env.AUDIO_SEGMENTATION_CONCURRENCY || "") || 5, 10));
}

function audioSegmentationSegmentAttempts(env: Env) {
  return Math.max(1, Math.min(Number(env.AUDIO_SEGMENTATION_SEGMENT_ATTEMPTS || "") || 1, 2));
}

function audioSegmentationSegmentTimeoutMs(env: Env) {
  return Number(env.AUDIO_SEGMENTATION_SEGMENT_TIMEOUT_MS || "") || Math.min(openRouterRequestTimeoutMs(env), 45000);
}

function extractOpenRouterText(payload: Record<string, unknown>) {
  const choices = Array.isArray(payload.choices) ? payload.choices as Array<Record<string, unknown>> : [];
  const message = recordValue(choices[0]?.message);
  const content = message?.content;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content.map((part) => recordValue(part)?.text).filter(Boolean).join("");
  }
  throw new Error("OpenRouter response did not include text content");
}

function transcriptTextToHtml(text: string) {
  const paragraphs = paragraphizeTranscript(text);
  return paragraphs.map((paragraph) => `<p>${transcriptInlineHtml(paragraph)}</p>`).join("\n");
}

function paragraphizeTranscript(text: string, maxSentences = 2, maxChars = 420) {
  const existing = text.split(/\n\s*\n/g).map((part) => part.trim()).filter(Boolean);
  if (existing.length > 1) {
    return existing.flatMap((part) => paragraphizeJoinedText(part, maxSentences, maxChars));
  }

  const joined = text.split(/\n/g).map((part) => part.trim()).filter(Boolean).join(" ").trim();
  return paragraphizeJoinedText(joined, maxSentences, maxChars);
}

function paragraphizeJoinedText(joined: string, maxSentences = 2, maxChars = 420) {
  if (!joined) return [];

  const sentences = splitSentences(joined);
  if (sentences.length <= 1) return [joined];

  const paragraphs: string[] = [];
  let current: string[] = [];
  let currentChars = 0;

  for (const sentence of sentences) {
    const projectedChars = currentChars + sentence.length + (current.length ? 1 : 0);
    const shouldBreak = current.length > 0 && (
      current.length >= maxSentences ||
      projectedChars > maxChars ||
      startsNewThought(sentence)
    );

    if (shouldBreak) {
      paragraphs.push(current.join(" "));
      current = [];
      currentChars = 0;
    }

    current.push(sentence);
    currentChars += sentence.length + (currentChars ? 1 : 0);
  }

  if (current.length) paragraphs.push(current.join(" "));
  return paragraphs;
}

function splitSentences(text: string) {
  const decimalPlaceholder = "__SCRIBE_DECIMAL_DOT__";
  const ellipsisPlaceholder = "__SCRIBE_ELLIPSIS__";
  const protectedText = text
    .replace(/\.\.\./g, ellipsisPlaceholder)
    .replace(/(\d)\.(?=\d)/g, `$1${decimalPlaceholder}`);
  return (protectedText.match(/[^.!?]+[.!?]["']?|[^.!?]+$/g) || [])
    .map((sentence) => sentence.replaceAll(ellipsisPlaceholder, "..."))
    .map((sentence) => sentence.replaceAll(decimalPlaceholder, "."))
    .map((sentence) => sentence.trim())
    .filter(Boolean);
}

function startsNewThought(sentence: string) {
  return /^(?:But|And|So|Now|Anyway|However|Meanwhile|Also|That said|In other words)\b/.test(sentence);
}

function youtubeEmbedHtml(videoId: string) {
  return `<figure class="kg-card kg-embed-card"><iframe width="560" height="315" src="https://www.youtube.com/embed/${encodeURIComponent(videoId)}" title="YouTube video player" frameborder="0" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe></figure>`;
}

function defaultSlug(title: string, videoId: string) {
  const slug = title.toLowerCase().replace(/[^a-z0-9 _-]/g, "").replace(/[\s_-]+/g, "-").replace(/^-|-$/g, "");
  return `${slug || "youtube-transcript"}-${videoId.toLowerCase()}`.slice(0, 180);
}

async function makeGhostToken(adminApiKey: string) {
  const [keyId, secret] = adminApiKey.split(":", 2);
  if (!keyId || !secret) throw new Error("Ghost Admin API key must be key_id:secret");
  const now = Math.floor(Date.now() / 1000);
  const body = `${base64UrlJson({ alg: "HS256", typ: "JWT", kid: keyId })}.${base64UrlJson({
    iat: now,
    exp: now + 300,
    aud: "/admin/",
  })}`;
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    hexToBytes(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", cryptoKey, new TextEncoder().encode(body));
  return `${body}.${base64UrlBytes(new Uint8Array(signature))}`;
}

async function ghostAdminHeaders(env: Env) {
  if (!env.GHOST_ADMIN_API_KEY) throw new Error("GHOST_ADMIN_API_KEY is not configured");
  return {
    Authorization: `Ghost ${await makeGhostToken(env.GHOST_ADMIN_API_KEY)}`,
    "Accept-Version": env.GHOST_API_VERSION || "v6.0",
    "Content-Type": "application/json",
  };
}

function splitArrayBuffer(buffer: ArrayBuffer, chunkSize: number) {
  const chunks: ArrayBuffer[] = [];
  for (let offset = 0; offset < buffer.byteLength; offset += chunkSize) {
    chunks.push(buffer.slice(offset, Math.min(offset + chunkSize, buffer.byteLength)));
  }
  return chunks;
}

function extractReviewTarget(title: Maybe<string>): [string | undefined, string | undefined] {
  if (!title) return [undefined, undefined];
  const normalized = title.replace(/\s+/g, " ").trim().replace(/\s*\|\s*(?:the\s+)?needle\s+drop\s*$/i, "");
  for (const separator of [" - ", " – ", " — "]) {
    if (normalized.includes(separator) && /\b(?:album|ep|mixtape|project|track|single|song|video)?\s*review\b/i.test(normalized)) {
      const [artist, release] = normalized.split(separator, 2);
      return [cleanReviewTarget(artist), cleanReviewTarget(release)];
    }
  }
  const possessiveOpinionMatch = normalized.match(/^(.+?)['’]s\s+(.+?)\s+(?:is|isn't|isnt|is\s+not|was)\s+(?:not\s+)?(?:bad|good|great|mid|trash|fire|awful|terrible|amazing|excellent|disappointing|overrated|underrated)\b/i);
  if (possessiveOpinionMatch) return [cleanReviewTarget(possessiveOpinionMatch[1]), cleanReviewTarget(possessiveOpinionMatch[2])];
  const byMatch = normalized.match(/(.+?)\s+by\s+(.+?)\s+(?:album|ep|mixtape|project)?\s*review\b/i);
  if (byMatch) return [cleanReviewTarget(byMatch[2]), cleanReviewTarget(byMatch[1])];
  return [undefined, undefined];
}

function extractTitleSubjectTerms(title: Maybe<string>) {
  if (!title) return [];
  const normalized = title.replace(/\s+/g, " ").trim().replace(/\s*\|\s*(?:the\s+)?needle\s+drop\s*$/i, "");
  const withSubject = matchFirst(normalized, /\bwith\s+(.+?)\s+(?:for|on|about|over|because|after|before|while|when|who|that|is|are|has|have|got|gets|hates|likes|lost|loses|won|wins|officially|again|$)/i);
  const candidates = [
    withSubject,
    withSubject ? undefined : matchFirst(normalized, /^(.+?)\s+(?:hates|likes|lost|loses|won|wins|officially|responds|returns|drops|announces|cancels|sues|is|are|has|have|got|gets)\b/i),
  ];
  return dedupeTerms(candidates.map((candidate) => cleanReviewTarget(candidate)).filter(Boolean) as string[])
    .filter(looksLikeNamedSubject);
}

function looksLikeNamedSubject(value: string) {
  if (!value || value.length > 80) return false;
  if (/^(?:this|that|these|those|new|another|some|the whole)\b/i.test(value)) return false;
  const words = value.split(/\s+/).filter(Boolean);
  const capitalized = words.filter((word) => /^[A-Z0-9$]/.test(word) && !/^(?:A|An|The)$/i.test(word)).length;
  return capitalized >= 1 && (words.length >= 2 || /^[A-Z0-9$][\w$]+$/.test(value));
}

function cleanReviewTarget(value: Maybe<string>) {
  if (!value) return undefined;
  const cleaned = value
    .trim()
    .replace(/\s*[\[(][^\])]*(?:review|reaction)[^\])]*[\])]\s*$/i, "")
    .replace(/\s+(?:album|ep|mixtape|project|track|single|song|video)?\s*review\b.*$/i, "")
    .replace(/\s+(?:reaction|first impressions|not good|classic review|worst to best)\b.*$/i, "")
    .replace(/^(["'`])(.+)\1$/u, "$2")
    .replace(/\s+/g, " ");
  return cleaned || undefined;
}

function dedupeTerms(terms: string[], limit = 250) {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const term of terms) {
    const normalized = normalizeTerm(term);
    if (!normalized) continue;
    const key = normalized.toLocaleLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(normalized);
    if (out.length >= limit) break;
  }
  return out;
}

function normalizeTerm(term: Maybe<string>) {
  if (!term) return undefined;
  const normalized = String(term).replace(/\s+/g, " ").trim().replace(/^["'`]+|["'`]+$/g, "");
  if (!normalized || normalized.length > 140) return undefined;
  if (normalized.length === 1 && !/[a-z0-9]/i.test(normalized)) return undefined;
  return normalized;
}

function escapeLucene(value: string) {
  return value.replace(/([+\-!(){}\[\]^"~*?:\\/])/g, "\\$1");
}

function requireAutomationSecret(request: Request, env: Env) {
  if (!env.AUTOMATION_SECRET) return json({ error: "AUTOMATION_SECRET is not configured" }, 503);
  const auth = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  const secret = request.headers.get("x-automation-secret") || auth;
  return secret === env.AUTOMATION_SECRET ? null : json({ error: "unauthorized" }, 401);
}

function requiresGhost(env: Env) {
  return env.REQUIRE_GHOST_FOR_AUTOMATION !== "0";
}

function ghostPublishingReady(env: Env) {
  return Boolean(env.GHOST_URL && env.GHOST_ADMIN_API_KEY);
}

function ghostEditorUrl(env: Env, postId: string) {
  return new URL(`/ghost/#/editor/post/${encodeURIComponent(postId)}`, env.GHOST_URL).toString();
}

function transcriptQueueDiscordMessage(env: Env, title: string, postId: string) {
  return `✍️ **New transcript ready to claim**\n**${escapeDiscordMarkdown(title)}**\nOpen in Ghost: ${ghostEditorUrl(env, postId)}`;
}

function transcriptPublishedDiscordMessage(env: Env, title: string, postId: string) {
  return `**Transcript published**\n**${escapeDiscordMarkdown(title)}**\nOpen in Ghost: ${ghostEditorUrl(env, postId)}`;
}

async function announceTranscriptQueue(
  env: Env,
  metadata: VideoPayload,
  publish: { skipped: boolean; postId?: string; postUrl?: string },
) {
  if (publish.skipped || !publish.postId || !env.DISCORD_BOT_TOKEN || !env.DISCORD_TRANSCRIPT_CHANNEL_ID) {
    return { skipped: true, reason: "Discord queue notifications are not configured" };
  }
  const previous = await env.DB.prepare("SELECT discord_queue_announced_at FROM videos WHERE video_id = ?").bind(metadata.videoId)
    .first<{ discord_queue_announced_at: string | null }>();
  if (previous?.discord_queue_announced_at) return { skipped: true, reason: "already announced" };

  const title = metadata.title || "Untitled YouTube Transcript";
  const message = await sendDiscordChannelMessage(
    env,
    transcriptQueueDiscordMessage(env, title, publish.postId),
  );
  const messageId = stringValue(message.id);
  if (!messageId) throw new Error("Discord did not return a queue message ID");
  await env.DB.prepare(
    "UPDATE videos SET discord_queue_announced_at = CURRENT_TIMESTAMP, discord_queue_message_id = ?, discord_queue_channel_id = ?, updated_at = CURRENT_TIMESTAMP WHERE video_id = ?",
  ).bind(messageId, env.DISCORD_TRANSCRIPT_CHANNEL_ID, metadata.videoId).run();
  await ensureDiscordGateway(env);
  return { skipped: false };
}

async function sendDiscordChannelMessage(env: Env, content: string, allowedUserIds: string[] = []) {
  if (!env.DISCORD_BOT_TOKEN || !env.DISCORD_TRANSCRIPT_CHANNEL_ID) throw new Error("Discord bot posting is not configured");
  return sendDiscordMessageToChannel(env, env.DISCORD_TRANSCRIPT_CHANNEL_ID, content, allowedUserIds);
}

async function editDiscordChannelMessage(env: Env, messageId: string, content: string, allowedUserIds: string[] = []) {
  if (!env.DISCORD_BOT_TOKEN || !env.DISCORD_TRANSCRIPT_CHANNEL_ID) throw new Error("Discord bot posting is not configured");
  const url = `https://discord.com/api/v10/channels/${encodeURIComponent(env.DISCORD_TRANSCRIPT_CHANNEL_ID)}/messages/${encodeURIComponent(messageId)}`;
  for (let attempt = 0; attempt < 3; attempt++) {
    const response = await fetch(url, {
      method: "PATCH",
      headers: {
        Authorization: `Bot ${env.DISCORD_BOT_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        content,
        allowed_mentions: { parse: [], users: allowedUserIds },
      }),
    });
    if (response.ok) return response.json<Record<string, unknown>>();
    if (response.status === 404) return undefined;
    if (response.status !== 429 || attempt === 2) throw new Error(`Discord message edit failed: ${response.status}`);
    const payload = await response.json<{ retry_after?: number }>().catch(() => ({ retry_after: undefined }));
    const retryAfterMs = Math.ceil((payload.retry_after || 1) * 1000) + 100;
    await new Promise((resolve) => setTimeout(resolve, retryAfterMs));
  }
  return undefined;
}

async function sendDiscordMessageToChannel(env: Env, channelId: string, content: string, allowedUserIds: string[] = []) {
  if (!env.DISCORD_BOT_TOKEN) throw new Error("Discord bot posting is not configured");
  const response = await fetch(`https://discord.com/api/v10/channels/${encodeURIComponent(channelId)}/messages`, {
    method: "POST",
    headers: {
      Authorization: `Bot ${env.DISCORD_BOT_TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      content,
      allowed_mentions: { parse: [], users: allowedUserIds },
    }),
  });
  if (!response.ok) throw new Error(`Discord message failed: ${response.status}`);
  return response.json<Record<string, unknown>>();
}

async function deleteDiscordChannelMessage(env: Env, messageId?: string | null) {
  if (!messageId || !env.DISCORD_BOT_TOKEN || !env.DISCORD_TRANSCRIPT_CHANNEL_ID) return;
  const response = await fetch(
    `https://discord.com/api/v10/channels/${encodeURIComponent(env.DISCORD_TRANSCRIPT_CHANNEL_ID)}/messages/${encodeURIComponent(messageId)}`,
    { method: "DELETE", headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` } },
  );
  if (!response.ok && response.status !== 404) throw new Error(`Discord message deletion failed: ${response.status}`);
}

async function clearEditorReviewNotification(env: Env, videoId: string, messageId?: string | null) {
  await deleteDiscordChannelMessage(env, messageId);
  if (messageId) {
    await env.DB.prepare("UPDATE videos SET discord_editor_review_message_id = NULL, updated_at = CURRENT_TIMESTAMP WHERE video_id = ?")
      .bind(videoId).run();
  }
}

async function captureTranscriptLearningExample(env: Env, videoId: string, ghostPostId: string) {
  if (!transcriptLearningEnabled(env)) return { captured: false, reason: "disabled" };
  if (!env.GHOST_URL || !env.GHOST_ADMIN_API_KEY) return { captured: false, reason: "ghost_not_configured" };

  const existing = await env.DB.prepare(
    "SELECT id, eligible, automatic_learning_eligible, exclusion_reason, safety_reason, captured_at FROM transcript_learning_examples WHERE video_id = ?",
  ).bind(videoId).first<{ id: number; eligible: number; automatic_learning_eligible: number; exclusion_reason: string | null; safety_reason: string | null; captured_at: string }>();
  if (existing) {
    return {
      captured: false,
      reason: "already_captured",
      exampleId: existing.id,
      eligible: Boolean(existing.eligible),
      automaticLearningEligible: Boolean(existing.automatic_learning_eligible),
      exclusionReason: existing.exclusion_reason,
      safetyReason: existing.safety_reason,
    };
  }

  const [post, artifact] = await Promise.all([
    fetchGhostPostForTranscriptLearning(env, ghostPostId),
    env.DB.prepare(
      `SELECT v.ghost_last_automation_updated_at AS delivered_at, a.r2_key
       FROM videos v LEFT JOIN artifacts a ON a.video_id = v.video_id AND a.kind = 'formatted_transcript'
       WHERE v.video_id = ? AND v.ghost_post_id = ?`,
    ).bind(videoId, ghostPostId).first<{ delivered_at: string | null; r2_key: string | null }>(),
  ]);
  if (stringValue(post.status) !== "published") return { captured: false, reason: "ghost_post_not_published" };
  const deliveryKey = artifact?.delivered_at && deliveredTranscriptKey(videoId, ghostPostId, artifact.delivered_at);
  const delivery = deliveryKey ? await env.ASSETS.get(deliveryKey) : null;
  let scribeSourceKey = deliveryKey;
  let scribeSource = delivery?.customMetadata?.source || "submitted_ghost_html";
  let scribeText = delivery ? extractGhostTranscriptText(await delivery.text()) : "";
  if (!scribeText) {
    if (!artifact?.r2_key) return { captured: false, reason: "formatted_transcript_artifact_missing" };
    const scribeObject = await env.ASSETS.get(artifact.r2_key);
    if (!scribeObject) return { captured: false, reason: "formatted_transcript_r2_object_missing" };
    scribeText = (await scribeObject.text()).trim();
    scribeSourceKey = artifact.r2_key;
    scribeSource = "formatted_text_fallback";
  }
  const humanHtml = stringValue(post.html) || "";
  const humanText = extractGhostTranscriptText(humanHtml);
  const comparison = compareTranscriptVersions(scribeText, humanText);
  const baseKey = `learning/${videoId}`;
  const scribeKey = `${baseKey}/scribe.txt`;
  const humanHtmlKey = `${baseKey}/human.html`;
  const humanTextKey = `${baseKey}/human.txt`;
  const comparisonKey = `${baseKey}/comparison.json`;
  const comparisonBody = JSON.stringify({
    pipelineVersion: TRANSCRIPT_LEARNING_PIPELINE_VERSION,
    styleGuideVersion: STYLE_GUIDE_VERSION,
    videoId,
    ghostPostId,
    ghostUpdatedAt: stringValue(post.updated_at),
    title: stringValue(post.title),
    scribeSourceKey,
    scribeSource,
    comparison,
  }, null, 2);

  await Promise.all([
    env.ASSETS.put(scribeKey, scribeText + "\n", {
      httpMetadata: { contentType: "text/plain; charset=utf-8" },
      customMetadata: { videoId, source: scribeSource, pipelineVersion: TRANSCRIPT_LEARNING_PIPELINE_VERSION },
    }),
    env.ASSETS.put(humanHtmlKey, humanHtml, {
      httpMetadata: { contentType: "text/html; charset=utf-8" },
      customMetadata: { videoId, ghostPostId, source: "ghost_human_published" },
    }),
    env.ASSETS.put(humanTextKey, humanText + (humanText ? "\n" : ""), {
      httpMetadata: { contentType: "text/plain; charset=utf-8" },
      customMetadata: { videoId, ghostPostId, source: "ghost_human_published_extracted" },
    }),
    env.ASSETS.put(comparisonKey, comparisonBody, {
      httpMetadata: { contentType: "application/json; charset=utf-8" },
      customMetadata: { videoId, ghostPostId, source: "human_edit_comparison", eligible: String(comparison.eligible) },
    }),
  ]);

  const inserted = await env.DB.prepare(
    `INSERT INTO transcript_learning_examples(
       video_id, ghost_post_id, ghost_updated_at, pipeline_version,
       scribe_key, human_html_key, human_text_key, comparison_key,
       eligible, automatic_learning_eligible, exclusion_reason, safety_reason, original_words, human_words, retained_words,
       filler_removed_words, corrected_original_words, corrected_human_words,
       inserted_words, deleted_non_filler_words, word_error_rate,
       punctuation_accuracy, alignment_score
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(video_id) DO NOTHING
     RETURNING id`,
  ).bind(
    videoId,
    ghostPostId,
    stringValue(post.updated_at) || null,
    TRANSCRIPT_LEARNING_PIPELINE_VERSION,
    scribeKey,
    humanHtmlKey,
    humanTextKey,
    comparisonKey,
    comparison.eligible ? 1 : 0,
    comparison.automaticLearningEligible ? 1 : 0,
    comparison.exclusionReasons.length ? JSON.stringify(comparison.exclusionReasons) : null,
    comparison.safetyReasons.length ? JSON.stringify(comparison.safetyReasons) : null,
    comparison.originalWords,
    comparison.humanWords,
    comparison.retainedWords,
    comparison.fillerRemovedWords,
    comparison.correctedOriginalWords,
    comparison.correctedHumanWords,
    comparison.insertedWords,
    comparison.deletedNonFillerWords,
    comparison.wordErrorRate,
    comparison.punctuationAccuracy,
    comparison.alignmentScore,
  ).first<{ id: number }>();
  const exampleId = inserted?.id || (await env.DB.prepare(
    "SELECT id FROM transcript_learning_examples WHERE video_id = ?",
  ).bind(videoId).first<{ id: number }>())?.id;
  if (!exampleId) throw new Error(`Could not store transcript learning example for ${videoId}`);

  if (inserted?.id && comparison.eligible) {
    await storeTranscriptLearningChanges(env, exampleId, comparison.changes);
  }
  await Promise.all([
    upsertArtifact(env, videoId, "transcript_learning_scribe", scribeKey, scribeText.length, "text/plain; charset=utf-8"),
    upsertArtifact(env, videoId, "transcript_learning_human_html", humanHtmlKey, humanHtml.length, "text/html; charset=utf-8"),
    upsertArtifact(env, videoId, "transcript_learning_human_text", humanTextKey, humanText.length, "text/plain; charset=utf-8"),
    upsertArtifact(env, videoId, "transcript_learning_comparison", comparisonKey, comparisonBody.length, "application/json; charset=utf-8"),
  ]);

  return {
    captured: Boolean(inserted?.id),
    exampleId,
    eligible: comparison.eligible,
    automaticLearningEligible: comparison.automaticLearningEligible,
    exclusionReasons: comparison.exclusionReasons,
    safetyReasons: comparison.safetyReasons,
    comparisonKey,
    alignmentScore: comparison.alignmentScore,
  };
}

async function fetchGhostPostForTranscriptLearning(env: Env, ghostPostId: string) {
  if (!env.GHOST_URL) throw new Error("Ghost URL is not configured");
  const url = new URL(`/ghost/api/admin/posts/${encodeURIComponent(ghostPostId)}/`, env.GHOST_URL);
  url.searchParams.set("formats", "html,lexical");
  url.searchParams.set("fields", "id,status,title,updated_at,html,lexical");
  const response = await fetch(url.toString(), { headers: await ghostAdminHeaders(env) });
  if (!response.ok) throw new Error(`Ghost transcript-learning lookup failed: ${response.status} ${await response.text()}`);
  const payload = await response.json<Record<string, unknown>>();
  const post = (Array.isArray(payload.posts) ? payload.posts[0] : undefined) as Record<string, unknown> | undefined;
  if (!post) throw new Error(`Ghost post not found for transcript learning: ${ghostPostId}`);
  return post;
}

async function storeTranscriptLearningChanges(env: Env, exampleId: number, changes: TranscriptLearningChange[]) {
  const safeChanges = changes.filter((change) => change.safe).slice(0, 800);
  for (const change of safeChanges) {
    await env.DB.prepare(
      `INSERT INTO transcript_learning_changes(
         example_id, change_type, find_text, replace_text, original_words, human_words, safe, reason
       ) VALUES (?, ?, ?, ?, ?, ?, 1, ?)`,
    ).bind(
      exampleId,
      change.type,
      change.find,
      change.replace,
      change.originalWords,
      change.humanWords,
      change.reason,
    ).run();
  }
}

async function captureTranscriptLearningFromRequest(request: Request, env: Env, url: URL): Promise<Response> {
  const body: Record<string, unknown> = await request.json<Record<string, unknown>>().catch(() => ({}));
  const requestedVideoId = stringValue(body.videoId) || stringValue(url.searchParams.get("videoId"));
  const requestedPostId = stringValue(body.ghostPostId) || stringValue(body.postId) ||
    stringValue(url.searchParams.get("ghostPostId")) || stringValue(url.searchParams.get("postId"));
  if (!requestedVideoId && !requestedPostId) return json({ error: "videoId or ghostPostId is required" }, 400);
  const video = requestedVideoId
    ? await env.DB.prepare(
      "SELECT video_id, ghost_post_id, status FROM videos WHERE video_id = ?",
    ).bind(requestedVideoId).first<{ video_id: string; ghost_post_id: string | null; status: string }>()
    : await env.DB.prepare(
      "SELECT video_id, ghost_post_id, status FROM videos WHERE ghost_post_id = ?",
    ).bind(requestedPostId).first<{ video_id: string; ghost_post_id: string | null; status: string }>();
  if (!video?.ghost_post_id) return json({ error: "Published transcript video was not found" }, 404);
  const capture = await captureTranscriptLearningExample(env, video.video_id, video.ghost_post_id);
  const evaluation = await maybeQueueTranscriptLearningEvaluation(env);
  return json({ capture, evaluation });
}

async function transcriptLearningStatus(env: Env) {
  const config = await ensureTranscriptLearningConfig(env);
  const counts = await env.DB.prepare(
    `SELECT COUNT(*) AS total,
            SUM(CASE WHEN eligible = 1 THEN 1 ELSE 0 END) AS eligible,
            SUM(CASE WHEN eligible = 0 THEN 1 ELSE 0 END) AS excluded,
            SUM(CASE WHEN automatic_learning_eligible = 1 THEN 1 ELSE 0 END) AS automatic_learning_eligible,
            AVG(alignment_score) AS average_alignment_score
     FROM transcript_learning_examples`,
  ).first<{ total: number; eligible: number | null; excluded: number | null; automatic_learning_eligible: number | null; average_alignment_score: number | null }>();
  const runs = await env.DB.prepare(
    `SELECT run_id, status, champion_model, challenger_model, case_count,
            champion_score, challenger_score, improvement, challenger_win_rate,
            safety_violations, promoted, created_at, completed_at, error
     FROM transcript_learning_runs ORDER BY created_at DESC LIMIT 10`,
  ).all();
  const examples = await env.DB.prepare(
    `SELECT id, video_id, ghost_post_id, eligible, automatic_learning_eligible, exclusion_reason, safety_reason,
            original_words, human_words, word_error_rate, punctuation_accuracy,
            alignment_score, captured_at
     FROM transcript_learning_examples ORDER BY id DESC LIMIT 15`,
  ).all();
  return {
    enabled: transcriptLearningEnabled(env),
    pipelineVersion: TRANSCRIPT_LEARNING_PIPELINE_VERSION,
    cadence: {
      evaluationInterval: transcriptLearningEvaluationInterval(env),
      minimumExamples: Math.max(transcriptLearningMinimumExamples(env), transcriptLearningEvaluationInterval(env) * 2),
    },
    safety: {
      maxLearnedRemovalRatio: transcriptLearningMaxRemovalRatio(env),
      humanInsertionsAllowed: false,
      nonFillerDeletionsAllowed: false,
      wordReorderingAllowed: false,
      unobservedWordCorrectionsAllowed: false,
    },
    config,
    counts: {
      total: Number(counts?.total) || 0,
      eligible: Number(counts?.eligible) || 0,
      excluded: Number(counts?.excluded) || 0,
      automaticLearningEligible: Number(counts?.automatic_learning_eligible) || 0,
      averageAlignmentScore: Number(counts?.average_alignment_score) || 0,
    },
    recentRuns: runs.results,
    recentExamples: examples.results,
  };
}

async function maybeQueueTranscriptLearningEvaluation(env: Env, force = false) {
  if (!transcriptLearningEnabled(env)) return { queued: false, reason: "disabled" };
  if (!env.OPENROUTER_API_KEY) return { queued: false, reason: "openrouter_not_configured" };
  const active = await env.DB.prepare(
    "SELECT run_id, status FROM transcript_learning_runs WHERE status IN ('queued', 'running') ORDER BY created_at DESC LIMIT 1",
  ).first<{ run_id: string; status: string }>();
  if (active) return { queued: false, reason: "evaluation_already_active", runId: active.run_id, status: active.status };

  const config = await ensureTranscriptLearningConfig(env);
  const interval = transcriptLearningEvaluationInterval(env);
  const minimum = Math.max(transcriptLearningMinimumExamples(env), interval * 2);
  const eligible = await env.DB.prepare(
    "SELECT id FROM transcript_learning_examples WHERE eligible = 1 ORDER BY id ASC",
  ).all<{ id: number }>();
  const ids = eligible.results.map((row) => Number(row.id)).filter((id) => Number.isInteger(id));
  let challengerRulesThrough = config.last_evaluated_example_id;
  let holdoutIds: number[] = [];

  if (config.last_evaluated_example_id <= 0) {
    if (ids.length < minimum) return { queued: false, reason: "minimum_examples_not_reached", eligibleExamples: ids.length, minimum };
    const trainingCount = minimum - interval;
    challengerRulesThrough = ids[trainingCount - 1] || 0;
    holdoutIds = ids.slice(trainingCount, trainingCount + interval);
  } else {
    const newIds = ids.filter((id) => id > config.last_evaluated_example_id);
    if (newIds.length < interval) {
      return { queued: false, reason: force ? "not_enough_new_holdout_examples" : "cadence_not_reached", newEligibleExamples: newIds.length, interval };
    }
    holdoutIds = newIds.slice(0, interval);
  }

  if (holdoutIds.length < interval) return { queued: false, reason: "holdout_incomplete", holdoutExamples: holdoutIds.length, interval };
  const runId = `learning-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
  const challengerModel = env.TRANSCRIPT_LEARNING_CHALLENGER_MODEL || "google/gemini-2.5-pro";
  const holdout = JSON.stringify(holdoutIds);
  // Publication sync and cron may schedule concurrently. Reserve at most one run.
  const reserved = await env.DB.prepare(
    `INSERT INTO transcript_learning_runs(
       run_id, status, champion_model, challenger_model,
       champion_rules_through_example_id, challenger_rules_through_example_id,
       holdout_example_ids, case_count
     )
     SELECT ?, 'queued', ?, ?, ?, ?, ?, ?
     WHERE NOT EXISTS (SELECT 1 FROM transcript_learning_runs WHERE status IN ('queued', 'running'))
       AND NOT EXISTS (
         SELECT 1 FROM transcript_learning_runs
         WHERE challenger_model = ? AND challenger_rules_through_example_id = ? AND holdout_example_ids = ?
           AND (status = 'completed' OR (status = 'failed' AND ? = 0 AND completed_at > datetime('now', '-1 day')))
       )
     RETURNING run_id`,
  ).bind(
    runId, config.champion_model, challengerModel, config.champion_rules_through_example_id,
    challengerRulesThrough, holdout, holdoutIds.length,
    challengerModel, challengerRulesThrough, holdout, force ? 1 : 0,
  ).first<{ run_id: string }>();
  if (!reserved) return { queued: false, reason: "evaluation_active_completed_or_cooling_down" };

  try {
    const [instance] = await env.TRANSCRIPT_LEARNING_WORKFLOW.createBatch([
      { id: runId.slice(0, 100), params: { runId } },
    ]);
    await env.DB.prepare("UPDATE transcript_learning_config SET last_run_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = 1")
      .bind(runId).run();
    return {
      queued: Boolean(instance),
      runId,
      workflowId: instance?.id || runId,
      championModel: config.champion_model,
      challengerModel,
      challengerRulesThroughExampleId: challengerRulesThrough,
      holdoutExampleIds: holdoutIds,
    };
  } catch (error) {
    await env.DB.prepare(
      "UPDATE transcript_learning_runs SET status = 'failed', error = ?, completed_at = CURRENT_TIMESTAMP WHERE run_id = ?",
    ).bind(workflowFailureMessage(error), runId).run();
    throw error;
  }
}

async function evaluateTranscriptLearningCase(env: Env, runId: string, exampleId: number) {
  const existing = await env.DB.prepare(
    "SELECT result_key FROM transcript_learning_run_cases WHERE run_id = ? AND example_id = ?",
  ).bind(runId, exampleId).first<{ result_key: string }>();
  if (existing) return { reused: true, resultKey: existing.result_key };

  const [run, example, config] = await Promise.all([
    env.DB.prepare("SELECT * FROM transcript_learning_runs WHERE run_id = ?").bind(runId).first<{
      champion_model: string;
      challenger_model: string;
      champion_rules_through_example_id: number;
      challenger_rules_through_example_id: number;
    }>(),
    env.DB.prepare(
      "SELECT video_id, scribe_key, human_text_key FROM transcript_learning_examples WHERE id = ? AND eligible = 1",
    ).bind(exampleId).first<{ video_id: string; scribe_key: string; human_text_key: string }>(),
    ensureTranscriptLearningConfig(env),
  ]);
  if (!run || !example) throw new Error(`Learning benchmark case is missing: ${runId}/${exampleId}`);
  const [scribeObject, humanObject, championRules, challengerRules] = await Promise.all([
    env.ASSETS.get(example.scribe_key),
    env.ASSETS.get(example.human_text_key),
    loadTranscriptLearningRules(env, run.champion_rules_through_example_id),
    loadTranscriptLearningRules(env, run.challenger_rules_through_example_id),
  ]);
  if (!scribeObject || !humanObject) throw new Error(`Learning benchmark artifacts are missing: ${example.video_id}`);
  const scribeText = (await scribeObject.text()).trim();
  const humanText = (await humanObject.text()).trim();
  const sourceBlock = scribeText
    .split(/\n\s*\n/g)
    .map((text, index) => ({ id: `article-${index}`, text: text.trim() }))
    .filter((block) => block.text);
  const champion = config.proofreader_enabled && run.champion_rules_through_example_id > 0
    ? await runTranscriptLearningProofreader(env, run.champion_model, run.champion_rules_through_example_id, sourceBlock, championRules)
    : baselineTranscriptLearningResult(run.champion_model, sourceBlock);
  const challenger = await runTranscriptLearningProofreader(
    env,
    run.challenger_model,
    run.challenger_rules_through_example_id,
    sourceBlock,
    challengerRules,
  );
  const championText = champion.blocks.map((block) => block.text).join("\n\n");
  const challengerText = challenger.blocks.map((block) => block.text).join("\n\n");
  const championComparison = compareTranscriptVersions(championText, humanText);
  const challengerComparison = compareTranscriptVersions(challengerText, humanText);
  const championSafetyViolations = champion.rejected.filter((patch) => patch.safetyViolation).length;
  const challengerSafetyViolations = challenger.rejected.filter((patch) => patch.safetyViolation).length;
  const resultKey = `learning/runs/${runId}/cases/${exampleId}.json`;
  const resultBody = JSON.stringify({
    runId,
    exampleId,
    videoId: example.video_id,
    humanReferenceKey: example.human_text_key,
    scribeSourceKey: example.scribe_key,
    champion: { ...champion, text: championText, comparison: championComparison, safetyViolations: championSafetyViolations },
    challenger: { ...challenger, text: challengerText, comparison: challengerComparison, safetyViolations: challengerSafetyViolations },
  }, null, 2);
  await env.ASSETS.put(resultKey, resultBody, {
    httpMetadata: { contentType: "application/json; charset=utf-8" },
    customMetadata: { runId, exampleId: String(exampleId), videoId: example.video_id, source: "champion_challenger_case" },
  });
  await env.DB.prepare(
    `INSERT OR REPLACE INTO transcript_learning_run_cases(
       run_id, example_id, champion_score, challenger_score,
       champion_safety_violations, challenger_safety_violations, result_key
     ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).bind(
    runId,
    exampleId,
    championComparison.alignmentScore,
    challengerComparison.alignmentScore,
    championSafetyViolations,
    challengerSafetyViolations,
    resultKey,
  ).run();
  return {
    exampleId,
    championScore: championComparison.alignmentScore,
    challengerScore: challengerComparison.alignmentScore,
    challengerSafetyViolations,
    resultKey,
  };
}

function baselineTranscriptLearningResult(model: string, blocks: Array<{ id: string; text: string }>): TranscriptLearningProofreadResult {
  const words = transcriptLearningWords(blocks.map((block) => block.text).join("\n\n")).length;
  return {
    blocks: blocks.map((block) => ({ ...block })),
    applied: [],
    rejected: [],
    model,
    rulesThroughExampleId: 0,
    originalWords: words,
    finalWords: words,
    removedWords: 0,
    removalRatio: 0,
  };
}

async function finalizeTranscriptLearningRun(env: Env, runId: string) {
  const run = await env.DB.prepare("SELECT * FROM transcript_learning_runs WHERE run_id = ?").bind(runId).first<{
    run_id: string;
    challenger_model: string;
    challenger_rules_through_example_id: number;
    holdout_example_ids: string;
    case_count: number;
  }>();
  if (!run) throw new Error(`Transcript learning run not found: ${runId}`);
  const cases = await env.DB.prepare(
    `SELECT example_id, champion_score, challenger_score,
            champion_safety_violations, challenger_safety_violations, result_key
     FROM transcript_learning_run_cases WHERE run_id = ? ORDER BY example_id`,
  ).bind(runId).all<{
    example_id: number;
    champion_score: number;
    challenger_score: number;
    champion_safety_violations: number;
    challenger_safety_violations: number;
    result_key: string;
  }>();
  if (cases.results.length !== run.case_count) {
    throw new Error(`Transcript learning run is incomplete: expected ${run.case_count}, found ${cases.results.length}`);
  }
  const average = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / Math.max(values.length, 1);
  const championScore = average(cases.results.map((item) => Number(item.champion_score)));
  const challengerScore = average(cases.results.map((item) => Number(item.challenger_score)));
  const improvement = challengerScore - championScore;
  const wins = cases.results.filter((item) => Number(item.challenger_score) > Number(item.champion_score)).length;
  const winRate = wins / Math.max(cases.results.length, 1);
  const maximumCaseRegression = Math.max(0, ...cases.results.map((item) => Number(item.champion_score) - Number(item.challenger_score)));
  const safetyViolations = cases.results.reduce((sum, item) => sum + Number(item.challenger_safety_violations), 0);
  const minimumImprovement = boundedEnvNumber(env.TRANSCRIPT_LEARNING_MIN_IMPROVEMENT, 0.01, 0, 0.2);
  const minimumWinRate = boundedEnvNumber(env.TRANSCRIPT_LEARNING_MIN_WIN_RATE, 0.6, 0.5, 1);
  const maximumAllowedRegression = boundedEnvNumber(env.TRANSCRIPT_LEARNING_MAX_CASE_REGRESSION, 0.01, 0, 0.1);
  const candidateWon = improvement >= minimumImprovement && winRate >= minimumWinRate &&
    maximumCaseRegression <= maximumAllowedRegression && safetyViolations === 0;
  const promoted = candidateWon && env.TRANSCRIPT_LEARNING_AUTO_PROMOTE !== "0";
  const holdoutIds = JSON.parse(run.holdout_example_ids) as number[];
  const lastEvaluatedExampleId = Math.max(...holdoutIds);
  const resultKey = `learning/runs/${runId}/summary.json`;
  const summary = {
    runId,
    pipelineVersion: TRANSCRIPT_LEARNING_PIPELINE_VERSION,
    humanReferenceIsTruth: true,
    cases: cases.results,
    championScore,
    challengerScore,
    improvement,
    winRate,
    maximumCaseRegression,
    safetyViolations,
    gates: { minimumImprovement, minimumWinRate, maximumAllowedRegression, requiresZeroSafetyViolations: true },
    candidateWon,
    promoted,
    challengerModel: run.challenger_model,
    challengerRulesThroughExampleId: run.challenger_rules_through_example_id,
    lastEvaluatedExampleId,
  };
  const body = JSON.stringify(summary, null, 2);
  await env.ASSETS.put(resultKey, body, {
    httpMetadata: { contentType: "application/json; charset=utf-8" },
    customMetadata: { runId, source: "champion_challenger_summary", promoted: String(promoted) },
  });

  await env.DB.batch([
    env.DB.prepare(
      `UPDATE transcript_learning_runs
       SET status = 'completed', champion_score = ?, challenger_score = ?, improvement = ?,
           challenger_win_rate = ?, maximum_case_regression = ?, safety_violations = ?,
           promoted = ?, result_key = ?, completed_at = CURRENT_TIMESTAMP
       WHERE run_id = ?`,
    ).bind(championScore, challengerScore, improvement, winRate, maximumCaseRegression, safetyViolations, promoted ? 1 : 0, resultKey, runId),
    promoted
      ? env.DB.prepare(
        `UPDATE transcript_learning_config
         SET previous_champion_model = champion_model,
             previous_rules_through_example_id = champion_rules_through_example_id,
             champion_model = ?, champion_rules_through_example_id = ?,
             proofreader_enabled = 1, last_evaluated_example_id = ?,
             last_run_id = ?, updated_at = CURRENT_TIMESTAMP
         WHERE id = 1`,
      ).bind(run.challenger_model, run.challenger_rules_through_example_id, lastEvaluatedExampleId, runId)
      : env.DB.prepare(
        `UPDATE transcript_learning_config
         SET last_evaluated_example_id = ?, last_run_id = ?, updated_at = CURRENT_TIMESTAMP
         WHERE id = 1`,
      ).bind(lastEvaluatedExampleId, runId),
  ]);
  return summary;
}

async function rollbackTranscriptLearningChampion(env: Env) {
  const config = await ensureTranscriptLearningConfig(env);
  if (!config.previous_champion_model || config.previous_rules_through_example_id === null) {
    return { rolledBack: false, reason: "no_previous_champion" };
  }
  await env.DB.prepare(
    `UPDATE transcript_learning_config
     SET champion_model = previous_champion_model,
         champion_rules_through_example_id = previous_rules_through_example_id,
         previous_champion_model = ?,
         previous_rules_through_example_id = ?,
         proofreader_enabled = CASE WHEN previous_rules_through_example_id > 0 THEN 1 ELSE 0 END,
         updated_at = CURRENT_TIMESTAMP
     WHERE id = 1`,
  ).bind(config.champion_model, config.champion_rules_through_example_id).run();
  return {
    rolledBack: true,
    championModel: config.previous_champion_model,
    championRulesThroughExampleId: config.previous_rules_through_example_id,
  };
}

async function markTranscriptPublishedFromRequest(request: Request, env: Env, url: URL): Promise<Response> {
  if (!env.GHOST_URL || !env.GHOST_ADMIN_API_KEY) return json({ error: "Ghost publishing is not configured" }, 503);
  const body: Record<string, unknown> = await request.json<Record<string, unknown>>().catch(() => ({}));
  const postId = stringValue(body.ghostPostId) || stringValue(body.postId) || stringValue(url.searchParams.get("ghostPostId")) || stringValue(url.searchParams.get("postId"));
  if (!postId) return json({ error: "ghostPostId is required" }, 400);

  const video = await env.DB.prepare(
    `SELECT video_id, title, ghost_post_id, discord_queue_message_id, discord_queue_channel_id, discord_editor_review_message_id, status
     FROM videos WHERE ghost_post_id = ? AND discord_queue_message_id IS NOT NULL`,
  ).bind(postId).first<{ video_id: string; title: string | null; ghost_post_id: string; discord_queue_message_id: string; discord_queue_channel_id: string | null; discord_editor_review_message_id: string | null; status: string }>();
  if (!video) return json({ error: "No transcript queue message found for that Ghost post" }, 404);

  const response = await fetch(
    new URL(`/ghost/api/admin/posts/${encodeURIComponent(postId)}/?fields=id,status,title`, env.GHOST_URL).toString(),
    { headers: await ghostAdminHeaders(env) },
  );
  if (!response.ok) return json({ error: `Ghost post lookup failed: ${response.status}` }, 502);
  const payload = await response.json<Record<string, unknown>>();
  const post = (Array.isArray(payload.posts) ? payload.posts[0] : undefined) as Record<string, unknown> | undefined;
  const ghostStatus = stringValue(post?.status);
  if (ghostStatus !== "published") return json({ error: "Ghost post is not published", ghostStatus: ghostStatus || null }, 409);

  const cleanedPost = await clearGhostDoneMarker(env, video);
  if (video.status !== "published") {
    await env.DB.prepare("UPDATE videos SET status = 'published', updated_at = CURRENT_TIMESTAMP WHERE video_id = ?").bind(video.video_id).run();
  }
  await clearCompletionReactions(env, video.discord_queue_message_id);
  const discord = await markTranscriptQueueMessagePublished(env, video, stringValue(cleanedPost?.title) || stringValue(post?.title));
  if (!discord.edited) return json({ error: "Discord queue message was not found" }, 404);
  await clearEditorReviewNotification(env, video.video_id, video.discord_editor_review_message_id);
  const learning = await captureTranscriptLearningExample(env, video.video_id, postId).catch((error) => ({
    captured: false,
    reason: "capture_failed",
    error: workflowFailureMessage(error),
  }));
  const evaluation = await maybeQueueTranscriptLearningEvaluation(env).catch((error) => ({
    queued: false,
    reason: "evaluation_queue_failed",
    error: workflowFailureMessage(error),
  }));
  return json({ ok: true, videoId: video.video_id, ghostPostId: postId, discord, learning, evaluation });
}

async function notifyEditorReview(env: Env, video: { video_id: string; title: string | null; ghost_post_id: string; discord_editor_review_message_id?: string | null }) {
  if (!env.DISCORD_EDITOR_USER_ID || video.discord_editor_review_message_id) return;
  const editorUrl = new URL(`/ghost/#/editor/post/${encodeURIComponent(video.ghost_post_id)}`, env.GHOST_URL).toString();
  const notification = await sendDiscordChannelMessage(
    env,
    `🔎 <@${env.DISCORD_EDITOR_USER_ID}> A transcript is ready for editorial review.\n**${escapeDiscordMarkdown(video.title || video.video_id)}**\nOpen in Ghost: ${editorUrl}`,
    [env.DISCORD_EDITOR_USER_ID],
  );
  const notificationId = stringValue(notification.id);
  if (notificationId) {
    await env.DB.prepare("UPDATE videos SET discord_editor_review_message_id = ?, updated_at = CURRENT_TIMESTAMP WHERE video_id = ?")
      .bind(notificationId, video.video_id).run();
  }
}

async function discordReactionRequest(env: Env, messageId: string, emoji: string, method: "PUT" | "DELETE", userId = "@me") {
  if (!env.DISCORD_BOT_TOKEN || !env.DISCORD_TRANSCRIPT_CHANNEL_ID) throw new Error("Discord bot posting is not configured");
  return discordReactionRequestToChannel(env, env.DISCORD_TRANSCRIPT_CHANNEL_ID, messageId, emoji, method, userId);
}

async function discordReactionRequestToChannel(env: Env, channelId: string, messageId: string, emoji: string, method: "PUT" | "DELETE", userId = "@me") {
  if (!env.DISCORD_BOT_TOKEN) throw new Error("Discord bot posting is not configured");
  const url = `https://discord.com/api/v10/channels/${encodeURIComponent(channelId)}/messages/${encodeURIComponent(messageId)}/reactions/${encodeURIComponent(emoji)}/${encodeURIComponent(userId)}`;
  for (let attempt = 0; attempt < 3; attempt++) {
    const response = await fetch(url, { method, headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` } });
    if (response.ok || response.status === 404) return;
    if (response.status !== 429 || attempt === 2) throw new Error(`Discord reaction update failed: ${response.status}`);
    const payload = await response.json<{ retry_after?: number }>().catch(() => ({ retry_after: undefined }));
    const retryAfterMs = Math.ceil((payload.retry_after || 1) * 1000) + 100;
    await new Promise((resolve) => setTimeout(resolve, retryAfterMs));
  }
}

async function addDiscordBotReaction(env: Env, messageId: string, emoji: string) {
  await discordReactionRequest(env, messageId, emoji, "PUT");
}

async function removeDiscordBotReaction(env: Env, messageId: string, emoji: string) {
  await discordReactionRequest(env, messageId, emoji, "DELETE");
}

async function removeDiscordUserReaction(env: Env, messageId: string, emoji: string, userId: string) {
  await discordReactionRequest(env, messageId, emoji, "DELETE", userId);
}

async function setWeeklyReleaseHighlightsStatusEmoji(env: Env, messageId: string, status: "draft" | "scheduled" | "published") {
  const channelId = env.DISCORD_RELEASE_HIGHLIGHTS_CHANNEL_ID;
  if (!channelId) return;
  for (const emoji of ["🗓️", "📰"]) {
    if ((status === "scheduled" && emoji === "🗓️") || (status === "published" && emoji === "📰")) continue;
    await discordReactionRequestToChannel(env, channelId, messageId, emoji, "DELETE");
  }
  if (status === "scheduled") await discordReactionRequestToChannel(env, channelId, messageId, "🗓️", "PUT");
  if (status === "published") await discordReactionRequestToChannel(env, channelId, messageId, "📰", "PUT");
}

async function clearCompletionReactions(env: Env, messageId: string) {
  if (!env.DISCORD_BOT_TOKEN || !env.DISCORD_TRANSCRIPT_CHANNEL_ID) return;
  for (const emoji of ["✅", "✔️", "☑️"]) {
    const response = await fetch(
      `https://discord.com/api/v10/channels/${encodeURIComponent(env.DISCORD_TRANSCRIPT_CHANNEL_ID)}/messages/${encodeURIComponent(messageId)}/reactions/${encodeURIComponent(emoji)}?limit=100`,
      { headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` } },
    );
    if (!response.ok) {
      await recordDiscordGatewayEvent(env, "scheduled_check_lookup_error", `${emoji}:${response.status}`);
      continue;
    }
    const users = await response.json<Array<Record<string, unknown>>>().catch(() => []);
    await recordDiscordGatewayEvent(env, "scheduled_check_lookup", `${emoji}:${users.length}`);
    for (const user of users) {
      const removalTarget = discordReactionRemovalTarget(
        { id: stringValue(user.id), bot: user.bot === true },
        env.DISCORD_APPLICATION_ID,
      );
      if (!removalTarget) continue;
      try {
        if (removalTarget === "@me") await removeDiscordBotReaction(env, messageId, emoji);
        else await removeDiscordUserReaction(env, messageId, emoji, removalTarget);
      } catch (error) {
        await recordDiscordGatewayEvent(env, "completion_reaction_cleanup_blocked", `${emoji}:${removalTarget}:${workflowFailureMessage(error)}`);
      }
    }
  }
}

async function fetchDiscordTranscriptMessage(env: Env, messageId: string) {
  if (!env.DISCORD_BOT_TOKEN || !env.DISCORD_TRANSCRIPT_CHANNEL_ID) return undefined;
  const response = await fetch(
    `https://discord.com/api/v10/channels/${encodeURIComponent(env.DISCORD_TRANSCRIPT_CHANNEL_ID)}/messages/${encodeURIComponent(messageId)}`,
    { headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` } },
  );
  if (response.status === 404) return undefined;
  if (!response.ok) throw new Error(`Discord transcript message lookup failed: ${response.status}`);
  return response.json<Record<string, unknown>>();
}

async function clearDiscordReactionUsers(env: Env, messageId: string, emoji: string) {
  if (!env.DISCORD_BOT_TOKEN || !env.DISCORD_TRANSCRIPT_CHANNEL_ID) return { removed: 0, blockedUserIds: [] as string[] };
  let removed = 0;
  const blockedUserIds: string[] = [];
  for (let page = 0; page < 5; page += 1) {
    const response = await fetch(
      `https://discord.com/api/v10/channels/${encodeURIComponent(env.DISCORD_TRANSCRIPT_CHANNEL_ID)}/messages/${encodeURIComponent(messageId)}/reactions/${encodeURIComponent(emoji)}?limit=100`,
      { headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` } },
    );
    if (response.status === 404) break;
    if (!response.ok) throw new Error(`Discord transcript reaction lookup failed: ${response.status}`);
    const users = await response.json<Array<Record<string, unknown>>>().catch(() => []);
    if (!users.length) break;
    for (const user of users) {
      const removalTarget = discordReactionRemovalTarget(
        { id: stringValue(user.id), bot: user.bot === true },
        env.DISCORD_APPLICATION_ID,
      );
      if (!removalTarget) continue;
      try {
        if (removalTarget === "@me") await removeDiscordBotReaction(env, messageId, emoji);
        else await removeDiscordUserReaction(env, messageId, emoji, removalTarget);
        removed += 1;
      } catch (error) {
        blockedUserIds.push(removalTarget);
        await recordDiscordGatewayEvent(env, "published_claim_marker_cleanup_blocked", `${emoji}:${removalTarget}:${workflowFailureMessage(error)}`);
      }
    }
    if (users.length < 100) break;
  }
  return { removed, blockedUserIds };
}

async function clearPublishedTranscriptClaimMarkers(env: Env, messageId: string) {
  const message = await fetchDiscordTranscriptMessage(env, messageId);
  if (!message) return { found: false, before: [], after: [], removedUserReactions: 0 };
  const reactions = (Array.isArray(message.reactions) ? message.reactions : []) as DiscordReactionMarker[];
  const claimEmojiName = env.DISCORD_CLAIM_EMOJI_NAME || "fantano";
  const markers = publishedTranscriptClaimMarkers(reactions, claimEmojiName, env.DISCORD_CLAIM_EMOJI_ID);
  let removedUserReactions = 0;
  const blockedUserIds: string[] = [];
  const before = markers.map((marker) => ({
    name: marker.emoji?.name || "",
    id: marker.emoji?.id || null,
    count: marker.count || 0,
    me: Boolean(marker.me),
  }));
  for (const marker of markers) {
    const name = marker.emoji?.name || "";
    if (!name) continue;
    const result = await clearDiscordReactionUsers(env, messageId, discordReactionEmoji(name, marker.emoji?.id || undefined));
    removedUserReactions += result.removed;
    blockedUserIds.push(...result.blockedUserIds);
  }
  const afterMessage = await fetchDiscordTranscriptMessage(env, messageId);
  const afterReactions = (Array.isArray(afterMessage?.reactions) ? afterMessage.reactions : []) as DiscordReactionMarker[];
  const after = publishedTranscriptClaimMarkers(afterReactions, claimEmojiName, env.DISCORD_CLAIM_EMOJI_ID).map((marker) => ({
    name: marker.emoji?.name || "",
    id: marker.emoji?.id || null,
    count: marker.count || 0,
    me: Boolean(marker.me),
  }));
  return { found: true, before, after, removedUserReactions, blockedUserIds, complete: after.length === 0 };
}

async function resolveDiscordReactionEmoji(env: Env, messageId: string, name: string, knownId?: string) {
  if (knownId) return discordReactionEmoji(name, knownId);
  if (!env.DISCORD_BOT_TOKEN || !env.DISCORD_TRANSCRIPT_CHANNEL_ID) return name;
  const response = await fetch(
    `https://discord.com/api/v10/channels/${encodeURIComponent(env.DISCORD_TRANSCRIPT_CHANNEL_ID)}/messages/${encodeURIComponent(messageId)}`,
    { headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` } },
  );
  if (!response.ok) return name;
  const message = await response.json<Record<string, unknown>>();
  const reactions = Array.isArray(message.reactions) ? message.reactions as Array<Record<string, unknown>> : [];
  const matched = reactions.find((reaction) => stringValue(recordValue(reaction.emoji)?.name) === name);
  return discordReactionEmoji(name, stringValue(recordValue(matched?.emoji)?.id));
}

async function discordCompletionState(env: Env, messageId: string): Promise<DiscordCompletionState> {
  if (!env.DISCORD_BOT_TOKEN || !env.DISCORD_TRANSCRIPT_CHANNEL_ID) {
    return { totalChecks: 0, botChecks: 0, humanChecks: 0 };
  }
  for (let attempt = 0; attempt < 4; attempt++) {
    const response = await fetch(
      `https://discord.com/api/v10/channels/${encodeURIComponent(env.DISCORD_TRANSCRIPT_CHANNEL_ID)}/messages/${encodeURIComponent(messageId)}`,
      { headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` } },
    );
    if (response.status === 404) return { totalChecks: 0, botChecks: 0, humanChecks: 0 };
    if (response.ok) {
      const message = await response.json<Record<string, unknown>>();
      return summarizeDiscordCompletionReactions(message.reactions);
    }
    if (response.status !== 429 || attempt === 3) throw new Error(`Discord completion-state lookup failed: ${response.status}`);
    const payload = await response.json<{ retry_after?: number }>().catch(() => ({ retry_after: undefined }));
    const retryAfterMs = Math.ceil((payload.retry_after || 1) * 1000) + 100;
    await new Promise((resolve) => setTimeout(resolve, retryAfterMs));
  }
  return { totalChecks: 0, botChecks: 0, humanChecks: 0 };
}

async function ensureDiscordGateway(env: Env) {
  if (!env.DISCORD_BOT_TOKEN) return json({ skipped: true, reason: "Discord bot token is not configured" });
  const id = env.DISCORD_GATEWAY.idFromName("primary");
  return env.DISCORD_GATEWAY.get(id).fetch("https://discord-gateway.internal/start", { method: "POST" });
}

async function recordDiscordGatewayEvent(env: Env, eventType: string, detail?: string) {
  await env.DB.prepare("INSERT INTO discord_gateway_events(event_type, detail) VALUES (?, ?)")
    .bind(eventType, detail?.slice(0, 500) || null).run();
}

type DiscordInteraction = Record<string, unknown>;

async function handleDiscordInteraction(request: Request, env: Env): Promise<Response> {
  const rawBody = await request.text();
  if (!(await verifyDiscordSignature(request, rawBody, env))) return json({ error: "invalid Discord request signature" }, 401);
  const interaction = JSON.parse(rawBody) as DiscordInteraction;
  if (interaction.type === 1) return json({ type: 1 });

  const userId = discordUserId(interaction);
  if (!userId) return discordMessage("Discord did not supply a user identity.");
  const username = discordUsername(interaction);
  if (!discordGhostAuthor(env, userId, username)) return discordMessage("You are not configured as a transcript writer. Ask an editor to add your Discord account to the writer map.");

  if (interaction.type === 2) {
    if (stringValue(recordValue(interaction.data)?.name) === "transcripts") return discordQueue(env);
    return discordMessage("Unknown command. Use /transcripts.");
  }
  if (interaction.type === 3) {
    const customId = stringValue(recordValue(interaction.data)?.custom_id);
    const videoId = customId?.match(/^claim:([\w-]{6,})$/)?.[1];
    if (!videoId) return discordMessage("This claim button is no longer valid. Run /transcripts again.");
    return discordClaim(env, videoId, userId, username);
  }
  return discordMessage("This interaction is not supported.");
}

async function verifyDiscordSignature(request: Request, rawBody: string, env: Env) {
  const publicKey = (env.DISCORD_PUBLIC_KEY || "").trim();
  const signature = request.headers.get("x-signature-ed25519") || "";
  const timestamp = request.headers.get("x-signature-timestamp") || "";
  if (!/^[a-f0-9]{64}$/i.test(publicKey) || !/^[a-f0-9]{128}$/i.test(signature) || !timestamp) return false;
  try {
    const key = await crypto.subtle.importKey("raw", hexToBytes(publicKey), { name: "Ed25519" }, false, ["verify"]);
    return crypto.subtle.verify("Ed25519", key, hexToBytes(signature), new TextEncoder().encode(timestamp + rawBody));
  } catch {
    return false;
  }
}

function discordUserId(interaction: DiscordInteraction) {
  const member = recordValue(interaction.member);
  return stringValue(recordValue(member?.user)?.id) || stringValue(recordValue(interaction.user)?.id);
}

function discordUsername(interaction: DiscordInteraction) {
  const member = recordValue(interaction.member);
  return stringValue(recordValue(member?.user)?.username) || stringValue(recordValue(interaction.user)?.username);
}

function discordNameCandidatesFromUser(user: Record<string, unknown> | undefined) {
  return dedupeTerms([
    stringValue(user?.username),
    stringValue(user?.global_name),
  ].filter((name): name is string => Boolean(name)).map((name) => name.toLowerCase()), 5);
}

function discordNameCandidatesFromMember(member: Record<string, unknown> | undefined) {
  return dedupeTerms([
    ...discordNameCandidatesFromUser(recordValue(member?.user)),
    stringValue(member?.nick)?.toLowerCase() || "",
  ].filter(Boolean), 5);
}

function discordGhostAuthor(env: Env, discordUserId: string, discordUsername?: string | string[]) {
  return resolveDiscordGhostAuthor(env, discordUserId, discordUsername);
}

function configuredGhostWriterEmails(env: Env) {
  return configuredDiscordGhostWriterEmails(env);
}

interface GhostStaffWriter {
  id: string;
  email: string;
  name: string;
  firstName: string;
}

function ghostTagRecord(value: Record<string, unknown>): GhostEditorCreditTag {
  return {
    id: stringValue(value.id),
    name: stringValue(value.name),
    slug: stringValue(value.slug),
    updated_at: stringValue(value.updated_at),
  };
}

async function fetchGhostEditorCreditTags(env: Env) {
  const catalogs = await Promise.all(["slug:~'edited-by-'", "name:~'edited by '"].map(async (filter) => {
    const tags: GhostEditorCreditTag[] = [];
    for (let page = 1; page <= 20; page += 1) {
      const url = new URL("/ghost/api/admin/tags/", env.GHOST_URL);
      url.searchParams.set("limit", "100");
      url.searchParams.set("page", String(page));
      url.searchParams.set("fields", "id,name,slug,updated_at");
      url.searchParams.set("filter", filter);
      const response = await fetch(url.toString(), { headers: await ghostAdminHeaders(env) });
      if (!response.ok) throw new Error(`Ghost editor-credit tag lookup failed: ${response.status}`);
      const payload = await response.json<Record<string, unknown>>();
      tags.push(...(Array.isArray(payload.tags) ? payload.tags : []).map((tag) => ghostTagRecord(tag as Record<string, unknown>)));
      const pagination = recordValue(recordValue(payload.meta)?.pagination);
      if (!pagination?.next) break;
      if (page === 20) throw new Error("Ghost editor-credit tag catalog exceeded the safe pagination limit");
    }
    return tags;
  }));
  const seen = new Set<string>();
  return catalogs.flat().filter((tag) => {
    if (!tag.id || seen.has(tag.id)) return false;
    seen.add(tag.id);
    return true;
  });
}

async function fetchGhostStaffWriter(env: Env, authorEmail: string): Promise<GhostStaffWriter> {
  const url = new URL("/ghost/api/admin/users/", env.GHOST_URL);
  url.searchParams.set("limit", "2");
  url.searchParams.set("fields", "id,name,email");
  url.searchParams.set("filter", `email:'${authorEmail.toLowerCase()}'`);
  const response = await fetch(url.toString(), { headers: await ghostAdminHeaders(env) });
  if (!response.ok) throw new Error(`Ghost staff lookup failed: ${response.status}`);
  const payload = await response.json<Record<string, unknown>>();
  const users = (Array.isArray(payload.users) ? payload.users : []) as Array<Record<string, unknown>>;
  const user = users.find((candidate) => stringValue(candidate.email)?.toLowerCase() === authorEmail.toLowerCase());
  const id = stringValue(user?.id);
  const email = stringValue(user?.email);
  const name = stringValue(user?.name);
  const firstName = ghostEditorFirstName(name);
  if (!id || !email || !name || !firstName) throw new Error(`Ghost writer ${authorEmail} needs a valid staff display name before transcript assignment`);
  return { id, email, name, firstName };
}

function canonicalExistingEditorCreditName(tag: GhostEditorCreditTag, writer: GhostStaffWriter) {
  const suffix = (tag.name || "").trim().replace(/^edited\s+by\s+/iu, "");
  if (suffix.localeCompare(writer.name, "en-US", { sensitivity: "accent" }) === 0) return `Edited by ${writer.name}`;
  if (suffix.localeCompare(writer.firstName, "en-US", { sensitivity: "accent" }) === 0) return ghostEditorCreditTagName(writer.firstName);
  return tag.name || ghostEditorCreditTagName(writer.firstName);
}

async function ensureGhostEditorCreditTag(env: Env, writer: GhostStaffWriter, catalog: GhostEditorCreditTag[]) {
  let tag = findGhostEditorCreditTag(catalog, writer.firstName, writer.name);
  if (tag?.id) {
    const canonicalName = canonicalExistingEditorCreditName(tag, writer);
    if (canonicalName !== tag.name && tag.updated_at) {
      const response = await fetch(new URL(`/ghost/api/admin/tags/${encodeURIComponent(tag.id)}/`, env.GHOST_URL).toString(), {
        method: "PUT",
        headers: await ghostAdminHeaders(env),
        body: JSON.stringify({ tags: [{ id: tag.id, name: canonicalName, updated_at: tag.updated_at }] }),
      });
      if (!response.ok) throw new Error(`Ghost editor-credit tag normalization failed: ${response.status}`);
      const payload = await response.json<Record<string, unknown>>();
      const updated = (Array.isArray(payload.tags) ? payload.tags[0] : undefined) as Record<string, unknown> | undefined;
      if (updated) Object.assign(tag, ghostTagRecord(updated));
    }
    return tag;
  }
  const sameFirstName = catalog.filter((candidate) => ghostEditorCreditTagFirstName(candidate)?.localeCompare(writer.firstName, "en-US", { sensitivity: "accent" }) === 0);
  if (sameFirstName.length > 1) {
    throw new Error(`Ghost has ambiguous editor-credit tags for ${writer.firstName}; resolve the existing tag identities before assigning this writer`);
  }

  const createResponse = await fetch(new URL("/ghost/api/admin/tags/", env.GHOST_URL).toString(), {
    method: "POST",
    headers: await ghostAdminHeaders(env),
    body: JSON.stringify({ tags: [{ name: ghostEditorCreditTagName(writer.firstName), slug: ghostEditorCreditTagSlug(writer.firstName) }] }),
  });
  if (createResponse.ok) {
    const payload = await createResponse.json<Record<string, unknown>>();
    const created = (Array.isArray(payload.tags) ? payload.tags[0] : undefined) as Record<string, unknown> | undefined;
    tag = created ? ghostTagRecord(created) : undefined;
    if (!tag?.id) throw new Error("Ghost editor-credit tag creation returned no tag ID");
    catalog.push(tag);
    return tag;
  }

  // Another claim may have created the same canonical slug concurrently. Refetch before failing.
  const refreshed = await fetchGhostEditorCreditTags(env);
  catalog.splice(0, catalog.length, ...refreshed);
  tag = findGhostEditorCreditTag(catalog, writer.firstName, writer.name);
  if (tag?.id) return tag;
  throw new Error(`Ghost editor-credit tag creation failed: ${createResponse.status}`);
}

function ghostTagRelations(tags: GhostEditorCreditTag[]) {
  return tags.filter((tag) => tag.id).map((tag) => ({ id: tag.id }));
}

function ghostTagIds(tags: GhostEditorCreditTag[]) {
  return tags.map((tag) => tag.id).filter((id): id is string => Boolean(id));
}

function ghostTagIdsEqual(left: GhostEditorCreditTag[], right: GhostEditorCreditTag[]) {
  return JSON.stringify(ghostTagIds(left)) === JSON.stringify(ghostTagIds(right));
}

async function handleDiscordReaction(env: Env, reaction: Record<string, unknown>, removed: boolean) {
  const channelId = stringValue(reaction.channel_id);
  if (channelId === env.DISCORD_RELEASE_HIGHLIGHTS_CHANNEL_ID) {
    await handleWeeklyReleaseHighlightsReaction(env, reaction, removed);
    return;
  }
  if (channelId !== env.DISCORD_TRANSCRIPT_CHANNEL_ID) return;
  const emoji = recordValue(reaction.emoji);
  const expectedName = env.DISCORD_CLAIM_EMOJI_NAME || "fantano";
  const isClaimEmoji = stringValue(emoji?.name) === expectedName && (!env.DISCORD_CLAIM_EMOJI_ID || stringValue(emoji?.id) === env.DISCORD_CLAIM_EMOJI_ID);
  const isCompletionEmoji = isDiscordCompletionEmoji(stringValue(emoji?.name) || "");
  if (!isClaimEmoji && !isCompletionEmoji) return;

  const messageId = stringValue(reaction.message_id);
  const userId = stringValue(reaction.user_id);
  if (!messageId || !userId) return;
  const video = await env.DB.prepare(
    `SELECT video_id, title, ghost_post_id, discord_claim_emoji_id, discord_editor_review_message_id FROM videos
     WHERE discord_queue_message_id = ? AND status = 'queued' AND ghost_post_id IS NOT NULL`,
  ).bind(messageId).first<{ video_id: string; title: string | null; ghost_post_id: string; discord_claim_emoji_id: string | null; discord_editor_review_message_id: string | null }>();
  if (!video) return;
  await env.DB.prepare("UPDATE videos SET discord_queue_channel_id = ?, updated_at = CURRENT_TIMESTAMP WHERE video_id = ?")
    .bind(channelId, video.video_id).run();

  // Bot-owned status reactions mirror the state; only human reactions express a new intent.
  if (isCompletionEmoji && userId === env.DISCORD_APPLICATION_ID) return;

  if (removed && isClaimEmoji) {
    await removeTranscriptClaim(env, video.video_id, userId);
    await refreshQueueStatusEmoji(env, messageId, video.video_id);
    return;
  }

  if (removed && isCompletionEmoji) {
    const completion = await discordCompletionState(env, messageId);
    if (completion.humanChecks > 0) return;
    await clearGhostDoneMarker(env, video);
    await clearEditorReviewNotification(env, video.video_id, video.discord_editor_review_message_id);
    await clearCompletionReactions(env, messageId);
    await refreshQueueStatusEmoji(env, messageId, video.video_id);
    return;
  }

  if (removed || isCompletionEmoji === false && isClaimEmoji === false) return;

  if (isCompletionEmoji) {
    const member = recordValue(reaction.member);
    const claimant = await env.DB.prepare("SELECT ghost_email FROM video_claimants WHERE video_id = ? AND discord_user_id = ?")
      .bind(video.video_id, userId).first<{ ghost_email: string }>();
    if (!claimant?.ghost_email && !discordGhostAuthor(env, userId, discordNameCandidatesFromMember(member))) return;
    await synchronizeTranscriptDoneState(env, { ...video, discord_queue_message_id: messageId });
    return;
  }

  const member = recordValue(reaction.member);
  const username = stringValue(recordValue(member?.user)?.username)?.toLowerCase();
  if (!discordGhostAuthor(env, userId, discordNameCandidatesFromMember(member))) return;
  const result = await claimTranscript(env, video.video_id, userId, username, false);
  if (!result.ok) return;
  await clearGhostDoneMarker(env, video);
  await clearEditorReviewNotification(env, video.video_id, video.discord_editor_review_message_id);
  await env.DB.prepare("UPDATE videos SET discord_claim_emoji_id = ?, updated_at = CURRENT_TIMESTAMP WHERE video_id = ?")
    .bind(stringValue(emoji?.id) || null, video.video_id).run();
  await removeDiscordBotReaction(env, messageId, LEGACY_TRANSCRIPT_TARGET_MARKER);
  await clearCompletionReactions(env, messageId);
  await refreshQueueStatusEmoji(env, messageId, video.video_id);
}

async function handleWeeklyReleaseHighlightsReaction(env: Env, reaction: Record<string, unknown>, removed: boolean) {
  // Weekly blurbs are additive. Removing a reaction never removes a writer from Ghost,
  // and neither completion nor review reactions carry any meaning on this card.
  if (removed) return;
  const emoji = recordValue(reaction.emoji);
  const expectedName = env.DISCORD_CLAIM_EMOJI_NAME || "fantano";
  const isClaimEmoji = stringValue(emoji?.name) === expectedName && (!env.DISCORD_CLAIM_EMOJI_ID || stringValue(emoji?.id) === env.DISCORD_CLAIM_EMOJI_ID);
  if (!isClaimEmoji) return;

  const messageId = stringValue(reaction.message_id);
  const userId = stringValue(reaction.user_id);
  if (!messageId || !userId) return;
  const highlight = await env.DB.prepare(
    `SELECT week_key, ghost_post_id FROM weekly_release_highlights
     WHERE discord_message_id = ? AND status = 'draft'`,
  ).bind(messageId).first<{ week_key: string; ghost_post_id: string }>();
  if (!highlight) return;
  const member = recordValue(reaction.member);
  const authorEmail = discordGhostAuthor(env, userId, discordNameCandidatesFromMember(member));
  if (!authorEmail) return;

  await assignWeeklyReleaseHighlightAuthor(env, highlight, userId, authorEmail);
}

async function assignWeeklyReleaseHighlightAuthor(
  env: Env,
  highlight: { week_key: string; ghost_post_id: string },
  discordUserId: string,
  authorEmail: string,
) {

  const reserved = await env.DB.prepare(
    "INSERT OR IGNORE INTO weekly_release_highlight_claimants(week_key, discord_user_id, ghost_email) VALUES (?, ?, ?)",
  ).bind(highlight.week_key, discordUserId, authorEmail).run();
  if (!reserved.meta.changes) return;
  try {
    await addGhostPostAuthor(env, highlight.ghost_post_id, authorEmail);
  } catch (error) {
    await env.DB.prepare("DELETE FROM weekly_release_highlight_claimants WHERE week_key = ? AND discord_user_id = ?")
      .bind(highlight.week_key, discordUserId).run();
    throw error;
  }
}

async function addWeeklyReleaseHighlightAuthorFromRequest(request: Request, env: Env, url: URL): Promise<Response> {
  if (!env.GHOST_URL || !env.GHOST_ADMIN_API_KEY) return json({ error: "Ghost publishing is not configured" }, 503);
  const body: Record<string, unknown> = await request.json<Record<string, unknown>>().catch(() => ({}));
  const authorEmail = stringValue(body.email) || stringValue(body.authorEmail) || stringValue(url.searchParams.get("email"));
  if (!authorEmail || !/^\S+@\S+\.\S+$/.test(authorEmail)) return json({ error: "valid email is required" }, 400);

  const ghostPostId = stringValue(body.ghostPostId) || stringValue(body.postId) || stringValue(url.searchParams.get("ghostPostId")) || stringValue(url.searchParams.get("postId"));
  const weekKey = stringValue(body.weekKey) || stringValue(url.searchParams.get("weekKey"));
  const highlight = ghostPostId
    ? await env.DB.prepare(
      `SELECT week_key, ghost_post_id, status FROM weekly_release_highlights
       WHERE ghost_post_id = ? AND status IN ('draft', 'scheduled')`,
    ).bind(ghostPostId).first<{ week_key: string; ghost_post_id: string; status: string }>()
    : weekKey
      ? await env.DB.prepare(
        `SELECT week_key, ghost_post_id, status FROM weekly_release_highlights
         WHERE week_key = ? AND status IN ('draft', 'scheduled')`,
      ).bind(weekKey).first<{ week_key: string; ghost_post_id: string; status: string }>()
      : await env.DB.prepare(
        `SELECT week_key, ghost_post_id, status FROM weekly_release_highlights
         WHERE status IN ('draft', 'scheduled')
         ORDER BY created_at DESC LIMIT 1`,
      ).first<{ week_key: string; ghost_post_id: string; status: string }>();
  if (!highlight) return json({ error: "No draft or scheduled weekly release highlights post found" }, 404);

  const result = await addGhostPostAuthor(env, highlight.ghost_post_id, authorEmail);
  await env.DB.prepare(
    "INSERT OR IGNORE INTO weekly_release_highlight_claimants(week_key, discord_user_id, ghost_email) VALUES (?, ?, ?)",
  ).bind(highlight.week_key, `manual:${authorEmail.toLowerCase()}`, authorEmail).run();
  return json({ ok: true, weekKey: highlight.week_key, ghostPostId: highlight.ghost_post_id, status: highlight.status, addedAuthor: result.addedAuthor });
}

function discordReactionEmoji(name: string, id?: string) { return id ? `${name}:${id}` : name; }

function discordCustomEmoji(name: string, id?: string) { return id ? `<:${name}:${id}>` : `:${name}:`; }

async function searchDiscordWritersFromRequest(env: Env, url: URL): Promise<Response> {
  if (!env.DISCORD_BOT_TOKEN || !env.DISCORD_TRANSCRIPT_CHANNEL_ID) {
    return json({ error: "Discord transcript automation is not configured" }, 503);
  }
  const queries = url.searchParams.getAll("query")
    .map((query) => query.trim())
    .filter(Boolean);
  if (!queries.length || queries.length > 25 || queries.some((query) => query.length > 80)) {
    return json({ error: "Provide between 1 and 25 query parameters of at most 80 characters each" }, 400);
  }

  const headers = { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` };
  const channelResponse = await fetch(
    `https://discord.com/api/v10/channels/${encodeURIComponent(env.DISCORD_TRANSCRIPT_CHANNEL_ID)}`,
    { headers },
  );
  if (!channelResponse.ok) return json({ error: `Discord channel lookup failed: ${channelResponse.status}` }, 502);
  const channel = await channelResponse.json<Record<string, unknown>>();
  const guildId = stringValue(channel.guild_id);
  if (!guildId) return json({ error: "The transcription channel is not attached to a Discord guild" }, 502);

  const results: Array<Record<string, unknown>> = [];
  for (const query of queries) {
    const memberUrl = new URL(`https://discord.com/api/v10/guilds/${encodeURIComponent(guildId)}/members/search`);
    memberUrl.searchParams.set("query", query);
    memberUrl.searchParams.set("limit", "100");
    const response = await fetch(memberUrl, { headers });
    if (!response.ok) {
      results.push({ query, error: `Discord member lookup failed: ${response.status}` });
      continue;
    }
    const members = await response.json<Array<Record<string, unknown>>>().catch(() => []);
    results.push({
      query,
      members: members.map((member) => {
        const user = recordValue(member.user);
        return {
          id: stringValue(user?.id),
          username: stringValue(user?.username),
          globalName: stringValue(user?.global_name),
          nickname: stringValue(member.nick),
        };
      }),
    });
  }
  return json({ ok: true, results });
}

async function auditDiscordTranscriptMessageFromRequest(env: Env, url: URL): Promise<Response> {
  if (!env.DISCORD_BOT_TOKEN || !env.DISCORD_TRANSCRIPT_CHANNEL_ID) {
    return json({ error: "Discord transcript automation is not configured" }, 503);
  }
  const messageId = url.searchParams.get("messageId")?.trim();
  if (!messageId || !/^\d{16,22}$/.test(messageId)) {
    return json({ error: "Provide a valid Discord messageId" }, 400);
  }
  const response = await fetch(
    `https://discord.com/api/v10/channels/${encodeURIComponent(env.DISCORD_TRANSCRIPT_CHANNEL_ID)}/messages/${encodeURIComponent(messageId)}`,
    { headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` } },
  );
  if (!response.ok) return json({ error: `Discord message lookup failed: ${response.status}` }, 502);
  const message = await response.json<Record<string, unknown>>();
  const reactions = (Array.isArray(message.reactions) ? message.reactions : []).map((reaction) => {
    const record = recordValue(reaction);
    const emoji = recordValue(record?.emoji);
    return {
      name: stringValue(emoji?.name),
      id: stringValue(emoji?.id),
      count: typeof record?.count === "number" ? record.count : 0,
      me: record?.me === true,
    };
  });
  return json({ ok: true, messageId, reactions });
}

async function refreshQueueStatusEmoji(env: Env, messageId: string, videoId: string) {
  const count = await env.DB.prepare("SELECT COUNT(*) AS count FROM video_claimants WHERE video_id = ?").bind(videoId).first<{ count: number }>();
  const statusEmoji = transcriptQueueStatusEmoji("draft", count?.count || 0);
  await setQueueStatusEmoji(env, messageId, statusEmoji);
}

async function markTranscriptQueueMessagePublished(
  env: Env,
  video: { video_id: string; title: string | null; ghost_post_id: string; discord_queue_message_id: string; discord_queue_channel_id?: string | null },
  postTitle?: string | null,
) {
  const publishedTitle = parseGhostDoneTitle(postTitle || video.title || video.video_id).title || video.title || video.video_id;
  const edited = await editDiscordChannelMessage(env, video.discord_queue_message_id, transcriptPublishedDiscordMessage(env, publishedTitle, video.ghost_post_id));
  if (!edited) return { edited: false, claimMarkerCleanup: { skipped: true, reason: "message_not_found" }, clearedClaimants: 0 };
  const managesClaimMarkers = isGhostEditorCreditScope(
    "transcript_queue",
    video.discord_queue_channel_id || undefined,
    env.DISCORD_TRANSCRIPT_CHANNEL_ID,
  );
  const claimMarkerCleanup = managesClaimMarkers
    ? await clearPublishedTranscriptClaimMarkers(env, video.discord_queue_message_id)
    : { skipped: true, reason: "outside_transcription_channel_scope" };
  let clearedClaimants = 0;
  if (managesClaimMarkers) {
    const cleared = await env.DB.prepare("DELETE FROM video_claimants WHERE video_id = ?").bind(video.video_id).run();
    clearedClaimants = cleared.meta.changes || 0;
    await env.DB.prepare(
      "UPDATE videos SET claim_status = 'unclaimed', claimed_by_discord_user_id = NULL, claimed_by_ghost_email = NULL, claimed_at = NULL, updated_at = CURRENT_TIMESTAMP WHERE video_id = ?",
    ).bind(video.video_id).run();
  }
  await setQueueStatusEmoji(env, video.discord_queue_message_id, transcriptQueueStatusEmoji("published"));
  return { edited: true, claimMarkerCleanup, clearedClaimants };
}

async function setQueueStatusEmoji(env: Env, messageId: string, statusEmoji: TranscriptQueueStatusEmoji) {
  for (const emoji of TRANSCRIPT_QUEUE_STATUS_EMOJIS) {
    if (emoji !== statusEmoji) await removeDiscordBotReaction(env, messageId, emoji);
  }
  await addDiscordBotReaction(env, messageId, statusEmoji);
}

async function syncGhostPublicationStates(env: Env) {
  if (!env.GHOST_URL || !env.GHOST_ADMIN_API_KEY) return;
  const queued = await env.DB.prepare(
    `SELECT video_id, title, ghost_post_id, discord_queue_message_id, discord_queue_channel_id, discord_editor_review_message_id, status
     FROM videos
     WHERE status IN ('queued', 'scheduled') AND ghost_post_id IS NOT NULL AND discord_queue_message_id IS NOT NULL
     ORDER BY CASE WHEN EXISTS (SELECT 1 FROM video_claimants WHERE video_claimants.video_id = videos.video_id) THEN 0 ELSE 1 END,
              updated_at DESC
     LIMIT 25`,
  ).all<{ video_id: string; title: string | null; ghost_post_id: string; discord_queue_message_id: string; discord_queue_channel_id: string | null; discord_editor_review_message_id: string | null; status: string }>();
  for (const video of queued.results) {
    try {
      if (isGhostEditorCreditScope("transcript_queue", video.discord_queue_channel_id || undefined, env.DISCORD_TRANSCRIPT_CHANNEL_ID)) {
        await removeDiscordBotReaction(env, video.discord_queue_message_id, LEGACY_TRANSCRIPT_TARGET_MARKER);
      }
      const response = await fetch(new URL(`/ghost/api/admin/posts/${encodeURIComponent(video.ghost_post_id)}/?include=authors,tags&fields=id,status,title,updated_at`, env.GHOST_URL).toString(), { headers: await ghostAdminHeaders(env) });
      if (!response.ok) continue;
      const payload = await response.json<Record<string, unknown>>();
      const post = (Array.isArray(payload.posts) ? payload.posts[0] : undefined) as Record<string, unknown> | undefined;
      const ghostStatus = stringValue(post?.status);
      if (ghostStatus === "published") {
        // A scheduled observer must never change a post an editor may have open.
        // Legacy [DONE] titles are normalized only in D1/Discord below.
        const observedPost = await clearGhostDoneMarker(env, video, post);
        await env.DB.prepare("UPDATE videos SET status = 'published', updated_at = CURRENT_TIMESTAMP WHERE video_id = ?").bind(video.video_id).run();
        await clearCompletionReactions(env, video.discord_queue_message_id);
        await markTranscriptQueueMessagePublished(env, video, stringValue(observedPost?.title) || stringValue(post?.title));
        await clearEditorReviewNotification(env, video.video_id, video.discord_editor_review_message_id);
        await captureTranscriptLearningExample(env, video.video_id, video.ghost_post_id).catch(async (error) => {
          await recordDiscordGatewayEvent(env, "transcript_learning_capture_error", workflowFailureMessage(error));
        });
      } else if (ghostStatus === "scheduled") {
        // Do not clear a legacy marker in Ghost here; this runs every two minutes.
        await clearGhostDoneMarker(env, video, post);
        if (video.status !== "scheduled") {
          await clearEditorReviewNotification(env, video.video_id, video.discord_editor_review_message_id);
          await env.DB.prepare("UPDATE videos SET status = 'scheduled', updated_at = CURRENT_TIMESTAMP WHERE video_id = ?").bind(video.video_id).run();
        }
        await clearCompletionReactions(env, video.discord_queue_message_id);
        if (video.status !== "scheduled") await setQueueStatusEmoji(env, video.discord_queue_message_id, transcriptQueueStatusEmoji("scheduled"));
      } else if (ghostStatus === "draft" && video.status === "scheduled") {
        await env.DB.prepare("UPDATE videos SET status = 'queued', updated_at = CURRENT_TIMESTAMP WHERE video_id = ?").bind(video.video_id).run();
        await refreshQueueStatusEmoji(env, video.discord_queue_message_id, video.video_id);
      }
      if (ghostStatus === "draft") {
        const completion = await discordCompletionState(env, video.discord_queue_message_id);
        const ghostDone = parseGhostDoneTitle(stringValue(post?.title) || "").detected;
        if (ghostDone || completion.humanChecks > 0) {
          await synchronizeTranscriptDoneState(env, video, post, completion);
        } else {
          if (completion.botChecks > 0 || video.discord_editor_review_message_id) {
            await clearEditorReviewNotification(env, video.video_id, video.discord_editor_review_message_id);
            if (completion.botChecks > 0) await clearCompletionReactions(env, video.discord_queue_message_id);
            await refreshQueueStatusEmoji(env, video.discord_queue_message_id, video.video_id);
          }
          await syncEditorAssignedWriters(
            env,
            video,
            post,
            undefined,
            false,
          );
        }
      }
    } catch (error) {
      await recordDiscordGatewayEvent(env, "ghost_publish_sync_error", workflowFailureMessage(error));
    }
  }
  await maybeQueueTranscriptLearningEvaluation(env).catch(async (error) => {
    await recordDiscordGatewayEvent(env, "transcript_learning_queue_error", workflowFailureMessage(error));
  });
}

async function reconcileQueuedTranscriptClaims(env: Env) {
  if (!env.DISCORD_BOT_TOKEN || !env.DISCORD_TRANSCRIPT_CHANNEL_ID || !env.GHOST_URL) return;
  const queued = await env.DB.prepare(
    `SELECT video_id, discord_queue_message_id, discord_claim_emoji_id
     FROM videos
     WHERE status = 'queued' AND ghost_post_id IS NOT NULL AND discord_queue_message_id IS NOT NULL
       AND discord_queue_channel_id = ?
     ORDER BY updated_at DESC
     LIMIT 25`,
  ).bind(env.DISCORD_TRANSCRIPT_CHANNEL_ID).all<{ video_id: string; discord_queue_message_id: string; discord_claim_emoji_id: string | null }>();
  for (const video of queued.results) {
    try {
      const completion = await discordCompletionState(env, video.discord_queue_message_id);
      if (completion.totalChecks > 0) continue;
      const emoji = await resolveDiscordReactionEmoji(env, video.discord_queue_message_id, env.DISCORD_CLAIM_EMOJI_NAME || "fantano", video.discord_claim_emoji_id || env.DISCORD_CLAIM_EMOJI_ID);
      const response = await fetch(
        `https://discord.com/api/v10/channels/${encodeURIComponent(env.DISCORD_TRANSCRIPT_CHANNEL_ID)}/messages/${encodeURIComponent(video.discord_queue_message_id)}/reactions/${encodeURIComponent(emoji)}?limit=100`,
        { headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` } },
      );
      if (!response.ok) continue;
      const reactors = await response.json<Array<Record<string, unknown>>>().catch(() => []);
      for (const reactor of reactors) {
        const userId = stringValue(reactor.id);
        if (!userId || reactor.bot === true || !discordGhostAuthor(env, userId, discordNameCandidatesFromUser(reactor))) continue;
        const result = await claimTranscript(env, video.video_id, userId, stringValue(reactor.username)?.toLowerCase(), false);
        if (result.ok) await refreshQueueStatusEmoji(env, video.discord_queue_message_id, video.video_id);
      }
    } catch (error) {
      await recordDiscordGatewayEvent(env, "claim_reconciliation_error", workflowFailureMessage(error));
    }
  }
}

async function reconcileWeeklyReleaseHighlightClaims(env: Env) {
  if (!env.DISCORD_BOT_TOKEN || !env.DISCORD_RELEASE_HIGHLIGHTS_CHANNEL_ID || !env.GHOST_URL) return;
  const highlights = await env.DB.prepare(
    `SELECT week_key, ghost_post_id, discord_message_id
     FROM weekly_release_highlights
     WHERE status = 'draft' AND discord_message_id IS NOT NULL
     ORDER BY created_at DESC
     LIMIT 12`,
  ).all<{ week_key: string; ghost_post_id: string; discord_message_id: string }>();
  const emoji = discordReactionEmoji(env.DISCORD_CLAIM_EMOJI_NAME || "fantano", env.DISCORD_CLAIM_EMOJI_ID);
  for (const highlight of highlights.results) {
    try {
      const response = await fetch(
        `https://discord.com/api/v10/channels/${encodeURIComponent(env.DISCORD_RELEASE_HIGHLIGHTS_CHANNEL_ID)}/messages/${encodeURIComponent(highlight.discord_message_id)}/reactions/${encodeURIComponent(emoji)}?limit=100`,
        { headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` } },
      );
      if (!response.ok) {
        await recordDiscordGatewayEvent(env, "weekly_release_reconciliation_lookup_error", `${highlight.discord_message_id}:${response.status}`);
        continue;
      }
      const reactors = await response.json<Array<Record<string, unknown>>>().catch(() => []);
      for (const reactor of reactors) {
        const userId = stringValue(reactor.id);
        if (!userId || reactor.bot === true) continue;
        const authorEmail = discordGhostAuthor(env, userId, discordNameCandidatesFromUser(reactor));
        if (!authorEmail) continue;
        await assignWeeklyReleaseHighlightAuthor(env, highlight, userId, authorEmail);
      }
    } catch (error) {
      await recordDiscordGatewayEvent(env, "weekly_release_reconciliation_error", `${highlight.discord_message_id}:${workflowFailureMessage(error)}`);
    }
  }
}

async function syncWeeklyReleaseHighlightsStates(env: Env) {
  if (!env.GHOST_URL || !env.GHOST_ADMIN_API_KEY) return;
  const highlights = await env.DB.prepare(
    `SELECT week_key, ghost_post_id, discord_message_id, status
     FROM weekly_release_highlights
     WHERE status IN ('draft', 'scheduled') AND discord_message_id IS NOT NULL
     LIMIT 12`,
  ).all<{ week_key: string; ghost_post_id: string; discord_message_id: string; status: "draft" | "scheduled" }>();
  for (const highlight of highlights.results) {
    try {
      const response = await fetch(new URL(`/ghost/api/admin/posts/${encodeURIComponent(highlight.ghost_post_id)}/?fields=id,status`, env.GHOST_URL).toString(), { headers: await ghostAdminHeaders(env) });
      if (!response.ok) continue;
      const payload = await response.json<Record<string, unknown>>();
      const post = (Array.isArray(payload.posts) ? payload.posts[0] : undefined) as Record<string, unknown> | undefined;
      const ghostStatus = stringValue(post?.status);
      if (ghostStatus !== "draft" && ghostStatus !== "scheduled" && ghostStatus !== "published") continue;
      if (ghostStatus !== highlight.status) {
        await env.DB.prepare("UPDATE weekly_release_highlights SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE week_key = ?")
          .bind(ghostStatus, highlight.week_key).run();
        await setWeeklyReleaseHighlightsStatusEmoji(env, highlight.discord_message_id, ghostStatus);
      }
    } catch (error) {
      await recordDiscordGatewayEvent(env, "weekly_release_highlights_status_error", workflowFailureMessage(error));
    }
  }
}

async function addGhostDoneMarker(
  env: Env,
  video: { video_id: string; ghost_post_id: string },
  post?: Record<string, unknown>,
) {
  const current = post || await fetchGhostCompletionPost(env, video.ghost_post_id);
  const title = stringValue(current?.title);
  if (!title) throw new Error("Ghost done marker draft is missing its title");
  const done = parseGhostDoneTitle(title);
  if (!done.title) throw new Error("Ghost done marker cannot replace an empty title");
  await env.DB.prepare("UPDATE videos SET title = ?, updated_at = CURRENT_TIMESTAMP WHERE video_id = ?")
    .bind(done.title, video.video_id).run();
  // Completion is an ownership handoff, not a reason for the cron to rewrite
  // a title while an editor still has the post open.
  await handoffGhostPostToHuman(env, video.video_id, "completion_reaction");
  return current;
}

async function clearGhostDoneMarker(
  env: Env,
  video: { video_id: string; ghost_post_id: string },
  post?: Record<string, unknown>,
) {
  const current = post || await fetchGhostCompletionPost(env, video.ghost_post_id);
  const title = stringValue(current?.title);
  if (!title) throw new Error("Ghost done marker draft is missing its title");
  const done = parseGhostDoneTitle(title);
  if (!done.detected || !done.title) return current;
  await env.DB.prepare("UPDATE videos SET title = ?, updated_at = CURRENT_TIMESTAMP WHERE video_id = ?")
    .bind(done.title, video.video_id).run();
  // Do not turn the periodic publication observer into a Ghost writer.
  return current;
}

async function fetchGhostCompletionPost(env: Env, postId: string) {
  const response = await fetch(
    new URL(`/ghost/api/admin/posts/${encodeURIComponent(postId)}/?fields=id,status,title,updated_at`, env.GHOST_URL).toString(),
    { headers: await ghostAdminHeaders(env) },
  );
  if (!response.ok) throw new Error(`Ghost done marker lookup failed: ${response.status}`);
  const payload = await response.json<Record<string, unknown>>();
  return (Array.isArray(payload.posts) ? payload.posts[0] : undefined) as Record<string, unknown> | undefined;
}

async function synchronizeTranscriptDoneState(
  env: Env,
  video: { video_id: string; title: string | null; ghost_post_id: string; discord_queue_message_id: string; discord_editor_review_message_id: string | null },
  post?: Record<string, unknown>,
  completion?: DiscordCompletionState,
) {
  const markedPost = await addGhostDoneMarker(env, video, post);
  const done = parseGhostDoneTitle(stringValue(markedPost?.title) || stringValue(post?.title) || video.title || video.video_id);
  const claimants = await env.DB.prepare("SELECT discord_user_id FROM video_claimants WHERE video_id = ?").bind(video.video_id)
    .all<{ discord_user_id: string }>();
  const needsHandoff = claimants.results.length > 0 || !video.discord_editor_review_message_id;
  await setQueueStatusEmoji(env, video.discord_queue_message_id, transcriptQueueStatusEmoji("editor"));
  if (completion?.botChecks !== 1) await addDiscordBotReaction(env, video.discord_queue_message_id, "✅");

  const claimEmoji = discordReactionEmoji(env.DISCORD_CLAIM_EMOJI_NAME || "fantano", env.DISCORD_CLAIM_EMOJI_ID);
  for (const claimant of claimants.results) {
    // Completion is observed by the cron. Release the queue reservation in D1
    // only; do not remove an editor from a Ghost post they may still have open.
    const released = await releaseTranscriptClaimLocally(env, video.video_id, claimant.discord_user_id);
    if (released && !claimant.discord_user_id.startsWith("ghost:")) {
      try {
        await removeDiscordUserReaction(env, video.discord_queue_message_id, claimEmoji, claimant.discord_user_id);
      } catch (error) {
        await recordDiscordGatewayEvent(env, "done_claim_reaction_cleanup_blocked", `${claimEmoji}:${claimant.discord_user_id}:${workflowFailureMessage(error)}`);
      }
    }
  }
  if (needsHandoff) {
    await removeDiscordBotReaction(env, video.discord_queue_message_id, claimEmoji);
    await removeDiscordBotReaction(env, video.discord_queue_message_id, LEGACY_TRANSCRIPT_TARGET_MARKER);
    await notifyEditorReview(env, { ...video, title: done.title });
  }
  return markedPost;
}

async function releaseTranscriptClaimLocally(env: Env, videoId: string, discordUserId: string) {
  const deleted = await env.DB.prepare(
    "DELETE FROM video_claimants WHERE video_id = ? AND discord_user_id = ?",
  ).bind(videoId, discordUserId).run();
  if (!deleted.meta.changes) return false;
  const remaining = await env.DB.prepare("SELECT COUNT(*) AS count FROM video_claimants WHERE video_id = ?")
    .bind(videoId).first<{ count: number }>();
  if (remaining?.count) {
    await env.DB.prepare("UPDATE videos SET claim_status = 'claimed', updated_at = CURRENT_TIMESTAMP WHERE video_id = ?")
      .bind(videoId).run();
  } else {
    await env.DB.prepare(
      "UPDATE videos SET claim_status = 'unclaimed', claimed_by_discord_user_id = NULL, claimed_by_ghost_email = NULL, claimed_at = NULL, updated_at = CURRENT_TIMESTAMP WHERE video_id = ?",
    ).bind(videoId).run();
  }
  return true;
}

async function syncEditorAssignedWriters(
  env: Env,
  video: { video_id: string; discord_queue_message_id: string },
  post: Record<string, unknown> | undefined,
  editorCreditTags: GhostEditorCreditTag[] | undefined,
  manageEditorCredits: boolean,
) {
  const validEmails = configuredGhostWriterEmails(env);
  if (!validEmails.size) return;
  if (!manageEditorCredits) {
    const assignedEmails = (Array.isArray(post?.authors) ? post.authors as Array<Record<string, unknown>> : [])
      .map((author) => stringValue(author.email)?.toLowerCase())
      .filter((email): email is string => typeof email === "string" && validEmails.has(email));
    if (!assignedEmails.length) return;
    const existing = await env.DB.prepare("SELECT ghost_email FROM video_claimants WHERE video_id = ?").bind(video.video_id)
      .all<{ ghost_email: string }>();
    const trackedEmails = new Set(existing.results.map((claimant) => claimant.ghost_email.toLowerCase()));
    const newAssignments = assignedEmails.filter((email) => !trackedEmails.has(email));
    if (!newAssignments.length) return;
    for (const email of newAssignments) {
      await env.DB.prepare(
        "INSERT OR IGNORE INTO video_claimants(video_id, discord_user_id, ghost_email, ghost_author_added) VALUES (?, ?, ?, 1)",
      ).bind(video.video_id, `ghost:${email}`, email).run();
    }
    await env.DB.prepare(
      "UPDATE videos SET claim_status = 'claimed', claimed_by_discord_user_id = NULL, claimed_by_ghost_email = ?, claimed_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE video_id = ?",
    ).bind(newAssignments[0], video.video_id).run();
    await handoffGhostPostToHuman(env, video.video_id, "ghost_author_detected");
    return;
  }
  if (!editorCreditTags) return;
  const assignedWriters = (Array.isArray(post?.authors) ? post.authors as Array<Record<string, unknown>> : [])
    .map((author) => {
      const id = stringValue(author.id);
      const email = stringValue(author.email)?.toLowerCase();
      const name = stringValue(author.name);
      const firstName = ghostEditorFirstName(name);
      return id && email && name && firstName && validEmails.has(email) ? { id, email, name, firstName } : undefined;
    })
    .filter((writer): writer is GhostStaffWriter => Boolean(writer));
  const assignedByEmail = new Map(assignedWriters.map((writer) => [writer.email, writer]));
  const existing = await env.DB.prepare(
    "SELECT discord_user_id, ghost_email, ghost_first_name FROM video_claimants WHERE video_id = ?",
  ).bind(video.video_id).all<{ discord_user_id: string; ghost_email: string; ghost_first_name: string | null }>();
  const trackedEmails = new Set(existing.results.map((claimant) => claimant.ghost_email.toLowerCase()));

  for (const writer of assignedWriters.filter((candidate) => !trackedEmails.has(candidate.email))) {
    await env.DB.prepare(
      "INSERT OR IGNORE INTO video_claimants(video_id, discord_user_id, ghost_email, ghost_author_added, ghost_first_name) VALUES (?, ?, ?, 1, ?)",
    ).bind(video.video_id, `ghost:${writer.email}`, writer.email, writer.firstName).run();
  }

  const removedFirstNames: string[] = [];
  for (const claimant of existing.results) {
    const email = claimant.ghost_email.toLowerCase();
    if (claimant.discord_user_id.startsWith("ghost:") && !assignedByEmail.has(email)) {
      if (claimant.ghost_first_name) removedFirstNames.push(claimant.ghost_first_name);
      await env.DB.prepare("DELETE FROM video_claimants WHERE video_id = ? AND discord_user_id = ?")
        .bind(video.video_id, claimant.discord_user_id).run();
    }
  }

  const active = await env.DB.prepare(
    "SELECT discord_user_id, ghost_email, ghost_first_name FROM video_claimants WHERE video_id = ?",
  ).bind(video.video_id).all<{ discord_user_id: string; ghost_email: string; ghost_first_name: string | null }>();
  const writers = new Map<string, GhostStaffWriter>();
  for (const claimant of active.results) {
    const email = claimant.ghost_email.toLowerCase();
    const writer = assignedByEmail.get(email) || await fetchGhostStaffWriter(env, email);
    writers.set(email, writer);
    if (claimant.ghost_first_name !== writer.firstName) {
      await env.DB.prepare("UPDATE video_claimants SET ghost_first_name = ? WHERE video_id = ? AND discord_user_id = ?")
        .bind(writer.firstName, video.video_id, claimant.discord_user_id).run();
    }
  }

  const desiredTags: GhostEditorCreditTag[] = [];
  for (const writer of writers.values()) desiredTags.push(await ensureGhostEditorCreditTag(env, writer, editorCreditTags));
  const currentTags = (Array.isArray(post?.tags) ? post.tags : []).map((tag) => ghostTagRecord(tag as Record<string, unknown>));
  const nextTags = reconcileGhostEditorCreditTags(currentTags, desiredTags, removedFirstNames);
  if (!ghostTagIdsEqual(currentTags, nextTags)) {
    const updatedAt = stringValue(post?.updated_at);
    const postId = stringValue(post?.id);
    if (!updatedAt || !postId) throw new Error("Ghost draft is missing its identity or update timestamp for editor-credit sync");
    const response = await fetch(new URL(`/ghost/api/admin/posts/${encodeURIComponent(postId)}/`, env.GHOST_URL).toString(), {
      method: "PUT",
      headers: await ghostAdminHeaders(env),
      body: JSON.stringify({ posts: [{ id: postId, updated_at: updatedAt, tags: ghostTagRelations(nextTags) }] }),
    });
    if (!response.ok) throw new Error(`Ghost editor-credit sync failed: ${response.status}`);
  }

  const primary = active.results[0];
  if (primary) {
    await env.DB.prepare(
      "UPDATE videos SET claim_status = 'claimed', claimed_by_ghost_email = ?, claimed_at = COALESCE(claimed_at, CURRENT_TIMESTAMP), updated_at = CURRENT_TIMESTAMP WHERE video_id = ?",
    ).bind(primary.ghost_email, video.video_id).run();
  } else {
    await env.DB.prepare(
      "UPDATE videos SET claim_status = 'unclaimed', claimed_by_discord_user_id = NULL, claimed_by_ghost_email = NULL, claimed_at = NULL, updated_at = CURRENT_TIMESTAMP WHERE video_id = ?",
    ).bind(video.video_id).run();
    await removeDiscordBotReaction(env, video.discord_queue_message_id, LEGACY_TRANSCRIPT_TARGET_MARKER);
  }
}

async function discordQueue(env: Env): Promise<Response> {
  const queued = await env.DB.prepare(
    `SELECT video_id, title FROM videos
     WHERE status = 'queued' AND ghost_post_id IS NOT NULL AND discord_queue_channel_id = ?
     ORDER BY published_at DESC, updated_at DESC LIMIT 5`,
  ).bind(env.DISCORD_TRANSCRIPT_CHANNEL_ID || "").all<{ video_id: string; title: string | null }>();
  if (!queued.results.length) return discordMessage("There are no transcript drafts right now.");
  const components = queued.results.map((video) => ({
    type: 1,
    components: [{ type: 2, style: 1, custom_id: `claim:${video.video_id}`, label: truncateDiscordLabel(video.title || video.video_id) }],
  }));
  return json({ type: 4, data: { flags: 64, content: "Transcript drafts — choose one to add yourself as a Ghost co-author.", components } });
}

async function discordClaim(env: Env, videoId: string, discordUserId: string, discordUsername?: string): Promise<Response> {
  const result = await claimTranscript(env, videoId, discordUserId, discordUsername);
  if (result.ok) {
    const video = await env.DB.prepare(
      `SELECT video_id, ghost_post_id, discord_queue_message_id, discord_editor_review_message_id
       FROM videos WHERE video_id = ? AND status = 'queued' AND ghost_post_id IS NOT NULL`,
    ).bind(videoId).first<{ video_id: string; ghost_post_id: string; discord_queue_message_id: string | null; discord_editor_review_message_id: string | null }>();
    if (video) {
      await clearGhostDoneMarker(env, video);
      await clearEditorReviewNotification(env, video.video_id, video.discord_editor_review_message_id);
      if (video.discord_queue_message_id) {
        await clearCompletionReactions(env, video.discord_queue_message_id);
        await refreshQueueStatusEmoji(env, video.discord_queue_message_id, video.video_id);
      }
    }
  }
  return discordMessage(result.message);
}

async function claimTranscript(env: Env, videoId: string, discordUserId: string, discordUsername?: string, announce = true) {
  const authorEmail = discordGhostAuthor(env, discordUserId, discordUsername);
  if (!authorEmail || !env.GHOST_URL) return { ok: false, message: "Claiming is not configured. Ask an editor to check the Discord writer map and Ghost settings." };
  const editorAssignment = await env.DB.prepare(
    "SELECT discord_user_id FROM video_claimants WHERE video_id = ? AND ghost_email = ? AND discord_user_id LIKE 'ghost:%'",
  ).bind(videoId, authorEmail).first<{ discord_user_id: string }>();
  if (editorAssignment) {
    const video = await env.DB.prepare("SELECT ghost_post_id, title, discord_queue_channel_id FROM videos WHERE video_id = ? AND status = 'queued'").bind(videoId)
      .first<{ ghost_post_id: string; title: string | null; discord_queue_channel_id: string | null }>();
    if (!video?.ghost_post_id) return { ok: false, message: "That draft is no longer available to claim." };
    const assignment = await assignGhostPostToWriter(
      env,
      video.ghost_post_id,
      authorEmail,
      isGhostEditorCreditScope("transcript_queue", video.discord_queue_channel_id || undefined, env.DISCORD_TRANSCRIPT_CHANNEL_ID),
    );
    await env.DB.batch([
      env.DB.prepare("UPDATE video_claimants SET discord_user_id = ?, ghost_author_added = MAX(ghost_author_added, ?), ghost_first_name = ? WHERE video_id = ? AND discord_user_id = ?")
        .bind(discordUserId, assignment.addedAuthor ? 1 : 0, assignment.firstName || null, videoId, editorAssignment.discord_user_id),
      env.DB.prepare("UPDATE videos SET claim_status = 'claimed', claimed_by_discord_user_id = ?, claimed_by_ghost_email = ?, claimed_at = CURRENT_TIMESTAMP, ghost_automation_handoff_at = COALESCE(ghost_automation_handoff_at, CURRENT_TIMESTAMP), ghost_automation_handoff_reason = COALESCE(ghost_automation_handoff_reason, 'discord_claim'), updated_at = CURRENT_TIMESTAMP WHERE video_id = ?")
        .bind(discordUserId, authorEmail, videoId),
    ]);
    const editorUrl = new URL(`/ghost/#/editor/post/${encodeURIComponent(video.ghost_post_id)}`, env.GHOST_URL).toString();
    return { ok: true, message: `Claimed **${escapeDiscordMarkdown(video.title || videoId)}**. Open it in Ghost: ${editorUrl}` };
  }
  const reserved = await env.DB.prepare(
    "INSERT OR IGNORE INTO video_claimants(video_id, discord_user_id, ghost_email) VALUES (?, ?, ?)",
  ).bind(videoId, discordUserId, authorEmail).run();
  if (!reserved.meta.changes) {
    try {
      const video = await env.DB.prepare("SELECT ghost_post_id, title, discord_queue_channel_id FROM videos WHERE video_id = ? AND status = 'queued'").bind(videoId)
        .first<{ ghost_post_id: string; title: string | null; discord_queue_channel_id: string | null }>();
      if (!video?.ghost_post_id) return { ok: false, message: "That draft is no longer available to claim." };
      const assignment = await assignGhostPostToWriter(
        env,
        video.ghost_post_id,
        authorEmail,
        isGhostEditorCreditScope("transcript_queue", video.discord_queue_channel_id || undefined, env.DISCORD_TRANSCRIPT_CHANNEL_ID),
      );
      await env.DB.prepare("UPDATE video_claimants SET ghost_author_added = MAX(ghost_author_added, ?), ghost_first_name = ? WHERE video_id = ? AND discord_user_id = ?")
        .bind(assignment.addedAuthor ? 1 : 0, assignment.firstName || null, videoId, discordUserId).run();
      await handoffGhostPostToHuman(env, videoId, "discord_claim");
      const editorUrl = new URL(`/ghost/#/editor/post/${encodeURIComponent(video.ghost_post_id)}`, env.GHOST_URL).toString();
      return { ok: true, message: `You already claimed **${escapeDiscordMarkdown(video.title || videoId)}**. Open it in Ghost: ${editorUrl}` };
    } catch (error) {
      return { ok: false, message: `Could not refresh that claim: ${escapeDiscordMarkdown(workflowFailureMessage(error))}` };
    }
  }

  try {
    const video = await env.DB.prepare("SELECT ghost_post_id, title, discord_queue_channel_id FROM videos WHERE video_id = ? AND status = 'queued'").bind(videoId)
      .first<{ ghost_post_id: string; title: string | null; discord_queue_channel_id: string | null }>();
    if (!video?.ghost_post_id) throw new Error("Ghost draft reference is missing");
    const assignment = await assignGhostPostToWriter(
      env,
      video.ghost_post_id,
      authorEmail,
      isGhostEditorCreditScope("transcript_queue", video.discord_queue_channel_id || undefined, env.DISCORD_TRANSCRIPT_CHANNEL_ID),
    );
    await env.DB.batch([
      env.DB.prepare("UPDATE video_claimants SET ghost_author_added = ?, ghost_first_name = ? WHERE video_id = ? AND discord_user_id = ?")
        .bind(assignment.addedAuthor ? 1 : 0, assignment.firstName || null, videoId, discordUserId),
      env.DB.prepare("UPDATE videos SET claim_status = 'claimed', claimed_by_discord_user_id = ?, claimed_by_ghost_email = ?, claimed_at = CURRENT_TIMESTAMP, ghost_automation_handoff_at = COALESCE(ghost_automation_handoff_at, CURRENT_TIMESTAMP), ghost_automation_handoff_reason = COALESCE(ghost_automation_handoff_reason, 'discord_claim'), updated_at = CURRENT_TIMESTAMP WHERE video_id = ?")
        .bind(discordUserId, authorEmail, videoId),
    ]);
    let announcementError: string | undefined;
    if (announce) {
      try {
        await sendDiscordChannelMessage(env, `✍️ <@${discordUserId}> claimed **${escapeDiscordMarkdown(video.title || videoId)}** and can now edit it in Ghost.`, [discordUserId]);
      } catch (error) { announcementError = workflowFailureMessage(error); }
    }
    const editorUrl = new URL(`/ghost/#/editor/post/${encodeURIComponent(assignment.postId)}`, env.GHOST_URL).toString();
    const notice = announcementError ? " The channel announcement failed, but your claim succeeded." : "";
    return { ok: true, message: `Claimed **${escapeDiscordMarkdown(video.title || videoId)}**. Open it in Ghost: ${editorUrl}${notice}` };
  } catch (error) {
    await env.DB.prepare("DELETE FROM video_claimants WHERE video_id = ? AND discord_user_id = ?").bind(videoId, discordUserId).run();
    return { ok: false, message: `Could not claim that draft: ${escapeDiscordMarkdown(workflowFailureMessage(error))}` };
  }
}

async function removeTranscriptClaim(env: Env, videoId: string, discordUserId: string, ghostEmail?: string, preserveEditorCredit = false) {
  const claimant = await env.DB.prepare(
    `SELECT discord_user_id, ghost_email, ghost_author_added, ghost_first_name FROM video_claimants
     WHERE video_id = ? AND (discord_user_id = ? OR ghost_email = ?)
     ORDER BY CASE WHEN discord_user_id = ? THEN 0 ELSE 1 END LIMIT 1`,
  ).bind(videoId, discordUserId, ghostEmail?.toLowerCase() || "", discordUserId).first<{ discord_user_id: string; ghost_email: string; ghost_author_added: number; ghost_first_name: string | null }>();
  if (!claimant) return false;
  const video = await env.DB.prepare("SELECT ghost_post_id, title, discord_queue_channel_id FROM videos WHERE video_id = ? AND status = 'queued'")
    .bind(videoId).first<{ ghost_post_id: string; title: string | null; discord_queue_channel_id: string | null }>();
  if (!video?.ghost_post_id) return false;
  await env.DB.prepare("DELETE FROM video_claimants WHERE video_id = ? AND discord_user_id = ?").bind(videoId, claimant.discord_user_id).run();
  const remaining = await env.DB.prepare("SELECT COUNT(*) AS count FROM video_claimants WHERE video_id = ?")
    .bind(videoId).first<{ count: number }>();
  const remainingSameFirstName = claimant.ghost_first_name
    ? await env.DB.prepare("SELECT COUNT(*) AS count FROM video_claimants WHERE video_id = ? AND LOWER(ghost_first_name) = LOWER(?)")
      .bind(videoId, claimant.ghost_first_name).first<{ count: number }>()
    : undefined;
  const remainingSameEmail = await env.DB.prepare("SELECT COUNT(*) AS count FROM video_claimants WHERE video_id = ? AND LOWER(ghost_email) = LOWER(?)")
    .bind(videoId, claimant.ghost_email).first<{ count: number }>();
  try {
    await removeGhostPostWriter(
      env,
      video.ghost_post_id,
      claimant.ghost_email,
      Boolean(claimant.ghost_author_added) && !remainingSameEmail?.count,
      (remaining?.count || 0) > 0,
      !isGhostEditorCreditScope("transcript_queue", video.discord_queue_channel_id || undefined, env.DISCORD_TRANSCRIPT_CHANNEL_ID)
        || preserveEditorCredit
        || Boolean(remainingSameFirstName?.count)
        ? undefined
        : claimant.ghost_first_name || undefined,
    );
    if (remaining?.count) {
      await env.DB.prepare("UPDATE videos SET claim_status = 'claimed', updated_at = CURRENT_TIMESTAMP WHERE video_id = ?").bind(videoId).run();
    } else {
      await env.DB.prepare("UPDATE videos SET claim_status = 'unclaimed', claimed_by_discord_user_id = NULL, claimed_by_ghost_email = NULL, claimed_at = NULL, updated_at = CURRENT_TIMESTAMP WHERE video_id = ?")
        .bind(videoId).run();
    }
    return true;
  } catch (error) {
    await env.DB.prepare(
      "INSERT OR REPLACE INTO video_claimants(video_id, discord_user_id, ghost_email, ghost_author_added, ghost_first_name) VALUES (?, ?, ?, ?, ?)",
    ).bind(videoId, claimant.discord_user_id, claimant.ghost_email, claimant.ghost_author_added, claimant.ghost_first_name).run();
    return false;
  }
}

async function assignGhostPostToWriter(env: Env, postId: string, authorEmail: string, manageEditorCredit: boolean) {
  const writer = manageEditorCredit ? await fetchGhostStaffWriter(env, authorEmail) : undefined;
  const editorCreditTags = manageEditorCredit ? await fetchGhostEditorCreditTags(env) : undefined;
  const editorCreditTag = writer && editorCreditTags ? await ensureGhostEditorCreditTag(env, writer, editorCreditTags) : undefined;
  const currentResponse = await fetch(new URL(`/ghost/api/admin/posts/${encodeURIComponent(postId)}/?include=authors,tags`, env.GHOST_URL).toString(), { headers: await ghostAdminHeaders(env) });
  if (!currentResponse.ok) throw new Error(`Ghost lookup failed: ${currentResponse.status}`);
  const payload = await currentResponse.json<Record<string, unknown>>();
  const current = (Array.isArray(payload.posts) ? payload.posts[0] : undefined) as Record<string, unknown> | undefined;
  const updatedAt = stringValue(current?.updated_at);
  if (!current || !updatedAt) throw new Error("Ghost draft is missing its update timestamp");
  const authors = Array.isArray(current.authors) ? current.authors as Array<Record<string, unknown>> : [];
  const alreadyAuthor = authors.some((author) => stringValue(author.email)?.toLowerCase() === authorEmail.toLowerCase());
  const nextAuthors: unknown[] = authors.map((author) => ({ id: author.id }));
  if (!alreadyAuthor) nextAuthors.push(writer ? { id: writer.id } : authorEmail);
  const queueTag = env.GHOST_TRANSCRIPT_QUEUE_TAG?.trim();
  const claimedTag = env.GHOST_TRANSCRIPT_CLAIMED_TAG || "#transcription-claimed";
  const tags = (Array.isArray(current.tags) ? current.tags : []).map((tag) => ghostTagRecord(tag as Record<string, unknown>));
  const relationTags = tags.filter((tag) => !queueTag || tag.name !== queueTag);
  const hasClaimedTag = tags.some((tag) => tag.name === claimedTag);
  if (!hasClaimedTag) relationTags.push({ name: claimedTag });
  const desiredTags = editorCreditTag ? reconcileGhostEditorCreditTags(relationTags, [editorCreditTag]) : relationTags;
  const hasEditorCredit = !editorCreditTag || tags.some((tag) => tag.id === editorCreditTag.id);
  const requiresTagUpdate = Boolean(queueTag && tags.some((tag) => tag.name === queueTag)) || !hasClaimedTag || !hasEditorCredit;
  // Reaction reconciliation runs every two minutes. Once the one intentional
  // claim-time update is complete, it must be entirely read-only for Ghost.
  if (alreadyAuthor && !requiresTagUpdate) return { postId, addedAuthor: false, firstName: writer?.firstName, editorCreditTagId: editorCreditTag?.id };
  const nextTags: unknown[] = ghostTagRelations(desiredTags);
  if (!hasClaimedTag) nextTags.push({ name: claimedTag });
  const updateResponse = await fetch(new URL(`/ghost/api/admin/posts/${encodeURIComponent(postId)}/`, env.GHOST_URL).toString(), {
    method: "PUT", headers: await ghostAdminHeaders(env), body: JSON.stringify({ posts: [{ id: postId, updated_at: updatedAt, authors: nextAuthors, tags: nextTags }] }),
  });
  if (!updateResponse.ok) throw new Error(`Ghost assignment failed: ${updateResponse.status}`);
  return { postId, addedAuthor: !alreadyAuthor, firstName: writer?.firstName, editorCreditTagId: editorCreditTag?.id };
}

async function addGhostPostAuthor(env: Env, postId: string, authorEmail: string) {
  const currentResponse = await fetch(new URL(`/ghost/api/admin/posts/${encodeURIComponent(postId)}/?include=authors`, env.GHOST_URL).toString(), { headers: await ghostAdminHeaders(env) });
  if (!currentResponse.ok) throw new Error(`Ghost lookup failed: ${currentResponse.status}`);
  const payload = await currentResponse.json<Record<string, unknown>>();
  const current = (Array.isArray(payload.posts) ? payload.posts[0] : undefined) as Record<string, unknown> | undefined;
  const updatedAt = stringValue(current?.updated_at);
  if (!current || !updatedAt) throw new Error("Ghost draft is missing its update timestamp");
  const authors = Array.isArray(current.authors) ? current.authors as Array<Record<string, unknown>> : [];
  if (authors.some((author) => stringValue(author.email)?.toLowerCase() === authorEmail.toLowerCase())) return { postId, addedAuthor: false };
  const nextAuthors: unknown[] = [...authors.map((author) => ({ id: author.id })), authorEmail];
  const updateResponse = await fetch(new URL(`/ghost/api/admin/posts/${encodeURIComponent(postId)}/`, env.GHOST_URL).toString(), {
    method: "PUT",
    headers: await ghostAdminHeaders(env),
    body: JSON.stringify({ posts: [{ id: postId, updated_at: updatedAt, authors: nextAuthors }] }),
  });
  if (!updateResponse.ok) throw new Error(`Ghost assignment failed: ${updateResponse.status}`);
  return { postId, addedAuthor: true };
}

async function removeGhostPostWriter(
  env: Env,
  postId: string,
  authorEmail: string,
  removeAuthor: boolean,
  keepClaimedTag: boolean,
  removeEditorCreditFirstName?: string,
) {
  const currentResponse = await fetch(new URL(`/ghost/api/admin/posts/${encodeURIComponent(postId)}/?include=authors,tags`, env.GHOST_URL).toString(), { headers: await ghostAdminHeaders(env) });
  if (!currentResponse.ok) throw new Error(`Ghost lookup failed: ${currentResponse.status}`);
  const payload = await currentResponse.json<Record<string, unknown>>();
  const current = (Array.isArray(payload.posts) ? payload.posts[0] : undefined) as Record<string, unknown> | undefined;
  const updatedAt = stringValue(current?.updated_at);
  if (!current || !updatedAt) throw new Error("Ghost draft is missing its update timestamp");
  const authors = Array.isArray(current.authors) ? current.authors as Array<Record<string, unknown>> : [];
  const nextAuthors = (removeAuthor ? authors.filter((author) => stringValue(author.email)?.toLowerCase() !== authorEmail.toLowerCase()) : authors)
    .map((author) => ({ id: author.id }));
  const queueTag = env.GHOST_TRANSCRIPT_QUEUE_TAG?.trim();
  const claimedTag = env.GHOST_TRANSCRIPT_CLAIMED_TAG || "#transcription-claimed";
  const tags = (Array.isArray(current.tags) ? current.tags : []).map((tag) => ghostTagRecord(tag as Record<string, unknown>));
  const tagNames = tags.map((tag) => tag.name);
  const retainedTags = tags.filter((tag) => keepClaimedTag || tag.name !== claimedTag);
  const nextTags: unknown[] = ghostTagRelations(reconcileGhostEditorCreditTags(retainedTags, [], removeEditorCreditFirstName ? [removeEditorCreditFirstName] : []));
  if (!keepClaimedTag && queueTag && !tagNames.includes(queueTag)) nextTags.push(queueTag);
  const updateResponse = await fetch(new URL(`/ghost/api/admin/posts/${encodeURIComponent(postId)}/`, env.GHOST_URL).toString(), {
    method: "PUT", headers: await ghostAdminHeaders(env), body: JSON.stringify({ posts: [{ id: postId, updated_at: updatedAt, authors: nextAuthors, tags: nextTags }] }),
  });
  if (!updateResponse.ok) throw new Error(`Ghost author removal failed: ${updateResponse.status}`);
}

function discordMessage(content: string): Response {
  return json({ type: 4, data: { flags: 64, content } });
}

function truncateDiscordLabel(value: string) {
  return value.replace(/\s+/g, " ").trim().slice(0, 80) || "Untitled transcript";
}

function escapeDiscordMarkdown(value: string) {
  return value.replace(/[\\`*_~|]/g, "\\$&");
}

function workflowId(videoId: string) {
  return `yt-${videoId}`.slice(0, 100);
}

function extractVideoId(url: string) {
  return (
    matchFirst(url, /[?&]v=([\w-]{6,})/) ||
    matchFirst(url, /youtu\.be\/([\w-]{6,})/) ||
    matchFirst(url, /youtube\.com\/shorts\/([\w-]{6,})/) ||
    (url.match(/^[\w-]{6,}$/) ? url : undefined)
  );
}

function canonicalVideoUrl(videoId: string) {
  return `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;
}

function xmlText(xml: string, tag: string) {
  const escaped = tag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return decodeHtml(matchFirst(xml, new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escaped}>`)));
}

function decodeHtml(value: Maybe<string>) {
  if (!value) return undefined;
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .trim();
}

function matchFirst(value: string, pattern: RegExp) {
  return value.match(pattern)?.[1];
}

function htmlEscape(value: Maybe<string>) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function stringValue(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function recordValue(value: unknown) {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function arrayOfRecords(value: unknown) {
  return Array.isArray(value) ? value.filter((item) => recordValue(item)) as Array<Record<string, unknown>> : [];
}

function arrayOfStrings(value: unknown) {
  return Array.isArray(value) ? value.map((item) => stringValue(item)).filter(Boolean) as string[] : [];
}

function json(payload: unknown, status = 200) {
  return Response.json(payload, { status });
}

function base64UrlJson(value: Record<string, unknown>) {
  return base64UrlBytes(new TextEncoder().encode(JSON.stringify(value)));
}

function base64UrlBytes(value: Uint8Array) {
  return btoa(String.fromCharCode(...value)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function hexToBytes(hex: string) {
  const bytes = new Uint8Array(hex.length / 2);
  for (let index = 0; index < bytes.length; index++) {
    bytes[index] = parseInt(hex.slice(index * 2, index * 2 + 2), 16);
  }
  return bytes;
}
