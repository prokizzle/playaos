import { logError } from "@/lib/errors/logger";
import { createClient } from "@/lib/supabase/server";

export async function searchSheltersLegacy(query: string, currentYear: number) {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("shelters")
    .select(
      `id, name, shelter_type,
       owner:profiles!owner_user_id(name),
       shelter_assignments(count)`,
    )
    .ilike("name", `%${query}%`)
    .eq("year", currentYear)
    .limit(10);

  if (error) {
    logError(error, { action: "searchShelters", extra: { query } });
    return [];
  }

  return (data ?? []).map((row) => ({
    id: row.id,
    name: row.name ?? "",
    shelter_type: row.shelter_type ?? "",
    owner_name: Array.isArray(row.owner)
      ? (row.owner[0]?.name ?? null)
      : ((row.owner as { name: string | null } | null)?.name ?? null),
    current_occupants: Array.isArray(row.shelter_assignments)
      ? ((row.shelter_assignments[0] as { count: number } | undefined)?.count ?? 0)
      : 0,
  }));
}

export async function searchMembersLegacy(userId: string, query: string) {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("profiles")
    .select("id, name")
    .ilike("name", `%${query}%`)
    .neq("id", userId)
    .limit(10);

  if (error) {
    logError(error, { action: "searchMembers", extra: { query } });
    return [];
  }

  return (data ?? []).map((p) => ({ id: p.id, name: p.name ?? "" }));
}
