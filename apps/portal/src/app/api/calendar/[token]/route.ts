import { dbAdmin } from "@playa-os/db/client";
import { importantDates, organizations } from "@playa-os/db/schema";
import { buildImportantDatesFeed } from "@playa-os/portal-data/calendar";
import { resolveCalendarFeedToken } from "@playa-os/portal-data/calendar/feed-token";
import { and, asc, eq, isNull, or } from "drizzle-orm";

// Public, session-less .ics feed. The token in the path resolves the org (via
// dbAdmin, bypassing RLS); there is no user auth. See middleware PUBLIC_ROUTES.
export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token: rawToken } = await params;
  // Calendar clients often append `.ics` to the subscription URL — accept both.
  const token = rawToken.replace(/\.ics$/i, "");

  const orgId = await resolveCalendarFeedToken(token);
  if (!orgId) {
    return new Response("Calendar feed not found.", { status: 404 });
  }

  const [org, dates] = await Promise.all([
    dbAdmin.query.organizations.findFirst({
      columns: { name: true },
      where: eq(organizations.id, orgId),
    }),
    dbAdmin.query.importantDates.findMany({
      columns: { id: true, title: true, description: true, date: true, endDate: true },
      // Visible = true or NULL (default-visible), matching the member dates page. No year
      // filter: a subscription is a complete calendar of the camp's dates (the table is
      // small, and calendar apps handle past events fine).
      where: and(
        eq(importantDates.orgId, orgId),
        or(eq(importantDates.isVisible, true), isNull(importantDates.isVisible)),
      ),
      orderBy: [asc(importantDates.date)],
    }),
  ]);

  const ics = buildImportantDatesFeed(dates, org?.name ?? "Camp");

  return new Response(ics, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'inline; filename="important-dates.ics"',
      // Calendar clients poll periodically; a short public cache is plenty.
      "Cache-Control": "public, max-age=300, s-maxage=300",
    },
  });
}
