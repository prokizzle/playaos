/**
 * Native document preview routing (PLA-821).
 *
 * Replaces `@cyntler/react-doc-viewer` (moderate stored-XSS advisory in its TXTRenderer,
 * no upstream patch). Instead of a third-party viewer that rendered raw `.txt` as HTML,
 * each supported type maps to a native, safe browser primitive:
 *   - image  → <img>
 *   - pdf    → <iframe> (browser-native viewer). Not sandboxed: a script-less sandbox
 *              blanks Chromium's built-in PDF viewer. Safe because uploaded docs load from a
 *              cross-origin signed storage URL, so a file mislabeled `.pdf` but served as
 *              HTML executes only in the isolated storage origin — never the app origin; the
 *              signed-PDF path is server-generated (trusted). referrerPolicy avoids URL leak.
 *   - text   → fetched and rendered as React-escaped text (no HTML execution)
 *   - video  → <video>
 *   - download → office / unknown types fall back to Download / Open-in-new-tab
 *
 * Keeping this decision in a pure, unit-tested helper means a change that would route an
 * untrusted type to an unsafe primitive fails a test loudly.
 */

export type PreviewMode = "image" | "pdf" | "text" | "video" | "download";

const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "gif", "bmp"]);
const TEXT_EXTENSIONS = new Set(["txt", "csv"]);
const VIDEO_EXTENSIONS = new Set(["mp4", "webm", "ogg", "mov", "m4v"]);

export function getFileExtension(name: string): string {
  const lastDot = name.lastIndexOf(".");
  // No dot, or a leading-dot dotfile (".env") → treat as having no extension.
  if (lastDot <= 0) return "";
  return name.slice(lastDot + 1).toLowerCase();
}

/**
 * Route a filename to its preview mode. Office types (doc/xls/ppt/…) and anything
 * unrecognized return "download" — the browser can't render them natively and we do not
 * proxy private member documents through a third-party online viewer.
 */
export function resolvePreviewMode(fileName: string): PreviewMode {
  const ext = getFileExtension(fileName);
  if (VIDEO_EXTENSIONS.has(ext)) return "video";
  if (IMAGE_EXTENSIONS.has(ext)) return "image";
  if (ext === "pdf") return "pdf";
  if (TEXT_EXTENSIONS.has(ext)) return "text";
  return "download";
}
