import type { Tx } from "@playa-os/db";
import { profiles } from "@playa-os/db/schema";
import { ValidationError } from "@playa-os/portal-infra/errors";
import { and, eq } from "drizzle-orm";

import { type ParticipationScope, writeParticipation } from "../participation/write";
import crypto from "node:crypto";

export interface ProvisionMembershipInput {
  supabaseUserId: string;
  /** `null` for a roster member with no address on file (ADR-060). */
  email: string | null;
  firstName: string;
  lastName: string;
  role: string;
  status: string;
  orgId: string;
  phone?: string | null;
  /**
   * The event or camp year a member-tier profile joins (ADR-132). Required when the role and status
   * are member-tier (see {@link requiresParticipationScope}); ignored otherwise. The caller resolves
   * it from the request; this module never reads the active camp year or the clock.
   */
  scope?: ParticipationScope | null;
}

/**
 * Insert a profile row and, for a member-tier profile, its participation in the given scope.
 * Runs in the caller's transaction, which chooses the isolation level.
 *
 * A member/admin/super_admin with an active or registered status joins `scope` through the shared
 * participation writer (playa-0i3qp.11.5.3), and is a ValidationError without one. Applicants and
 * invite_sent profiles get no participation (gates handle first-time setup).
 */
export async function provisionMembership(tx: Tx, input: ProvisionMembershipInput): Promise<{ profileId: string }> {
  const needsScope = requiresParticipationScope(input.role, input.status);
  if (needsScope && !input.scope) {
    throw new ValidationError("Choose the event or camp year this member joins");
  }
  const profileId = crypto.randomUUID();

  const [inserted] = await tx
    .insert(profiles)
    .values({
      id: profileId,
      supabaseUserId: input.supabaseUserId,
      email: input.email,
      firstName: input.firstName,
      lastName: input.lastName,
      role: input.role,
      status: input.status,
      orgId: input.orgId,
      phone: input.phone ?? null,
      referralCode: crypto.randomUUID().slice(0, 8),
    })
    .onConflictDoNothing()
    .returning({ id: profiles.id });

  // On conflict the insert is a no-op and returning() yields nothing.
  // Look up the existing row so the camp year gets the correct profile id.
  // If no row is found, the conflict was on a different constraint (e.g. a
  // referralCode collision) — throw rather than silently use a phantom id.
  let resolvedId = inserted?.id;
  if (!resolvedId) {
    const existing = await tx.query.profiles.findFirst({
      columns: { id: true },
      where: and(eq(profiles.supabaseUserId, input.supabaseUserId), eq(profiles.orgId, input.orgId)),
    });
    if (!existing) {
      throw new Error(
        "provisionMembership: insert conflict but no existing profile found — possible constraint collision",
      );
    }
    resolvedId = existing.id;
  }

  if (needsScope && input.scope) {
    await writeParticipation(
      tx,
      { orgId: input.orgId, profileId: resolvedId, scope: input.scope },
      {},
      {
        create: "approved",
      },
    );
  }

  return { profileId: resolvedId };
}

/** Whether the profile joins an event or camp year as it is provisioned: a member-tier role and status. */
export function requiresParticipationScope(role: string, status: string): boolean {
  return ["member", "admin", "super_admin"].includes(role) && ["active", "registered"].includes(status);
}
