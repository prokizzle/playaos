"use client";
import { type ReactNode, useEffect, useRef, useState } from "react";

import type { MemberBootstrap } from "@playaos/api-client";
import { type OnboardingActionResult, useMemberOnboarding } from "@playaos/ui";

import { cn } from "../lib/cn";
import { AccountGate } from "./account-gate";
import { AttendanceGate } from "./attendance-gate";
import type { AttendanceResponse, RequiredProfileFields, Result } from "./contracts";
import { DocumentSigningGate } from "./document-signing-gate";
import { GateNavigationContext, type OnboardingAppearance, type OnboardingErrorContext } from "./flow-context";
import { ProfileGate } from "./profile-gate";
import { ShelterWizard } from "./shelter-wizard";
import type { ShelterWizardActions } from "./shelter-wizard.types";
import { SignedDocumentCopies, type SignedDocumentCopy } from "./signed-document-copies";

export interface MemberOnboardingActions {
  acknowledgeAccount: () => Promise<Result<void>>;
  setAttendanceResponse: (response: AttendanceResponse) => Promise<Result<void>>;
  updateRequiredFields: (profile: RequiredProfileFields) => Promise<Result<void>>;
  /**
   * `scope` is the event of the snapshot on screen when the member signs (null on the annual path).
   * The flow reloads its snapshot after every step, so a host must sign for this, not for the
   * snapshot it rendered first.
   */
  signDocument: (
    id: string,
    signature: string,
    legalName: string,
    scope: { eventId: string | null },
  ) => Promise<Result<{ signatureId: string }>>;
  getSignedCopyUrl?: (signatureId: string) => Promise<Result<{ url: string }>>;
  getDocumentDownloadUrl: (filePath: string) => Promise<Result<{ url: string }>>;
  shelter: ShelterWizardActions;
}
export interface MemberOnboardingProps {
  initialSnapshot: MemberBootstrap;
  /** Preserve an enclosing application main landmark when embedding the workflow. */
  embedded?: boolean;
  loadSnapshot: () => Promise<MemberBootstrap>;
  actions: MemberOnboardingActions;
  appearance?: OnboardingAppearance;
  accountSettingsUrl?: string;
  header?: ReactNode;
  completed?: ReactNode;
  readyContent?: ReactNode;
  onReady?: () => void;
  onError?: (error: unknown, context: OnboardingErrorContext) => void;
}
const escapeHtml = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (char) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[char] ?? char,
  );
function htmlContent(content: MemberBootstrap["unsignedDocuments"][number]["content"]) {
  if (content === null || typeof content === "string") return content;
  return `<h1>${escapeHtml(content.title)}</h1>${content.sections
    .map(
      (section) =>
        `<h2>${escapeHtml(section.heading)}</h2>${section.format === "html" ? section.body : `<p>${escapeHtml(section.body).replace(/\n/g, "<br />")}</p>`}`,
    )
    .join("")}`;
}

