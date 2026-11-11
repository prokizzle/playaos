import { type NextRequest, NextResponse } from "next/server";

import { findEligibleReferrerByCode } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { applications, profiles } from "@playa-os/db/schema";
import { lockApplicantAndReferrer, REFERRAL_CHANGED } from "@playa-os/portal-data/applications/applicant-referrer-lock";
import {
  applicationScopeCondition,
  type ResolvedApplicationScope,
  resolveApplicationScope,
  restrictApplicationScopeForApplicant,
} from "@playa-os/portal-data/applications/application-scope";
import {
  assertApplicationProfileSync,
  assertValidProfileTransition,
  ContractError,
  type ProfileStatus,
} from "@playa-os/portal-data/contracts";
import { assertEventWritable } from "@playa-os/portal-data/org/event-writable";
import { lockOrgKeyShare } from "@playa-os/portal-data/participation/org-lock";
import { apiError, apiSuccess, getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import { contractPreconditionMessage } from "@playa-os/portal-infra/errors/contract-error";
import { EventReadOnlyError } from "@playa-os/portal-infra/errors/errors";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { isAdminRole } from "@playa-os/shared";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { configuredCampYear } from "@/lib/request-event-scope";

// Application submission schema (mirrors web app)
const applicationSchema = z.object({
  // Step 1 - Contact
  firstName: z.string().min(1, "First name is required"),
  lastName: z.string().min(1, "Last name is required"),
  phone: z.string().min(10, "Phone number is required"),
  referralCode: z.string().optional().nullable(),
  // Step 2 - Connection
  howHeard: z.string().min(1, "Please tell us how you heard about us"),
  burningManBefore: z.enum(["yes", "no"]),
  // Step 3 - Logistics
  shelterType: z.enum(["joining_rv", "bringing_rv", "shiftpod_tent", "car", "truck", "van"]),
  shelterMates: z.string().optional().nullable(),
  ticketStatus: z.enum(["looking", "have_ticket"]),
  // Step 4 - Participation
  buildAvailable: z.boolean(),
  buildArrival: z.string().optional().nullable(),
  buildSkills: z.string().optional().nullable(),
  strikeAvailable: z.boolean(),
  strikeDeparture: z.string().optional().nullable(),
  strikeHelp: z.string().optional().nullable(),
  // Step 5 - About
  aboutYourself: z.string().min(50, "Please write at least 50 characters about yourself"),
  agreesToPrinciples: z.literal(true, { error: "You must agree to the 10 Principles" }),
  // ADR-132: required only when the active camp year has several events.
  eventId: z.string().uuid().optional(),
});

// Draft save schema (partial application)
const draftSchema = z.object({
  draftStep: z.number().min(1).max(5),
  // All fields optional for draft
  firstName: z.string().optional(),
  lastName: z.string().optional(),
  phone: z.string().optional(),
  referralCode: z.string().optional().nullable(),
  howHeard: z.string().optional(),
  burningManBefore: z.enum(["yes", "no"]).optional(),
  shelterType: z.enum(["joining_rv", "bringing_rv", "shiftpod_tent", "car", "truck", "van"]).optional(),
  shelterMates: z.string().optional().nullable(),
  ticketStatus: z.enum(["looking", "have_ticket"]).optional(),
  buildAvailable: z.boolean().optional(),
  buildArrival: z.string().optional().nullable(),
  buildSkills: z.string().optional().nullable(),
  strikeAvailable: z.boolean().optional(),
  strikeDeparture: z.string().optional().nullable(),
  strikeHelp: z.string().optional().nullable(),
  aboutYourself: z.string().optional(),
  agreesToPrinciples: z.boolean().optional(),
  eventId: z.string().uuid().optional(),
});

/**
 * The application's scope (ADR-132): the configured camp year's event, or its annual path when it
 * has none. Never the server clock. An ambiguous year needs `eventId`; a foreign one is 404.
 *
 * Non-admin callers get the applicant view (ADR-128): a draft is 404, an archived event is
 * readable but 403 on `write`, and an ambiguous year lists only published candidates. A `write`
 * gets the applicant view for admins too (playa-0i3qp.11.2.39): this route writes the caller's own
 * application, so an admin applying is an applicant. Admin reads stay unrestricted.
 */
async function resolveScope(
  orgId: string,
  eventId: string | undefined,
  caller: { role: string | null | undefined; access: "read" | "write" },
): Promise<{ scope: ResolvedApplicationScope } | { response: NextResponse }> {
  const year = await configuredCampYear(orgId);
  if (year === null) {
    return { response: apiError("Applications are unavailable until a camp year is configured", 503) };
  }
  const resolved = await resolveApplicationScope(orgId, { year, eventId });
  const resolution =
    caller.access === "read" && isAdminRole(caller.role)
      ? resolved
      : restrictApplicationScopeForApplicant(resolved, caller.access);
  switch (resolution.status) {
    case "resolved":
      return { scope: { year: resolution.year, eventId: resolution.eventId } };
    case "event_not_found":
      return { response: apiError("Event not found", 404) };
    case "event_read_only":
      return { response: eventReadOnly() };
    case "event_required":
      return {
        response: NextResponse.json(
          {
            error: "This camp has several events this year; choose one",
            code: "EVENT_REQUIRED",
            details: {
              year: resolution.year,
              candidates: resolution.candidates.map(({ id, name, slug, startDate, endDate }) => ({
                id,
                name,
                slug,
                startDate,
                endDate,
              })),
            },
          },
          { status: 409 },
        ),
      };
  }
}

/** 403 for an archived event (ADR-132), with the code the other read-only refusals carry. */
function eventReadOnly(): NextResponse {
  return NextResponse.json({ error: EventReadOnlyError.MESSAGE, code: "EVENT_READ_ONLY" }, { status: 403 });
}

/**
 * GET /api/member/application
 * Returns the user's current application and status.
 */
export async function GET(request: NextRequest) {
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", authStatus ?? 401);
  }

  try {
    const orgId = user.orgId;
    const resolved = await resolveScope(orgId, new URL(request.url).searchParams.get("eventId") ?? undefined, {
      role: user.role,
      access: "read",
    });
    if ("response" in resolved) return resolved.response;

    // The application in the active camp year's scope
    const application = await dbAdmin.query.applications.findFirst({
      where: and(eq(applications.userId, user.id), applicationScopeCondition(orgId, resolved.scope)),
    });

    // Get profile for name info
    const profile = await dbAdmin.query.profiles.findFirst({
      columns: { name: true, email: true, phone: true, status: true, role: true },
      where: eq(profiles.id, user.id),
    });

    // Parse name into first/last if available
    const nameParts = profile?.name?.split(" ") || [];
    const firstName = nameParts[0] || "";
    const lastName = nameParts.slice(1).join(" ") || "";

    if (!application) {
      // No application yet - return empty state with profile data
      return apiSuccess({
        hasApplication: false,
        application: null,
        profile: {
          firstName,
          lastName,
          email: profile?.email,
          phone: profile?.phone,
          role: profile?.role,
          status: profile?.status,
        },
      });
    }

    // Transform to camelCase for mobile
    return apiSuccess({
      hasApplication: true,
      application: {
        id: application.id,
        status: application.status,
        draftStep: application.draftStep,
        submittedAt: application.submittedAt,
        year: application.year,
        // Form data
        howHeard: application.howHeard,
        burningManBefore: application.burningManBefore ? "yes" : "no",
        shelterType: application.shelterType,
        shelterMates: application.shelterMates,
        ticketStatus: application.ticketStatus,
        buildAvailable: application.buildAvailable,
        buildArrival: application.buildArrival,
        buildSkills: application.buildSkills,
        strikeAvailable: application.strikeAvailable,
        strikeDeparture: application.strikeDeparture,
        strikeHelp: application.strikeHelp,
        aboutYourself: application.whyJoin,
        agreesToPrinciples: application.agreesToPrinciples,
        // Interview/decision info
        interviewScheduledAt: application.interviewScheduledAt,
        interviewedAt: application.interviewedAt,
        decision: application.decision,
        rejectionReason: application.rejectionReason,
      },
      profile: {
        firstName,
        lastName,
        email: profile?.email,
        phone: profile?.phone,
        role: profile?.role,
        status: profile?.status,
      },
    });
  } catch (error) {
    logError(error, { action: "member/application" });
    return apiError("Failed to fetch application", 500);
  }
}

