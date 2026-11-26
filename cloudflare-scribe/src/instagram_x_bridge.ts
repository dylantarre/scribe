export interface InstagramXBridgeEnv {
  DB: D1Database;
  INSTAGRAM_X_BRIDGE_ENABLED?: string;
  INSTAGRAM_X_BRIDGE_BACKFILL?: string;
  INSTAGRAM_BUSINESS_ACCOUNT_ID?: string;
  INSTAGRAM_GRAPH_ACCESS_TOKEN?: string;
  X_USER_ACCESS_TOKEN?: string;
  X_LONG_FORM_ENABLED?: string;
}

type InstagramMedia = {
  id: string;
  caption?: string;
  media_type: "IMAGE" | "VIDEO" | "CAROUSEL_ALBUM";
  media_url?: string;
  thumbnail_url?: string;
  timestamp?: string;
  children?: { data?: Array<{ id: string; media_type: "IMAGE" | "VIDEO"; media_url?: string; thumbnail_url?: string }> };
};

const X_STANDARD_LIMIT = 280;
const X_LONG_FORM_LIMIT = 25000;

export async function syncInstagramToX(env: InstagramXBridgeEnv): Promise<{ scanned: number; published: number; skipped: number }> {
  if (env.INSTAGRAM_X_BRIDGE_ENABLED !== "1") return { scanned: 0, published: 0, skipped: 0 };
  if (!env.INSTAGRAM_BUSINESS_ACCOUNT_ID || !env.INSTAGRAM_GRAPH_ACCESS_TOKEN || !env.X_USER_ACCESS_TOKEN) {
    throw new Error("Instagram-to-X bridge is enabled but required credentials are missing.");
  }
  const media = await fetchInstagramMedia(env);
  const initialized = await env.DB.prepare("SELECT singleton FROM instagram_x_bridge_state WHERE singleton = 1").first<{ singleton: number }>();
  const baselineOnly = !initialized && env.INSTAGRAM_X_BRIDGE_BACKFILL !== "1";
  let published = 0;
  let skipped = 0;
  for (const item of media.sort((a, b) => String(a.timestamp).localeCompare(String(b.timestamp)))) {
    const imageUrl = selectSourceImage(item);
    if (!imageUrl) { await recordSkipped(env, item, "Unsupported media: no usable image or reel thumbnail."); skipped++; continue; }
    const caption = item.caption || "";
    const captionHash = await sha256(caption);
    const existing = await env.DB.prepare("SELECT status, caption_hash, x_post_ids_json, x_media_id FROM instagram_x_publications WHERE instagram_media_id = ?").bind(item.id).first<{ status: string; caption_hash: string; x_post_ids_json: string; x_media_id: string | null }>();
    if (existing?.status === "Published" && existing.caption_hash === captionHash) continue;
    if (existing?.status === "Unknown") continue;
    if (!existing && baselineOnly) { await recordSkipped(env, item, "Observed at bridge activation; not backfilled."); skipped++; continue; }
    await env.DB.prepare(`INSERT INTO instagram_x_publications (instagram_media_id, media_type, source_image_url, caption_hash, status, published_at)
      VALUES (?, ?, ?, ?, 'Pending', ?)
      ON CONFLICT(instagram_media_id) DO UPDATE SET media_type=excluded.media_type, source_image_url=excluded.source_image_url, caption_hash=excluded.caption_hash, status='Pending', last_error=NULL, updated_at=CURRENT_TIMESTAMP`)
      .bind(item.id, item.media_type, imageUrl, captionHash, item.timestamp || null).run();
    await publishOne(env, item.id, caption, imageUrl, existing?.x_post_ids_json || "[]", existing?.x_media_id || null);
    published++;
  }
  if (!initialized) await env.DB.prepare("INSERT OR IGNORE INTO instagram_x_bridge_state (singleton) VALUES (1)").run();
  return { scanned: media.length, published, skipped };
}

async function fetchInstagramMedia(env: InstagramXBridgeEnv): Promise<InstagramMedia[]> {
  const fields = "id,caption,media_type,media_url,thumbnail_url,timestamp,children{id,media_type,media_url,thumbnail_url}";
  const url = new URL(`https://graph.facebook.com/v22.0/${encodeURIComponent(env.INSTAGRAM_BUSINESS_ACCOUNT_ID!)}/media`);
  url.searchParams.set("fields", fields); url.searchParams.set("limit", "25"); url.searchParams.set("access_token", env.INSTAGRAM_GRAPH_ACCESS_TOKEN!);
  const response = await fetch(url); if (!response.ok) throw new Error(`Instagram media lookup failed (${response.status}).`);
  const body = await response.json<{ data?: InstagramMedia[] }>(); return body.data || [];
}

function selectSourceImage(item: InstagramMedia): string | null {
  if (item.media_type === "IMAGE") return item.media_url || null;
  if (item.media_type === "VIDEO") return item.thumbnail_url || null; // Reels mirror their final cover image.
  if (item.media_type === "CAROUSEL_ALBUM") {
    const first = item.children?.data?.[0];
    return first?.media_type === "IMAGE" ? first.media_url || null : first?.thumbnail_url || null;
  }
  return null;
}

