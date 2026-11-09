// @vitest-environment node

import * as schema from "@playa-os/db/schema";
import { applications } from "@playa-os/db/schema";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { randomUUID } from "node:crypto";

const email = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));
vi.mock("../email/client", () => ({ sendEmail: email.send, sendBulkEmails: vi.fn() }));
vi.mock("../notifications/push", () => ({ sendPush: vi.fn().mockResolvedValue(undefined) }));

/**
 * Invitation recovery on an archived event, on an isolated local Postgres (playa-0i3qp.11.2.33).
 *
 * Phase 1 of the invite workflow refuses an archived event before it sends. A retry of an
 * invitation the provider already accepted, whose record step failed, must still be recorded:
 * the email is out. It must not send again.
 *
 * An interviewer reassignment that rebooks a confirmed interview sends an invitation the same way,
 * so it takes the same exemption, and a fresh reassignment is refused like a fresh invite.
 */
const databaseUrl = process.env.DATABASE_URL;
const requested = process.env.REQUIRE_EVENT_ARCHIVE_WRITE_TESTS === "1";
const localDatabase = (() => {
  try {
    return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(databaseUrl ?? "").hostname);
  } catch {
    return false;
  }
})();
if (requested && (!databaseUrl || !localDatabase)) {
  throw new Error("Set REQUIRE_EVENT_ARCHIVE_WRITE_TESTS=1 only with an isolated local Supabase database");
}
const enabled = requested && !!databaseUrl && localDatabase;
const client = enabled && databaseUrl ? postgres(databaseUrl, { max: 4, prepare: false }) : null;
const db = client ? drizzle(client, { schema }) : null;

const { runApplicationWorkflow } = await import("./workflow");
const { invitationOperationKey } = await import("./delivery-receipt");

const YEAR = 2040;
const ids = {
  org: randomUUID(),
  event: randomUUID(),
  admin: randomUUID(),
  otherAdmin: randomUUID(),
  applicant: randomUUID(),
  application: randomUUID(),
  bookedApplicant: randomUUID(),
  bookedApplication: randomUUID(),
  bookingLink: randomUUID(),
  booking: randomUUID(),
};

function sql() {
  if (!client) throw new Error("DATABASE_URL must point at an isolated local Supabase database");
  return client;
}

/** The operation key phase 1 derives for an invite of the application as it stands. */
async function inviteKey() {
  if (!db) throw new Error("no database");
  const [app] = await db.select().from(applications).where(eq(applications.id, ids.application));
  if (!app) throw new Error("application missing");
  return invitationOperationKey([ids.org, ids.application, app.updatedAt, app.status, "invite", null]);
}

/** The operation key phase 1 derives for reassigning the booked application to the other admin. */
async function reassignKey() {
  if (!db) throw new Error("no database");
  const [app] = await db.select().from(applications).where(eq(applications.id, ids.bookedApplication));
  if (!app) throw new Error("application missing");
  return invitationOperationKey([
    ids.org,
    ids.bookedApplication,
    app.updatedAt,
    app.status,
    "assign_interviewer",
    ids.otherAdmin,
  ]);
}

async function applicationRow(id = ids.application) {
  const [row] = await sql()<{ status: string; assigned_interviewer_id: string | null }[]>`
    SELECT status, assigned_interviewer_id FROM public.applications WHERE id = ${id}`;
  return row;
}

async function bookingStatus() {
  const [row] = await sql()<{ status: string }[]>`
    SELECT status FROM public.interview_bookings WHERE id = ${ids.booking}`;
  return row?.status;
}

function reassign() {
  return runApplicationWorkflow({
    orgId: ids.org,
    applicationId: ids.bookedApplication,
    actorProfileId: ids.admin,
    operation: { action: "assign_interviewer", interviewerId: ids.otherAdmin },
  });
}

