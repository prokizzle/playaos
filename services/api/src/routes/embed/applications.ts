import type { NextRequest } from "next/server";

import { findEligibleReferrerByCode } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { applications, profiles, publicApplicationSubmissionReceipts } from "@playa-os/db/schema";
import { lockApplicantAndReferrer, REFERRAL_CHANGED } from "@playa-os/portal-data/applications/applicant-referrer-lock";
import {
  applicationScopeCondition,
  resolveApplicationScope,
  restrictApplicationScopeForApplicant,
} from "@playa-os/portal-data/applications/application-scope";
import { assertEventWritable } from "@playa-os/portal-data/org/event-writable";
import { lockOrgKeyShare } from "@playa-os/portal-data/participation/org-lock";
import { authenticateEmbedSubmissionRequest } from "@playa-os/portal-infra/embed/auth";
import { applicationSchema } from "@playaos/api-client/schemas";
import { and, eq, inArray, sql } from "drizzle-orm";
import { Hono } from "hono";

import { configuredCampYear } from "../../lib/event-scope";
import { signWaiverSigningToken } from "../../lib/waiver-signing-token";
import { isEventReadOnlyError } from "../../middleware/event-read-only";
import { parseEmbedJsonBody } from "./parse-body";
import { createHash } from "node:crypto";

const embedApplications = new Hono();

/**
 * The proof an anonymous applicant later shows to sign this application's waiver
 * (playa-0i3qp.11.74). Omitted when EMBED_SIGNING_SECRET is unset: the submit still succeeds and
 * anonymous signing is refused, rather than issuing a token nothing can verify.
 */
function signingTokenField(orgId: string, applicationId: string): { signingToken?: string } {
  const signingToken = signWaiverSigningToken(orgId, applicationId);
  return signingToken ? { signingToken } : {};
}

const SUBMITTABLE_PROFILE_STATUSES = ["registered", "pending"] as const;
const SUBMITTABLE_PROFILE_STATUS_SET = new Set<string>(SUBMITTABLE_PROFILE_STATUSES);

const PROFILE_NOT_APPLICANT = {
  error: "This account can no longer submit an application",
  code: "profile_not_applicant",
} as const;

/**
 * A signed-in caller may only resubmit as a prospective applicant: role exactly "applicant" and a
 * submittable status. Null/unknown role or status fails closed (PLA-1075).
 */
function isSubmittableApplicant(profile: { role: string | null; status: string | null }): boolean {
  return profile.role === "applicant" && SUBMITTABLE_PROFILE_STATUS_SET.has(profile.status ?? "");
}

class EmbedApplicationConflict extends Error {
  constructor(
    readonly code = "application_conflict",
    message = "Application state changed; please refresh and try again",
  ) {
    super(message);
  }
}

