// lib/playaos/member.ts
// Server-only helpers for the member self-serve portal (/member).
// Identity comes from the API-resolved camp profile; the caller
// passes its request-bound context after gating with getMemberSession().
// Server-only credentials never reach the browser.

import "server-only";
import * as Sentry from "@sentry/nextjs";
import { listAll } from "./pagination";
import type { DuesStatus, Member, PlayaOSClient } from "@playaos/api-client";

// The logged-in member's own record. Throws if PlayaOS is unreachable — the
// /member index treats that as a hard error (there's nothing to show without
// the member), unlike dues which degrade gracefully.
export async function getMyMember(ctx: {
  claims: { profileId: string; orgId: string };
  client: { members: Pick<PlayaOSClient["members"], "get"> };
}): Promise<Member> {
  try {
    const member = await ctx.client.members.get("me");
    if (member.id !== ctx.claims.profileId || member.orgId !== ctx.claims.orgId) {
      throw new Error("Member details do not match the signed-in camp profile.");
    }
    return member;
  } catch (err) {
    Sentry.captureException(err, {
      tags: { kind: "playaos", op: "member-self-get" },
    });
    throw err;
  }
}

class DuesYearUnavailableError extends Error {}

interface DuesReader {
  claims: { profileId: string; orgId: string };
  client: { org: Pick<PlayaOSClient["org"], "get">; dues: Pick<PlayaOSClient["dues"], "list"> };
}

/** Read the verified actor's configured-year dues. Unavailable data is never an empty success. */
export async function getMyDues(ctx: DuesReader): Promise<DuesStatus[]> {
  try {
    const org = await ctx.client.org.get();
    if (org.id !== ctx.claims.orgId) throw new Error("Dues camp configuration does not match your session.");
    const year = org.configuredActiveCampYear;
    if (typeof year !== "number" || !Number.isInteger(year) || year < 1)
      throw new DuesYearUnavailableError("The camp dues year is unavailable.");
    const rows = await listAll((cursor) => ctx.client.dues.list({ userId: ctx.claims.profileId, year, cursor }));
    if (rows.some((row) => row.userId !== ctx.claims.profileId || row.year !== year))
      throw new Error("Dues records do not match your camp profile and year.");
    return rows;
  } catch (error) {
    if (!(error instanceof DuesYearUnavailableError))
      Sentry.captureException(error, { tags: { kind: "playaos", op: "member-self-dues" } });
    throw error;
  }
}

/** An unknown balance cannot prove that no money is owed. API amounts are decimal strings. */
export function outstandingBalance(dues: DuesStatus[]): number | null {
  let total = 0;
  for (const row of dues) {
    const raw = row.balance;
    if (typeof raw !== "string" || !/^-?\d+(?:\.\d+)?$/.test(raw.trim())) return null;
    const amount = Number(raw);
    if (!Number.isFinite(amount)) return null;
    total += Math.max(0, amount);
    if (!Number.isFinite(total)) return null;
  }
  return total;
}

export type { DuesStatus, Member };