describe.skipIf(!enabled)("invitation recovery on an archived event (playa-0i3qp.11.2.33)", () => {
  beforeAll(async () => {
    await sql().begin(async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug, preset)
        VALUES (${ids.org}, 'Invite Recovery Camp', ${`invite-recovery-${ids.org}`}, 'theme_camp')`;
      await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status, first_name, last_name, email) VALUES
        (${ids.admin}, ${ids.org}, ${ids.admin.slice(0, 8)}, 'admin', 'active', 'Admin', 'User', ${`admin-${ids.org}@example.test`}),
        (${ids.applicant}, ${ids.org}, ${ids.applicant.slice(0, 8)}, 'applicant', 'pending', 'Applicant', 'Person',
          ${`applicant-${ids.org}@example.test`}),
        (${ids.otherAdmin}, ${ids.org}, ${ids.otherAdmin.slice(0, 8)}, 'admin', 'active', 'Other', 'Admin',
          ${`other-admin-${ids.org}@example.test`}),
        (${ids.bookedApplicant}, ${ids.org}, ${ids.bookedApplicant.slice(0, 8)}, 'applicant', 'interview_scheduled',
          'Booked', 'Person', ${`booked-${ids.org}@example.test`})`;
      await tx`INSERT INTO public.interviewers (user_id, org_id, is_active, scheduling_type, external_scheduling_url)
        VALUES (${ids.admin}, ${ids.org}, true, 'external', 'https://schedule.example.test/admin'),
          (${ids.otherAdmin}, ${ids.org}, true, 'external', 'https://schedule.example.test/other')`;
      await tx`INSERT INTO public.events (id, org_id, slug, name, status, start_date, end_date, timezone, preset)
        VALUES (${ids.event}, ${ids.org}, 'invite-recovery', 'Invite Recovery', 'published',
          ${`${YEAR}-08-25`}, ${`${YEAR}-09-02`}, 'America/Denver', 'theme_camp')`;
      await tx`INSERT INTO public.applications
          (id, org_id, user_id, year, event_id, status, agrees_to_principles, assigned_interviewer_id)
        VALUES (${ids.application}, ${ids.org}, ${ids.applicant}, ${YEAR}, ${ids.event}, 'pending', true, ${ids.admin}),
          (${ids.bookedApplication}, ${ids.org}, ${ids.bookedApplicant}, ${YEAR}, ${ids.event}, 'interview_scheduled',
            true, ${ids.admin})`;
      await tx`INSERT INTO public.booking_links (id, org_id, slug)
        VALUES (${ids.bookingLink}, ${ids.org}, ${`invite-recovery-${ids.org}`})`;
      await tx`INSERT INTO public.interview_bookings
          (id, booking_link_id, application_id, interviewer_id, candidate_name, candidate_email, candidate_timezone,
            starts_at, ends_at, status, org_id)
        VALUES (${ids.booking}, ${ids.bookingLink}, ${ids.bookedApplication},
          (SELECT id FROM public.interviewers WHERE user_id = ${ids.admin} AND org_id = ${ids.org}), 'Booked Person',
          ${`booked-${ids.org}@example.test`}, 'UTC', now() + interval '1 day', now() + interval '1 day 45 minutes',
          'confirmed', ${ids.org})`;
      // Archived after the application was created, as an archive between the send and the retry.
      await tx`UPDATE public.events SET status = 'archived' WHERE id = ${ids.event}`;
    });
  });

  beforeEach(async () => {
    email.send.mockReset().mockResolvedValue({ success: true, id: "provider-message" });
    await sql()`DELETE FROM public.application_workflow_deliveries WHERE org_id = ${ids.org}`;
  });

  afterAll(async () => {
    if (!client) return;
    await client.begin(async (tx) => {
      await tx`DELETE FROM public.application_workflow_deliveries WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.application_audit_logs WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.interview_bookings WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.booking_links WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.interviewers WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.applications WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.events WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.profiles WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.organizations WHERE id = ${ids.org}`;
    });
    await client.end();
  });

  it("refuses a fresh invite on an archived event and sends nothing", async () => {
    await expect(
      runApplicationWorkflow({
        orgId: ids.org,
        applicationId: ids.application,
        actorProfileId: ids.admin,
        operation: { action: "invite" },
      }),
    ).rejects.toMatchObject({ code: "event_read_only" });

    expect(email.send).not.toHaveBeenCalled();
    expect((await applicationRow())?.status).toBe("pending");
  });

  it("records an accepted, unrecorded invitation without sending it again", async () => {
    // Arrange: the provider accepted this operation's invitation; its record step never ran.
    await sql()`INSERT INTO public.application_workflow_deliveries
        (operation_key, org_id, application_id, status, provider_message_id, interviewer_id)
      VALUES (${await inviteKey()}, ${ids.org}, ${ids.application}, 'accepted', 'provider-message', ${ids.admin})`;

    // Act: the retry.
    await runApplicationWorkflow({
      orgId: ids.org,
      applicationId: ids.application,
      actorProfileId: ids.admin,
      operation: { action: "invite" },
    });

    // Assert
    expect(email.send).not.toHaveBeenCalled();
    expect(await applicationRow()).toEqual({ status: "invite_sent", assigned_interviewer_id: ids.admin });
  });

  it("refuses a fresh reassignment that would rebook on an archived event and sends nothing", async () => {
    await expect(reassign()).rejects.toMatchObject({ code: "event_read_only" });

    expect(email.send).not.toHaveBeenCalled();
    expect(await bookingStatus()).toBe("confirmed");
    expect(await applicationRow(ids.bookedApplication)).toEqual({
      status: "interview_scheduled",
      assigned_interviewer_id: ids.admin,
    });
  });

  it("records an accepted, unrecorded rebook invitation without sending it again", async () => {
    // Arrange: the provider accepted the rebook invitation; its record step never ran.
    await sql()`INSERT INTO public.application_workflow_deliveries
        (operation_key, org_id, application_id, status, provider_message_id, interviewer_id)
      VALUES (${await reassignKey()}, ${ids.org}, ${ids.bookedApplication}, 'accepted', 'provider-message',
        ${ids.otherAdmin})`;

    // Act: the retry.
    await reassign();

    // Assert: recorded as the rebook it was: the old booking cancelled, the new interviewer assigned.
    // The applicant's invitation is not sent again; the only email is the new interviewer's
    // assignment notice, which follows a recorded reassignment.
    expect(email.send.mock.calls.map(([message]) => message.emailType)).toEqual(["interviewer_assigned"]);
    expect(email.send).toHaveBeenCalledWith(
      expect.objectContaining({ to: `other-admin-${ids.org}@example.test`, emailType: "interviewer_assigned" }),
    );
    expect(await bookingStatus()).toBe("cancelled");
    expect(await applicationRow(ids.bookedApplication)).toEqual({
      status: "invite_sent",
      assigned_interviewer_id: ids.otherAdmin,
    });
  });
});
