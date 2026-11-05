/**
 * MCP resources for PlayaOS.
 *
 * Resources are read-only contextual data exposed at well-known URIs.
 * Unlike tools, resources are listed and read by AI clients on their own
 * (no tool call required) — they're how the agent gets a "what is this
 * camp" snapshot before deciding what to do.
 *
 * Each resource:
 *   1. Validates the API key + scope via `withScope`
 *   2. Calls a slim aggregate helper from @playa-os/db with the resolved
 *      orgId (Postgres GROUP BY does the counting; we don't pull full rows)
 *   3. Returns a compact markdown summary (for full data, agents call the
 *      corresponding tool — e.g. `playaos_list_members`)
 *
 * The 4 URIs registered here are static — single-tenant per server. The
 * org slug appears in the org-config body, but the URI itself is fixed
 * (e.g. `playaos://org`, not `playaos://org/{slug}`) since one server
 * instance serves exactly one org (resolved from PLAYAOS_API_KEY).
 */

import type { McpServer } from "@modelcontextprotocol/server";
import {
  aggregateDuesByStatus,
  aggregateEventDuesByStatus,
  countApplicationsByStatusAndYear,
  countProfilesByRoleAndStatus,
  getOrgConfig,
  listEvents,
} from "@playa-os/db";

import { withScope } from "../auth.js";
import { safeResource } from "../tool-helpers.js";

interface ResourceTextContent {
  uri: string;
  mimeType: string;
  text: string;
}

interface ResourceResult {
  [key: string]: unknown;
  contents: ResourceTextContent[];
}

/** Wrap a markdown string as an MCP ReadResourceResult. */
function markdownResource(uri: string, text: string): ResourceResult {
  return {
    contents: [{ uri, mimeType: "text/markdown", text }],
  };
}

/**
 * Sum counts under a string key. Missing keys → "unknown" so empty status
 * values don't get silently dropped from the summary.
 */
function tally(rows: ReadonlyArray<{ count: number }>, getKey: (row: unknown) => string | null | undefined) {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const key = getKey(row) ?? "unknown";
    counts.set(key, (counts.get(key) ?? 0) + row.count);
  }
  return counts;
}

/**
 * Render a Map of counts as a sorted markdown bullet list. Sort by count
 * descending, then by key ascending for deterministic output (otherwise
 * tied counts depend on Map insertion order, which varies with DB ordering).
 */
function renderCounts(counts: Map<string, number>): string {
  if (counts.size === 0) return "_(none)_";
  return [...counts.entries()]
    .sort((a, b) => {
      const countDiff = b[1] - a[1];
      return countDiff !== 0 ? countDiff : a[0].localeCompare(b[0]);
    })
    .map(([key, count]) => `- **${key}:** ${count}`)
    .join("\n");
}

/**
 * Parse a Postgres numeric/decimal string into integer cents to avoid
 * float precision drift when summing money. Rounds to nearest cent.
 *
 * Accepts strings like "150.00", "-12.5", "0", null, or numbers.
 * Returns 0 for unparseable input.
 */
function decimalToCents(value: string | number | null | undefined): number {
  if (value === null || value === undefined) return 0;
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100);
}

/** Format integer cents as a "$X.YY" string. */
function formatCents(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  return `${sign}$${(abs / 100).toFixed(2)}`;
}

/**
 * Per-event dues sections (ADR-132): one heading per org event, with its participant rows by
 * payment status and outstanding balance. Events with no participant rows still get a heading,
 * so an agent sees every eventId it can pass to `playaos_list_dues`.
 */
function renderEventDues(
  rows: ReadonlyArray<{ eventId: string; paymentStatus: string; count: number; totalBalance: string }>,
  orgEvents: ReadonlyArray<{ id: string; name: string; startDate: string | null }>,
): string[] {
  if (orgEvents.length === 0) return [];
  const rowsByEvent = new Map<string, Array<(typeof rows)[number]>>();
  for (const row of rows) {
    const eventRows = rowsByEvent.get(row.eventId);
    if (eventRows) eventRows.push(row);
    else rowsByEvent.set(row.eventId, [row]);
  }
  const lines = [`## By event`, ``];
  for (const event of orgEvents) {
    const eventRows = rowsByEvent.get(event.id) ?? [];
    const totalCents = eventRows.reduce((sum, row) => sum + decimalToCents(row.totalBalance), 0);
    const byStatus = new Map(eventRows.map((row) => [row.paymentStatus, row.count]));
    lines.push(
      `### ${event.name}`,
      ``,
      `- **Event ID:** \`${event.id}\``,
      `- **Starts:** ${event.startDate ?? "_(undated)_"}`,
      `- **Participants:** ${eventRows.reduce((sum, row) => sum + row.count, 0)}`,
      `- **Outstanding balance:** ${formatCents(totalCents)}`,
      ``,
      renderCounts(byStatus),
      ``,
    );
  }
  return lines;
}

