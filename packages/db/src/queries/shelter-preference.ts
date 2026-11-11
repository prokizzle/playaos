import { and, eq, isNull } from "drizzle-orm";

import { dbAdmin } from "../client";
import { globalAccounts } from "../schema/listings";
import { SHELTER_TYPES } from "../schema/packing-template";
import { profiles } from "../schema/profiles";
import { shelterAssignments, shelters } from "../schema/shelters";

function isShelterType(value: string | null | undefined): value is string {
  return typeof value === "string" && (SHELTER_TYPES as readonly string[]).includes(value);
}

/**
 * Which shelters an assignment lookup may match, by the request scope rule
 * (playa-0i3qp.11.5.12): an event scope matches `event_id = E` only, whatever its
 * year (event-created shelters have year NULL); an annual scope matches
 * `year = Y AND event_id IS NULL`. `none` skips the lookup, for callers that
 * cannot name one event, such as a year shared by several events or a
 * cross-camp personal view. Callers derive this from the request's scope,
 * never from the clock.
 */
export type PackingShelterScope =
  | { kind: "event"; eventId: string }
  | { kind: "annual"; year: number }
  | { kind: "none" };

function shelterScopeCondition(scope: PackingShelterScope) {
  if (scope.kind === "event") return eq(shelters.eventId, scope.eventId);
  if (scope.kind === "annual") return and(isNull(shelters.eventId), eq(shelters.year, scope.year));
  return undefined;
}

/**
 * Resolve the caller's shelter, in order: explicit argument, their shelter
 * assignment in the scope, their account preference, otherwise unknown.
 *
 * A caller with assignments in more than one camp resolves to null rather than
 * picking one. Filtering on a guessed shelter removes items the caller needs and
 * gives them no signal that it happened; showing everything is the safer failure.
 */
export async function resolveShelterType(opts: {
  explicit?: string | null;
  supabaseUserId?: string | null;
  orgId?: string | null;
  scope: PackingShelterScope;
}): Promise<string | null> {
  if (opts.explicit) return isShelterType(opts.explicit) ? opts.explicit : null;
  if (!opts.supabaseUserId) return null;
  const scopeCondition = shelterScopeCondition(opts.scope);
  if (!scopeCondition) return accountPreference(opts.supabaseUserId);

  // shelterAssignments.userId points at profiles.id, not directly at a
  // supabase user id, so reaching profiles.supabaseUserId needs a join. A
  // supabase user can have one profile per org (profiles_supabase_user_id_org_id_key),
  // so the join to profiles is org-scoped on both sides — not just userId —
  // matching the multi-tenancy rule in CLAUDE.md. The same supabase user can also
  // hold shelter assignments in more than one org, so when the caller knows which
  // org they mean, `orgId` scopes the assignment lookup to it — otherwise an
  // assignment in an unrelated org could answer the question.
  const assigned = await dbAdmin
    .select({ shelterType: shelters.shelterType })
    .from(shelterAssignments)
    .innerJoin(profiles, and(eq(shelterAssignments.userId, profiles.id), eq(shelterAssignments.orgId, profiles.orgId)))
    .innerJoin(
      shelters,
      and(eq(shelterAssignments.shelterId, shelters.id), eq(shelterAssignments.orgId, shelters.orgId)),
    )
    .where(
      and(
        eq(profiles.supabaseUserId, opts.supabaseUserId),
        scopeCondition,
        opts.orgId ? eq(shelterAssignments.orgId, opts.orgId) : undefined,
      ),
    );

  const distinct = [...new Set(assigned.map((row) => row.shelterType))];
  if (distinct.length === 1 && isShelterType(distinct[0])) return distinct[0];
  return accountPreference(opts.supabaseUserId);
}

async function accountPreference(supabaseUserId: string): Promise<string | null> {
  const [account] = await dbAdmin
    .select({ preferredShelter: globalAccounts.preferredShelter })
    .from(globalAccounts)
    .where(eq(globalAccounts.id, supabaseUserId))
    .limit(1);

  return isShelterType(account?.preferredShelter) ? account.preferredShelter : null;
}
