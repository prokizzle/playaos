import type { Event } from "@sentry/nextjs";

const QUERY_FIELDS = new Set(["http.query", "url.query", "http.fragment", "url.fragment"]);
const URL_FIELDS = new Set(["url", "url.full", "url.path", "http.url", "http.target"]);

function transportUrl(value: string): string {
  if (value === "") return value;
  try {
    if (/^https?:\/\//i.test(value)) {
      const url = new URL(value);
      return `${url.origin}${url.pathname}`;
    }
    if (value.startsWith("//")) {
      const url = new URL(`https:${value}`);
      return `//${url.host}${url.pathname}`;
    }
    if (value.startsWith("/")) return value.split(/[?#]/, 1)[0];
  } catch {
    // Invalid transport URLs cannot justify retaining an unparsed credential.
  }
  return "[Filtered URL]";
}

function transportData<Value>(data: Record<string, Value>, navigation = false): Record<string, Value | string> {
  const sanitized: Record<string, Value | string> = {};
  for (const [key, value] of Object.entries(data)) {
    if (QUERY_FIELDS.has(key.toLowerCase()) || /^http\.(request|response)\.(headers?|body)(?:\.|$)/i.test(key))
      continue;
    if (URL_FIELDS.has(key.toLowerCase()) || (navigation && ["from", "to"].includes(key.toLowerCase()))) {
      if (typeof value === "string") sanitized[key] = transportUrl(value);
    } else sanitized[key] = value;
  }
  return sanitized;
}

function transportLabel(value: string | undefined): string | undefined {
  if (value === undefined) return value;
  const operation = /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS|CONNECT|TRACE)\s+(.+)$/i.exec(value);
  if (operation) return `${operation[1]} ${transportUrl(operation[2])}`;
  return /^https?:\/\//i.test(value) || value.startsWith("/") ? transportUrl(value) : value;
}

/** Final SDK hooks remove requests and known HTTP query metadata, not arbitrary business context. */
export function redactSentryRequest<T extends Event>(event: T): T {
  const sanitized = { ...event };
  delete sanitized.request;
  if (event.transaction) sanitized.transaction = transportLabel(event.transaction);
  if (event.breadcrumbs) {
    sanitized.breadcrumbs = event.breadcrumbs.map((breadcrumb) => ({
      ...breadcrumb,
      ...(breadcrumb.message ? { message: transportLabel(breadcrumb.message) } : {}),
      ...(breadcrumb.data ? { data: transportData(breadcrumb.data, breadcrumb.category === "navigation") } : {}),
    }));
  }
  if (event.spans) {
    sanitized.spans = event.spans.map((span) => ({
      ...span,
      ...(span.description ? { description: transportLabel(span.description) } : {}),
      data: transportData(span.data),
    }));
  }
  const trace = event.contexts?.trace;
  if (trace?.data) {
    sanitized.contexts = { ...event.contexts, trace: { ...trace, data: transportData(trace.data) } };
  }
  return sanitized;
}
