import { buildPresetFeatures, seedOrgAbilities } from "@playa-os/casl";
import type { Tx } from "@playa-os/db";
import {
  assertDemoEnvironment,
  campParticipationDetails,
  dbAdmin,
  demoFixtureManifests,
  eventParticipations,
  eventRequirementCompletions,
  eventRequirements,
  events,
  feeAssignments,
  feeTiers,
  orgAbilities,
  organizations,
  profiles,
  shiftSignups,
  shifts,
  shiftTypes,
} from "@playa-os/db";
import { createClient } from "@supabase/supabase-js";
import { and, eq, inArray } from "drizzle-orm";

import {
  createEventsDemoFixture,
  EVENTS_DEMO_FIXTURE_KEY,
  EVENTS_DEMO_FIXTURE_VERSION,
  fixtureUuid,
} from "./events-demo-fixture";

const args = new Set(process.argv.slice(2));
const reset = args.has("--reset");
const apply = args.has("--apply") || reset;
if ([...args].some((arg) => !["--apply", "--reset"].includes(arg)) || (args.has("--apply") && reset)) {
  throw new Error("Usage: pnpm tsx scripts/seed-events-demo.ts [--apply | --reset]");
}

const projectRef = await assertDemoEnvironment();
// biome-ignore lint/suspicious/noUndeclaredEnvVars: this standalone seed CLI is not executed as a Turbo task.
const requestedAnchorDate = process.env.PLAYAOS_DEMO_ANCHOR_DATE;
const today = new Date().toISOString().slice(0, 10);
const lastFixtureOffsetDays = 62;
const anchorDate =
  requestedAnchorDate ??
  (() => {
    const lastFixtureDate = new Date(`${today}T12:00:00.000Z`);
    lastFixtureDate.setUTCDate(lastFixtureDate.getUTCDate() + lastFixtureOffsetDays);
    const crossesYearBoundary =
      lastFixtureDate.getUTCFullYear() !== new Date(`${today}T00:00:00.000Z`).getUTCFullYear();
    return crossesYearBoundary ? `${lastFixtureDate.getUTCFullYear()}-01-01` : today;
  })();
