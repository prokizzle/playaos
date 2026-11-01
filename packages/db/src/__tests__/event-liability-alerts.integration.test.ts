// @vitest-environment node

import postgres from "postgres";
import { afterAll, describe, expect, it } from "vitest";

import { getEventLiabilityAlerts } from "../queries/event-reports";
import { randomUUID } from "node:crypto";

const databaseUrl = process.env.DATABASE_URL;
const requested = process.env.REQUIRE_EVENT_LIABILITY_ALERT_TESTS === "1";
const localDatabase = (() => {
  try {
    return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(databaseUrl ?? "").hostname);
  } catch {
    return false;
  }
})();
if (requested && (!databaseUrl || !localDatabase)) {
  throw new Error("Set REQUIRE_EVENT_LIABILITY_ALERT_TESTS=1 only with an isolated local Supabase database");
}
const client = requested && databaseUrl && localDatabase ? postgres(databaseUrl, { max: 2, prepare: false }) : null;
const ids = {
  org: randomUUID(),
  otherOrg: randomUUID(),
  mainEvent: randomUUID(),
  regionalEvent: randomUUID(),
  unpublishedEvent: randomUUID(),
  waiverEvent: randomUUID(),
  applicationSignatureEvent: randomUUID(),
  otherEvent: randomUUID(),
  arrivingMember: randomUUID(),
  unpublishedOnlyMember: randomUUID(),
  waiverOnlyMember: randomUUID(),
  applicationSignedMember: randomUUID(),
  signedMember: randomUUID(),
  pendingMember: randomUUID(),
  notAttendingMember: randomUUID(),
  regionalMember: randomUUID(),
  otherOrgMember: randomUUID(),
  mainUnsignedDocument: randomUUID(),
  mainSignedDocument: randomUUID(),
  applicationSignedDocument: randomUUID(),
  regionalDocument: randomUUID(),
  otherOrgDocument: randomUUID(),
  unpublishedDocument: randomUUID(),
  waiverDocument: randomUUID(),
  signedUnsignedDocument: randomUUID(),
  signedSecondDocument: randomUUID(),
  application: randomUUID(),
  applicationSignature: randomUUID(),
};

