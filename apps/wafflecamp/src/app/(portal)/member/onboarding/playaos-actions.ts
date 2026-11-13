"use server";

import type { MemberBootstrap } from "@playaos/api-client";

import { type ScopedRead, StaleScopeError } from "@/lib/playaos/onboarding-rendered-scope";
import { readRenderedOnboarding } from "@/lib/playaos/rendered-onboarding";
import { requirePlayaosMember } from "@/lib/playaos/request";

import { getPendingPayerRequests, searchShelters } from "./actions";

async function scopedRead<T>(read: () => Promise<T>): Promise<ScopedRead<T>> {
  try {
    return { ok: true, data: await read() };
  } catch (error) {
    if (error instanceof StaleScopeError) return { ok: false, reason: "stale_scope" };
    throw error;
  }
}

/**
 * Reads verified self progress; credentials remain on the server. The reload re-reads the scope the
 * page rendered, never the shell's cookie, so a refresh keeps showing that event's gates even after
 * another tab selects a different event (playa-0i3qp.11.109). A stale scope is a result, not a throw.
 */
export async function loadOnboardingSnapshot(rendered?: unknown): Promise<ScopedRead<MemberBootstrap>> {
  const { domains } = await requirePlayaosMember();
  return scopedRead(async () => {
    const { snapshot } = await readRenderedOnboarding(domains, rendered);
    if (!snapshot) throw new Error("Onboarding progress is only available from PlayaOS.");
    return snapshot;
  });
}

/** `searchShelters` for the PlayaOS onboarding kit, with a stale rendered scope as a result. */
export async function searchSheltersInScope(query: string, rendered: unknown) {
  return scopedRead(() => searchShelters(query, rendered));
}

/** `getPendingPayerRequests` for the PlayaOS onboarding kit, with a stale rendered scope as a result. */
export async function pendingPayerRequestsInScope(rendered: unknown) {
  return scopedRead(() => getPendingPayerRequests(rendered));
}
