// lib/playaos/applications.ts
// Server-only application list. PlayaOS API now returns enriched data directly
// (email, firstName, lastName, customFields, etc.) — no per-row member lookup needed.
// Kept Member enrichment path for backward compat until all orgs upgraded.

import "server-only";
import * as Sentry from "@sentry/nextjs";
import { playaos } from "./client";
import { listAll } from "./pagination";
import type { Application, ApplicationStatus, Member } from "@playaos/api-client";

// The PlayaOS API returns enriched fields at runtime that the SDK types don't
// declare yet. AppsWithExtras captures what we actually receive so callers
// can access email / firstName / customFields without casting everywhere.
type AppsWithExtras = Application & {
  email?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  customFields?: Record<string, unknown> | null;
  submittedAt?: string | null;
  whyJoin?: string | null;
  howHeard?: string | null;
  shelterType?: string | null;
};

export type EnrichedApplication = Application & {
  // Runtime-enriched fields returned by the PlayaOS API (not yet in SDK types).
  email?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  customFields?: Record<string, unknown> | null;
  submittedAt?: string | null;
  whyJoin?: string | null;
  howHeard?: string | null;
  shelterType?: string | null;
  member: Pick<Member, "id" | "firstName" | "lastName" | "name" | "email"> | null;
};

export async function listApplications(opts?: {
  status?: string;
  year?: number;
}): Promise<EnrichedApplication[]> {
  let apps: AppsWithExtras[];
  try {
    apps = await listAll((cursor) =>
      playaos.applications.list({
        ...(opts as { status?: ApplicationStatus; year?: number } | undefined),
        cursor,
      }),
    ) as unknown as AppsWithExtras[];
  } catch (err) {
    Sentry.captureException(err, {
      tags: { kind: "playaos", op: "list-applications" },
    });
    throw err;
  }

  // If the API already returns enriched data, use it directly.
  // Fall back to per-row member lookup for older API versions.
  const hasEnriched = apps.length > 0 && apps[0].email !== undefined && apps[0].firstName !== undefined;

  if (hasEnriched) {
    return apps.map((app) => ({
      ...app,
      member: {
        id: app.userId,
        firstName: app.firstName ?? null,
        lastName: app.lastName ?? null,
        name: [app.firstName, app.lastName].filter(Boolean).join(" ") || null,
        email: app.email ?? null,
      } as EnrichedApplication["member"],
    })) as EnrichedApplication[];
  }

  // Legacy: per-row member enrichment
  let memberFailures = 0;
  const enriched = await Promise.all(
    apps.map(async (app) => {
      try {
        const member = await playaos.members.get(app.userId);
        return {
          ...app,
          // Normalize top-level identity fields so consumers can read
          // either app.email or app.member.email — both paths are populated.
          email: member.email,
          firstName: member.firstName,
          lastName: member.lastName,
          member: {
            id: member.id,
            firstName: member.firstName,
            lastName: member.lastName,
            name: member.name,
            email: member.email,
          },
        } as EnrichedApplication;
      } catch {
        memberFailures += 1;
        return { ...app, email: null, firstName: null, lastName: null, member: null } as EnrichedApplication;
      }
    }),
  );

  const enrichmentClass =
    memberFailures >= 3 ||
    (apps.length > 0 && memberFailures / apps.length >= 0.25);
  if (enrichmentClass) {
    Sentry.captureMessage(
      `playaos members.get enrichment failed for ${memberFailures}/${apps.length} application rows`,
      { level: "warning", tags: { kind: "playaos", op: "members-enrich" } },
    );
  }

  return enriched;
}

export type { Application, ApplicationStatus, Member };