describe.skipIf(!client)("event liability alert projection", () => {
  afterAll(async () => {
    if (!client) return;
    await client.begin(async (tx) => {
      await tx`DELETE FROM public.document_signatures WHERE org_id IN (${ids.org}, ${ids.otherOrg})`;
      await tx`DELETE FROM public.applications WHERE org_id IN (${ids.org}, ${ids.otherOrg})`;
      await tx`DELETE FROM public.event_participations WHERE org_id IN (${ids.org}, ${ids.otherOrg})`;
      await tx`DELETE FROM public.documents WHERE org_id IN (${ids.org}, ${ids.otherOrg})`;
      await tx`DELETE FROM public.profiles WHERE org_id IN (${ids.org}, ${ids.otherOrg})`;
      await tx`DELETE FROM public.events WHERE org_id IN (${ids.org}, ${ids.otherOrg})`;
      await tx`DELETE FROM public.organizations WHERE id IN (${ids.org}, ${ids.otherOrg})`;
    });
    await client.end();
  });

  it("reports only missing required signatures for confirmed attending participants in the selected event", async () => {
    if (!client) throw new Error("DATABASE_URL must point at an isolated migration test database");
    await client.begin(async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug) VALUES
        (${ids.org}, 'Synthetic Liability Org', ${`event-liability-${ids.org}`}),
        (${ids.otherOrg}, 'Synthetic Other Liability Org', ${`event-liability-other-${ids.otherOrg}`})`;
      await tx`INSERT INTO public.events (id, org_id, slug, name, status, start_date, end_date, timezone) VALUES
        (${ids.mainEvent}, ${ids.org}, 'main-event', 'Main Event', 'published', CURRENT_DATE - 1, CURRENT_DATE + 3, 'Pacific/Pago_Pago'),
        (${ids.regionalEvent}, ${ids.org}, 'regional-event', 'Regional Event', 'published', CURRENT_DATE, CURRENT_DATE + 3, 'UTC'),
        (${ids.unpublishedEvent}, ${ids.org}, 'unpublished-event', 'Unpublished Event', 'published', CURRENT_DATE, CURRENT_DATE + 3, 'UTC'),
        (${ids.waiverEvent}, ${ids.org}, 'waiver-event', 'Waiver Event', 'published', CURRENT_DATE, CURRENT_DATE + 3, 'UTC'),
        (${ids.applicationSignatureEvent}, ${ids.org}, 'application-signature-event', 'Application Signature Event', 'published', CURRENT_DATE, CURRENT_DATE + 3, 'UTC'),
        (${ids.otherEvent}, ${ids.otherOrg}, 'other-event', 'Other Event', 'published', CURRENT_DATE, CURRENT_DATE + 3, 'UTC')`;
      await tx`INSERT INTO public.profiles
        (id, org_id, referral_code, email, first_name, role, status) VALUES
        (${ids.arrivingMember}, ${ids.org}, ${ids.arrivingMember.slice(0, 12)}, ${`${ids.arrivingMember}@events.invalid`}, 'Arriving', 'member', 'active'),
        (${ids.unpublishedOnlyMember}, ${ids.org}, ${ids.unpublishedOnlyMember.slice(0, 12)}, ${`${ids.unpublishedOnlyMember}@events.invalid`}, 'Unpublished', 'member', 'active'),
        (${ids.waiverOnlyMember}, ${ids.org}, ${ids.waiverOnlyMember.slice(0, 12)}, ${`${ids.waiverOnlyMember}@events.invalid`}, 'Waiver', 'member', 'active'),
        (${ids.applicationSignedMember}, ${ids.org}, ${ids.applicationSignedMember.slice(0, 12)}, ${`${ids.applicationSignedMember}@events.invalid`}, 'Application Signed', 'member', 'active'),
        (${ids.signedMember}, ${ids.org}, ${ids.signedMember.slice(0, 12)}, ${`${ids.signedMember}@events.invalid`}, 'Signed', 'member', 'active'),
        (${ids.pendingMember}, ${ids.org}, ${ids.pendingMember.slice(0, 12)}, ${`${ids.pendingMember}@events.invalid`}, 'Pending', 'member', 'active'),
        (${ids.notAttendingMember}, ${ids.org}, ${ids.notAttendingMember.slice(0, 12)}, ${`${ids.notAttendingMember}@events.invalid`}, 'Not Attending', 'member', 'active'),
        (${ids.regionalMember}, ${ids.org}, ${ids.regionalMember.slice(0, 12)}, ${`${ids.regionalMember}@events.invalid`}, 'Regional', 'member', 'active'),
        (${ids.otherOrgMember}, ${ids.otherOrg}, ${ids.otherOrgMember.slice(0, 12)}, ${`${ids.otherOrgMember}@events.invalid`}, 'Other Org', 'member', 'active')`;
      await tx`INSERT INTO public.event_participations
        (org_id, event_id, profile_id, status, attendance_response, arrival_date) VALUES
        (${ids.org}, ${ids.mainEvent}, ${ids.arrivingMember}, 'confirmed', 'attending', (CURRENT_TIMESTAMP AT TIME ZONE 'Pacific/Pago_Pago')::date),
        (${ids.org}, ${ids.unpublishedEvent}, ${ids.unpublishedOnlyMember}, 'confirmed', 'attending', CURRENT_DATE),
        (${ids.org}, ${ids.waiverEvent}, ${ids.waiverOnlyMember}, 'confirmed', 'attending', CURRENT_DATE),
        (${ids.org}, ${ids.applicationSignatureEvent}, ${ids.applicationSignedMember}, 'confirmed', 'attending', CURRENT_DATE),
        (${ids.org}, ${ids.mainEvent}, ${ids.signedMember}, 'confirmed', 'attending', (CURRENT_TIMESTAMP AT TIME ZONE 'Pacific/Pago_Pago')::date + 1),
        (${ids.org}, ${ids.mainEvent}, ${ids.pendingMember}, 'pending', 'attending', CURRENT_DATE),
        (${ids.org}, ${ids.mainEvent}, ${ids.notAttendingMember}, 'confirmed', 'not_attending', CURRENT_DATE),
        (${ids.org}, ${ids.regionalEvent}, ${ids.regionalMember}, 'confirmed', 'attending', CURRENT_DATE + 1),
        (${ids.otherOrg}, ${ids.otherEvent}, ${ids.otherOrgMember}, 'confirmed', 'attending', CURRENT_DATE)`;
      await tx`INSERT INTO public.documents
        (id, org_id, event_id, name, document_type, year, is_active, published_at) VALUES
        (${ids.mainUnsignedDocument}, ${ids.org}, ${ids.mainEvent}, 'Main waiver outstanding', 'required', 2037, true, now()),
        (${ids.mainSignedDocument}, ${ids.org}, ${ids.mainEvent}, 'Main waiver signed', 'required', 2037, true, now()),
        (${ids.applicationSignedDocument}, ${ids.org}, ${ids.applicationSignatureEvent}, 'Application signed waiver', 'waiver', 2037, true, now()),
        (${ids.regionalDocument}, ${ids.org}, ${ids.regionalEvent}, 'Regional waiver', 'required', 2037, true, now()),
        (${ids.otherOrgDocument}, ${ids.otherOrg}, ${ids.otherEvent}, 'Other org waiver', 'required', 2037, true, now()),
        (${ids.unpublishedDocument}, ${ids.org}, ${ids.unpublishedEvent}, 'Unpublished waiver', 'required', 2037, true, NULL),
        (${ids.waiverDocument}, ${ids.org}, ${ids.waiverEvent}, 'Event waiver', 'waiver', 2037, true, now())`;
      await tx`INSERT INTO public.document_signatures
        (id, org_id, document_id, user_id, signature_type, signed_content) VALUES
        (${ids.signedUnsignedDocument}, ${ids.org}, ${ids.mainUnsignedDocument}, ${ids.signedMember}, 'checkbox', '{"accepted":true}'),
        (${ids.signedSecondDocument}, ${ids.org}, ${ids.mainSignedDocument}, ${ids.signedMember}, 'checkbox', '{"accepted":true}')`;
      await tx`INSERT INTO public.applications (id, org_id, event_id, year, user_id)
        VALUES (${ids.application}, ${ids.org}, ${ids.applicationSignatureEvent}, 2037, ${ids.applicationSignedMember})`;
      await tx`INSERT INTO public.document_signatures
        (id, org_id, event_id, document_id, application_id, user_id, signature_type, signed_content)
        VALUES (${ids.applicationSignature}, ${ids.org}, ${ids.applicationSignatureEvent}, ${ids.applicationSignedDocument},
          ${ids.application}, NULL, 'checkbox', '{"accepted":true}')`;
    });

    await expect(getEventLiabilityAlerts(ids.org, ids.mainEvent)).resolves.toEqual([
      expect.objectContaining({
        orgId: ids.org,
        eventId: ids.mainEvent,
        profileId: ids.arrivingMember,
        daysUntilArrival: 0,
        urgency: "arriving_today",
        unsignedDocuments: ["Main waiver outstanding", "Main waiver signed"],
      }),
    ]);
    await expect(getEventLiabilityAlerts(ids.org, ids.regionalEvent)).resolves.toEqual([
      expect.objectContaining({
        eventId: ids.regionalEvent,
        profileId: ids.regionalMember,
        daysUntilArrival: 1,
        urgency: "arriving_tomorrow",
        unsignedDocuments: ["Regional waiver"],
      }),
    ]);
    await expect(getEventLiabilityAlerts(ids.org, ids.otherEvent)).resolves.toEqual([]);
    await expect(getEventLiabilityAlerts(ids.org, ids.unpublishedEvent)).resolves.toEqual([]);
    await expect(getEventLiabilityAlerts(ids.org, ids.waiverEvent)).resolves.toEqual([
      expect.objectContaining({
        eventId: ids.waiverEvent,
        profileId: ids.waiverOnlyMember,
        unsignedDocuments: ["Event waiver"],
      }),
    ]);
    await expect(getEventLiabilityAlerts(ids.org, ids.applicationSignatureEvent)).resolves.toEqual([]);

    await client.begin(async (tx) => {
      await tx`SET LOCAL TIME ZONE 'Pacific/Kiritimati'`;
      const [timezoneCheck] = await tx`
        SELECT CURRENT_DATE AS session_today,
          (CURRENT_TIMESTAMP AT TIME ZONE 'Pacific/Pago_Pago')::date AS event_today`;
      expect(timezoneCheck.event_today).not.toEqual(timezoneCheck.session_today);
      const [alert] = await tx`
        SELECT days_until_arrival, urgency
        FROM public.event_liability_alerts
        WHERE org_id = ${ids.org} AND event_id = ${ids.mainEvent} AND profile_id = ${ids.arrivingMember}`;
      expect(alert).toEqual({ days_until_arrival: 0, urgency: "arriving_today" });
    });

    const [grants] = await client`
      SELECT has_table_privilege('anon', 'public.event_liability_alerts', 'SELECT') AS anon_select,
        has_table_privilege('authenticated', 'public.event_liability_alerts', 'SELECT') AS authenticated_select,
        has_table_privilege('rls_client', 'public.event_liability_alerts', 'SELECT') AS rls_select,
        has_table_privilege('service_role', 'public.event_liability_alerts', 'SELECT') AS service_select`;
    expect(grants).toEqual({
      anon_select: false,
      authenticated_select: false,
      rls_select: false,
      service_select: true,
    });
  });
});
