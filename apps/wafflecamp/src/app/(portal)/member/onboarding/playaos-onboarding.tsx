"use client";

import { type ReactNode, useState } from "react";

import Image from "next/image";
import { useRouter } from "next/navigation";

import type { MemberBootstrap } from "@playaos/api-client";
import { MemberOnboarding, type MemberOnboardingActions } from "@playaos/ui-kit";

import { logError } from "@/lib/errors/logger";
import { renderedScope, unwrapScopedRead } from "@/lib/playaos/onboarding-rendered-scope";

import { getDocumentDownloadUrl, getSignedCopyUrl, signDocument } from "../documents/actions";
import {
  createRvShelterAndMarkWizardDone,
  createShelterAndMarkWizardDone,
  markShelterWizardDone,
  requestJoinShelter,
  requestPayerShelter,
  resolvePendingPayerRequests,
  searchMembers,
  setAttendanceResponse,
  skipPasswordGate,
  updateRequiredFields,
} from "./actions";
import { loadOnboardingSnapshot, pendingPayerRequestsInScope, searchSheltersInScope } from "./playaos-actions";

const generateShelterName: NonNullable<MemberOnboardingActions["shelter"]["generateShelterName"]> = async (input) => {
  try {
    const response = await fetch("/api/member/shelter/generate-name", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    const data: unknown = await response.json();
    if (response.ok && typeof data === "object" && data !== null && "name" in data && typeof data.name === "string") {
      return { success: true, data: { name: data.name } };
    }
    return { success: false, error: "Name generation failed. Please try again." };
  } catch {
    return { success: false, error: "Name generation failed. Please try again." };
  }
};

/** Waffles supplies the camp's presentation and transport; the kit follows API progress. */
export function PlayaosOnboarding({
  snapshot,
  header,
  readyContent,
  accountSettingsUrl,
}: {
  snapshot: MemberBootstrap;
  header: ReactNode;
  readyContent?: ReactNode;
  accountSettingsUrl: string;
}) {
  const router = useRouter();
  // Every write and reload carries the scope of the snapshot the kit is showing, not the shell's
  // shared cookie (playa-0i3qp.11.109) and not a later prop. The kit keeps the snapshot it mounted
  // with and replaces it only from `loadSnapshot`, which re-reads this same scope, so that scope is
  // fixed at mount. A new scope remounts the gate (the layout keys it on `onboardingScopeKey`); an
  // unkeyed prop change can never send A's form to B (#2509 review round 4). The server re-reads the
  // scope and refuses it once it no longer resolves.
  const [scope] = useState(() => renderedScope(snapshot));
  const mascot = (
    <Image
      src="/images/mascots/acid-cat-bg3.webp"
      alt=""
      width={1024}
      height={1024}
      className="h-48 w-48 object-contain drop-shadow-xl sm:h-64 sm:w-64"
      priority
    />
  );
  return (
    <MemberOnboarding
      initialSnapshot={snapshot}
      loadSnapshot={async () => unwrapScopedRead(await loadOnboardingSnapshot(scope))}
      onReady={() => router.refresh()}
      onError={logError}
      header={header}
      readyContent={readyContent}
      accountSettingsUrl={accountSettingsUrl}
      appearance={{
        campName: "Waffles & House",
        artwork: { attendance: mascot, account: mascot, profile: mascot, shelter: mascot },
        classNames: { header: "navbar sticky top-0 z-40 w-full bg-base-200", content: "my-6" },
      }}
      actions={{
        acknowledgeAccount: skipPasswordGate,
        setAttendanceResponse: (response) => setAttendanceResponse(response, scope),
        updateRequiredFields: (data) => updateRequiredFields(data, scope),
        // The kit passes the event of the snapshot it is showing now, which follows a scope
        // change after the first render.
        signDocument: (documentId, signatureDataUrl, legalName, scope) =>
          signDocument(documentId, signatureDataUrl, legalName, scope.eventId),
        getDocumentDownloadUrl,
        getSignedCopyUrl,
        shelter: {
          generateShelterName,
          markShelterWizardDone: () => markShelterWizardDone(scope),
          createShelterAndMarkWizardDone: (data) => createShelterAndMarkWizardDone(data, scope),
          createRvShelterAndMarkWizardDone: (data) => createRvShelterAndMarkWizardDone(data, scope),
          searchMembers,
          searchShelters: async (query) => unwrapScopedRead(await searchSheltersInScope(query, scope)),
          requestJoinShelter: (shelterId) => requestJoinShelter(shelterId, scope),
          requestPayerShelter: (payerUserId) => requestPayerShelter(payerUserId, scope),
          getPendingPayerRequests: async () => unwrapScopedRead(await pendingPayerRequestsInScope(scope)),
          resolvePendingPayerRequests: (shelterId, decisions) =>
            resolvePendingPayerRequests(shelterId, decisions, scope),
        },
      }}
    />
  );
}
