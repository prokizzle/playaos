"use server";

import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth } from "@/lib/errors/helpers";
import { createServiceClient } from "@/lib/supabase/server";

interface UnsureMember {
  id: string;
  email: string;
  first_name: string | null;
  name: string | null;
  arrival_date: string | null;
  departure_date: string | null;
}

export async function getUnsureDateMembers() {
  const supabase = createServiceClient();
  const currentYear = new Date().getFullYear();

  // Get all attending members' camp year data
  const { data: campYears } = await supabase
    .from("member_camp_years")
    .select("user_id, arrival_date, departure_date")
    .eq("year", currentYear);

  // Find those missing arrival or departure date
  const missingDates = (campYears ?? []).filter((cy) => !cy.arrival_date || !cy.departure_date);
  const missingUserIds = missingDates.map((cy) => cy.user_id);
  const campYearMap = new Map(missingDates.map((cy) => [cy.user_id, cy]));

  if (missingUserIds.length === 0) return { members: [] as UnsureMember[] };

  // Fetch profiles for those users
  const { data: profiles, error } = await supabase
    .from("profiles")
    .select("id, email, first_name, name")
    .eq("status", "active")
    .in("id", missingUserIds)
    .order("name");

  if (error) return { error: error.message };

  const members: UnsureMember[] = (profiles ?? []).map((p) => {
    const cy = campYearMap.get(p.id);
    return {
      id: p.id,
      email: p.email,
      first_name: p.first_name,
      name: p.name,
      arrival_date: cy?.arrival_date ?? null,
      departure_date: cy?.departure_date ?? null,
    };
  });

  return { members };
}

/** Travel date nudges are handled by a third-party service. No-op. */
export async function sendDateNudge(userId: string) {
  return withErrorHandling(
    async () => {
      await requireAuth();
      const supabase = createServiceClient();
      const { data: member, error: fetchError } = await supabase
        .from("profiles")
        .select("id")
        .eq("id", userId)
        .single();
      if (fetchError || !member) throw new Error("Member not found");
      // Email sending handled by third-party service.
    },
    { action: "sendDateNudge" },
  );
}

/** Bulk travel date nudges are handled by a third-party service. No-op. */
export async function sendBulkDateNudges(userIds: string[]) {
  return withErrorHandling(
    async () => {
      await requireAuth();
      if (userIds.length === 0) return { sent: 0, failed: 0 };
      // Email sending handled by third-party service.
      return { sent: 0, failed: 0 };
    },
    { action: "sendBulkDateNudges" },
  );
}
