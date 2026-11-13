import { ApiClientError, type MemberBootstrap } from "@playaos/api-client";

import { resolveBackend } from "./flag";
import { type RenderedScope, renderedScopeSchema, StaleScopeError } from "./onboarding-rendered-scope";
import type { requirePlayaosMember } from "./request";

type Domains = Awaited<ReturnType<typeof requirePlayaosMember>>["domains"];

/** API answers that mean the rendered scope is not one this member may use any more. */
const STALE_STATUSES = new Set([400, 403, 404, 409]);

/**
 * Re-reads the snapshot for the scope the page rendered, never the shared cookie
 * (playa-0i3qp.11.109). The client value only selects among scopes the API lets this member read:
 * the API checks access, and a snapshot that answers for another event or year means the page is
 * stale. Without the PlayaOS backend there is no event scope, so writes stay on the calendar year.
 */
export async function readRenderedOnboarding(
  domains: Domains,
  rendered: unknown,
): Promise<{ snapshot: MemberBootstrap | null; scope: RenderedScope }> {
  if (resolveBackend("onboarding") !== "playaos") return { snapshot: null, scope: { year: new Date().getFullYear() } };
  const parsed = renderedScopeSchema.safeParse(rendered);
  if (!parsed.success) throw new StaleScopeError();
  const scope = parsed.data;
  let snapshot: MemberBootstrap;
  try {
    // An annual page read the configured camp year, so it re-reads that and must still match.
    snapshot = await domains.memberPortal.getOnboarding(
      scope.eventId ? { eventId: scope.eventId, year: scope.year } : undefined,
    );
  } catch (error) {
    if (error instanceof ApiClientError && STALE_STATUSES.has(error.status)) throw new StaleScopeError();
    throw error;
  }
  if (
    snapshot.year !== scope.year ||
    snapshot.gates.year !== scope.year ||
    (snapshot.eventId ?? undefined) !== scope.eventId
  )
    throw new StaleScopeError();
  return { snapshot, scope };
}
