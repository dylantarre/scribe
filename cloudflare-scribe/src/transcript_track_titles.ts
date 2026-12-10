export function isAlreadyWrapped(html: string, valueOffset: number, valueLength: number, tag: "strong" | "em") {
  const open = `<${tag}>`;
  const close = `</${tag}>`;
  return html.slice(valueOffset - open.length, valueOffset) === open &&
    html.slice(valueOffset + valueLength, valueOffset + valueLength + close.length) === close;
}

export function entityPattern(escapedEntity: string, flags = "", suffix = "") {
  return new RegExp(`(^|[^A-Za-z0-9$])(${escapeRegExp(escapedEntity)})(?=$|[^A-Za-z0-9$])${suffix}`, flags);
}

export function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Ghost receives HTML-escaped transcript text. Keep authored quotation marks and
// album/artist markup intact when styling a known track title.
export function quoteEscapedTrackTitle(html: string, escapedTitle: string) {
  if (!escapedTitle) return html;
  const pattern = entityPattern(escapedTitle, "gi", "([,.](?=$|\\s|</|[)\\]]))?");
  return html.replace(pattern, (match, prefix: string, title: string, punctuation: string | undefined, offset: number) => {
    const start = offset + prefix.length;
    if (isAlreadyWrapped(html, start, title.length, "strong") || isAlreadyWrapped(html, start, title.length, "em")) {
      return match;
    }
    const before = html.slice(Math.max(0, start - 6), start);
    const after = html.slice(start + title.length, start + title.length + 7);
    if (/(?:&quot;|"|“)$/.test(before) && /^[,.]?(?:&quot;|"|”)/.test(after)) return match;
    if (punctuation && /[.!?…,:;]$/.test(title)) return `${prefix}"${title}"${punctuation}`;
    return `${prefix}"${title}${punctuation ?? ""}"`;
  });
}
