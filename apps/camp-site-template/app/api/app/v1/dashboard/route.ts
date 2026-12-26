import { json, withVerifiedMember } from "@/lib/app-api";
import { loadDashboard } from "@/lib/member";

export const dynamic = "force-dynamic";

const EVENT_ID = /^[0-9a-f-]{36}$/i;

/** The member's dashboard for `?eventId=`; 409 with candidates when the camp has several events. */
export function GET(request: Request): Promise<Response> {
  const requested = new URL(request.url).searchParams.get("eventId");
  if (requested !== null && !EVENT_ID.test(requested)) return Promise.resolve(json({ error: "invalid_event" }, 400));
  return withVerifiedMember(request, async ({ client }) => {
    const dashboard = await loadDashboard(client, requested);
    switch (dashboard.status) {
      case "ok":
        return json({ dashboard: dashboard.data });
      case "event-required":
        return json({ error: "event_required", candidates: dashboard.candidates }, 409);
      case "unconfigured":
        return json({ error: "not_configured" }, 503);
      default:
        return json({ error: "unavailable", message: dashboard.message }, 503);
    }
  });
}
