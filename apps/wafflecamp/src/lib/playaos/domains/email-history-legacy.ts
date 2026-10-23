import { createServiceClient } from "@/lib/supabase/server";
export async function getHistory() {
  const supabase = createServiceClient();
  const year = new Date().getFullYear();

  // Use the stats view for aggregated data
  const { data: broadcasts } = await supabase.from("email_broadcast_stats").select("*");

  // Get sender names separately
  const { data: broadcastDetails } = await supabase
    .from("email_broadcasts")
    .select(`
      id,
      sent_by_profile:profiles!email_broadcasts_sent_by_fkey(name)
    `)
    .eq("year", year);

  const senderMap = new Map(
    broadcastDetails?.map((b) => [b.id, (b.sent_by_profile as { name: string } | null)?.name]) || [],
  );

  return { broadcasts: broadcasts ?? [], senderMap };
}
