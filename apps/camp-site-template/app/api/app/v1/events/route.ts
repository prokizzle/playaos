import { json } from "@/lib/app-api";
import { listPublishedEvents } from "@/lib/camp";

export const dynamic = "force-dynamic";

/** Published events, earliest first. */
export async function GET(): Promise<Response> {
  const events = await listPublishedEvents();
  if (events.status === "ok") return json({ events: events.data });
  if (events.status === "unconfigured") return json({ error: "not_configured" }, 503);
  return json({ error: "unavailable", message: events.message }, 503);
}
