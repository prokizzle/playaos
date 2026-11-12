import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { execute, getActiveYear } = vi.hoisted(() => ({ execute: vi.fn(), getActiveYear: vi.fn() }));
const status = vi.hoisted(() => ({
  loadEventCapabilityContext: vi.fn(),
  isEventCampLogisticsEnabled: vi.fn(),
  isEventKitchenEnabled: vi.fn(),
  listRequiredEventRequirements: vi.fn(),
  listEventRequirementCompletions: vi.fn(),
  listProfilesWithPriorAttendance: vi.fn(),
  loadEventComparisonYear: vi.fn(),
}));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: { execute } }));
vi.mock("../settings/camp-year-lifecycle-reads", () => ({ getActiveYear }));
vi.mock("../members/event-requirement-status", async (importOriginal) => ({
  // Keep the real first-timer / completion-version resolver; stub only the reads.
  resolveMemberEventRequirements: (await importOriginal<typeof import("../members/event-requirement-status")>())
    .resolveMemberEventRequirements,
  ...status,
}));

import { fetchAllMemberReadiness, fetchEventMemberReadiness, SHELTER_SETUP_LABEL } from "./bulk";

beforeEach(() => {
  execute.mockReset().mockResolvedValue([]);
  getActiveYear.mockReset().mockResolvedValue({ year: 2026 });
  status.loadEventCapabilityContext.mockReset().mockResolvedValue({ org: {}, event: { startDate: "2026-08-30" } });
  status.isEventCampLogisticsEnabled.mockReset().mockReturnValue(true);
  status.isEventKitchenEnabled.mockReset().mockReturnValue(true);
  status.listRequiredEventRequirements.mockReset().mockResolvedValue([]);
  status.listEventRequirementCompletions.mockReset().mockResolvedValue([]);
  status.listProfilesWithPriorAttendance.mockReset().mockResolvedValue(new Set());
  status.loadEventComparisonYear.mockReset().mockResolvedValue(2026);
});

it("bulk waiver readiness excludes signatures on unpublished waivers in the same camp year", async () => {
  await fetchAllMemberReadiness("org-1", 2026);
  const { sql, params } = new PgDialect().sqlToQuery(execute.mock.calls[0][0]);
  const waiverExists = sql.slice(sql.indexOf("EXISTS ("), sql.indexOf("AS has_signed_waiver"));
  expect(waiverExists).toContain("doc.published_at IS NOT NULL");
  expect(waiverExists).toContain("doc.is_active = true");
  expect(waiverExists).toContain("dsig.org_id =");
  expect(waiverExists).toContain("doc.org_id =");
  expect(waiverExists).toContain("doc.year =");
  expect(params).toEqual(expect.arrayContaining(["org-1", 2026]));
});

it("annual readiness reads the year it is given, never the active camp year (playa-0i3qp.11.4.8)", async () => {
  await fetchAllMemberReadiness("org-1", 2031);
  expect(getActiveYear).not.toHaveBeenCalled();
  const { params } = new PgDialect().sqlToQuery(execute.mock.calls[0][0]);
  expect(params).toContain(2031);
  expect(params).not.toContain(2026);
});

it("annual readiness reads only the year's annual documents, teams and shelters (playa-0i3qp.11.2.62)", async () => {
  await fetchAllMemberReadiness("org-1", 2026);
  const { sql } = new PgDialect().sqlToQuery(execute.mock.calls[0][0]);
  // ADR-132: an annual row is year = Y with no event; an event's rows of the same year stay out.
  expect(sql).toMatch(/doc\.year = \$\d+\s+AND doc\.event_id IS NULL/);
  expect(sql).toMatch(/t\.year = \$\d+ AND t\.event_id IS NULL/);
  expect(sql).toMatch(/s\.year = \$\d+\s+AND s\.event_id IS NULL/);
});

it("annual readiness reads dues paid flags for the given year, not the active-year view (playa-0i3qp.11.5.8)", async () => {
  await fetchAllMemberReadiness("org-1", 2025);
  const { sql, params } = new PgDialect().sqlToQuery(execute.mock.calls[0][0]);
  // member_dues_status only exposes the active camp year: joined for 2025 it matched no one.
  expect(sql).not.toMatch(/JOIN member_dues_status/);
  const dues = sql.slice(sql.indexOf("FROM public.dues_payments dp"), sql.indexOf(") ds ON true"));
  expect(dues).toContain("pay.payment_status = 'succeeded'");
  expect(dues).toContain("dp.refunded = false");
  expect(dues).toMatch(/dp\.year = \$\d+::int/);
  expect(params).toContain(2025);
});

