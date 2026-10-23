// lib/playaos/members.ts
// Server-only member roster. Joins the PlayaOS member list with current-year
// dues status so the admin roster can show payment state in one place.
//
// Camp-specific fields (playa_name, pickleball_level, etc.) are NOT on the
// PlayaOS Member — they live in SheetDB until BRC-16 retires it. The roster
// page joins those by email, mirroring the applications triage page.

import "server-only";
import * as Sentry from "@sentry/nextjs";
import { playaos } from "./client";
import { listAll } from "./pagination";
import type { DuesStatus, Member, MemberRole } from "@playaos/api-client";

export type EnrichedMember = Member & {
  // Current-year dues for this member, or null if none / dues read failed.
  dues: DuesStatus | null;
};

export async function listMembers(opts?: {
  role?: MemberRole;
  status?: string;
  year?: number;
}): Promise<EnrichedMember[]> {
  const year = opts?.year ?? new Date().getFullYear();

  let members: Member[];
  try {
    members = await listAll((cursor) => playaos.members.list({
      role: opts?.role,
      status: opts?.status,
      cursor,
    }));
  } catch (err) {
    Sentry.captureException(err, {
      tags: { kind: "playaos", op: "list-members" },
    });
    throw err;
  }

  // Dues are auxiliary — a dues outage must not blank the roster. Fall back to
  // an empty list so every member still renders (with dues shown as "—").
  let dues: DuesStatus[] = [];
  try {
    dues = await listAll((cursor) => playaos.dues.list({ year, cursor }));
  } catch (err) {
    Sentry.captureException(err, {
      tags: { kind: "playaos", op: "list-dues" },
    });
  }

  const duesByUserId = new Map<string, DuesStatus>();
  for (const d of dues) {
    if (d.userId) duesByUserId.set(d.userId, d);
  }

  return members.map((m) => ({
    ...m,
    dues: duesByUserId.get(m.id) ?? null,
  }));
}

export type { DuesStatus, Member, MemberRole };