// JSON object key order is not meaningful; array order and omitted answers are.
function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value !== null && typeof value === "object") {
    return `{${Object.entries(value)
      .filter(([, entry]) => entry !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([key, entry]) => `${JSON.stringify(key)}:${canonicalJson(entry)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

function isUniqueViolation(e: unknown): boolean {
  let current = e;
  // Drizzle wraps the PostgreSQL error in cause; inspect only a bounded chain.
  for (let depth = 0; depth < 5 && typeof current === "object" && current !== null; depth++) {
    if ("code" in current && current.code === "23505") return true;
    current = "cause" in current ? current.cause : null;
  }
  return false;
}

/**
 * POST /api/embed/v1/applications — applicant submission for external camp sites and the portal
 * `/apply` page. Requires X-Camp-Key; an optional PlayaOS IdP Bearer token identifies the caller.
 *
 * Anonymous submits are rate limited and never read or write an existing profile: the email is
 * attacker-chosen, so a match must neither overwrite that person's application nor reveal that
 * the email exists (playa-0i3qp.11.76). Each one creates its own applicant profile, which admins
 * reconcile with the duplicate tools (duplicate emails are legal, ADR-060). Only a client-held
 * submission_id replays an earlier submit, so forms send one per form instance. A signed-in caller
 * resubmits as their own profile; the body email is ignored, the profile's is authoritative.
 */
embedApplications.post("/", async (c) => {
  const auth = await authenticateEmbedSubmissionRequest(c.req.raw as unknown as NextRequest);
  if (auth.error !== null) {
    return c.json({ error: auth.error, code: auth.code }, auth.status);
  }
  const { orgId, profileId: signedInProfileId } = auth;

  const parsed = await parseEmbedJsonBody(c, applicationSchema, "Invalid request body");
  if (!parsed.ok) return parsed.response;

  const data = parsed.data;
  const email = data.email.toLowerCase();
  // Replay needs the client's own unpredictable submission_id (a UUID, validated by the schema).
  // Matching answers are never proof of ownership, so nothing is derived from them (playa-0i3qp.11.76).
  const { submission_id: submissionKey, ...answers } = data;
  const submissionHash = submissionKey ? createHash("sha256").update(canonicalJson(answers)).digest("hex") : null;

  // A receipt is opaque proof of this exact accepted payload, not a profile lookup.
  const findReceipt = async () => {
    if (!submissionKey) return null;
    const receipt = await dbAdmin.query.publicApplicationSubmissionReceipts.findFirst({
      columns: { applicationId: true, acceptedYear: true, payloadHash: true },
      where: and(
        eq(publicApplicationSubmissionReceipts.orgId, orgId),
        eq(publicApplicationSubmissionReceipts.submissionKey, submissionKey),
      ),
    });
    if (!receipt) return null;
    if (receipt.payloadHash !== submissionHash) {
      return c.json(
        { error: "Submission key was already used for different answers", code: "submission_conflict" },
        409,
      );
    }
    return c.json(
      {
        applicationId: receipt.applicationId,
        status: "pending",
        year: receipt.acceptedYear,
        replayed: true,
        // A replay proves the same accepted payload, so a retrying client can still sign.
        ...signingTokenField(orgId, receipt.applicationId),
      },
      200,
    );
  };

  try {
    const receipt = await findReceipt();
    if (receipt) return receipt;
    // An anonymous submission: drafts stay hidden and archived events are read-only (ADR-128), and
    // an ambiguous year lists only published events (ADR-132, as resolveEmbedYearedEventScope).
    // The year is the configured one (the API's single default-year read); an event_id of another
    // year stays 404.
    const configuredYear = await configuredCampYear(orgId);
    if (configuredYear === null) {
      return c.json(
        { error: "Applications are unavailable until a camp year is configured", code: "camp_year_unavailable" },
        503,
      );
    }
    const scope = restrictApplicationScopeForApplicant(
      await resolveApplicationScope(orgId, { year: configuredYear, eventId: data.event_id }),
      "write",
    );
    if (scope.status === "event_required") {
      return c.json(
        {
          error: "This camp has several events this year; send event_id",
          code: "EVENT_REQUIRED",
          details: {
            year: scope.year,
            candidates: scope.candidates.map(({ id, name, slug, startDate, endDate }) => ({
              id,
              name,
              slug,
              startDate,
              endDate,
            })),
          },
        },
        409,
      );
    }
    if (scope.status === "event_not_found") {
      return c.json({ error: "Event not found", code: "event_not_found" }, 404);
    }
    if (scope.status === "event_read_only") {
      return c.json(
        { error: "This event is archived and no longer accepts applications", code: "event_read_only" },
        403,
      );
    }
    const { year, eventId } = scope;
    // Only a verified Bearer names an existing profile; an anonymous email is never looked up.
    const existingProfile = signedInProfileId
      ? await dbAdmin.query.profiles.findFirst({
          columns: { id: true, role: true, status: true },
          where: and(eq(profiles.id, signedInProfileId), eq(profiles.orgId, orgId)),
        })
      : undefined;
    if (signedInProfileId && !existingProfile) throw new EmbedApplicationConflict();

    let userId = existingProfile?.id ?? "";
    let draftApplicationId: string | null = null;

    if (existingProfile) {
      if (!isSubmittableApplicant(existingProfile)) {
        throw new EmbedApplicationConflict(PROFILE_NOT_APPLICANT.code, PROFILE_NOT_APPLICANT.error);
      }

      userId = existingProfile.id;

      const existingApp = await dbAdmin.query.applications.findFirst({
        columns: { id: true, status: true },
        where: and(eq(applications.userId, userId), applicationScopeCondition(orgId, scope)),
      });

      if (existingApp && existingApp.status !== "draft") {
        throw new EmbedApplicationConflict("duplicate", "You have already applied");
      }
      draftApplicationId = existingApp?.id ?? null;
    }

    const referrer = data.referral_code ? await findEligibleReferrerByCode(orgId, data.referral_code) : null;

    const submittedAt = new Date().toISOString();
    const applicationData = {
      orgId,
      year,
      eventId,
      status: "pending",
      howHeard: data.how_heard ?? null,
      burningManBefore: data.burning_man_before === "yes" ? true : data.burning_man_before === "no" ? false : null,
      burningManExperience: data.burning_man_years || null,
      shelterType: data.shelter_type ?? null,
      shelterMates: data.shelter_mates || null,
      ticketStatus: data.ticket_status ?? null,
      buildAvailable: data.build_available ?? null,
      buildSkills: data.build_skills || null,
      strikeAvailable: data.strike_available ?? null,
      strikeHelp: data.strike_help || null,
      whyJoin: data.about_yourself || null,
      socials: data.socials || null,
      agreesToPrinciples: data.agrees_to_principles ?? null,
      acknowledgedExpectations: data.acknowledged_expectations ?? null,
      customFields: data.custom_fields ?? {},
      commitmentValues: data.commitments ?? {},
      draftStep: null,
      submittedAt,
    };

    const appId = await dbAdmin.transaction(async (tx) => {
      // Lock order (context/knowledge/patterns/event-row-lock-order.md): org KEY SHARE, the existing
      // applicant's and the referrer's profiles in id order, then the event FOR SHARE before any
      // write. The referrer is locked even for a new applicant: the application's referred_by
      // foreign key would otherwise take it late, after the event. The scope check above is a fast
      // path; this one waits for an archive in flight and refuses (ADR-132, playa-0i3qp.11.2.39).
      await lockOrgKeyShare(tx, orgId);
      const { applicant: locked } = await lockApplicantAndReferrer(tx, orgId, existingProfile?.id, referrer?.id);
      if (existingProfile && (!locked || !isSubmittableApplicant(locked))) throw new EmbedApplicationConflict();
      // Re-check the referral under the lock. A code that now names a different profile would be
      // set without its lock, so refuse it; one that stopped being eligible is dropped.
      let referredByUserId: string | null = null;
      if (data.referral_code) {
        const current = await findEligibleReferrerByCode(orgId, data.referral_code, tx);
        if (current && current.id !== referrer?.id) {
          throw new EmbedApplicationConflict("referral_changed", REFERRAL_CHANGED);
        }
        referredByUserId = current?.id ?? null;
      }
      await assertEventWritable(tx, orgId, eventId);
      const storeReceipt = async (applicationId: string) => {
        if (submissionKey && submissionHash) {
          await tx.insert(publicApplicationSubmissionReceipts).values({
            orgId,
            submissionKey,
            applicationId,
            acceptedYear: year,
            payloadHash: submissionHash,
          });
        }
        return applicationId;
      };
      if (!existingProfile) {
        const newId = crypto.randomUUID();
        const referralCode = crypto.randomUUID().slice(0, 8);
        const [inserted] = await tx
          .insert(profiles)
          .values({
            id: newId,
            email,
            firstName: data.first_name,
            lastName: data.last_name,
            phone: data.phone,
            referralCode,
            orgId,
            role: "applicant",
            status: "pending",
          })
          .onConflictDoNothing()
          .returning({ id: profiles.id });

        // Only a random id or referral-code collision lands here (email is not unique, ADR-060).
        // Roll back with a 409 rather than write a profile locked after the event (playa-0i3qp.11.2.39).
        if (!inserted) throw new EmbedApplicationConflict();
        userId = inserted.id;
      }
      const [updatedProfile] = await tx
        .update(profiles)
        .set({
          firstName: data.first_name,
          lastName: data.last_name,
          status: "pending",
          ...(data.phone !== undefined ? { phone: data.phone } : {}),
          ...(data.birthday !== undefined ? { birthday: data.birthday || null } : {}),
          ...(data.hometown !== undefined ? { homeCity: data.hometown || null } : {}),
        })
        .where(
          and(
            eq(profiles.id, userId),
            eq(profiles.orgId, orgId),
            eq(profiles.role, "applicant"),
            inArray(profiles.status, SUBMITTABLE_PROFILE_STATUSES),
          ),
        )
        .returning({ id: profiles.id });
      if (!updatedProfile) throw new EmbedApplicationConflict();

      if (draftApplicationId) {
        const [updated] = await tx
          .update(applications)
          .set({ ...applicationData, referredByUserId, userId })
          .where(
            and(
              eq(applications.id, draftApplicationId),
              eq(applications.userId, userId),
              eq(applications.orgId, orgId),
              eq(applications.status, "draft"),
              sql`NOT EXISTS (
                SELECT 1 FROM ${publicApplicationSubmissionReceipts}
                WHERE ${publicApplicationSubmissionReceipts.applicationId} = ${applications.id}
                  AND ${publicApplicationSubmissionReceipts.orgId} = ${orgId}
              )`,
            ),
          )
          .returning({ id: applications.id });
        if (!updated) throw new EmbedApplicationConflict();
        return storeReceipt(updated.id);
      }

      const newAppId = crypto.randomUUID();
      try {
        await tx.insert(applications).values({ id: newAppId, ...applicationData, referredByUserId, userId });
      } catch (insertErr) {
        // A concurrent submit can win the per-event (applications_org_event_user_key) or annual
        // (applications_user_year_legacy_key) unique index — surface a recoverable 409, not a 500.
        if (isUniqueViolation(insertErr)) throw new EmbedApplicationConflict();
        throw insertErr;
      }
      return storeReceipt(newAppId);
    });

    return c.json(
      {
        applicationId: appId,
        status: "pending",
        year,
        ...(submissionKey ? { replayed: false } : {}),
        ...signingTokenField(orgId, appId),
      },
      draftApplicationId ? 200 : 201,
    );
  } catch (err) {
    if (isEventReadOnlyError(err)) {
      // A replay of a submission accepted before the archive still answers its receipt (exempt).
      const receipt = await findReceipt();
      if (receipt) return receipt;
      return c.json(
        { error: "This event is archived and no longer accepts applications", code: "event_read_only" },
        403,
      );
    }
    // The failed transaction has rolled back before receipt recovery. Never query
    // inside a PostgreSQL transaction aborted by a concurrent unique violation.
    if (err instanceof EmbedApplicationConflict || isUniqueViolation(err)) {
      const receipt = await findReceipt();
      if (receipt) return receipt;
      return c.json(
        {
          error:
            err instanceof EmbedApplicationConflict
              ? err.message
              : "Application state changed; please refresh and try again",
          code: err instanceof EmbedApplicationConflict ? err.code : "application_conflict",
        },
        409,
      );
    }
    return c.json({ error: "Internal error", code: "internal" }, 500);
  }
});

export { embedApplications };