it("event readiness scopes every source to the org and event, with no year selection", async () => {
  await fetchEventMemberReadiness("org-1", "event-1");
  expect(getActiveYear).not.toHaveBeenCalled();
  const { sql, params } = new PgDialect().sqlToQuery(execute.mock.calls[0][0]);
  expect(sql).not.toMatch(/\.year\s*=\s*\$/);
  expect(sql).not.toContain("member_camp_years");
  expect(sql).not.toMatch(/JOIN member_dues_status/);
  expect(sql).toContain("JOIN event_member_dues_status ds");
  expect(sql).toContain("FROM event_participations ep");
  expect(sql).toMatch(/ep\.org_id = \$\d+\s+AND ep\.event_id = \$\d+/);
  expect(sql).toMatch(/cpd\.org_id = \$\d+ AND cpd\.event_id = \$\d+ AND cpd\.participation_id = ep\.id/);
  expect(sql).toMatch(/ds\.org_id = \$\d+ AND ds\.event_id = \$\d+ AND ds\.user_id = p\.id/);
  expect(sql).toContain("doc.event_id =");
  expect(sql).toContain("s.event_id =");
  expect(sql).toContain("lcy.event_id =");
  expect(sql).toContain("COALESCE(ep.dietary_restrictions, p.dietary_restrictions) AS dietary_restrictions");
  expect(sql).toContain("ep.attendance_response IS DISTINCT FROM 'not_attending'");
  expect(params).toEqual(expect.arrayContaining(["org-1", "event-1", "confirmed", "pending"]));
});

it("event readiness maps rows through the shared gate checks", async () => {
  execute.mockResolvedValueOnce([
    {
      id: "p1",
      name: "Ada",
      email: "ada@example.com",
      role: "member",
      status: "active",
      phone: null,
      emergency_contact_name: null,
      emergency_contact_phone: null,
      dietary_restrictions: null,
      tshirt_size: null,
      transport_mode: null,
      arrival_date: null,
      departure_date: null,
      admin_title: null,
      whatsapp_joined_at: null,
      meownual_acknowledged_at: null,
      bike_rental_interest: null,
      has_paid_base_dues: false,
      has_paid_rv_dues: false,
      has_signed_waiver: false,
      rv_length_ft: null,
      rv_amperage: null,
      owns_rv_shelter: false,
      scheduling_type: null,
      external_scheduling_url: null,
      has_google_token: false,
    },
  ]);
  const [member] = await fetchEventMemberReadiness("org-1", "event-1");
  expect(member).toMatchObject({ id: "p1", email: "ada@example.com" });
  expect(member?.readinessPercent).toBeLessThan(100);
});

function eventSql() {
  return new PgDialect().sqlToQuery(execute.mock.calls[0][0]).sql;
}

function waiverExists() {
  const { sql, params } = new PgDialect().sqlToQuery(execute.mock.calls[0][0]);
  return { waiver: sql.slice(sql.indexOf("EXISTS ("), sql.indexOf("AS has_signed_waiver")), params };
}

it("event waiver readiness accepts its camp year's reusable waivers signed for this event by an applicant or participant", async () => {
  await fetchEventMemberReadiness("org-1", "event-1");
  const { waiver } = waiverExists();
  expect(waiver).toMatch(/dsig\.org_id = \$\d+/);
  expect(waiver).toMatch(/doc\.org_id = \$\d+/);
  // The member gate's rule: the event's waivers, plus its camp year's reusable ones for an applicant
  // or a member-visible participant (playa-0i3qp.11.106).
  expect(waiver).toMatch(
    /\(doc\.event_id = \$\d+ or \(doc\.event_id is null and doc\.year = coalesce\([\s\S]*?\) and \(exists \(select 1 from "applications" as gate_app where gate_app\.org_id = \$\d+ and gate_app\.event_id = \$\d+ and gate_app\.user_id = p\.id\) or exists \(select 1 from "event_participations" as gate_part where gate_part\.org_id = \$\d+ and gate_part\.event_id = \$\d+ and gate_part\.profile_id = p\.id and gate_part\.status in \(\$\d+, \$\d+, \$\d+, \$\d+\)\)\)\)\)/,
  );
  expect(waiver).toContain("ylcy.source_year");
});

