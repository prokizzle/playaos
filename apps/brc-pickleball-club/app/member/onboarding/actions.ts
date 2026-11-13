"use server";

import { readRequestAudit } from "@/lib/playaos/request-audit";
import * as Sentry from "@sentry/nextjs";
import type { MemberOnboardingActions } from "@playaos/ui-kit";
import type { OnboardingActionResult } from "@playaos/ui";
import { getMemberSession } from "@/lib/playaos/session";
import type { MemberBootstrap } from "@playaos/api-client";
import { memberOnboardingActions, readRenderedOnboarding } from "@/lib/playaos/member-onboarding";
import { type ScopedRead, StaleScopeError } from "@/lib/playaos/stale-scope";

/*
 * Every action takes the scope its page rendered (`renderedScope(snapshot)`, bound by
 * MemberPreparation), never the shared event cookie: another tab selecting a different event must
 * not move this form's writes (playa-0i3qp.11.109). The value is validated and re-read server-side.
 */

async function guarded<T>(
  rendered: unknown,
  operation: (actions: MemberOnboardingActions) => Promise<OnboardingActionResult<T>>,
  signing = false,
): Promise<OnboardingActionResult<T>> {
  try {
    const ctx = await getMemberSession();
    if (!ctx) return { success: false, error: "Sign in again to continue camp preparation." };
    return await operation(memberOnboardingActions(ctx, signing ? await readRequestAudit() : undefined, rendered));
  } catch (error) {
    Sentry.captureException(error, { tags: { kind: "playaos", op: "member-onboarding" } });
    return { success: false, error: "Camp preparation is unavailable. Reload and try again." };
  }
}
async function reader(rendered: unknown) {
  const ctx = await getMemberSession();
  if (!ctx) throw new Error("Sign in again to continue camp preparation.");
  return { ctx, actions: memberOnboardingActions(ctx, undefined, rendered) };
}
/** A stale rendered scope is an expected answer, not a thrown error: see `ScopedRead`. */
export async function loadMemberOnboarding(rendered: unknown): Promise<ScopedRead<MemberBootstrap>> {
  const { ctx } = await reader(rendered);
  try {
    return { ok: true, data: (await readRenderedOnboarding(ctx, rendered)).snapshot };
  } catch (error) {
    if (error instanceof StaleScopeError) return { ok: false, reason: "stale_scope" };
    throw error;
  }
}
export async function acknowledgeAccount(rendered: unknown) {
  return guarded(rendered, (actions) => actions.acknowledgeAccount());
}
export async function setAttendanceResponse(
  response: Parameters<MemberOnboardingActions["setAttendanceResponse"]>[0],
  rendered: unknown,
) {
  return guarded(rendered, (actions) => actions.setAttendanceResponse(response));
}
export async function updateRequiredFields(
  profile: Parameters<MemberOnboardingActions["updateRequiredFields"]>[0],
  rendered: unknown,
) {
  return guarded(rendered, (actions) => actions.updateRequiredFields(profile));
}
export async function signDocument(
  id: string,
  signature: string,
  legalName: string,
  scope: Parameters<MemberOnboardingActions["signDocument"]>[3],
  rendered: unknown,
) {
  return guarded(rendered, (actions) => actions.signDocument(id, signature, legalName, scope), true);
}
export async function getSignedCopyUrl(id: string, rendered: unknown) {
  return guarded(rendered, async (actions) => {
    if (!actions.getSignedCopyUrl) return { success: false, error: "Signed copy unavailable." };
    return actions.getSignedCopyUrl(id);
  });
}
export async function getDocumentDownloadUrl(path: string, rendered: unknown) {
  return guarded(rendered, (actions) => actions.getDocumentDownloadUrl(path));
}
export async function markShelterWizardDone(rendered: unknown) {
  return guarded(rendered, (actions) => actions.shelter.markShelterWizardDone());
}
export async function createShelterAndMarkWizardDone(
  data: Parameters<MemberOnboardingActions["shelter"]["createShelterAndMarkWizardDone"]>[0],
  rendered: unknown,
) {
  return guarded(rendered, (actions) => actions.shelter.createShelterAndMarkWizardDone(data));
}
export async function createRvShelterAndMarkWizardDone(
  data: Parameters<MemberOnboardingActions["shelter"]["createRvShelterAndMarkWizardDone"]>[0],
  rendered: unknown,
) {
  return guarded(rendered, (actions) => actions.shelter.createRvShelterAndMarkWizardDone(data));
}
export async function searchMembers(query: string, rendered: unknown) {
  return (await reader(rendered)).actions.shelter.searchMembers(query);
}
export async function searchShelters(query: string, rendered: unknown) {
  return (await reader(rendered)).actions.shelter.searchShelters(query);
}
export async function requestJoinShelter(id: string, rendered: unknown) {
  return guarded(rendered, (actions) => actions.shelter.requestJoinShelter(id));
}
export async function requestPayerShelter(id: string, rendered: unknown) {
  return guarded(rendered, (actions) => actions.shelter.requestPayerShelter(id));
}
export async function getPendingPayerRequests(rendered: unknown) {
  return (await reader(rendered)).actions.shelter.getPendingPayerRequests();
}
export async function resolvePendingPayerRequests(
  id: string,
  decisions: Parameters<MemberOnboardingActions["shelter"]["resolvePendingPayerRequests"]>[1],
  rendered: unknown,
) {
  return guarded(rendered, (actions) => actions.shelter.resolvePendingPayerRequests(id, decisions));
}
