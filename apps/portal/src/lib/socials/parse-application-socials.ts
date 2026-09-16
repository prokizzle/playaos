import { buildSocialHref, normalizeAtHandle } from "./handles";

export type ApplicationSocialPlatform = "instagram" | "twitter" | "tiktok" | "facebook" | "linkedin" | "link";

export type ApplicationSocialPart =
  | { kind: "link"; href: string; label: string; platform: ApplicationSocialPlatform }
  | { kind: "text"; value: string };

interface MatchSpan {
  start: number;
  end: number;
  part: Extract<ApplicationSocialPart, { kind: "link" }>;
}

const platformFromHostname = (hostname: string): ApplicationSocialPlatform => {
  const host = hostname.replace(/^www\./i, "").toLowerCase();
  if (host === "instagram.com" || host.endsWith(".instagram.com")) return "instagram";
  if (host === "x.com" || host === "twitter.com" || host.endsWith(".twitter.com")) return "twitter";
  if (host === "tiktok.com" || host.endsWith(".tiktok.com")) return "tiktok";
  if (host === "facebook.com" || host === "fb.com" || host.endsWith(".facebook.com")) return "facebook";
  if (host === "linkedin.com" || host.endsWith(".linkedin.com")) return "linkedin";
  return "link";
};

const labelForUrl = (href: string, platform: ApplicationSocialPlatform): string => {
  try {
    const url = new URL(href);
    const segment = url.pathname.replace(/\/+$/, "").split("/").filter(Boolean).pop();
    if (segment && (platform === "instagram" || platform === "twitter" || platform === "tiktok")) {
      return normalizeAtHandle(segment.replace(/^@/, ""));
    }
    if (segment && (platform === "facebook" || platform === "linkedin")) {
      return segment;
    }
    return url.hostname.replace(/^www\./i, "");
  } catch {
    return href;
  }
};

const overlaps = (spans: MatchSpan[], start: number, end: number): boolean =>
  spans.some((s) => start < s.end && end > s.start);

const collectMatches = (line: string): MatchSpan[] => {
  const spans: MatchSpan[] = [];

  const urlRe = /https?:\/\/[^\s<>"']+/gi;
  for (const match of line.matchAll(urlRe)) {
    const raw = match[0];
    const trimmedUrl = raw.replace(/[),.;]+$/g, "");
    const start = match.index ?? 0;
    // Consume only the cleaned URL so trimmed punctuation stays as adjacent text.
    const end = start + trimmedUrl.length;
    try {
      const url = new URL(trimmedUrl);
      const platform = platformFromHostname(url.hostname);
      spans.push({
        start,
        end,
        part: { kind: "link", href: trimmedUrl, label: labelForUrl(trimmedUrl, platform), platform },
      });
    } catch {
      // ignore invalid URL tokens
    }
  }

  // Word-boundary lookbehind so "DIG:" / "myInstagram:" stay plain text.
  const igRe = /(?<![\w])(?:IG|Instagram)\s*:\s*@?([A-Za-z0-9._]+)/gi;
  for (const match of line.matchAll(igRe)) {
    const handle = match[1];
    if (!handle) continue;
    const start = match.index ?? 0;
    const end = start + match[0].length;
    // Reject email-ish values (`user@x.com`, `user+tag@x.com`) where the
    // handle group stops before `+`/`-`/`@` in the same token.
    const tokenTail = line.slice(end).match(/^[^\s]*/)?.[0] ?? "";
    if (tokenTail.includes("@")) continue;
    if (overlaps(spans, start, end)) continue;
    spans.push({
      start,
      end,
      part: {
        kind: "link",
        href: buildSocialHref("instagram", handle),
        label: normalizeAtHandle(handle),
        platform: "instagram",
      },
    });
  }

  // Only treat @handles after whitespace / open punctuation — not email locals
  // (`user+@gmail.com`, `user-@x.com`) or dotted prefixes.
  const atRe = /(?:^|(?<=[\s([{'"]))@([A-Za-z0-9._]+)/g;
  for (const match of line.matchAll(atRe)) {
    const handle = match[1];
    if (!handle) continue;
    const start = match.index ?? 0;
    const end = start + match[0].length;
    if (overlaps(spans, start, end)) continue;
    spans.push({
      start,
      end,
      part: {
        kind: "link",
        href: buildSocialHref("instagram", handle),
        label: normalizeAtHandle(handle),
        platform: "instagram",
      },
    });
  }

  return spans.sort((a, b) => a.start - b.start || b.end - a.end);
};

const parseLine = (line: string): ApplicationSocialPart[] => {
  const spans = collectMatches(line);
  if (spans.length === 0) {
    return line.length > 0 ? [{ kind: "text", value: line }] : [];
  }

  const parts: ApplicationSocialPart[] = [];
  let cursor = 0;
  for (const span of spans) {
    if (span.start < cursor) continue;
    if (span.start > cursor) {
      parts.push({ kind: "text", value: line.slice(cursor, span.start) });
    }
    parts.push(span.part);
    cursor = span.end;
  }
  if (cursor < line.length) {
    parts.push({ kind: "text", value: line.slice(cursor) });
  }
  return parts;
};

const collapseAdjacentText = (parts: ApplicationSocialPart[]): ApplicationSocialPart[] => {
  const out: ApplicationSocialPart[] = [];
  for (const part of parts) {
    const prev = out[out.length - 1];
    if (part.kind === "text" && prev?.kind === "text") {
      prev.value += part.value;
      continue;
    }
    out.push(part.kind === "text" ? { kind: "text", value: part.value } : part);
  }
  return out.filter((p) => !(p.kind === "text" && p.value.length === 0));
};

/** Parse freeform application.socials into link buttons + leftover plain text. */
export function parseApplicationSocials(raw: string): ApplicationSocialPart[] {
  const normalized = raw.replace(/\r\n/g, "\n");
  if (!normalized.trim()) return [];

  const parts: ApplicationSocialPart[] = [];
  const lines = normalized.split("\n");
  lines.forEach((line, index) => {
    parts.push(...parseLine(line));
    if (index < lines.length - 1) {
      parts.push({ kind: "text", value: "\n" });
    }
  });

  return collapseAdjacentText(parts);
}