it("event waiver readiness requires the signature itself to carry this event", async () => {
  await fetchEventMemberReadiness("org-1", "event-1");
  const { waiver, params } = waiverExists();
  const signatureEvent = /AND dsig\.event_id = \$(\d+)\s/.exec(waiver);
  expect(signatureEvent).not.toBeNull();
  expect(params[Number(signatureEvent?.[1]) - 1]).toBe("event-1");
  // A legacy year-scoped signature has event_id NULL; no branch may accept it for a new event,
  // even on a reusable (NULL-event) document.
  expect(waiver).not.toMatch(/dsig\.event_id IS NULL/);
});

it("event admin title matches teams linked to the event, with legacy year teams only for the year's sole mapped event", async () => {
  await fetchEventMemberReadiness("org-1", "event-1");
  const sql = eventSql();
  const titleJoin = sql.slice(sql.indexOf("AS admin_title\n"), sql.indexOf(") at ON true"));
  expect(titleJoin).toMatch(/t\.event_id = \$\d+/);
  expect(titleJoin).toMatch(/t\.event_id IS NULL AND exists/);
  expect(titleJoin).toMatch(/lcy\.source_year = t\.year/);
  // Only the year's sole camp-year mapping reads its legacy teams (playa-0i3qp.11.101).
  expect(titleJoin).toMatch(/lcy_other\.source_year = lcy\.source_year\s+and lcy_other\.event_id <> lcy\.event_id/);
  const applicable = sql.slice(sql.indexOf("FROM admin_teams et"), sql.indexOf("AS admin_teams_applicable"));
  expect(applicable).toMatch(/et\.event_id IS NULL AND exists/);
  expect(applicable).toMatch(/lcy\.source_year = et\.year/);
  expect(applicable).toContain("lcy_other.event_id <> lcy.event_id");
});

const adminRow = {
  id: "a1",
  name: "Admin",
  email: "admin@example.com",
  role: "admin",
  status: "active",
  phone: null,
  emergency_contact_name: null,
  emergency_contact_phone: null,
  dietary_restrictions: null,
  tshirt_size: null,
  transport_mode: null,
  arrival_date: null,
  departure_date: null,
  admin_title: null,
  whatsapp_joined_at: null,
  meownual_acknowledged_at: null,
  bike_rental_interest: null,
  has_paid_base_dues: false,
  has_paid_rv_dues: false,
  has_signed_waiver: false,
  rv_length_ft: null,
  rv_amperage: null,
  owns_rv_shelter: false,
  scheduling_type: "manual",
  external_scheduling_url: null,
  has_google_token: false,
};

it("drops the admin team requirement when the event has no admin teams at all", async () => {
  execute.mockResolvedValueOnce([{ ...adminRow, admin_teams_applicable: false }]);
  const [admin] = await fetchEventMemberReadiness("org-1", "event-1");
  expect(admin?.gateResults.admin.requirements.map((r) => r.id)).toEqual(["interviewer_setup"]);
  expect(admin?.gateResults.admin.status).toBe("unlocked");
  expect(admin?.outstandingItems).not.toContain("Assigned to an admin team");
});

it("still requires a team assignment when the event has admin teams", async () => {
  execute.mockResolvedValueOnce([{ ...adminRow, admin_teams_applicable: true }]);
  const [admin] = await fetchEventMemberReadiness("org-1", "event-1");
  expect(admin?.outstandingItems).toContain("Assigned to an admin team");
});

const memberRow = { ...adminRow, id: "m1", name: "Mia", email: "mia@example.com", role: "member" };
const completeMember = {
  ...memberRow,
  phone: "555",
  emergency_contact_name: "Em",
  emergency_contact_phone: "556",
  dietary_restrictions: [],
  tshirt_size: "M",
  transport_mode: null,
  arrival_date: "2026-08-30",
  departure_date: "2026-09-07",
  has_paid_base_dues: true,
  has_signed_waiver: true,
  participation_status: "confirmed",
  attendance_response: "attending",
  shelter_wizard_done: true,
  has_confirmed_event_shelter: false,
};

