import Link from "next/link";
import { notFound } from "next/navigation";

import { requireAdminContext, requireOrgContext } from "@playa-os/portal-auth/context";
import { ForbiddenError } from "@playa-os/portal-infra/errors";
import { Button } from "@playaos/ui-kit";
import { ArrowLeft } from "lucide-react";

import { getReferrerById } from "@/app/member/profile/actions";
import { delegatedScopeActor } from "@/lib/delegated-event-scope";
import {
  eventScopeToken,
  getRequestEventScope,
  type RequestEventScope,
  resolveRenderedEventScope,
} from "@/lib/request-event-scope";

import {
  getProfileById,
  getProfileEditHistory,
  updateAdminRoles,
  updateProfileFull,
  updateProfileRole,
  updateProfileStatus,
} from "../actions";
import { RoleBadge, StatusBadge } from "../member-status";
import { AdminMemberBikePanel } from "./admin-member-bike-panel";
import { AdminMemberPhotoUpload } from "./admin-member-photo-upload";
import { AdminMemberShelterPanel } from "./admin-member-shelter-panel";
import { AdminProfileEditor } from "./admin-profile-editor";
import { MemberAddOnsPanel } from "./member-add-ons-panel";
import { createAdminMemberPhotoUpload, saveAdminMemberPhoto } from "./photo-actions";
import { ProfileEditHistory } from "./profile-edit-history";

export default async function AdminMemberDetailPage(props: {
  params: Promise<{ id: string }>;
  searchParams?: Promise<{ scope?: string | string[] }>;
}) {
  const { id } = await props.params;
  const linked = (await props.searchParams)?.scope;
  const actor = await requireAdminContext();
  // gate: requireAdminContext() above admitted the caller, delegates included: that is the gate result.
  const scopeActor = delegatedScopeActor({ orgId: actor.orgId, profileId: actor.profileId, role: actor.role }, true);
  // The scope the members table linked from (`?scope=`, #2352 review), re-authorized like any
  // client-supplied token; else the request's selection. A linked token that is no longer usable
  // (the event was removed, the camp year moved) falls back to the request's selection rather than
  // failing the page: the editor binds whichever token rendered, so its save never crosses scopes.
  const linkedScope =
    typeof linked === "string" && linked.length > 0
      ? await resolveRenderedEventScope(scopeActor, linked, "manage", { access: "read" }).catch((error: unknown) => {
          if (error instanceof ForbiddenError) return null;
          throw error;
        })
      : null;
  const scope: RequestEventScope = linkedScope ?? (await getRequestEventScope(scopeActor, "manage"));
  // The profile form reads and saves the scope the page rendered (ADR-132, playa-0i3qp.11.2.20).
  // An unrenderable scope binds no token: the form shows no participation and its save is refused.
  const renderable = scope.kind === "event" || scope.kind === "annual" ? scope : null;
  const scopeToken = renderable ? eventScopeToken(renderable) : null;
  const profile = await getProfileById(scopeToken, id);

  if (!profile) {
    notFound();
  }

  const profileWithExtras = profile as typeof profile & {
    referredByUserId?: string | null;
  };

  const [referrer, editLogs, { orgId, role: actorRole }] = await Promise.all([
    profileWithExtras.referredByUserId ? getReferrerById(profileWithExtras.referredByUserId) : null,
    getProfileEditHistory(id),
    requireOrgContext(),
  ]);

  const role = (profile.role as string) || "applicant";
  const status = (profile.status as string) || "pending";

  return (
    <div className="mx-auto max-w-2xl">
      <Button asChild variant="ghost" size="sm" className="mb-4 gap-2">
        <Link href="/admin/members">
          <ArrowLeft className="h-4 w-4" />
          Back to Members
        </Link>
      </Button>

      <div className="mb-8 flex items-center gap-4">
        <div>
          <h1 className="font-bold text-3xl">{profile.name}</h1>
          <p className="text-base-content/60">{profile.email ?? "No email on file"}</p>
          <div className="mt-2 flex gap-2">
            <RoleBadge role={role} />
            <StatusBadge status={status} />
          </div>
        </div>
      </div>

      {(actorRole === "admin" || actorRole === "super_admin") && (
        <div className="mb-8">
          <AdminMemberPhotoUpload
            memberId={profile.id}
            currentPhotoUrl={profile.profilePhotoPath}
            name={profile.name}
            actions={{
              createUpload: createAdminMemberPhotoUpload.bind(null, profile.id),
              savePhoto: saveAdminMemberPhoto.bind(null, profile.id),
            }}
          />
        </div>
      )}

      {/* Keyed by member and scope: a soft navigation to another event remounts the editor, so a
          draft typed for event A never saves through event B's bound action. */}
      <AdminProfileEditor
        key={`${profile.id}:${scopeToken}`}
        member={profile as unknown as Record<string, unknown>}
        referrer={referrer}
        actions={{
          updateProfileRole,
          updateProfileStatus,
          updateAdminRoles,
          updateProfileFull: updateProfileFull.bind(null, scopeToken),
        }}
        year={renderable?.year}
      />

      {/* The panels take the page's scope rather than resolving the request's selection, so a page
          opened for event A never reads or saves another tab's event B (#2352 review). Keyed by the
          token so a scope change remounts them with freshly bound actions. */}
      <MemberAddOnsPanel key={`add-ons:${scopeToken}`} memberId={id} orgId={orgId} scope={scope} />

      <AdminMemberBikePanel key={`bike:${scopeToken}`} memberId={id} scope={scope} />

      <AdminMemberShelterPanel key={`shelter:${scopeToken}`} memberId={id} orgId={orgId} scope={scope} />

      <ProfileEditHistory logs={editLogs} />
    </div>
  );
}