async function publishOne(env: InstagramXBridgeEnv, instagramId: string, caption: string, imageUrl: string, postIdsJson: string, recordedMediaId: string | null) {
  let postIds = safelyParseIds(postIdsJson);
  let mediaId = recordedMediaId;
  let postRequestStarted = false;
  try {
    if (!mediaId) { mediaId = await uploadImageToX(env.X_USER_ACCESS_TOKEN!, imageUrl); await update(env, instagramId, "Pending", postIds, mediaId); }
    let parts = caption.length <= X_STANDARD_LIMIT || (env.X_LONG_FORM_ENABLED === "1" && caption.length <= X_LONG_FORM_LIMIT)
      ? [caption] : splitCaptionForThread(caption, X_STANDARD_LIMIT);
    if (!parts.length) parts = [""];
    for (let i = postIds.length; i < parts.length; i++) {
      // Persist Unknown before each create request: a Worker interruption after this
      // point must never cause an automatic retry that duplicates a post or thread.
      await update(env, instagramId, "Unknown", postIds, mediaId, "Awaiting X create response.");
      postRequestStarted = true;
      try { postIds.push(await createXPost(env.X_USER_ACCESS_TOKEN!, parts[i], postIds.at(-1), i === 0 ? mediaId : null)); }
      catch (error) {
        if (i === 0 && parts.length === 1 && caption.length > X_STANDARD_LIMIT && isLongFormRejected(error)) {
          parts = splitCaptionForThread(caption, X_STANDARD_LIMIT);
          await update(env, instagramId, "Unknown", postIds, mediaId, "Awaiting X thread create response.");
          postIds.push(await createXPost(env.X_USER_ACCESS_TOKEN!, parts[i], undefined, mediaId));
        } else throw error;
      }
      await update(env, instagramId, "Pending", postIds, mediaId);
    }
    await update(env, instagramId, "Published", postIds, mediaId);
  } catch (error) {
    // A transport failure after the request begins may still have created a post.
    // Only a confirmed X HTTP rejection is safe to retry automatically.
    const status = postRequestStarted && !(error instanceof XPostError) ? "Unknown" : "Failed";
    await update(env, instagramId, status, postIds, mediaId, error instanceof Error ? error.message : "Unknown X publication error");
  }
}

async function uploadImageToX(token: string, imageUrl: string): Promise<string> {
  const imageResponse = await fetch(imageUrl); if (!imageResponse.ok) throw new Error(`Instagram image download failed (${imageResponse.status}).`);
  const contentType = imageResponse.headers.get("content-type") || "image/jpeg";
  const form = new FormData(); form.set("media", new Blob([await imageResponse.arrayBuffer()], { type: contentType }), "instagram-image"); form.set("media_category", "tweet_image");
  const response = await fetch("https://api.x.com/2/media/upload", { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: form });
  if (!response.ok) throw new Error(`X image upload failed (${response.status}).`);
  const body = await response.json<{ data?: { id?: string } }>(); const id = body.data?.id; if (!id) throw new Error("X image upload returned no media ID."); return id;
}

async function createXPost(token: string, text: string, replyTo: string | undefined, mediaId: string | null): Promise<string> {
  const payload: Record<string, unknown> = { text };
  if (replyTo) payload.reply = { in_reply_to_tweet_id: replyTo };
  if (mediaId) payload.media = { media_ids: [mediaId] };
  const response = await fetch("https://api.x.com/2/tweets", { method: "POST", headers: { Authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify(payload) });
  if (!response.ok) throw new XPostError(response.status);
  const body = await response.json<{ data?: { id?: string } }>(); const id = body.data?.id; if (!id) throw new Error("X post response returned no post ID."); return id;
}

class XPostError extends Error {
  readonly status: number;
  constructor(status: number) { super(`X post failed (${status}).`); this.status = status; }
}
function isLongFormRejected(error: unknown) { return error instanceof XPostError && error.status === 400; }

export function splitCaptionForThread(caption: string, limit = X_STANDARD_LIMIT): string[] {
  if (caption.length <= limit) return [caption];
  const chunks: string[] = []; let remaining = caption;
  while (remaining.length > limit) {
    let splitAt = Math.max(remaining.lastIndexOf("\n", limit), remaining.lastIndexOf(" ", limit), remaining.lastIndexOf("\t", limit));
    if (splitAt <= 0) throw new Error("Instagram caption has an unsplittable token longer than the X post limit.");
    chunks.push(remaining.slice(0, splitAt)); remaining = remaining.slice(splitAt);
  }
  chunks.push(remaining); return chunks;
}

async function recordSkipped(env: InstagramXBridgeEnv, item: InstagramMedia, reason: string) {
  await env.DB.prepare(`INSERT INTO instagram_x_publications (instagram_media_id, media_type, source_image_url, caption_hash, status, last_error, published_at)
    VALUES (?, ?, ?, ?, 'Skipped', ?, ?) ON CONFLICT(instagram_media_id) DO NOTHING`)
    .bind(item.id, item.media_type, selectSourceImage(item), await sha256(item.caption || ""), reason, item.timestamp || null).run();
}
async function update(env: InstagramXBridgeEnv, id: string, status: string, postIds: string[], mediaId: string | null, error?: string) {
  await env.DB.prepare("UPDATE instagram_x_publications SET status=?, x_post_ids_json=?, x_media_id=?, last_error=?, updated_at=CURRENT_TIMESTAMP WHERE instagram_media_id=?")
    .bind(status, JSON.stringify(postIds), mediaId, error || null, id).run();
}
function safelyParseIds(value: string) { try { const ids = JSON.parse(value); return Array.isArray(ids) && ids.every((id) => typeof id === "string") ? ids : []; } catch { return []; } }
async function sha256(value: string) { const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)); return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join(""); }
