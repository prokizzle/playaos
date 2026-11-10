"use server";

import { readRequestAudit } from "@/lib/playaos/request-audit";
import * as Sentry from "@sentry/nextjs";
import type { MemberOnboardingActions } from "@playaos/ui-kit";
import type { OnboardingActionResult } from "@playaos/ui";
import { getMemberSession } from "@/lib/playaos/session";
import { memberOnboardingActions, readMemberOnboarding } from "@/lib/playaos/member-onboarding";

async function guarded<T>(
  operation: (actions: MemberOnboardingActions) => Promise<OnboardingActionResult<T>>,
  signing = false,
): Promise<OnboardingActionResult<T>> {
  try {
    const ctx = await getMemberSession();
    if (!ctx) return { success: false, error: "Sign in again to continue camp preparation." };
    return await operation(memberOnboardingActions(ctx, signing ? await readRequestAudit() : undefined));
  } catch (error) {
    Sentry.captureException(error, { tags: { kind: "playaos", op: "member-onboarding" } });
    return { success: false, error: "Camp preparation is unavailable. Reload and try again." };
  }
}
async function reader() {
  const ctx = await getMemberSession();
  if (!ctx) throw new Error("Sign in again to continue camp preparation.");
  return { ctx, actions: memberOnboardingActions(ctx) };
}
export async function loadMemberOnboarding() {
  return readMemberOnboarding((await reader()).ctx);
}
export async function acknowledgeAccount() {
  return guarded((actions) => actions.acknowledgeAccount());
}
export async function setAttendanceResponse(response: Parameters<MemberOnboardingActions["setAttendanceResponse"]>[0]) {
  return guarded((actions) => actions.setAttendanceResponse(response));
}
export async function updateRequiredFields(profile: Parameters<MemberOnboardingActions["updateRequiredFields"]>[0]) {
  return guarded((actions) => actions.updateRequiredFields(profile));
}
export async function signDocument(
  id: string,
  signature: string,
  legalName: string,
  scope: Parameters<MemberOnboardingActions["signDocument"]>[3],
) {
  return guarded((actions) => actions.signDocument(id, signature, legalName, scope), true);
}
export async function getSignedCopyUrl(id: string) {
  return guarded(async (actions) => {
    if (!actions.getSignedCopyUrl) return { success: false, error: "Signed copy unavailable." };
    return actions.getSignedCopyUrl(id);
  });
}
export async function getDocumentDownloadUrl(path: string) {
  return guarded((actions) => actions.getDocumentDownloadUrl(path));
}
export async function markShelterWizardDone() {
  return guarded((actions) => actions.shelter.markShelterWizardDone());
}
export async function createShelterAndMarkWizardDone(
  data: Parameters<MemberOnboardingActions["shelter"]["createShelterAndMarkWizardDone"]>[0],
) {
  return guarded((actions) => actions.shelter.createShelterAndMarkWizardDone(data));
}
export async function createRvShelterAndMarkWizardDone(
  data: Parameters<MemberOnboardingActions["shelter"]["createRvShelterAndMarkWizardDone"]>[0],
) {
  return guarded((actions) => actions.shelter.createRvShelterAndMarkWizardDone(data));
}
export async function searchMembers(query: string) {
  return (await reader()).actions.shelter.searchMembers(query);
}
export async function searchShelters(query: string) {
  return (await reader()).actions.shelter.searchShelters(query);
}
export async function requestJoinShelter(id: string) {
  return guarded((actions) => actions.shelter.requestJoinShelter(id));
}
export async function requestPayerShelter(id: string) {
  return guarded((actions) => actions.shelter.requestPayerShelter(id));
}
export async function getPendingPayerRequests() {
  return (await reader()).actions.shelter.getPendingPayerRequests();
}
export async function resolvePendingPayerRequests(
  id: string,
  decisions: Parameters<MemberOnboardingActions["shelter"]["resolvePendingPayerRequests"]>[1],
) {
  return guarded((actions) => actions.shelter.resolvePendingPayerRequests(id, decisions));
}
