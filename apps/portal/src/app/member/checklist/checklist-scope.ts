import type { RenderableEventScope } from "@/lib/request-event-scope";

/** The checklist rows a scope owns: event rows carry `eventId`, annual rows carry `year` (ADR-132). */
export type ChecklistScopeFilter = { eventId: string; year?: never } | { eventId?: never; year: number };

export function checklistScopeFilter(scope: RenderableEventScope): ChecklistScopeFilter {
  return scope.kind === "event" ? { eventId: scope.event.id } : { year: scope.year };
}
