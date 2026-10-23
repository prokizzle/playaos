"use server";

import { withCsvUtf8Bom } from "@/lib/csv/utf8-bom";
import { AuthError } from "@/lib/errors/errors";
import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth } from "@/lib/errors/helpers";
import { resolveBackend } from "@/lib/playaos/flag";
import { requirePlayaosAdmin } from "@/lib/playaos/request";
import { ADMIN_LEVEL_ROLES, hasProfileRole } from "@/lib/queries";
import { createServiceClient } from "@/lib/supabase/server";

const CSV_HEADERS = [
  "email",
  "first_name",
  "last_name",
  "unsubscribed",
  "has_paid_base_dues",
  "has_paid_rv_dues",
  "owns_rv_shelter",
  "shelter_type",
  "member_status",
  "role",
  "is_attending",
] as const;

/** Escape a CSV field: wrap in quotes if it contains commas, quotes, or newlines */
function csvEscape(value: string): string {
  if (value.includes(",") || value.includes('"') || value.includes("\n")) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

/**
 * Export active members as CSV matching Resend's contact import format.
 * Custom properties mirror the Resend analytics adapter mapping.
 */
export async function exportMembersForResend() {
  return withErrorHandling(
    async () => {
      if (resolveBackend("members") === "playaos") {
        const { data } = await (await requirePlayaosAdmin()).members.adminExport(new Date().getFullYear());
        const rows = data.map((row) =>
          [
            row.email ?? "",
            row.firstName ?? "",
            row.lastName ?? "",
            "false",
            String(row.hasPaidBaseDues),
            String(row.hasPaidRvDues),
            String(row.ownsRvShelter),
            row.shelterType ?? "none",
            row.status ?? "unknown",
            row.role ?? "member",
            String(row.isAttending),
          ]
            .map(csvEscape)
            .join(","),
        );
        return withCsvUtf8Bom(`${CSV_HEADERS.join(",")}\n${rows.length ? `${rows.join("\n")}\n` : ""}`);
      }

      const user = await requireAuth();

      const supabase = await createServiceClient();

      // Verify admin role
      const isAdmin = await hasProfileRole(supabase, user.id, ADMIN_LEVEL_ROLES);
      if (!isAdmin) {
        throw new AuthError("Admin access required");
      }

      // 1. Fetch active/approved profiles
      const currentYear = new Date().getFullYear();
      const { data: profiles } = await supabase
        .from("profiles")
        .select("id, email, first_name, last_name, status, role")
        .in("status", ["active"]);

      if (!profiles || profiles.length === 0) {
        return withCsvUtf8Bom(`${CSV_HEADERS.join(",")}\n`);
      }

      const userIds = profiles.map((p) => p.id);

      // Fetch attending status from member_camp_years
      const { data: campYearRows } = await supabase
        .from("member_camp_years")
        .select("user_id")
        .eq("year", currentYear)
        .in("user_id", userIds);
      const attendingSet = new Set((campYearRows ?? []).map((cy) => cy.user_id));

      // 2. Fetch dues status for all members
      const { data: duesRows } = await supabase
        .from("member_dues_status")
        .select("user_id, has_paid_base_dues, has_paid_rv_dues, owns_rv_shelter")
        .in("user_id", userIds);

      const duesMap = new Map((duesRows ?? []).map((d) => [d.user_id, d]));

      // 3. Fetch shelters for current year
      const { data: shelterRows } = await supabase
        .from("shelters")
        .select("owner_user_id, shelter_type")
        .eq("year", new Date().getFullYear())
        .in("owner_user_id", userIds);

      const shelterMap = new Map((shelterRows ?? []).map((s) => [s.owner_user_id, s.shelter_type]));

      // Build CSV rows
      const rows = profiles.map((p) => {
        const dues = duesMap.get(p.id);
        const shelterType = shelterMap.get(p.id) ?? "none";

        const values: string[] = [
          p.email ?? "",
          p.first_name ?? "",
          p.last_name ?? "",
          "false", // unsubscribed
          String(dues?.has_paid_base_dues === true),
          String(dues?.has_paid_rv_dues === true),
          String(dues?.owns_rv_shelter === true),
          shelterType,
          p.status ?? "unknown",
          p.role ?? "member",
          String(attendingSet.has(p.id)),
        ];

        return values.map(csvEscape).join(",");
      });

      return withCsvUtf8Bom(`${CSV_HEADERS.join(",")}\n${rows.join("\n")}\n`);
    },
    { action: "exportMembersForResend" },
  );
}