describe("event shelter setup", () => {
  const blocked = { ...completeMember, transport_mode: "car", shelter_wizard_done: false };

  it("counts an unfinished shelter wizard as open, matching the portal gate", async () => {
    execute.mockResolvedValueOnce([blocked]);
    const [member] = await fetchEventMemberReadiness("org-1", "event-1");
    expect(member?.shelterSetupPending).toBe(true);
    expect(member?.outstandingItems).toContain(SHELTER_SETUP_LABEL);
    expect(member?.readinessPercent).toBeLessThan(100);
  });

  it("treats a confirmed event shelter assignment as done", async () => {
    execute.mockResolvedValueOnce([{ ...blocked, has_confirmed_event_shelter: true }]);
    const [member] = await fetchEventMemberReadiness("org-1", "event-1");
    expect(member?.shelterSetupPending).toBe(false);
    expect(member?.readinessPercent).toBe(100);
  });

  it("does not apply without camp logistics, to unconfirmed attendees, or to applicants", async () => {
    status.isEventCampLogisticsEnabled.mockReturnValue(false);
    execute.mockResolvedValueOnce([blocked]);
    expect((await fetchEventMemberReadiness("org-1", "event-1"))[0]?.shelterSetupPending).toBe(false);
    status.isEventCampLogisticsEnabled.mockReturnValue(true);
    execute.mockResolvedValueOnce([
      { ...blocked, participation_status: "pending" },
      { ...blocked, id: "m2", attendance_response: "undecided" },
      { ...blocked, id: "m3", role: "applicant" },
    ]);
    const rows = await fetchEventMemberReadiness("org-1", "event-1");
    expect(rows.map((r) => r.shelterSetupPending)).toEqual([false, false, false]);
  });

  it("reads the wizard and assignment facts for this event only", async () => {
    await fetchEventMemberReadiness("org-1", "event-1");
    const { sql } = new PgDialect().sqlToQuery(execute.mock.calls[0][0]);
    expect(sql).toContain("cpd.shelter_wizard_done");
    const assignment = sql.slice(
      sql.indexOf("FROM shelter_assignments esa"),
      sql.indexOf("AS has_confirmed_event_shelter"),
    );
    expect(assignment).toMatch(
      /esh\.org_id = esa\.org_id AND esh\.event_id = esa\.event_id AND esh\.id = esa\.shelter_id/,
    );
    expect(assignment).toMatch(/esa\.org_id = \$\d+\s+AND esa\.event_id = \$\d+\s+AND esa\.user_id = p\.id/);
    expect(assignment).toContain("esa.status = 'confirmed'");
  });

  it("never applies to annual readiness", async () => {
    execute.mockResolvedValueOnce([blocked]);
    const [member] = await fetchAllMemberReadiness("org-1", 2026);
    expect(member?.shelterSetupPending).toBe(false);
  });
});

it("drops the transport requirement when the event has camp logistics disabled", async () => {
  status.isEventCampLogisticsEnabled.mockReturnValue(false);
  execute.mockResolvedValueOnce([completeMember]);
  const [member] = await fetchEventMemberReadiness("org-1", "event-1");
  expect(member?.gateResults.profile.requirements.map((r) => r.id)).not.toContain("transport");
  expect(member?.readinessPercent).toBe(100);
});

it("still requires transport when the event has camp logistics enabled", async () => {
  execute.mockResolvedValueOnce([completeMember]);
  const [member] = await fetchEventMemberReadiness("org-1", "event-1");
  expect(member?.outstandingItems).toContain("Transport Mode");
});

it("keeps the annual transport requirement unchanged", async () => {
  execute.mockResolvedValueOnce([{ ...completeMember, transport_mode: null }]);
  const [member] = await fetchAllMemberReadiness("org-1", 2026);
  expect(member?.outstandingItems).toContain("Transport Mode");
  expect(member?.eventRequirements).toEqual([]);
  expect(status.loadEventCapabilityContext).not.toHaveBeenCalled();
});