/**
 * POST /api/member/application
 * Submits a new application.
 */
export async function POST(request: NextRequest) {
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", authStatus ?? 401);
  }

  try {
    const orgId = user.orgId;
    const body = await request.json();
    const validated = applicationSchema.safeParse(body);

    if (!validated.success) {
      return apiError(validated.error.issues[0].message, 400);
    }

    const data = validated.data;
    const resolved = await resolveScope(orgId, data.eventId, { role: user.role, access: "write" });
    if ("response" in resolved) return resolved.response;
    const { scope } = resolved;
    // Resolved before the transaction so its profile is locked with the caller's, ahead of the event.
    const referrer = data.referralCode ? await findEligibleReferrerByCode(orgId, data.referralCode) : null;

    return await dbAdmin.transaction(async (tx) => {
      // Lock order (context/knowledge/patterns/event-row-lock-order.md): org KEY SHARE, the caller's
      // and the referrer's profiles in id order, then the event FOR SHARE before any write. Lock
      // before validating so concurrent administrative changes cannot be overwritten. The referrer
      // is locked here because the application's referred_by foreign key would otherwise take it
      // late, after the event (playa-0i3qp.11.2.39 PR3b-B review).
      await lockOrgKeyShare(tx, orgId);
      const { applicant: profile } = await lockApplicantAndReferrer(tx, orgId, user.id, referrer?.id);
      if (!profile) return apiError("Member not found", 404);

      // Check for an existing application in this scope
      const existing = await tx.query.applications.findFirst({
        columns: { id: true, status: true },
        where: and(eq(applications.userId, user.id), applicationScopeCondition(orgId, scope)),
      });

      if (existing && existing.status !== "draft") {
        return apiError("You have already submitted an application for this year", 400);
      }
      // The scope check above is a fast path; this one holds the event until commit, so an archive in
      // flight is waited for and refuses the submission (ADR-132, playa-0i3qp.11.2.39).
      await assertEventWritable(tx, orgId, scope.eventId);

      assertValidProfileTransition(profile.status as ProfileStatus | null, "pending");

      // Re-check the referral under the lock. A code that now names a different profile would be
      // set without its lock, so refuse it; one that stopped being eligible is dropped, as before.
      let referredByUserId: string | null = null;
      if (data.referralCode) {
        const current = await findEligibleReferrerByCode(orgId, data.referralCode, tx);
        if (current && current.id !== referrer?.id) return apiError(REFERRAL_CHANGED, 409);
        referredByUserId = current?.id ?? null;
      }

      // Update profile name
      await tx
        .update(profiles)
        .set({ firstName: data.firstName, lastName: data.lastName, phone: data.phone })
        .where(and(eq(profiles.id, user.id), eq(profiles.orgId, orgId)));

      const applicationData = {
        userId: user.id,
        year: scope.year,
        eventId: scope.eventId,
        status: "pending",
        submittedAt: new Date().toISOString(),
        howHeard: data.howHeard,
        burningManBefore: data.burningManBefore === "yes",
        shelterType: data.shelterType,
        shelterMates: data.shelterMates,
        ticketStatus: data.ticketStatus,
        buildAvailable: data.buildAvailable,
        buildArrival: data.buildArrival,
        buildSkills: data.buildSkills,
        strikeAvailable: data.strikeAvailable,
        strikeDeparture: data.strikeDeparture,
        strikeHelp: data.strikeHelp,
        whyJoin: data.aboutYourself,
        agreesToPrinciples: data.agreesToPrinciples,
        referredByUserId,
        draftStep: null,
        orgId,
      };

      let resultId: string;
      if (existing) {
        // Update existing draft
        const [updated] = await tx
          .update(applications)
          .set(applicationData)
          .where(
            and(
              eq(applications.id, existing.id),
              eq(applications.userId, user.id),
              eq(applications.orgId, orgId),
              eq(applications.status, "draft"),
            ),
          )
          .returning({ id: applications.id });
        if (!updated) throw new ContractError("Cannot modify a submitted application", "precondition");
        resultId = updated.id;
      } else {
        // Create new application
        const [inserted] = await tx.insert(applications).values(applicationData).returning({ id: applications.id });
        resultId = inserted.id;
      }

      // Update profile status to pending
      await tx
        .update(profiles)
        .set({ status: "pending" })
        .where(and(eq(profiles.id, user.id), eq(profiles.orgId, orgId)));

      // Postcondition: application and profile statuses are in sync
      assertApplicationProfileSync("pending", "pending");

      return apiSuccess({ success: true, applicationId: resultId });
    });
  } catch (error) {
    if (error instanceof EventReadOnlyError) return eventReadOnly();
    const message = contractPreconditionMessage(error);
    if (message !== null) return apiError(message, 400);
    logError(error, { action: "member/application" });
    return apiError("Failed to submit application", 500);
  }
}

