import { expect, it } from "vitest";
import type { ApplicationAdmin, Member } from "@playaos/api-client";
import type { SheetdbRow } from "../sheetdb/read";
import { planReconciliation } from "./plan";
const source: SheetdbRow = {
  submitted_at: "2020-05-01",
  name: "One Name",
  playa_name: "Playa",
  email: " ONE@test.com ",
  phone: "123",
  city: "City",
  burns: "0",
  pickleball_level: "never",
  housing: "tent",
  bike_interest: "No",
  contribution: "Build",
  notes: "Original notes",
};
const answers = {
  schemaVersion: 1,
  name: source.name,
  playaName: source.playa_name,
  email: source.email,
  phone: source.phone,
  city: source.city,
  burnYears: source.burns,
  pickleballLevel: source.pickleball_level,
  housing: source.housing,
  bikeInterest: false,
  contribution: source.contribution,
  notes: source.notes,
};
const app = {
  id: "application",
  orgId: "camp",
  year: 2027,
  email: "one@test.com",
  customFields: { brc: answers },
} as unknown as ApplicationAdmin;
const member = { id: "profile", orgId: "camp", email: "one@test.com" } as Member;
function plan(rows: SheetdbRow[] = [source], apps: ApplicationAdmin[] = [app], members: Member[] = [member]) {
  return planReconciliation({ source: rows, applications: apps, members, orgId: "camp", year: 2027 });
}
it("normalizes only candidate email matching while preserving original answers and repeat fingerprints", () => {
  const result = plan();
  expect(result).toEqual(plan());
  expect(result.rows[0].applicationIds).toEqual(["application"]);
  expect(result.rows[0].source.email).toBe(source.email);
  expect(result.rows[0].differences).toEqual([]);
  expect(result.rows[0].issues).toContain("historical_camp_year_unknown");
});
it("preserves every duplicate source row and never selects an ambiguous target", () => {
  const result = plan(
    [source, { ...source, notes: "Different" }],
    [app, { ...app, id: "second-app" }],
    [member, { ...member, id: "second-profile" }],
  );
  expect(result.rows).toHaveLength(2);
  expect(result.rows[0].issues).toContain("duplicate_source_email");
  expect(result.rows[0].issues).toContain("ambiguous_target_email");
  expect(result.rows[0].applicationIds).toHaveLength(2);
  expect(result.rows[0].differences).toEqual([]);
  expect(result.rows[0].fingerprint).not.toBe(result.rows[1].fingerprint);
});
it("reports unmatched, invalid boolean, malformed legacy answers and field differences without invented values", () => {
  const missing = plan([{ ...source, email: "new@test.com", bike_interest: "maybe" }]);
  expect(missing.rows[0].issues).toContain("unmatched_current_year_application");
  expect(missing.rows[0].issues).toContain("invalid_bike_interest");
  expect(plan([source], [{ ...app, customFields: null }]).rows[0].issues).toContain(
    "structured_brc_answers_unavailable",
  );
  expect(plan([{ ...source, notes: "Edited" }]).rows[0].differences).toContainEqual({
    field: "notes",
    source: "Edited",
    target: "Original notes",
  });
  expect(plan([{ ...source, notes: "Edited" }]).fingerprint).not.toBe(plan().fingerprint);
});
it("rejects cross-camp and wrong-year target snapshots", () => {
  expect(() => plan([source], [{ ...app, orgId: "other" }])).toThrow("scope");
  expect(() => plan([source], [{ ...app, year: 2026 }])).toThrow("scope");
  expect(() => plan([source], [app], [{ ...member, orgId: "other" }])).toThrow("scope");
});
it("keeps identical rows as separate review rows with identical content provenance", () => {
  const rows = plan([source, source]).rows;
  expect(rows).toHaveLength(2);
  expect(rows[0].fingerprint).toBe(rows[1].fingerprint);
  expect(rows[0].sourcePosition).not.toBe(rows[1].sourcePosition);
});

it("treats a blank historical bike answer as unknown without inventing false", () => {
  const result = plan([{ ...source, bike_interest: "  " }]);
  expect(result.rows[0].issues).toContain("unknown_bike_interest");
  expect(result.rows[0].differences.some((diff) => diff.field === "bikeInterest")).toBe(false);
  expect(result.rows[0].source.bike_interest).toBe("  ");
});

it("reports canonical applications missing from the spreadsheet without inventing a source row", () => {
  const missingMirror = {
    ...app,
    id: "saved-without-mirror",
    email: "other@test.com",
    firstName: "Saved",
    lastName: "Applicant",
  };
  const result = plan([source], [app, missingMirror]);
  expect(result.rows).toHaveLength(1);
  expect(result.targetOnlyApplications).toEqual([
    { id: "saved-without-mirror", email: "other@test.com", name: "Saved Applicant", hasStructuredBrcAnswers: true },
  ]);
  expect(result.fingerprint).not.toBe(plan().fingerprint);
  expect(result).toEqual(plan([source], [app, missingMirror]));
});
it("fingerprints relevant target snapshots independent of API ordering and JSON key insertion order", () => {
  const otherApp = { ...app, id: "second", email: "other@test.com" };
  const otherMember = { ...member, id: "second-profile", email: "other@test.com" };
  const original = plan([source], [app, otherApp], [member, otherMember]);
  expect(plan([source], [otherApp, app], [otherMember, member]).fingerprint).toBe(original.fingerprint);
  expect(
    plan(
      [source],
      [app, { ...otherApp, customFields: { brc: { ...answers, notes: "Changed target" } } }],
      [member, otherMember],
    ).fingerprint,
  ).not.toBe(original.fingerprint);
  expect(plan([source], [app, otherApp], [member, { ...otherMember, name: "Changed identity" }]).fingerprint).not.toBe(
    original.fingerprint,
  );
  expect(
    plan(
      [source],
      [{ ...app, customFields: { brc: Object.fromEntries(Object.entries(answers).reverse()) } }, otherApp],
      [member, otherMember],
    ).fingerprint,
  ).toBe(original.fingerprint);
});

it("does not fabricate legacy principles consent or compare an uncollected spreadsheet field", () => {
  const legacy = plan();
  expect(legacy.rows[0].issues).not.toContain("structured_brc_answers_unavailable");
  const explicit = plan([source], [{ ...app, customFields: { brc: { ...answers, principlesConsent: true } } }]);
  expect(explicit.rows[0].issues).not.toContain("structured_brc_answers_unavailable");
  expect(explicit.rows[0].differences).toEqual([]);
  expect(explicit.rows[0].source).not.toHaveProperty("principlesConsent");
  expect(explicit.fingerprint).not.toBe(legacy.fingerprint);
});

it("reports sparse source cells as unknown instead of claiming discrepancies for invented blanks", () => {
  const result = plan([{ ...source, notes: "", missingFields: ["notes"] }]);
  expect(result.rows[0].issues).toContain("source_fields_unknown");
  expect(result.rows[0].differences.some((diff) => diff.field === "notes")).toBe(false);
  expect(result.rows[0].source.missingFields).toEqual(["notes"]);
});
