import { createHash } from "node:crypto";
import type { ApplicationAdmin, Member } from "@playaos/api-client";
import type { SheetdbRow } from "../sheetdb/read";
import { brcAnswersSchema, parseBrcBikeInterest, type BrcAnswers } from "../playaos/brc-answers";

export interface ReconciliationRow {
  fingerprint: string;
  sourcePosition: number;
  source: SheetdbRow;
  applicationIds: string[];
  memberIds: string[];
  issues: string[];
  differences: { field: string; source: string | boolean; target: string | boolean }[];
}
export interface ReconciliationPlan {
  fingerprint: string;
  year: number;
  rows: ReconciliationRow[];
  targetOnlyApplications: { id: string; email: string | null; name: string; hasStructuredBrcAnswers: boolean }[];
}
const emailKey = (email: string | null | undefined) => email?.trim().toLowerCase() ?? "";
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value !== null && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, entry]) => [key, canonical(entry)]),
    );
  return value;
}
const hash = (value: unknown) =>
  createHash("sha256")
    .update(JSON.stringify(canonical(value)))
    .digest("hex");
export function planReconciliation(input: {
  source: SheetdbRow[];
  applications: ApplicationAdmin[];
  members: Member[];
  orgId: string;
  year: number;
}): ReconciliationPlan {
  if (
    input.applications.some((row) => row.orgId !== input.orgId || row.year !== input.year) ||
    input.members.some((row) => row.orgId !== input.orgId)
  )
    throw new Error("Reconciliation target scope does not match the current camp and year.");
  const sourceCounts = new Map<string, number>();
  for (const row of input.source) {
    const key = emailKey(row.email);
    sourceCounts.set(key, (sourceCounts.get(key) ?? 0) + 1);
  }
  const rows = input.source.map((source, index): ReconciliationRow => {
    const email = emailKey(source.email);
    const applications = input.applications.filter((row) => emailKey(row.email) === email && email !== "");
    const members = input.members.filter((row) => emailKey(row.email) === email && email !== "");
    const issues: string[] = [];
    if (source.missingFields?.length) issues.push("source_fields_unknown");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) issues.push("invalid_email");
    if ((sourceCounts.get(email) ?? 0) > 1) issues.push("duplicate_source_email");
    if (applications.length > 1 || members.length > 1) issues.push("ambiguous_target_email");
    if (applications.length === 0) issues.push("unmatched_current_year_application");
    if (members.length === 0) issues.push("unmatched_member");
    // A submission timestamp is provenance, not an assertion of the application camp year.
    issues.push("historical_camp_year_unknown");
    const bikeInterest = parseBrcBikeInterest(source.bike_interest);
    if (bikeInterest === null)
      issues.push(source.bike_interest.trim() === "" ? "unknown_bike_interest" : "invalid_bike_interest");
    const differences: ReconciliationRow["differences"] = [];
    if (applications.length === 1) {
      const parsed = brcAnswersSchema.safeParse(applications[0].customFields?.brc);
      if (!parsed.success) issues.push("structured_brc_answers_unavailable");
      else {
        const sourceAnswers: Omit<BrcAnswers, "schemaVersion" | "bikeInterest" | "principlesConsent"> = {
          name: source.name,
          playaName: source.playa_name,
          email: source.email,
          phone: source.phone,
          city: source.city,
          burnYears: source.burns,
          pickleballLevel: source.pickleball_level,
          housing: source.housing,
          contribution: source.contribution,
          notes: source.notes,
        };
        const sourceColumns: Record<keyof typeof sourceAnswers, string> = {
          name: "name",
          playaName: "playa_name",
          email: "email",
          phone: "phone",
          city: "city",
          burnYears: "burns",
          pickleballLevel: "pickleball_level",
          housing: "housing",
          contribution: "contribution",
          notes: "notes",
        };
        for (const [field, value] of Object.entries(sourceAnswers)) {
          if (source.missingFields?.includes(sourceColumns[field as keyof typeof sourceAnswers])) continue;
          const target = parsed.data[field as keyof typeof sourceAnswers];
          if (value !== target) differences.push({ field, source: value, target });
        }
        if (bikeInterest !== null && bikeInterest !== parsed.data.bikeInterest)
          differences.push({ field: "bikeInterest", source: bikeInterest, target: parsed.data.bikeInterest });
      }
    }
    if (differences.length) issues.push("field_differences");
    return {
      fingerprint: hash(source),
      sourcePosition: index + 1,
      source,
      applicationIds: applications.map((row) => row.id).sort(),
      memberIds: members.map((row) => row.id).sort(),
      issues,
      differences,
    };
  });
  const applications = input.applications
    .map((app) => ({
      id: app.id,
      userId: app.userId,
      orgId: app.orgId,
      year: app.year,
      email: app.email ?? null,
      firstName: app.firstName ?? null,
      lastName: app.lastName ?? null,
      brc: app.customFields?.brc ?? null,
    }))
    .sort((left, right) => left.id.localeCompare(right.id));
  const members = input.members
    .map((member) => ({
      id: member.id,
      orgId: member.orgId,
      email: member.email,
      name: member.name,
      firstName: member.firstName,
      lastName: member.lastName,
      role: member.role,
      status: member.status,
    }))
    .sort((left, right) => left.id.localeCompare(right.id));
  const targetOnlyApplications = applications
    .filter((app) => !emailKey(app.email) || !sourceCounts.has(emailKey(app.email)))
    .map((app) => ({
      id: app.id,
      email: app.email,
      name: [app.firstName, app.lastName].filter(Boolean).join(" "),
      hasStructuredBrcAnswers: brcAnswersSchema.safeParse(app.brc).success,
    }));
  return {
    year: input.year,
    rows,
    targetOnlyApplications,
    fingerprint: hash({ orgId: input.orgId, year: input.year, rows, targetOnlyApplications, applications, members }),
  };
}