export function registerResources(server: McpServer): void {
  // ─── playaos://org ────────────────────────────────────────────────
  server.registerResource(
    "org-config",
    "playaos://org",
    {
      title: "Camp configuration",
      description:
        "Camp identity, plan, terminology overrides (settings), feature flags, and branding. Read this first to understand which camp the agent is operating on and what features are available.",
      mimeType: "text/markdown",
    },
    async (uri) =>
      safeResource(() =>
        withScope("org:read", async (ctx) => {
          const org = await getOrgConfig(ctx.orgId);
          if (!org) throw new Error("Organization not found");
          const lines = [
            `# ${org.name}`,
            ``,
            `- **Slug:** \`${org.slug}\``,
            `- **Plan:** ${org.plan ?? "free"}`,
            `- **Preset:** ${org.preset ?? "_(none)_"}`,
            `- **Custom domain:** ${org.customDomain ?? "_(none)_"}`,
            `- **Logo URL:** ${org.logoUrl ?? "_(none)_"}`,
            ``,
            `## Settings`,
            "```json",
            JSON.stringify(org.settings ?? {}, null, 2),
            "```",
            ``,
            `## Features`,
            "```json",
            JSON.stringify(org.features ?? {}, null, 2),
            "```",
          ];
          return markdownResource(uri.toString(), lines.join("\n"));
        }),
      ),
  );

  // ─── playaos://members ────────────────────────────────────────────
  server.registerResource(
    "members-summary",
    "playaos://members",
    {
      title: "Members summary",
      description:
        "Compact summary of camp profiles grouped by role. For full member data, call the `playaos_list_members` tool.",
      mimeType: "text/markdown",
    },
    async (uri) =>
      safeResource(() =>
        withScope("members:read", async (ctx) => {
          const rows = await countProfilesByRoleAndStatus(ctx.orgId);
          const total = rows.reduce((sum, r) => sum + r.count, 0);
          const byRole = tally(rows, (r) => (r as { role: string | null }).role);
          const byStatus = tally(rows, (r) => (r as { status: string | null }).status);
          const lines = [
            `# Members summary`,
            ``,
            `**Total:** ${total}`,
            ``,
            `## By role`,
            renderCounts(byRole),
            ``,
            `## By status`,
            renderCounts(byStatus),
            ``,
            `_For per-member detail, call the \`playaos_list_members\` or \`playaos_get_member\` tool._`,
          ];
          return markdownResource(uri.toString(), lines.join("\n"));
        }),
      ),
  );

  // ─── playaos://applications ───────────────────────────────────────
  server.registerResource(
    "applications-summary",
    "playaos://applications",
    {
      title: "Applications summary",
      description:
        "Compact summary of camp applications grouped by status. For full application data, call the `playaos_list_applications` tool.",
      mimeType: "text/markdown",
    },
    async (uri) =>
      safeResource(() =>
        withScope("applications:read", async (ctx) => {
          const rows = await countApplicationsByStatusAndYear(ctx.orgId);
          const total = rows.reduce((sum, r) => sum + r.count, 0);
          const byStatus = tally(rows, (r) => (r as { status: string | null }).status);
          const byYear = tally(rows, (r) => {
            const year = (r as { year: number | null }).year;
            return year !== null && year !== undefined ? String(year) : null;
          });
          const lines = [
            `# Applications summary`,
            ``,
            `**Total:** ${total}`,
            ``,
            `## By status`,
            renderCounts(byStatus),
            ``,
            `## By year`,
            renderCounts(byYear),
            ``,
            `_For per-application detail, call the \`playaos_list_applications\` tool._`,
          ];
          return markdownResource(uri.toString(), lines.join("\n"));
        }),
      ),
  );

  // ─── playaos://dues ───────────────────────────────────────────────
  server.registerResource(
    "dues-overview",
    "playaos://dues",
    {
      title: "Dues overview",
      description:
        "Aggregate dues status: the annual ledger across all members and years (counts by payment status and total outstanding balance), then the same breakdown per event. For one event's per-user detail, call the `playaos_list_dues` tool with eventId.",
      mimeType: "text/markdown",
    },
    async (uri) =>
      safeResource(() =>
        withScope("dues:read", async (ctx) => {
          const [rows, eventRows, orgEvents] = await Promise.all([
            aggregateDuesByStatus(ctx.orgId),
            aggregateEventDuesByStatus(ctx.orgId),
            listEvents(ctx.orgId),
          ]);
          const totalCount = rows.reduce((sum, r) => sum + r.count, 0);
          // Sum in integer cents to avoid float precision drift on money totals
          const totalCents = rows.reduce((sum, r) => sum + decimalToCents(r.totalBalance), 0);
          const byStatus = new Map<string, number>();
          for (const row of rows) {
            byStatus.set(row.paymentStatus ?? "unknown", row.count);
          }
          const lines = [
            `# Dues overview`,
            ``,
            `**Rows:** ${totalCount} (one per user × year)`,
            `**Total outstanding balance:** ${formatCents(totalCents)}`,
            ``,
            `## By payment status`,
            renderCounts(byStatus),
            ``,
            ...renderEventDues(eventRows, orgEvents),
            `_For per-user dues detail, call the \`playaos_list_dues\` tool (pass \`eventId\` for one event)._`,
          ];
          return markdownResource(uri.toString(), lines.join("\n"));
        }),
      ),
  );
}