if (anchorDate < today) {
  throw new Error("Demo anchor date must be today or later so the seeded scenario stays in the future");
}
const fixture = createEventsDemoFixture(anchorDate);

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
// biome-ignore lint/suspicious/noUndeclaredEnvVars: the standalone seed CLI consumes this server secret directly.
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!supabaseUrl || !serviceRoleKey) throw new Error("Demo seeding requires the Supabase service role key");
const supabase = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required; credentials are never generated or printed`);
  return value;
}

async function findFixtureAuthUser(email: string, persona: string) {
  const normalized = email.trim().toLowerCase();
  const password = requiredEnv(`PLAYAOS_DEMO_${persona.toUpperCase()}_PASSWORD`);
  for (let page = 1; page <= 10; page++) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw new Error("Unable to inspect configured demo identities; verify the demo Auth service key");
    const existing = data.users.find((user) => user.email?.toLowerCase() === normalized);
    if (existing) {
      if (
        existing.app_metadata?.playaos_demo_fixture !== EVENTS_DEMO_FIXTURE_KEY ||
        existing.app_metadata?.demo_persona !== persona
      ) {
        throw new Error(`Configured ${persona} email is already used by a non-demo Supabase identity`);
      }
      const { error: updateError } = await supabase.auth.admin.updateUserById(existing.id, { password });
      if (updateError) throw new Error(`Unable to refresh demo ${persona} credentials in Supabase Auth`);
      return existing.id;
    }
    if (data.users.length < 1000) break;
  }

  const { data, error } = await supabase.auth.admin.createUser({
    email: normalized,
    password,
    email_confirm: true,
    app_metadata: { playaos_demo_fixture: EVENTS_DEMO_FIXTURE_KEY, demo_persona: persona },
  });
  if (error || !data.user)
    throw new Error(`Unable to provision demo ${persona} identity; inspect Supabase Auth configuration`);
  return data.user.id;
}

async function resolveAuthUsers() {
  const organizerEmail = requiredEnv("PLAYAOS_DEMO_ORGANIZER_EMAIL");
  const volunteerEmail = requiredEnv("PLAYAOS_DEMO_VOLUNTEER_EMAIL");
  if (![organizerEmail, volunteerEmail].every((email) => /^[^\s@]+@[^\s@]+\.test$/i.test(email.trim()))) {
    throw new Error("Demo sign-in identities must use synthetic .test email addresses");
  }
  if (organizerEmail.trim().toLowerCase() === volunteerEmail.trim().toLowerCase()) {
    throw new Error("Organizer and volunteer need separate sign-in identities");
  }
  return {
    organizer: await findFixtureAuthUser(organizerEmail, "organizer"),
    volunteer: await findFixtureAuthUser(volunteerEmail, "volunteer"),
  };
}

function baseline() {
  return {
    harbor: {
      communityArtsWeekend: {
        confirmed: 10,
        requirementComplete: 7,
        requirementMissing: 3,
        shiftSlots: 4,
        shiftSignupCount: 3,
      },
      neighborhoodVolunteerDay: {
        confirmed: 6,
        requirementComplete: 4,
        requirementMissing: 2,
        shiftSlots: 3,
        shiftSignupCount: 2,
      },
    },
    campEmber: { festivals: ["Burning Man", "Love Burn", "Burning Flipside"], sharedProfileCount: 1 },
  };
}

function fixtureValue<T>(values: Record<string, T>, key: string): T {
  const value = values[key];
  if (value === undefined) throw new Error(`Missing fixture value ${key}`);
  return value;
}

function ownedIds(authUserIds: string[]) {
  return {
    organizations: fixture.organizations.map(({ key }) => fixtureUuid(`organization:${key}`)),
    profiles: fixture.profiles.map(({ key }) => fixtureUuid(`profile:${key}`)),
    events: fixture.events.map(({ key }) => fixtureUuid(`event:${key}`)),
    participations: fixture.events.flatMap((event) =>
      event.participantKeys.map((key) => fixtureUuid(`participation:${event.key}:${key}`)),
    ),
    requirements: fixture.events
      .filter((event) => event.orgKey === "harbor")
      .map((event) => fixtureUuid(`requirement:${event.key}:orientation`)),
    completionEvidence: fixture.events.flatMap((event) =>
      event.completedRequirementKeys.map((key) => fixtureUuid(`completion:${event.key}:${key}:orientation`)),
    ),
    shifts: fixture.events
      .filter((event) => event.shiftSlots > 0)
      .map((event) => fixtureUuid(`shift:${event.key}:volunteer`)),
    shiftTypes: fixture.events
      .filter((event) => event.shiftSlots > 0)
      .map((event) => fixtureUuid(`shift-type:${event.key}:volunteer`)),
    shiftSignups: fixture.events.flatMap((event) =>
      event.shiftSignupKeys.map((key) => fixtureUuid(`shift-signup:${event.key}:${key}`)),
    ),
    feeTiers: fixture.events
      .filter((event) => event.orgKey === "camp-ember")
      .map((event) => fixtureUuid(`fee-tier:${event.key}`)),
    feeAssignments: fixture.events
      .filter((event) => event.orgKey === "camp-ember")
      .map((event) => fixtureUuid(`fee-assignment:${event.key}`)),
    authUserIds,
  };
}

function equalOwnedIds(left: Record<string, string[]>, right: Record<string, string[]>, includeAuth = true): boolean {
  const keys = Object.keys(right)
    .filter((key) => includeAuth || key !== "authUserIds")
    .sort();
  if (keys.length !== Object.keys(left).filter((key) => includeAuth || key !== "authUserIds").length) return false;
  return keys.every((key) => JSON.stringify(left[key] ?? []) === JSON.stringify(right[key] ?? []));
}

async function removeFixtureEvents(tx: Tx, ids: Record<string, string[]>) {
  const eventIds = ids.events ?? [];
  if (eventIds.length === 0) return;
  await tx.delete(feeAssignments).where(inArray(feeAssignments.eventId, eventIds));
  await tx.delete(feeTiers).where(inArray(feeTiers.eventId, eventIds));
  await tx.delete(eventRequirementCompletions).where(inArray(eventRequirementCompletions.eventId, eventIds));
  await tx.delete(eventRequirements).where(inArray(eventRequirements.eventId, eventIds));
  await tx.delete(campParticipationDetails).where(inArray(campParticipationDetails.eventId, eventIds));
  await tx.delete(shiftSignups).where(inArray(shiftSignups.eventId, eventIds));
  await tx.delete(shifts).where(inArray(shifts.eventId, eventIds));
  await tx.delete(eventParticipations).where(inArray(eventParticipations.eventId, eventIds));
  await tx.delete(events).where(and(inArray(events.id, eventIds), inArray(events.orgId, ids.organizations ?? [])));
}

async function main() {
  if (!apply) {
    process.stdout.write(
      `${JSON.stringify({ mode: "dry-run", projectRef, anchorDate, organizationCount: fixture.organizations.length, eventCount: fixture.events.length, profileCount: fixture.profiles.length })}\n`,
    );
    return;
  }

  const [existingManifest] = await dbAdmin
    .select()
    .from(demoFixtureManifests)
    .where(eq(demoFixtureManifests.fixtureKey, EVENTS_DEMO_FIXTURE_KEY))
    .limit(1);
  if (existingManifest && existingManifest.projectRef !== projectRef) {
    throw new Error("Existing fixture manifest belongs to a different Supabase project");
  }
  const expectedOwnedIdsWithoutAuth = ownedIds([]);
  if (existingManifest && !equalOwnedIds(existingManifest.ownedIds, expectedOwnedIdsWithoutAuth, false)) {
    throw new Error("Existing fixture manifest contains unexpected owned IDs; refusing to adopt or remove records");
  }
  if (reset && !existingManifest) {
    throw new Error("Reset requires a fixture manifest in the currently marked demo project");
  }

  const authUsers = await resolveAuthUsers();
  const ids = ownedIds([authUsers.organizer, authUsers.volunteer]);
  if (existingManifest && !equalOwnedIds(existingManifest.ownedIds, ids)) {
    throw new Error("Configured demo identities do not match the existing fixture manifest; refusing to relink users");
  }
  if (reset) {
    if (!existingManifest || existingManifest.projectRef !== projectRef) {
      throw new Error("Reset requires a fixture manifest in the currently marked demo project");
    }
  }

  const existingOrganizations = await dbAdmin
    .select({ id: organizations.id, slug: organizations.slug })
    .from(organizations)
    .where(inArray(organizations.id, ids.organizations));
  for (const row of existingOrganizations) {
    const expected = fixture.organizations.find((org) => fixtureUuid(`organization:${org.key}`) === row.id);
    if (!expected || row.slug !== expected.slug)
      throw new Error("Refusing to adopt a non-demo organization with a fixture ID");
  }
  const existingProfiles = await dbAdmin
    .select({ id: profiles.id, orgId: profiles.orgId, isTestAccount: profiles.isTestAccount })
    .from(profiles)
    .where(inArray(profiles.id, ids.profiles));
  for (const row of existingProfiles) {
    const expected = fixture.profiles.find((profile) => fixtureUuid(`profile:${profile.key}`) === row.id);
    if (!expected || row.orgId !== fixtureUuid(`organization:${expected.orgKey}`) || row.isTestAccount !== true) {
      throw new Error("Refusing to adopt a non-demo profile with a fixture ID");
    }
  }
  const existingEvents = await dbAdmin
    .select({ id: events.id, orgId: events.orgId, slug: events.slug })
    .from(events)
    .where(inArray(events.id, ids.events));
  for (const row of existingEvents) {
    const expected = fixture.events.find((event) => fixtureUuid(`event:${event.key}`) === row.id);
    if (!expected || row.orgId !== fixtureUuid(`organization:${expected.orgKey}`) || row.slug !== expected.slug) {
      throw new Error("Refusing to adopt a non-demo event with a fixture ID");
    }
  }

  await dbAdmin.transaction(async (tx) => {
    if (reset) await removeFixtureEvents(tx, ids);
    const organizationIds: Record<string, string> = {};
    for (const org of fixture.organizations) {
      const id = fixtureUuid(`organization:${org.key}`);
      organizationIds[org.key] = id;
      const featureAbility = buildPresetFeatures(org.preset);
      const features = featureAbility.rules.reduce<Record<string, boolean>>((acc, rule) => {
        acc[rule.subject as string] = !rule.inverted;
        return acc;
      }, {});
      await tx
        .insert(organizations)
        .values({
          id,
          name: org.name,
          slug: org.slug,
          preset: org.preset,
          features,
          plan: "free",
          ownerSupabaseUserId: authUsers.organizer,
          contactEmail: requiredEnv("PLAYAOS_DEMO_ORGANIZER_EMAIL"),
        })
        .onConflictDoUpdate({
          target: organizations.id,
          set: {
            name: org.name,
            preset: org.preset,
            features,
            plan: "free",
            ownerSupabaseUserId: authUsers.organizer,
            contactEmail: requiredEnv("PLAYAOS_DEMO_ORGANIZER_EMAIL"),
          },
        });
      const [ability] = await tx
        .select({ role: orgAbilities.role })
        .from(orgAbilities)
        .where(eq(orgAbilities.orgId, id))
        .limit(1);
      if (!ability) await seedOrgAbilities(id, tx);
    }

    const profileIds: Record<string, string> = {};
    const authByPersona = { organizer: authUsers.organizer, volunteer: authUsers.volunteer };
    for (const profile of fixture.profiles) {
      const id = fixtureUuid(`profile:${profile.key}`);
      profileIds[profile.key] = id;
      const persona = profile.authPersona;
      const authUserId = persona ? authByPersona[persona] : null;
      const email = persona ? requiredEnv(`PLAYAOS_DEMO_${persona.toUpperCase()}_EMAIL`).trim().toLowerCase() : null;
      const referralCode = id.replace(/-/g, "").slice(0, 12);
      await tx
        .insert(profiles)
        .values({
          id,
          orgId: fixtureValue(organizationIds, profile.orgKey),
          supabaseUserId: authUserId,
          email,
          firstName: profile.firstName,
          lastName: profile.lastName,
          role: profile.role,
          status: "active",
          referralCode,
          isTestAccount: true,
        })
        .onConflictDoUpdate({
          target: profiles.id,
          set: {
            orgId: fixtureValue(organizationIds, profile.orgKey),
            supabaseUserId: authUserId,
            email,
            firstName: profile.firstName,
            lastName: profile.lastName,
            role: profile.role,
            status: "active",
            isTestAccount: true,
          },
        });
    }

    const participationIds: Record<string, string> = {};
    const eventRows = fixture.events.map((event) => ({ ...event, id: fixtureUuid(`event:${event.key}`) }));
    for (const event of eventRows) {
      const orgId = fixtureValue(organizationIds, event.orgKey);
      await tx
        .insert(events)
        .values({
          id: event.id,
          orgId,
          slug: event.slug,
          name: event.name,
          description:
            event.orgKey === "harbor"
              ? "A fictional community event for the PlayaOS sales demo."
              : "A fictional event edition for the PlayaOS sales demo.",
          location: event.orgKey === "harbor" ? "Riverton, New York" : "Demo location; no festival schedule implied",
          status: "published",
          startDate: event.startDate,
          endDate: event.endDate,
          timezone: event.timezone,
          registrationMode: "open",
          preset: event.preset,
          featureOverrides: event.key === "camp-love-burn" ? { BikeRentals: true } : {},
          publishedAt: `${anchorDate}T12:00:00.000Z`,
        })
        .onConflictDoUpdate({
          target: events.id,
          set: {
            name: event.name,
            description:
              event.orgKey === "harbor"
                ? "A fictional community event for the PlayaOS sales demo."
                : "A fictional event edition for the PlayaOS sales demo.",
            location: event.orgKey === "harbor" ? "Riverton, New York" : "Demo location; no festival schedule implied",
            status: "published",
            startDate: event.startDate,
            endDate: event.endDate,
            timezone: event.timezone,
            registrationMode: "open",
            preset: event.preset,
            featureOverrides: event.key === "camp-love-burn" ? { BikeRentals: true } : {},
          },
        });

      for (const participantKey of event.participantKeys) {
        const profileId = profileIds[participantKey];
        if (!profileId) throw new Error(`Missing synthetic participant profile ${participantKey}`);
        const participationId = fixtureUuid(`participation:${event.key}:${participantKey}`);
        participationIds[`${event.key}:${participantKey}`] = participationId;
        await tx
          .insert(eventParticipations)
          .values({
            id: participationId,
            orgId,
            eventId: event.id,
            profileId,
            status: "confirmed",
            attendanceResponse: "attending",
          })
          .onConflictDoUpdate({
            target: eventParticipations.id,
            set: { status: "confirmed", attendanceResponse: "attending" },
          });
      }

      if (event.orgKey === "harbor") {
        const requirementId = fixtureUuid(`requirement:${event.key}:orientation`);
        await tx
          .insert(eventRequirements)
          .values({
            id: requirementId,
            orgId,
            eventId: event.id,
            title: "Event orientation acknowledgment",
            description: "I reviewed the event's arrival, safety and volunteer information.",
            required: true,
            completionMode: "self_attest",
            templateVersion: 1,
          })
          .onConflictDoUpdate({
            target: eventRequirements.id,
            set: {
              title: "Event orientation acknowledgment",
              required: true,
              completionMode: "self_attest",
              templateVersion: 1,
            },
          });
        for (const participantKey of event.completedRequirementKeys) {
          const profileId = fixtureValue(profileIds, participantKey);
          await tx
            .insert(eventRequirementCompletions)
            .values({
              id: fixtureUuid(`completion:${event.key}:${participantKey}:orientation`),
              orgId,
              eventId: event.id,
              requirementId,
              profileId,
              completedByProfileId: profileId,
              requirementVersion: 1,
              completedAt: `${anchorDate}T12:00:00.000Z`,
            })
            .onConflictDoUpdate({
              target: eventRequirementCompletions.id,
              set: { requirementId, completedByProfileId: profileId, requirementVersion: 1 },
            });
        }
      } else {
        const participationId = fixtureValue(participationIds, `${event.key}:camp-shared-volunteer`);
        await tx
          .insert(campParticipationDetails)
          .values({
            orgId,
            eventId: event.id,
            participationId,
            isBuildCrew: event.key === "camp-burning-man",
            isStrikeCrew: event.key === "camp-burning-flipside",
            wantsBikeRental: event.key === "camp-love-burn",
            ticketNotes: `Synthetic ${event.name.replace(" (Demo)", "")} details; no real ticket data.`,
          })
          .onConflictDoUpdate({
            target: [
              campParticipationDetails.orgId,
              campParticipationDetails.eventId,
              campParticipationDetails.participationId,
            ],
            set: {
              isBuildCrew: event.key === "camp-burning-man",
              isStrikeCrew: event.key === "camp-burning-flipside",
              wantsBikeRental: event.key === "camp-love-burn",
              ticketNotes: `Synthetic ${event.name.replace(" (Demo)", "")} details; no real ticket data.`,
            },
          });
        const feeTierId = fixtureUuid(`fee-tier:${event.key}`);
        const feeAssignmentId = fixtureUuid(`fee-assignment:${event.key}`);
        const sharedProfileId = fixtureValue(profileIds, "camp-shared-volunteer");
        const campOrganizerProfileId = fixtureValue(profileIds, "camp-organizer");
        await tx
          .insert(feeTiers)
          .values({
            id: feeTierId,
            orgId,
            eventId: event.id,
            name: "demo-member",
            displayName: "Demo member contribution",
            amount: String(50 + eventRows.indexOf(event) * 25),
            isActive: true,
          })
          .onConflictDoUpdate({
            target: feeTiers.id,
            set: {
              displayName: "Demo member contribution",
              amount: String(50 + eventRows.indexOf(event) * 25),
              isActive: true,
            },
          });
        await tx
          .insert(feeAssignments)
          .values({
            id: feeAssignmentId,
            orgId,
            eventId: event.id,
            userId: sharedProfileId,
            feeTierId,
            assignedBy: campOrganizerProfileId,
            feeType: "base",
          })
          .onConflictDoUpdate({
            target: feeAssignments.id,
            set: { feeTierId, assignedBy: campOrganizerProfileId, feeType: "base" },
          });
      }

      if (event.shiftSlots > 0) {
        const shiftTypeId = fixtureUuid(`shift-type:${event.key}:volunteer`);
        const shiftId = fixtureUuid(`shift:${event.key}:volunteer`);
        await tx
          .insert(shiftTypes)
          .values({ id: shiftTypeId, orgId, name: "Community volunteer", description: "A synthetic demo shift" })
          .onConflictDoUpdate({
            target: shiftTypes.id,
            set: { name: "Community volunteer", description: "A synthetic demo shift" },
          });
        await tx
          .insert(shifts)
          .values({
            id: shiftId,
            orgId,
            eventId: event.id,
            shiftTypeId,
            shiftDate: event.startDate,
            startTime: "09:00",
            endTime: "11:00",
            year: new Date(`${event.startDate}T00:00:00.000Z`).getUTCFullYear(),
            maxSlots: event.shiftSlots,
            requiredWorkers: event.shiftSlots,
            isPublished: true,
          })
          .onConflictDoUpdate({
            target: shifts.id,
            set: {
              eventId: event.id,
              shiftDate: event.startDate,
              year: new Date(`${event.startDate}T00:00:00.000Z`).getUTCFullYear(),
              maxSlots: event.shiftSlots,
              isPublished: true,
            },
          });
        for (const participantKey of event.shiftSignupKeys) {
          const profileId = fixtureValue(profileIds, participantKey);
          await tx
            .insert(shiftSignups)
            .values({
              id: fixtureUuid(`shift-signup:${event.key}:${participantKey}`),
              orgId,
              eventId: event.id,
              shiftId,
              userId: profileId,
              signedUpByUserId: profileId,
              status: "confirmed",
              role: "volunteer",
            })
            .onConflictDoUpdate({
              target: shiftSignups.id,
              set: { status: "confirmed", role: "volunteer", canceledAt: null, waitlistedAt: null },
            });
        }
      }
    }

    const manifests = ownedIds([authUsers.organizer, authUsers.volunteer]);
    await tx
      .insert(demoFixtureManifests)
      .values({
        fixtureKey: EVENTS_DEMO_FIXTURE_KEY,
        version: EVENTS_DEMO_FIXTURE_VERSION,
        projectRef,
        ownedIds: manifests,
        baseline: baseline(),
      })
      .onConflictDoUpdate({
        target: demoFixtureManifests.fixtureKey,
        set: {
          version: EVENTS_DEMO_FIXTURE_VERSION,
          projectRef,
          ownedIds: manifests,
          baseline: baseline(),
          updatedAt: new Date().toISOString(),
        },
      });
  });

  process.stdout.write(
    `${JSON.stringify({ mode: reset ? "reset" : "seed", projectRef, fixtureKey: EVENTS_DEMO_FIXTURE_KEY, anchorDate, organizationCount: fixture.organizations.length, eventCount: fixture.events.length, profileCount: fixture.profiles.length, authIdentitiesPreserved: 2 })}\n`,
  );
}

await main();
