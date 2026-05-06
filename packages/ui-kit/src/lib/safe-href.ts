/**
 * Sanitize an href before rendering into an `<a>` tag.
 *
 * Block-canvas content is admin-authored and persisted; nothing prevents
 * a malicious or careless admin from saving a `javascript:`, `data:`,
 * or `vbscript:` URI that would execute on click for every visitor of
 * the published page. Apply this guard at every render site that puts
 * user-controlled strings into an `href` attribute.
 *
 * Allowed:
 * - http(s):// absolute URLs
 * - mailto: addresses
 * - tel: links
 * - relative paths (`/about`, `./foo`, `../bar`, `foo`)
 * - same-page anchors (`#section`)
 * - empty string (caller's responsibility — usually filtered upstream)
 *
 * Blocked → returns `"#"`:
 * - javascript:
 * - data:
 * - vbscript:
 * - file:
 * - any other scheme not in the allowlist
 */
export function safeHref(href: string | undefined | null): string {
  if (!href) return "";
  const trimmed = href.trim();
  if (trimmed.length === 0) return "";

  // Protocol-relative URLs (`//example.com`) inherit the current page's
  // scheme and effectively send users off-site without a scheme prefix
  // for the allowlist to catch — block before the absolute-path check.
  if (trimmed.startsWith("//")) return "#";

  // Same-page anchors and relative URLs (no scheme) are safe.
  if (trimmed.startsWith("#") || trimmed.startsWith("/") || trimmed.startsWith("./") || trimmed.startsWith("../")) {
    return trimmed;
  }

  // No colon → relative bare path (e.g. "about", "foo/bar").
  const colonIdx = trimmed.indexOf(":");
  if (colonIdx === -1) return trimmed;

  // Has a scheme — allowlist check. Comparison is case-insensitive
  // because URI schemes are by spec; `JavaScript:` is the same threat
  // as `javascript:`.
  const scheme = trimmed.slice(0, colonIdx).toLowerCase();
  if (scheme === "http" || scheme === "https" || scheme === "mailto" || scheme === "tel") {
    return trimmed;
  }

  return "#";
}
