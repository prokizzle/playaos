"use client";

import type { ReactNode } from "react";

import Image from "next/image";
import { useRouter } from "next/navigation";

import type { MemberBootstrap } from "@playaos/api-client";
import { MemberOnboarding, type MemberOnboardingActions } from "@playaos/ui-kit";

import { logError } from "@/lib/errors/logger";

import { getDocumentDownloadUrl, getSignedCopyUrl, signDocument } from "../documents/actions";
import {
  createRvShelterAndMarkWizardDone,
  createShelterAndMarkWizardDone,
  getPendingPayerRequests,
  markShelterWizardDone,
  requestJoinShelter,
  requestPayerShelter,
  resolvePendingPayerRequests,
  searchMembers,
  searchShelters,
  setAttendanceResponse,
  skipPasswordGate,
  updateRequiredFields,
} from "./actions";
import { loadOnboardingSnapshot } from "./playaos-actions";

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
      loadSnapshot={loadOnboardingSnapshot}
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
        setAttendanceResponse,
        updateRequiredFields,
        // The kit passes the event of the snapshot it is showing now, which follows a scope
        // change after the first render.
        signDocument: (documentId, signatureDataUrl, legalName, scope) =>
          signDocument(documentId, signatureDataUrl, legalName, scope.eventId),
        getDocumentDownloadUrl,
        getSignedCopyUrl,
        shelter: {
          generateShelterName,
          markShelterWizardDone,
          createShelterAndMarkWizardDone,
          createRvShelterAndMarkWizardDone,
          searchMembers,
          searchShelters,
          requestJoinShelter,
          requestPayerShelter,
          getPendingPayerRequests,
          resolvePendingPayerRequests,
        },
      }}
    />
  );
}
