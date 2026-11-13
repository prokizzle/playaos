"use client";

import Link from "next/link";
import type { MemberBootstrap } from "@playaos/api-client";
import { MemberOnboarding } from "@playaos/ui-kit";
import * as Sentry from "@sentry/nextjs";
import type { RenderedScope } from "@/lib/playaos/member-onboarding";
import { unwrapScopedRead } from "@/lib/playaos/stale-scope";
import * as actions from "../actions";

/**
 * `scope` is the scope this page rendered (playa-0i3qp.11.109). Every action and the reload carry it,
 * so a form keeps writing under the event it showed even after another tab selects a different one.
 * `homeHref` keeps a link selection on the way back to the member home (#2510 review).
 */
export function MemberPreparation({
  snapshot,
  subjectKey,
  scope,
  homeHref,
}: {
  snapshot: MemberBootstrap;
  subjectKey: string;
  scope: RenderedScope;
  homeHref: string;
}) {
  return (
    <MemberOnboarding
      key={subjectKey}
      embedded
      initialSnapshot={snapshot}
      loadSnapshot={async () => unwrapScopedRead(await actions.loadMemberOnboarding(scope))}
      appearance={{ campName: "BRC Pickleball Club" }}
      header={
        <div className="space-y-2">
          <h1 className="font-display text-3xl uppercase tracking-tight">Camp preparation</h1>
          <Link href={homeHref} className="link text-sm">
            Back to member home
          </Link>
        </div>
      }
      completed={
        <section className="space-y-4 text-center">
          <h2 className="font-display text-2xl">Your camp preparation is complete</h2>
          <Link href={homeHref} className="btn btn-primary">
            Continue to member home
          </Link>
        </section>
      }
      actions={{
        acknowledgeAccount: () => actions.acknowledgeAccount(scope),
        setAttendanceResponse: (response) => actions.setAttendanceResponse(response, scope),
        updateRequiredFields: (profile) => actions.updateRequiredFields(profile, scope),
        signDocument: (id, signature, legalName, documentScope) =>
          actions.signDocument(id, signature, legalName, documentScope, scope),
        getSignedCopyUrl: (id) => actions.getSignedCopyUrl(id, scope),
        getDocumentDownloadUrl: (path) => actions.getDocumentDownloadUrl(path, scope),
        shelter: {
          markShelterWizardDone: () => actions.markShelterWizardDone(scope),
          createShelterAndMarkWizardDone: (data) => actions.createShelterAndMarkWizardDone(data, scope),
          createRvShelterAndMarkWizardDone: (data) => actions.createRvShelterAndMarkWizardDone(data, scope),
          searchMembers: (query) => actions.searchMembers(query, scope),
          searchShelters: (query) => actions.searchShelters(query, scope),
          requestJoinShelter: (id) => actions.requestJoinShelter(id, scope),
          requestPayerShelter: (id) => actions.requestPayerShelter(id, scope),
          getPendingPayerRequests: () => actions.getPendingPayerRequests(scope),
          resolvePendingPayerRequests: (id, decisions) => actions.resolvePendingPayerRequests(id, decisions, scope),
        },
      }}
      onError={(error, context) => Sentry.captureException(error, { tags: { kind: "playaos", op: context.action } })}
    />
  );
}
