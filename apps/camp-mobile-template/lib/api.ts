// Client for the camp-site-template mobile backend. Public reads (camp, events) need no token;
// member reads send the member's own access token, and the site checks it belongs to this camp.
import type { z } from 'zod';

import type { FetchLike } from './auth';

import {
  type CampEvent,
  type CampInfo,
  campSchema,
  type Dashboard,
  dashboardSchema,
  errorSchema,
  eventsSchema,
  type Member,
  memberSchema,
} from './schemas';

export type EventCandidate = { id: string; name: string };

export type ApiResult<T> =
  | { status: 'ok'; data: T }
  /** No session, or the session was rejected: sign in again. */
  | { status: 'signed-out' }
  /** Signed in, but not a member of this camp. */
  | { status: 'forbidden'; reason: string }
  /** The camp has several events and the request named none. */
  | { status: 'event-required'; candidates: EventCandidate[] }
  /** The camp site is missing its PlayaOS settings. */
  | { status: 'unconfigured' }
  /** Network failure, server error or an unexpected response. */
  | { status: 'unavailable'; message: string };

export interface SiteApiDeps {
  siteUrl: string;
  fetch: FetchLike;
  /** The member's access token, or null when signed out. */
  getAccessToken(): Promise<string | null>;
}

const REQUEST_TIMEOUT_MS = 10_000;
const UNEXPECTED = 'The camp site sent a response this app does not understand.';

export function createSiteApi(deps: SiteApiDeps) {
  async function request<S extends z.ZodType, T>(
    path: string,
    schema: S,
    pick: (body: z.infer<S>) => T,
    { member = false }: { member?: boolean } = {},
  ): Promise<ApiResult<T>> {
    let token: string | null = null;
    if (member) {
      try {
        token = await deps.getAccessToken();
      } catch {
        return {
          status: 'unavailable',
          message: 'Could not refresh your session. Check your connection.',
        };
      }
      if (!token) return { status: 'signed-out' };
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    let response: Response;
    let body: unknown;
    try {
      response = await deps.fetch(new URL(path, deps.siteUrl).toString(), {
        headers: {
          Accept: 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        signal: controller.signal,
      });
      body = await response.json().catch(() => null);
    } catch {
      return {
        status: 'unavailable',
        message: 'Could not reach the camp site. Check your connection.',
      };
    } finally {
      clearTimeout(timer);
    }
    if (response.ok) {
      const parsed = schema.safeParse(body);
      return parsed.success
        ? { status: 'ok', data: pick(parsed.data) }
        : { status: 'unavailable', message: UNEXPECTED };
    }
    return toFailure(response.status, body);
  }

  return {
    camp: () => request('/api/app/v1/camp', campSchema, (body): CampInfo => body),
    events: () => request('/api/app/v1/events', eventsSchema, (body): CampEvent[] => body.events),
    me: () =>
      request('/api/app/v1/me', memberSchema, (body): Member => body.member, { member: true }),
    dashboard: (eventId?: string) =>
      request(
        `/api/app/v1/dashboard${eventId ? `?eventId=${encodeURIComponent(eventId)}` : ''}`,
        dashboardSchema,
        (body): Dashboard => body.dashboard,
        { member: true },
      ),
  };
}

export type SiteApi = ReturnType<typeof createSiteApi>;

function toFailure(status: number, body: unknown): ApiResult<never> {
  const error = errorSchema.safeParse(body);
  const detail = error.success ? error.data : null;
  if (status === 401) return { status: 'signed-out' };
  if (status === 403) return { status: 'forbidden', reason: detail?.reason ?? 'not-a-member' };
  if (status === 409 && detail?.error === 'event_required' && detail.candidates?.length) {
    return { status: 'event-required', candidates: detail.candidates };
  }
  if (status === 503 && detail?.error === 'not_configured') return { status: 'unconfigured' };
  return {
    status: 'unavailable',
    message: detail?.message ?? `The camp site answered ${status}.`,
  };
}

/** "Aug 24 – Sep 1, 2026"-style range from ISO dates; tolerant of missing ends. */
export function formatDateRange(start: string | null, end: string | null): string {
  const format = (iso: string, withYear: boolean) => {
    const date = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
    if (Number.isNaN(date.getTime())) return iso;
    return date.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      ...(withYear ? { year: 'numeric' } : {}),
      timeZone: 'UTC',
    });
  };
  if (!start || !end) {
    const single = start ?? end;
    return single ? format(single, true) : 'Dates to be announced';
  }
  if (start.slice(0, 10) === end.slice(0, 10)) return format(start, true);
  return `${format(start, false)} – ${format(end, true)}`;
}
