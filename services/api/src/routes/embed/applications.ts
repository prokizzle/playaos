import { findEligibleReferrerByCode } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { applications, profiles } from "@playa-os/db/schema";
import { resolveCampKey } from "@playa-os/portal-infra/embed/camp-key";
import { applicationSchema } from "@playaos/api-client/schemas";
import { and, eq, inArray } from "drizzle-orm";
import { Hono } from "hono";

import { parseEmbedJsonBody } from "./parse-body";

const embedApplications = new Hono();

const SUBMITTABLE_PROFILE_STATUSES = ["registered", "pending"] as const;
const SUBMITTABLE_PROFILE_STATUS_SET = new Set<string>(SUBMITTABLE_PROFILE_STATUSES);

const PROFILE_NOT_APPLICANT = {
  error: "This email already belongs to an existing camp profile",
  code: "profile_not_applicant",
} as const;

/**
 * Public apply may only mutate prospective applicants.
 *
 * The email arrives as an argument on an unauthenticated camp-key route, so it
 * is attacker-chosen. role must be exactly "applicant"; status must be in the
 * submittable set. Null/unknown role or status fails closed (PLA-1075).
 */
function isSubmittableApplicant(profile: { role: string | null; status: string | null }): boolean {
  return profile.role === "applicant" && SUBMITTABLE_PROFILE_STATUS_SET.has(profile.status ?? "");
}

class EmbedApplicationConflict extends Error {}

function isUniqueViolation(e: unknown): boolean {
  return typeof e === "object" && e !== null && "code" in e && (e as { code?: string }).code === "23505";
}

/**
 * POST /api/embed/v1/applications — anonymous applicant submission for external
 * camp sites and the portal `/apply` page. Requires X-Camp-Key header.
 */
embedApplications.post("/", async (c) => {
  const campKey = c.req.header("x-camp-key");
  if (!campKey) {
    return c.json({ error: "X-Camp-Key header is required", code: "missing_camp_key" }, 400);
  }

  const orgId = await resolveCampKey(campKey);
  if (!orgId) {
    return c.json({ error: "Invalid camp key", code: "invalid_camp_key" }, 401);
  }

  const parsed = await parseEmbedJsonBody(c, applicationSchema, "Invalid request body");
  if (!parsed.ok) return parsed.response;

  const data = parsed.data;
  const year = new Date().getFullYear();
  const email = data.email.toLowerCase();

  try {
    const existingProfile = await dbAdmin.query.profiles.findFirst({
      columns: { id: true, role: true, status: true },
      where: and(eq(profiles.email, email), eq(profiles.orgId, orgId)),
    });

    let userId: string;
    let draftApplicationId: string | null = null;

    if (existingProfile) {
      if (!isSubmittableApplicant(existingProfile)) {
        return c.json(PROFILE_NOT_APPLICANT, 409);
      }

      userId = existingProfile.id;

      const existingApp = await dbAdmin.query.applications.findFirst({
        columns: { id: true, status: true },
        where: and(eq(applications.userId, userId), eq(applications.year, year), eq(applications.orgId, orgId)),
      });

      if (existingApp && existingApp.status !== "draft") {
        return c.json({ error: "An application already exists for this email", code: "duplicate" }, 409);
      }
      draftApplicationId = existingApp?.id ?? null;
    } else {
      const newId = crypto.randomUUID();
      const referralCode = crypto.randomUUID().slice(0, 8);
      const [inserted] = await dbAdmin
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

      if (inserted) {
        userId = inserted.id;
      } else {
        // Concurrent insert won. Re-check role/status before any write — do not
        // trust id alone (a member row can win the unique race after our miss).
        const [fallback] = await dbAdmin
          .select({ id: profiles.id, role: profiles.role, status: profiles.status })
          .from(profiles)
          .where(and(eq(profiles.email, email), eq(profiles.orgId, orgId)));
        if (!fallback) throw new Error("Failed to create profile");
        if (!isSubmittableApplicant(fallback)) {
          return c.json(PROFILE_NOT_APPLICANT, 409);
        }
        userId = fallback.id;
      }
    }

    const referrer = data.referral_code ? await findEligibleReferrerByCode(orgId, data.referral_code) : null;

    const submittedAt = new Date().toISOString();
    const applicationData = {
      userId,
      orgId,
      year,
      status: "pending",
      referredByUserId: referrer?.id ?? null,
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
      agreesToPrinciples: data.agrees_to_principles ?? true,
      customFields: data.custom_fields ?? {},
      commitmentValues: data.commitments ?? {},
      draftStep: null,
      submittedAt,
    };

    const appId = await dbAdmin.transaction(async (tx) => {
      const [updatedProfile] = await tx
        .update(profiles)
        .set({
          firstName: data.first_name,
          lastName: data.last_name,
          phone: data.phone ?? null,
          status: "pending",
          birthday: data.birthday || null,
          homeCity: data.hometown || null,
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
          .set(applicationData)
          .where(
            and(
              eq(applications.id, draftApplicationId),
              eq(applications.userId, userId),
              eq(applications.orgId, orgId),
              eq(applications.status, "draft"),
            ),
          )
          .returning({ id: applications.id });
        if (!updated) throw new EmbedApplicationConflict();
        return updated.id;
      }

      const newAppId = crypto.randomUUID();
      try {
        await tx.insert(applications).values({ id: newAppId, ...applicationData });
      } catch (insertErr) {
        // A concurrent submit can win the applications_user_id_year_key unique index — surface a
        // recoverable 409 rather than a generic 500.
        if (isUniqueViolation(insertErr)) throw new EmbedApplicationConflict();
        throw insertErr;
      }
      return newAppId;
    });

    return c.json({ applicationId: appId, status: "pending" }, draftApplicationId ? 200 : 201);
  } catch (err) {
    if (err instanceof EmbedApplicationConflict) {
      return c.json(
        { error: "Application state changed; please refresh and try again", code: "application_conflict" },
        409,
      );
    }
    return c.json({ error: "Internal error", code: "internal" }, 500);
  }
});

export { embedApplications };
