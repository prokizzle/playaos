import type { RenderableEventScope } from "@/lib/request-event-scope";

/** `?eventId=` for links between headcount pages, so a drill-down renders the same event; empty on the annual path. */
export function headcountScopeQuery(scope: RenderableEventScope): string {
  return scope.kind === "event" ? `?eventId=${encodeURIComponent(scope.event.id)}` : "";
}