/**
 * PATCH /api/member/application
 * Saves application as draft (partial data).
 */
export async function PATCH(request: NextRequest) {
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", authStatus ?? 401);
  }

  try {
    const orgId = user.orgId;
    const body = await request.json();
    const validated = draftSchema.safeParse(body);

    if (!validated.success) {
      return apiError(validated.error.issues[0].message, 400);
    }

    const data = validated.data;
    const resolved = await resolveScope(orgId, data.eventId, { role: user.role, access: "write" });
    if ("response" in resolved) return resolved.response;
    const { scope } = resolved;

    // Build update data
    const updateData: Partial<typeof applications.$inferInsert> = {
      draftStep: data.draftStep,
      status: "draft",
      updatedAt: new Date().toISOString(),
    };

    if (data.howHeard !== undefined) updateData.howHeard = data.howHeard;
    if (data.burningManBefore !== undefined) updateData.burningManBefore = data.burningManBefore === "yes";
    if (data.shelterType !== undefined) updateData.shelterType = data.shelterType;
    if (data.shelterMates !== undefined) updateData.shelterMates = data.shelterMates;
    if (data.ticketStatus !== undefined) updateData.ticketStatus = data.ticketStatus;
    if (data.buildAvailable !== undefined) updateData.buildAvailable = data.buildAvailable;
    if (data.buildArrival !== undefined) updateData.buildArrival = data.buildArrival;
    if (data.buildSkills !== undefined) updateData.buildSkills = data.buildSkills;
    if (data.strikeAvailable !== undefined) updateData.strikeAvailable = data.strikeAvailable;
    if (data.strikeDeparture !== undefined) updateData.strikeDeparture = data.strikeDeparture;
    if (data.strikeHelp !== undefined) updateData.strikeHelp = data.strikeHelp;
    if (data.aboutYourself !== undefined) updateData.whyJoin = data.aboutYourself;
    if (data.agreesToPrinciples !== undefined) updateData.agreesToPrinciples = data.agreesToPrinciples;

    return await dbAdmin.transaction(async (tx) => {
      // Drafts and submissions share the same locks, so a stale draft cannot undo a submission.
      await lockOrgKeyShare(tx, orgId);
      const [profile] = await tx
        .select({ firstName: profiles.firstName, lastName: profiles.lastName })
        .from(profiles)
        .where(and(eq(profiles.id, user.id), eq(profiles.orgId, orgId)))
        .for("update")
        .limit(1);
      if (!profile) return apiError("Member not found", 404);
      // Check for an existing application in this scope
      const existing = await tx.query.applications.findFirst({
        columns: { id: true, status: true },
        where: and(eq(applications.userId, user.id), applicationScopeCondition(orgId, scope)),
      });

      if (existing && existing.status !== "draft") {
        return apiError("Cannot modify a submitted application", 400);
      }
      await assertEventWritable(tx, orgId, scope.eventId);

      // Update profile name if provided
      if (data.firstName || data.lastName) {
        const firstName = data.firstName || profile.firstName || "";
        const lastName = data.lastName || profile.lastName || "";

        if (firstName || lastName) {
          const profileUpdate: Partial<typeof profiles.$inferInsert> = { firstName, lastName };
          if (data.phone !== undefined) profileUpdate.phone = data.phone;
          await tx
            .update(profiles)
            .set(profileUpdate)
            .where(and(eq(profiles.id, user.id), eq(profiles.orgId, orgId)));
        }
      }

      let resultId: string;
      if (existing) {
        const [updated] = await tx
          .update(applications)
          .set(updateData)
          .where(
            and(
              eq(applications.id, existing.id),
              eq(applications.userId, user.id),
              eq(applications.orgId, orgId),
              eq(applications.status, "draft"),
            ),
          )
          .returning({ id: applications.id });
        if (!updated) throw new ContractError("Cannot modify a submitted application", "precondition");
        resultId = updated.id;
      } else {
        const [inserted] = await tx
          .insert(applications)
          .values({ ...updateData, userId: user.id, year: scope.year, eventId: scope.eventId, orgId })
          .returning({ id: applications.id });
        resultId = inserted.id;
      }

      return apiSuccess({ success: true, applicationId: resultId });
    });
  } catch (error) {
    if (error instanceof EventReadOnlyError) return eventReadOnly();
    const message = contractPreconditionMessage(error);
    if (message !== null) return apiError(message, 400);
    logError(error, { action: "member/application" });
    return apiError("Failed to save draft", 500);
  }
}
