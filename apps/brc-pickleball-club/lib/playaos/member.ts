// lib/playaos/member.ts
// Server-only helpers for the member self-serve portal (/member).
// Identity comes from the session claim `sub` (the PlayaOS userId); the caller
// passes it in after gating with getMemberSession(). Reads go through the
// server-only client (pk_live key never reaches the browser).

import "server-only";
import * as Sentry from "@sentry/nextjs";
import { playaos } from "./client";
import { listAll } from "./pagination";
import type { DuesStatus, Member } from "@playaos/api-client";

// The logged-in member's own record. Throws if PlayaOS is unreachable — the
// /member index treats that as a hard error (there's nothing to show without
// the member), unlike dues which degrade gracefully.
export async function getMyMember(userId: string): Promise<Member> {
  try {
    return await playaos.members.get(userId);
  } catch (err) {
    Sentry.captureException(err, {
      tags: { kind: "playaos", op: "member-self-get" },
    });
    throw err;
  }
}

// The member's current-year dues rows. Best-effort: a dues outage returns []
// so the portal still renders the profile (dues card shows "unavailable").
export async function getMyDues(
  userId: string,
  year = new Date().getFullYear(),
): Promise<DuesStatus[]> {
  try {
    return await listAll((cursor) => playaos.dues.list({ userId, year, cursor }));
  } catch (err) {
    Sentry.captureException(err, {
      tags: { kind: "playaos", op: "member-self-dues" },
    });
    return [];
  }
}

// Outstanding balance across the member's dues rows. > 0 ⇒ show "Pay dues".
export function outstandingBalance(dues: DuesStatus[]): number {
  return dues.reduce((sum, d) => {
    const bal = Number(d.balance ?? d.amountOwed ?? 0);
    return sum + (Number.isFinite(bal) && bal > 0 ? bal : 0);
  }, 0);
}

export type { DuesStatus, Member };
