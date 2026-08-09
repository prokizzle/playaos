import { and, eq } from "drizzle-orm";

import { dbAdmin } from "../client";
import { globalAccounts } from "../schema/listings";
import { SHELTER_TYPES } from "../schema/packing-template";
import { profiles } from "../schema/profiles";
import { shelterAssignments, shelters } from "../schema/shelters";

function isShelterType(value: string | null | undefined): value is string {
  return typeof value === "string" && (SHELTER_TYPES as readonly string[]).includes(value);
}

/**
 * Resolve the caller's shelter, in order: explicit argument, their shelter
 * assignment for the year, their account preference, otherwise unknown.
 *
 * A caller with assignments in more than one camp resolves to null rather than
 * picking one. Filtering on a guessed shelter removes items the caller needs and
 * gives them no signal that it happened; showing everything is the safer failure.
 */
export async function resolveShelterType(opts: {
  explicit?: string | null;
  supabaseUserId?: string | null;
  orgId?: string | null;
  year: number;
}): Promise<string | null> {
  if (opts.explicit) return isShelterType(opts.explicit) ? opts.explicit : null;
  if (!opts.supabaseUserId) return null;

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
        eq(shelters.year, opts.year),
        opts.orgId ? eq(shelterAssignments.orgId, opts.orgId) : undefined,
      ),
    );

  const distinct = [...new Set(assigned.map((row) => row.shelterType))];
  if (distinct.length === 1 && isShelterType(distinct[0])) return distinct[0];

  const [account] = await dbAdmin
    .select({ preferredShelter: globalAccounts.preferredShelter })
    .from(globalAccounts)
    .where(eq(globalAccounts.id, opts.supabaseUserId))
    .limit(1);

  return isShelterType(account?.preferredShelter) ? account.preferredShelter : null;
}
