"use client";

import Link from "next/link";
import type { MemberBootstrap } from "@playaos/api-client";
import { MemberOnboarding } from "@playaos/ui-kit";
import * as Sentry from "@sentry/nextjs";
import * as actions from "../actions";

export function MemberPreparation({ snapshot, subjectKey }: { snapshot: MemberBootstrap; subjectKey: string }) {
  return (
    <MemberOnboarding
      key={subjectKey}
      embedded
      initialSnapshot={snapshot}
      loadSnapshot={actions.loadMemberOnboarding}
      appearance={{ campName: "BRC Pickleball Club" }}
      header={
        <div className="space-y-2">
          <h1 className="font-display text-3xl uppercase tracking-tight">Camp preparation</h1>
          <Link href="/member" className="link text-sm">
            Back to member home
          </Link>
        </div>
      }
      completed={
        <section className="space-y-4 text-center">
          <h2 className="font-display text-2xl">Your camp preparation is complete</h2>
          <Link href="/member" className="btn btn-primary">
            Continue to member home
          </Link>
        </section>
      }
      actions={{
        acknowledgeAccount: actions.acknowledgeAccount,
        setAttendanceResponse: actions.setAttendanceResponse,
        updateRequiredFields: actions.updateRequiredFields,
        signDocument: actions.signDocument,
        getSignedCopyUrl: actions.getSignedCopyUrl,
        getDocumentDownloadUrl: actions.getDocumentDownloadUrl,
        shelter: {
          markShelterWizardDone: actions.markShelterWizardDone,
          createShelterAndMarkWizardDone: actions.createShelterAndMarkWizardDone,
          createRvShelterAndMarkWizardDone: actions.createRvShelterAndMarkWizardDone,
          searchMembers: actions.searchMembers,
          searchShelters: actions.searchShelters,
          requestJoinShelter: actions.requestJoinShelter,
          requestPayerShelter: actions.requestPayerShelter,
          getPendingPayerRequests: actions.getPendingPayerRequests,
          resolvePendingPayerRequests: actions.resolvePendingPayerRequests,
        },
      }}
      onError={(error, context) => Sentry.captureException(error, { tags: { kind: "playaos", op: context.action } })}
    />
  );
}
