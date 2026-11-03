import { z } from "@hono/zod-openapi";

export const OrgEventSchema = z
  .object({
    id: z.string().uuid(),
    name: z.string(),
    slug: z.string(),
    status: z.enum(["draft", "published", "archived"]),
    startDate: z.string().nullable(),
    endDate: z.string().nullable(),
  })
  .openapi("OrgEvent");

export type OrgEvent = z.infer<typeof OrgEventSchema>;

type OrgEventRowLike = {
  id: string;
  name: string;
  slug: string;
  status: string;
  startDate: string | null;
  endDate: string | null;
};

/**
 * Map a DB event row to the API shape. Returns null for a status the API
 * enum does not know yet (e.g. a future DB enum expansion) so one unknown
 * row cannot fail the whole /org response; callers filter nulls out.
 */
export function toOrgEvent(event: OrgEventRowLike): OrgEvent | null {
  const status = OrgEventSchema.shape.status.safeParse(event.status);
  if (!status.success) return null;
  return {
    id: event.id,
    name: event.name,
    slug: event.slug,
    status: status.data,
    startDate: event.startDate,
    endDate: event.endDate,
  };
}

export function toOrgEvents(events: readonly OrgEventRowLike[]): OrgEvent[] {
  return events.flatMap((event) => {
    const mapped = toOrgEvent(event);
    return mapped ? [mapped] : [];
  });
}