describe("event dietary and shirt-size requirements", () => {
  const unanswered = { ...completeMember, transport_mode: "car", dietary_restrictions: null, tshirt_size: null };

  it("requires both for a camp event (camp logistics and kitchen on)", async () => {
    execute.mockResolvedValueOnce([unanswered]);
    const [member] = await fetchEventMemberReadiness("org-1", "event-1");
    expect(member?.outstandingItems).toEqual(
      expect.arrayContaining(["Dietary Restrictions (or None)", "T-Shirt Size"]),
    );
  });

  it("requires neither for a nonprofit event (camp logistics and kitchen off)", async () => {
    status.isEventCampLogisticsEnabled.mockReturnValue(false);
    status.isEventKitchenEnabled.mockReturnValue(false);
    execute.mockResolvedValueOnce([unanswered]);
    const [member] = await fetchEventMemberReadiness("org-1", "event-1");
    const ids = member?.gateResults.profile.requirements.map((r) => r.id);
    expect(ids).not.toContain("dietary");
    expect(ids).not.toContain("tshirt");
    expect(member?.readinessPercent).toBe(100);
  });

  it("follows each capability on its own: shirts with camp logistics, dietary with the kitchen", async () => {
    status.isEventKitchenEnabled.mockReturnValue(false);
    execute.mockResolvedValueOnce([unanswered]);
    const [member] = await fetchEventMemberReadiness("org-1", "event-1");
    expect(member?.outstandingItems).toContain("T-Shirt Size");
    expect(member?.outstandingItems).not.toContain("Dietary Restrictions (or None)");
  });

  it("keeps both annual requirements unchanged", async () => {
    execute.mockResolvedValueOnce([unanswered]);
    const [member] = await fetchAllMemberReadiness("org-1", 2026);
    expect(member?.outstandingItems).toEqual(
      expect.arrayContaining(["Dietary Restrictions (or None)", "T-Shirt Size"]),
    );
  });
});

const requirement = (id: string, overrides: Record<string, unknown> = {}) => ({
  id,
  title: `Req ${id}`,
  description: null,
  firstTimerOnly: false,
  completionMode: "self_attest",
  templateVersion: 2,
  ...overrides,
});

it("counts applicable, version-matched event requirements in event readiness", async () => {
  status.isEventCampLogisticsEnabled.mockReturnValue(false);
  status.listRequiredEventRequirements.mockResolvedValue([
    requirement("current"),
    requirement("stale"),
    requirement("open"),
    requirement("first-timer", { firstTimerOnly: true }),
  ]);
  status.listEventRequirementCompletions.mockResolvedValue([
    { profileId: "m1", requirementId: "current", requirementVersion: 2 },
    // Completed an older template version: no longer counts.
    { profileId: "m1", requirementId: "stale", requirementVersion: 1 },
    // Another member's completion never counts for m1.
    { profileId: "other", requirementId: "open", requirementVersion: 2 },
  ]);
  // m1 attended before, so the first-timer-only requirement does not apply.
  status.listProfilesWithPriorAttendance.mockResolvedValue(new Set(["m1"]));
  execute.mockResolvedValueOnce([completeMember]);

  const [member] = await fetchEventMemberReadiness("org-1", "event-1");

  expect(status.listEventRequirementCompletions).toHaveBeenCalledWith("org-1", "event-1");
  expect(status.listProfilesWithPriorAttendance).toHaveBeenCalledWith({
    orgId: "org-1",
    startDate: "2026-08-30",
    comparisonYear: 2026,
  });
  expect(member?.eventRequirements.map((r) => [r.id, r.completed])).toEqual([
    ["current", true],
    ["stale", false],
    ["open", false],
  ]);
  expect(member?.outstandingItems).toEqual(expect.arrayContaining(["Req stale", "Req open"]));
  expect(member?.readinessPercent).toBeLessThan(100);
});

it("applies first-timer-only requirements to first-timers", async () => {
  status.listRequiredEventRequirements.mockResolvedValue([requirement("first-timer", { firstTimerOnly: true })]);
  execute.mockResolvedValueOnce([completeMember]);
  const [member] = await fetchEventMemberReadiness("org-1", "event-1");
  expect(member?.eventRequirements.map((r) => r.id)).toEqual(["first-timer"]);
});

