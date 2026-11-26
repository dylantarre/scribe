export interface GhostEditorCreditTag {
  id?: string;
  name?: string;
  slug?: string;
  updated_at?: string;
}

export type GhostEditorCreditSource = "transcript_queue" | "weekly_release_highlights";

export function isGhostEditorCreditScope(
  source: GhostEditorCreditSource,
  queueChannelId: string | undefined,
  transcriptChannelId: string | undefined,
) {
  const queueChannel = (queueChannelId || "").trim();
  const transcriptChannel = (transcriptChannelId || "").trim();
  return source === "transcript_queue" && Boolean(queueChannel) && queueChannel === transcriptChannel;
}

function normalized(value: string | undefined) {
  return (value || "").normalize("NFKC").trim().toLocaleLowerCase("en-US");
}

export function ghostEditorFirstName(displayName: string | undefined) {
  const firstName = (displayName || "").normalize("NFKC").trim().split(/\s+/u)[0] || "";
  if (!firstName || firstName.length > 40) return undefined;
  if (!/^[\p{L}\p{M}]+(?:[’'\-][\p{L}\p{M}]+)*$/u.test(firstName)) return undefined;
  return firstName;
}

export function ghostEditorCreditTagName(firstName: string) {
  return `Edited by ${firstName}`;
}

export function ghostEditorCreditTagSlug(firstName: string) {
  const segment = firstName
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLocaleLowerCase("en-US")
    .replace(/[’']/gu, "")
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/gu, "");
  if (!segment) throw new Error("Ghost editor first name cannot produce a tag slug");
  return `edited-by-${segment}`;
}

export function ghostEditorCreditTagFirstName(tag: GhostEditorCreditTag) {
  const nameMatch = (tag.name || "").trim().match(/^edited\s+by\s+([^\s]+)(?:\s+.*)?$/iu);
  if (nameMatch) return ghostEditorFirstName(nameMatch[1]);
  const slugMatch = (tag.slug || "").trim().match(/^edited-by-([^-]+)(?:-.*)?$/iu);
  return slugMatch ? ghostEditorFirstName(slugMatch[1]) : undefined;
}

export function findGhostEditorCreditTag(tags: GhostEditorCreditTag[], firstName: string, displayName?: string) {
  const desiredName = normalized(ghostEditorCreditTagName(firstName));
  const desiredSlug = normalized(ghostEditorCreditTagSlug(firstName));
  const desiredFullName = displayName ? normalized(`Edited by ${displayName}`) : "";
  const desiredFullSlug = displayName ? normalized(ghostEditorCreditTagSlug(displayName)) : "";
  const desiredFirstName = normalized(firstName);
  const candidates = tags
    .filter((tag) => {
      const tagFirstName = ghostEditorCreditTagFirstName(tag);
      return normalized(tag.name) === desiredName
        || normalized(tag.slug) === desiredSlug
        || (desiredFullName && normalized(tag.name) === desiredFullName)
        || (desiredFullSlug && normalized(tag.slug) === desiredFullSlug)
        || normalized(tagFirstName) === desiredFirstName;
    });
  const exact = candidates
    .filter((tag) => normalized(tag.name) === desiredFullName || normalized(tag.slug) === desiredFullSlug || normalized(tag.name) === desiredName || normalized(tag.slug) === desiredSlug)
    .sort((left, right) => {
      const leftScore = (normalized(left.slug) === desiredFullSlug ? 16 : 0) + (normalized(left.name) === desiredFullName ? 8 : 0) + (normalized(left.slug) === desiredSlug ? 4 : 0) + (normalized(left.name) === desiredName ? 2 : 0) + (left.id ? 1 : 0);
      const rightScore = (normalized(right.slug) === desiredFullSlug ? 16 : 0) + (normalized(right.name) === desiredFullName ? 8 : 0) + (normalized(right.slug) === desiredSlug ? 4 : 0) + (normalized(right.name) === desiredName ? 2 : 0) + (right.id ? 1 : 0);
      return rightScore - leftScore || normalized(left.id).localeCompare(normalized(right.id));
    })[0];
  if (exact) return exact;
  return candidates.length === 1 ? candidates[0] : undefined;
}

export function reconcileGhostEditorCreditTags(
  currentTags: GhostEditorCreditTag[],
  desiredCreditTags: GhostEditorCreditTag[],
  removedFirstNames: string[] = [],
) {
  const removed = new Set(removedFirstNames.map(normalized));
  const next = currentTags.filter((tag) => {
    const firstName = ghostEditorCreditTagFirstName(tag);
    return !firstName || !removed.has(normalized(firstName));
  });
  for (const tag of desiredCreditTags) next.push(tag);

  const seenIds = new Set<string>();
  const seenSlugs = new Set<string>();
  const seenNames = new Set<string>();
  return next.filter((tag) => {
    const id = normalized(tag.id);
    const slug = normalized(tag.slug);
    const name = normalized(tag.name);
    if ((id && seenIds.has(id)) || (slug && seenSlugs.has(slug)) || (!slug && name && seenNames.has(name))) return false;
    if (id) seenIds.add(id);
    if (slug) seenSlugs.add(slug);
    if (name) seenNames.add(name);
    return true;
  });
}