/** The API selects the gate. The kit owns forms, refresh/retry, and the outer experience. */
export function MemberOnboarding({
  initialSnapshot,
  embedded = false,
  loadSnapshot,
  actions,
  appearance = {},
  accountSettingsUrl,
  header,
  completed,
  readyContent,
  onReady,
  onError,
}: MemberOnboardingProps) {
  const [signedCopies, setSignedCopies] = useState<SignedDocumentCopy[]>([]);
  const flow = useMemberOnboarding(initialSnapshot, loadSnapshot, onReady);
  const { snapshot } = flow;
  const plan = snapshot.gates;
  const profile = snapshot.profile;
  const nextGate = plan.nextGate;
  const lastServerSnapshot = useRef(initialSnapshot);
  useEffect(() => {
    // A server update can require new preparation; confirm it through a fresh API read.
    const changed = lastServerSnapshot.current !== initialSnapshot;
    lastServerSnapshot.current = initialSnapshot;
    if (changed && nextGate === null && initialSnapshot.gates.nextGate !== null) void flow.refresh();
  }, [nextGate, initialSnapshot, flow.refresh]);
  if (nextGate === null && readyContent !== undefined) return <>{readyContent}</>;
  // Defer the read until the form's completion point (including optional shelter share screens).
  function guard<Args extends unknown[], Data>(operation: (...args: Args) => Promise<OnboardingActionResult<Data>>) {
    return (...args: Args) => flow.commit(() => operation(...args), { refresh: false });
  }
  const shelter: ShelterWizardActions = {
    ...actions.shelter,
    markShelterWizardDone: guard(actions.shelter.markShelterWizardDone),
    createShelterAndMarkWizardDone: guard(actions.shelter.createShelterAndMarkWizardDone),
    createRvShelterAndMarkWizardDone: guard(actions.shelter.createRvShelterAndMarkWizardDone),
    requestJoinShelter: guard(actions.shelter.requestJoinShelter),
    requestPayerShelter: guard(actions.shelter.requestPayerShelter),
    resolvePendingPayerRequests: guard(actions.shelter.resolvePendingPayerRequests),
  };
  let content: ReactNode;
  switch (nextGate) {
    case "attendance":
      content = (
        <AttendanceGate
          memberName={profile.firstName}
          currentResponse={snapshot.campYear?.attendanceResponse as AttendanceResponse | null}
          actions={{ setAttendanceResponse: guard(actions.setAttendanceResponse) }}
        />
      );
      break;
    case "account":
      content = <AccountGate acknowledge={guard(actions.acknowledgeAccount)} accountSettingsUrl={accountSettingsUrl} />;
      break;
    case "documents":
      content = (
        <DocumentSigningGate
          progress={{
            total: plan.steps.find((step) => step.id === "documents")?.requirements.length ?? 0,
            signed:
              plan.steps.find((step) => step.id === "documents")?.requirements.filter((item) => item.complete).length ??
              0,
          }}
          documents={snapshot.unsignedDocuments.map((document) => ({
            id: document.id,
            name: document.name,
            description: document.description,
            html_content: htmlContent(document.content),
            file_path: document.filePath,
            external_url: document.externalUrl,
          }))}
          actions={{
            sign: guard(async (id: string, signature: string, name: string) => {
              const result = await actions.signDocument(id, signature, name, { eventId: snapshot.eventId });
              if (result.success && actions.getSignedCopyUrl) {
                const copy = {
                  signatureId: result.data.signatureId,
                  name: snapshot.unsignedDocuments.find((document) => document.id === id)?.name ?? "Document",
                };
                setSignedCopies((copies) =>
                  copies.some((item) => item.signatureId === copy.signatureId) ? copies : [...copies, copy],
                );
              }
              return result;
            }),
            getDownloadUrl: actions.getDocumentDownloadUrl,
            getSignedCopyUrl: actions.getSignedCopyUrl,
          }}
          defaultLegalName={[profile.firstName, profile.lastName].filter(Boolean).join(" ")}
        />
      );
      break;
    case "profile": {
      const profileRequirements = plan.steps.find((step) => step.id === "profile")?.requirements ?? [];
      content = (
        <ProfileGate
          missingFields={profileRequirements.filter((item) => !item.complete).map((item) => item.id)}
          totalFields={profileRequirements.length}
          profile={{
            first_name: profile.firstName,
            last_name: profile.lastName,
            phone: profile.phone,
            emergency_contact_name: profile.emergencyContactName,
            emergency_contact_phone: profile.emergencyContactPhone,
            dietary_restrictions: profile.dietaryRestrictions,
            tshirt_size: profile.tshirtSize,
            transport_mode: snapshot.campYear?.transportMode ?? null,
          }}
          actions={{ updateRequiredFields: guard(actions.updateRequiredFields) }}
        />
      );
      break;
    }
    case "shelter":
      content = <ShelterWizard firstName={profile.firstName} actions={shelter} />;
      break;
    case null:
      content = completed ?? <p className="font-bold text-xl">You're ready</p>;
      break;
    default:
      content = <p role="alert">This preparation step is not supported. Please update this camp interface.</p>;
  }
  const Content = embedded ? "section" : "main";
  return (
    <GateNavigationContext.Provider
      value={{
        refresh: flow.refresh,
        year: snapshot.year,
        campName: appearance.campName ?? "camp",
        titles: appearance.titles ?? {},
        descriptions: appearance.descriptions ?? {},
        reportError: (error, context) => onError?.(error, context),
      }}
    >
      <div className={cn("min-h-screen bg-base-200", appearance.classNames?.root)}>
        {header && <header className={appearance.classNames?.header}>{header}</header>}
        <Content
          className={cn("mx-auto flex max-w-2xl flex-col gap-6 p-6", appearance.classNames?.content)}
          aria-busy={flow.isPending}
        >
          {nextGate && appearance.artwork?.[nextGate] && (
            <div className="flex justify-center">{appearance.artwork[nextGate]}</div>
          )}
          <p aria-live="polite" className={appearance.classNames?.progress}>
            {plan.remainingCount} {plan.remainingCount === 1 ? "step" : "steps"} remaining
          </p>
          {actions.getSignedCopyUrl && (
            <SignedDocumentCopies copies={signedCopies} getSignedCopyUrl={actions.getSignedCopyUrl} />
          )}
          {flow.error && (
            <div role="alert" className="alert alert-error">
              <span>{flow.error}</span>
              <button
                type="button"
                className="btn btn-sm"
                disabled={flow.isPending}
                onClick={() => void flow.refresh()}
              >
                Retry progress
              </button>
            </div>
          )}
          <fieldset disabled={flow.isPending}>{content}</fieldset>
        </Content>
      </div>
    </GateNavigationContext.Provider>
  );
}