it("skips event requirements for participations that are not confirmed, as the portal gate does", async () => {
  status.isEventCampLogisticsEnabled.mockReturnValue(false);
  status.listRequiredEventRequirements.mockResolvedValue([requirement("open")]);
  execute.mockResolvedValueOnce([{ ...completeMember, participation_status: "pending" }]);
  const [member] = await fetchEventMemberReadiness("org-1", "event-1");
  expect(member?.eventRequirements).toEqual([]);
  expect(member?.readinessPercent).toBe(100);
});

it("event readiness derives dues and waiver applicability from the event's own fees and documents", async () => {
  await fetchEventMemberReadiness("org-1", "event-1");
  const { sql } = new PgDialect().sqlToQuery(execute.mock.calls[0][0]);
  const tiers = sql.slice(sql.indexOf("FROM fee_tiers eft"), sql.indexOf("AS dues_applicable"));
  expect(tiers).toMatch(/eft\.org_id = \$\d+\s+AND eft\.event_id = \$\d+/);
  // Only base tiers the pay-dues page offers: active and not RV add-ons.
  expect(tiers).toContain("eft.is_active = true");
  expect(tiers).toContain("NOT starts_with(eft.name, 'rv_')");
  // A free ($0) tier never makes dues applicable.
  expect(tiers).toContain("eft.amount > 0");
  const assignments = sql.slice(sql.indexOf("FROM fee_assignments efa"), sql.indexOf("ELSE EXISTS"));
  expect(assignments).toMatch(/efa\.org_id = \$\d+\s+AND efa\.event_id = \$\d+\s+AND efa\.user_id = p\.id/);
  // Add-on (RV) assignments never make base dues applicable.
  expect(assignments).toContain("COALESCE(efa.fee_type, 'base') = 'base'");
  expect(assignments).toMatch(/JOIN fee_tiers aft ON aft\.org_id = efa\.org_id AND aft\.id = efa\.fee_tier_id/);
  expect(assignments).toContain("aft.amount > 0");
  expect(sql).toContain("AS dues_applicable");
  // The member's own base assignment decides when present, so a $0 assigned tier is never
  // overridden by a paid tier elsewhere in the catalogue; the catalogue applies only without one.
  const gate = sql.slice(sql.indexOf("CASE", sql.indexOf("AS has_signed_waiver")), sql.indexOf("AS dues_applicable"));
  expect(gate).toMatch(/WHEN EXISTS \(\s*SELECT 1 FROM fee_assignments bfa/);
  expect(gate).toMatch(/bfa\.org_id = \$\d+\s+AND bfa\.event_id = \$\d+\s+AND bfa\.user_id = p\.id/);
  expect(gate).toContain("COALESCE(bfa.fee_type, 'base') = 'base'");
  expect(gate.indexOf("THEN EXISTS")).toBeLessThan(gate.indexOf("FROM fee_assignments efa"));
  expect(gate.indexOf("ELSE EXISTS")).toBeLessThan(gate.indexOf("FROM fee_tiers eft"));
  // A reusable waiver applies only for its camp year and only to an applicant (playa-0i3qp.11.101) or a
  // member-visible participant (playa-0i3qp.11.106).
  expect(sql).toMatch(/\(wdoc\.event_id = \$\d+ or \(wdoc\.event_id is null and wdoc\.year = coalesce\(/);
  expect(sql).toMatch(
    /wdoc\.year = coalesce\([\s\S]*?\) and \(exists \(select 1 from "applications" as gate_app[\s\S]*? or exists \(select 1 from "event_participations" as gate_part/,
  );
  expect(sql).toContain("AS waiver_applicable");
});

it("omits dues and waiver when the event has neither, so a complete member is fully ready", async () => {
  status.isEventCampLogisticsEnabled.mockReturnValue(false);
  execute.mockResolvedValueOnce([
    {
      ...completeMember,
      has_paid_base_dues: false,
      has_signed_waiver: false,
      dues_applicable: false,
      waiver_applicable: false,
    },
  ]);
  const [member] = await fetchEventMemberReadiness("org-1", "event-1");
  expect(member?.gateResults.active.requirements).toEqual([]);
  expect(member?.outstandingItems).toEqual(["Join WhatsApp", "Read camp manual"]);
  expect(member?.readinessPercent).toBe(100);
});

it("still requires dues and waiver when the event has them", async () => {
  status.isEventCampLogisticsEnabled.mockReturnValue(false);
  execute.mockResolvedValueOnce([
    {
      ...completeMember,
      has_paid_base_dues: false,
      has_signed_waiver: false,
      dues_applicable: true,
      waiver_applicable: true,
    },
  ]);
  const [member] = await fetchEventMemberReadiness("org-1", "event-1");
  expect(member?.outstandingItems).toEqual(expect.arrayContaining(["Camp dues paid", "Liability waiver signed"]));
});

it("keeps annual dues and waiver requirements unchanged", async () => {
  execute.mockResolvedValueOnce([{ ...completeMember, has_paid_base_dues: false, has_signed_waiver: false }]);
  const [member] = await fetchAllMemberReadiness("org-1", 2026);
  expect(member?.gateResults.active.requirements.map((r) => r.id)).toEqual(["dues", "waiver"]);
});

it("drops unset arrival and departure requirements when the event has camp logistics disabled", async () => {
  status.isEventCampLogisticsEnabled.mockReturnValue(false);
  execute.mockResolvedValueOnce([{ ...completeMember, arrival_date: null, departure_date: null }]);
  const [member] = await fetchEventMemberReadiness("org-1", "event-1");
  expect(member?.gateResults.shift.requirements).toEqual([]);
  expect(member?.readinessPercent).toBe(100);
});

it("still requires arrival and departure when the event has camp logistics enabled", async () => {
  execute.mockResolvedValueOnce([
    { ...completeMember, transport_mode: "car", arrival_date: null, departure_date: null },
  ]);
  const [member] = await fetchEventMemberReadiness("org-1", "event-1");
  expect(member?.outstandingItems).toEqual(
    expect.arrayContaining(["Arrival date confirmed", "Departure date confirmed"]),
  );
});

it("keeps annual arrival and departure requirements unchanged", async () => {
  execute.mockResolvedValueOnce([{ ...completeMember, arrival_date: null, departure_date: null }]);
  const [member] = await fetchAllMemberReadiness("org-1", 2026);
  expect(member?.gateResults.shift.requirements.map((r) => r.id)).toEqual(["arrival", "departure"]);
});

it("skips event requirements for confirmed members who have not answered attending, as the portal gate does", async () => {
  status.isEventCampLogisticsEnabled.mockReturnValue(false);
  status.listRequiredEventRequirements.mockResolvedValue([requirement("open")]);
  execute.mockResolvedValueOnce([
    { ...completeMember, attendance_response: "undecided" },
    { ...completeMember, id: "m2", attendance_response: null },
  ]);
  const members = await fetchEventMemberReadiness("org-1", "event-1");
  expect(members.map((member) => member.eventRequirements)).toEqual([[], []]);
});

it("never rounds an unfinished member up to 100", async () => {
  status.isEventCampLogisticsEnabled.mockReturnValue(false);
  // 199 complete event requirements plus one open one, on top of a complete gate set.
  status.listRequiredEventRequirements.mockResolvedValue(
    Array.from({ length: 200 }, (_, index) => requirement(`r${index}`)),
  );
  status.listEventRequirementCompletions.mockResolvedValue(
    Array.from({ length: 199 }, (_, index) => ({ profileId: "m1", requirementId: `r${index}`, requirementVersion: 2 })),
  );
  execute.mockResolvedValueOnce([completeMember]);
  const [member] = await fetchEventMemberReadiness("org-1", "event-1");
  expect(member?.readinessPercent).toBe(99);
});

it.each([
  ["annual", () => fetchAllMemberReadiness("org-1", 2026)],
  ["event", () => fetchEventMemberReadiness("org-1", "event-1")],
])(
  "%s readiness picks the RV a member owns before one they only pay for (playa-0i3qp.11.120)",
  async (_scope, read) => {
    await read();
    const { sql } = new PgDialect().sqlToQuery(execute.mock.calls[0][0]);
    const rv = sql.slice(sql.indexOf("SELECT s.owner_user_id, s.rv_length_ft"), sql.indexOf(") rv ON true"));
    // NULLS LAST: an ownerless RV the member pays for compares as NULL, and DESC alone sorts NULL first.
    expect(rv).toMatch(/ORDER BY \(s\.owner_user_id = p\.id\) DESC NULLS LAST, s\.id\s+LIMIT 1/);
  },
);
