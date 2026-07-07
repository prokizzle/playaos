import { dbAdmin } from "@playa-os/db/client";
import { applications, profiles } from "@playa-os/db/schema";
import { resolveCampKey } from "@playa-os/portal-infra/embed/camp-key";
import { applicationSchema } from "@playaos/api-client/schemas";
import { and, eq } from "drizzle-orm";
import { Hono } from "hono";

const embedApplications = new Hono();

/**
 * POST /api/embed/v1/applications — anonymous applicant submission for external
 * camp sites. Requires X-Camp-Key header. Mirrors the root Next.js embed route
 * (src/app/api/embed/v1/applications/route.ts).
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

  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    return c.json({ error: "Invalid JSON", code: "invalid_json" }, 400);
  }

  const parsed = applicationSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid request body", code: "validation" }, 400);
  }

  const data = parsed.data;
  const year = new Date().getFullYear();
  const email = data.email.toLowerCase();

  try {
    const existingProfile = await dbAdmin.query.profiles.findFirst({
      columns: { id: true, status: true },
      where: and(eq(profiles.email, email), eq(profiles.orgId, orgId)),
    });

    let userId: string;

    if (existingProfile) {
      userId = existingProfile.id;

      const existingApp = await dbAdmin.query.applications.findFirst({
        columns: { status: true },
        where: and(eq(applications.userId, userId), eq(applications.year, year), eq(applications.orgId, orgId)),
      });

      if (existingApp && existingApp.status !== "draft") {
        return c.json({ error: "An application already exists for this email", code: "duplicate" }, 409);
      }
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
        const [fallback] = await dbAdmin
          .select({ id: profiles.id })
          .from(profiles)
          .where(and(eq(profiles.email, email), eq(profiles.orgId, orgId)));
        if (!fallback) throw new Error("Failed to create profile");
        userId = fallback.id;
      }
    }

    await dbAdmin
      .update(profiles)
      .set({
        firstName: data.first_name,
        lastName: data.last_name,
        phone: data.phone ?? null,
        status: "pending",
        birthday: data.birthday || null,
        homeCity: data.hometown || null,
      })
      .where(and(eq(profiles.id, userId), eq(profiles.orgId, orgId)));

    const submittedAt = new Date().toISOString();
    const appId = crypto.randomUUID();
    await dbAdmin.insert(applications).values({
      id: appId,
      userId,
      orgId,
      year,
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
      agreesToPrinciples: data.agrees_to_principles ?? true,
      customFields: data.custom_fields ?? {},
      commitmentValues: data.commitments ?? {},
      draftStep: null,
      submittedAt,
    });

    return c.json({ applicationId: appId, status: "pending" }, 201);
  } catch (_err) {
    return c.json({ error: "Internal error", code: "internal" }, 500);
  }
});

export { embedApplications };
