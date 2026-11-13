import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";

import type { EventSummary } from "@playaos/api-client";
import { MemberShellLayout } from "@playaos/ui-kit";

import { submitBikeInterest } from "@/app/(portal)/member/bike-interest/actions";
import { BikeInterestModalGate } from "@/components/bike-interest-modal/gate";
import { EventPicker } from "@/components/member/event-picker";
import { ForgetEventSelection, RememberEventSelection } from "@/components/member/remember-event-selection";
import { ShellScopeProvider } from "@/components/member/shell-scope";
import { MemberNav } from "@/components/member-nav";
import { NotificationToastListener } from "@/components/notification-toast-listener";
import { ToastProvider } from "@/components/ui/toast";
import { UserMenu } from "@/components/user-menu";
import { isNotAttending } from "@/lib/contracts/attendance";
import { logError } from "@/lib/errors/logger";
import { getPlayaos } from "@/lib/playaos";
import { playaosPortalOrigin } from "@/lib/playaos/dispositions";
import { getPlayaosPortalUrl } from "@/lib/playaos/env";
import { formatEventRef } from "@/lib/playaos/event-selection";
import { getEventSelection } from "@/lib/playaos/event-selection-server";
import { globalBackend } from "@/lib/playaos/flag";
import { loadForEventSelection } from "@/lib/playaos/member-shell-scope";
import { onboardingScopeKey } from "@/lib/playaos/onboarding-rendered-scope";
import { forgetEventSelection, rememberEventSelection } from "@/lib/playaos/remember-event-selection";
import { getMemberToken } from "@/lib/playaos/token";

import { getDocumentDownloadUrl, signDocument } from "./documents/actions";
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
  setPasswordAndMarkDone,
  skipPasswordGate,
  updateRequiredFields,
} from "./onboarding/actions";
import { AttendanceGate } from "./onboarding/attendance-gate";
import { DocumentSigningGate } from "./onboarding/document-signing-gate";
import { PasswordGate } from "./onboarding/password-gate";
import { PlayaosOnboarding } from "./onboarding/playaos-onboarding";
import { ProfileGate } from "./onboarding/profile-gate";
import { ShelterWizard } from "./onboarding/shelter-wizard";

export default async function MemberLayout({ children }: { children: React.ReactNode }) {
  const token = await getMemberToken();
  if (!token) redirect("/login");
  // The selected event's shell and gates (playa-0i3qp.11.109): the link's ?eventId=, else the
  // remembered one, else the configured camp year. A year with several events asks for one.
  const { memberPortal } = getPlayaos(token);
  const selection = await getEventSelection();
  const loaded = await loadForEventSelection(
    selection,
    (scope) => memberPortal.getContext(scope),
    () => memberPortal.listPublishedEvents(),
  );
  if (loaded.kind === "pick") return <EventPickerShell events={loaded.events} year={loaded.year} />;
  // The read under the link's event succeeded: only now is the selection remembered (#2509 review),
  // and only for an event the member takes part in. On an event the bootstrap's `campYear` is the
  // member's visible participation (pending, confirmed, waitlisted, legacy_unknown) or null. A
  // non-participant's link still shows that event for this visit, but their bare visits stay on the
  // default scope, as before event selection existed (#2509 review, trace C).
  const remember =
    selection.kind === "event" && selection.source === "link" && loaded.value.campYear !== null ? (
      <RememberEventSelection value={formatEventRef(selection)} actions={{ rememberEventSelection }} />
    ) : loaded.forget ? (
      // A remembered event the API refused: this render already fell back to the default scope.
      <ForgetEventSelection value={loaded.forget} actions={{ forgetEventSelection }} />
    ) : null;
  const shellScope = loaded.scope;
  const { profile, campYear, shelterAssignmentData, unsignedDocs, errors, onboarding } = loaded.value;

  if (errors.profile) logError(errors.profile, { action: "MemberLayout/profileFetch" });
  if (errors.campYear) logError(errors.campYear, { action: "MemberLayout/campYearFetch" });
  if (errors.shelterIds) logError(errors.shelterIds, { action: "MemberLayout/currentYearShelterIdsFetch" });
  if (errors.shelterAssignment) logError(errors.shelterAssignment, { action: "MemberLayout/shelterAssignmentFetch" });

  const isAdmin = profile?.role === "admin" || profile?.role === "super_admin" || profile?.is_developer === true;

  const onboardingHeader = (
    <>
      <div className="flex-1 px-2">
        <Image
          src="/images/mascots/disco-ball-logo.webp"
          alt="Waffles & House logo"
          width={927}
          height={888}
          className="h-8 w-auto"
          priority
        />
      </div>
      <div className="flex flex-none items-center gap-2">
        {isAdmin && (
          <Link href="/admin/dashboard" className="btn btn-outline btn-sm">
            Admin Panel
          </Link>
        )}
        <UserMenu
          backend="playaos"
          name={profile?.name ?? ""}
          email={profile?.email ?? ""}
          photoUrl={profile?.profile_photo_path}
        />
      </div>
    </>
  );

  const legacyOnboarding = globalBackend() === "legacy";
  if (!legacyOnboarding) {
    if (!onboarding?.gates) throw new Error("Member onboarding progress is unavailable");
    if (onboarding.gates.nextGate !== null) {
      // Keyed on the snapshot's scope: the kit keeps the snapshot it mounted with, so a retained
      // layout rendering another event remounts the gate instead of writing A's form to B (#2509
      // review round 4). It sits under the same shell scope as the full portal.
      return (
        <ShellScopeProvider scope={shellScope}>
          <ToastProvider>
            {remember}
            <NotificationToastListener targetRole="member" />
            <PlayaosOnboarding
              key={onboardingScopeKey(onboarding)}
              snapshot={onboarding}
              accountSettingsUrl={getPlayaosPortalUrl("/member/settings/account")}
              header={onboardingHeader}
            />
          </ToastProvider>
        </ShellScopeProvider>
      );
    }
  }

  // Onboarding gate: require an EXPLICIT "attending" answer for the current
  // camp year before accessing the rest of the member portal. Anyone whose
  // attendance is null, undecided, or not_attending sees only the gate page —
  // which shows their current decision and lets them update it. Skip for
  // applicants (still in application process).
  const attendanceResponse = campYear?.attendance_response ?? null;
  const hasConfirmedAttending = attendanceResponse === "attending";
  const needsAttendanceConfirmation = legacyOnboarding && profile?.role !== "applicant" && !hasConfirmedAttending;
  const firstName = (profile?.name ?? "").split(" ")[0];

  // Members who explicitly opted out skip camp-prep gates (documents, profile,
  // shelter). The password gate still applies — it's account security, not
  // camp prep. Members can revisit via /member/profile.
  const isNotAttendingThisYear = isNotAttending(campYear?.attendance_response);

  const hasUnsignedDocs = legacyOnboarding && unsignedDocs.length > 0;

  // Profile completeness gate: check required fields (only after attendance + documents)
  const profileFields = {
    first_name: profile?.first_name ?? null,
    last_name: profile?.last_name ?? null,
    phone: profile?.phone ?? null,
    emergency_contact_name: profile?.emergency_contact_name ?? null,
    emergency_contact_phone: profile?.emergency_contact_phone ?? null,
    dietary_restrictions: profile?.dietary_restrictions ?? null,
    tshirt_size: profile?.tshirt_size ?? null,
    transport_mode: campYear?.transport_mode ?? null,
  };
  const hasIncompleteProfile =
    legacyOnboarding &&
    !needsAttendanceConfirmation &&
    !isNotAttendingThisYear &&
    !hasUnsignedDocs &&
    profile?.role !== "applicant" &&
    (!profileFields.first_name ||
      !profileFields.last_name ||
      !profileFields.phone ||
      !profileFields.emergency_contact_name ||
      !profileFields.emergency_contact_phone ||
      !profileFields.dietary_restrictions?.length ||
      !profileFields.tshirt_size ||
      !profileFields.transport_mode);

  // Password gate: shown first, only for non-applicants who haven't set a password yet.
  // Determined explicitly via the profile.onboarding_password_done flag.
  const needsPasswordSetup = legacyOnboarding && profile?.role !== "applicant" && !profile?.onboarding_password_done;

  // Shelter wizard gate: shown last, only for attending or undecided non-applicants without a confirmed shelter assignment
  const hasShelterAssignment = !!shelterAssignmentData;
  const isAttending = campYear?.attendance_response !== "not_attending";
  const needsShelterWizard =
    legacyOnboarding &&
    !needsPasswordSetup &&
    !needsAttendanceConfirmation &&
    !hasUnsignedDocs &&
    !hasIncompleteProfile &&
    profile?.role !== "applicant" &&
    isAttending &&
    !campYear?.shelter_wizard_done &&
    !hasShelterAssignment;

  // Track whether the member has cleared every upstream onboarding gate.
  // When false, ancillary surfaces like the bike-interest modal MUST stay
  // hidden so they can't stack on top of an active onboarding gate.
  const inFullMemberPortal =
    !needsPasswordSetup &&
    !needsAttendanceConfirmation &&
    !hasUnsignedDocs &&
    !hasIncompleteProfile &&
    !needsShelterWizard;

  // Attendance gate is a full-portal takeover — no drawer, no nav, no
  // member dashboard. Staff retain their admin link; everyone retains sign-out.
  // Members must pick "attending" before opening camp preparation.
  if (needsAttendanceConfirmation) {
    return (
      <ToastProvider>
        {remember}
        <NotificationToastListener targetRole="member" />
        <div className="flex min-h-screen flex-col bg-base-200">
          <div className="navbar sticky top-0 z-40 w-full bg-base-200">
            <div className="flex-1 px-2">
              <Image
                src="/images/mascots/disco-ball-logo.webp"
                alt="Waffles & House logo"
                width={927}
                height={888}
                className="h-8 w-auto"
                priority
              />
            </div>
            <div className="flex flex-none items-center gap-2">
              {isAdmin && (
                <Link href="/admin/dashboard" className="btn btn-outline btn-sm">
                  Admin Panel
                </Link>
              )}
              <UserMenu
                backend={globalBackend()}
                name={profile?.name ?? ""}
                email={profile?.email ?? ""}
                photoUrl={profile?.profile_photo_path}
              />
            </div>
          </div>
          <main className="flex flex-1 items-center justify-center p-4 md:p-8">
            <AttendanceGate
              memberName={firstName}
              currentResponse={attendanceResponse}
              actions={{ setAttendanceResponse }}
            />
          </main>
        </div>
      </ToastProvider>
    );
  }

  // Determine what to render in the main content area
  let mainContent: React.ReactNode;
  if (needsPasswordSetup) {
    mainContent = (
      <PasswordGate
        actions={{ setPassword: setPasswordAndMarkDone, skip: skipPasswordGate }}
        accountSettingsUrl={globalBackend() === "playaos" ? getPlayaosPortalUrl("/member/settings/account") : undefined}
      />
    );
  } else if (hasUnsignedDocs) {
    mainContent = (
      <DocumentSigningGate
        documents={unsignedDocs}
        actions={{ sign: signDocument, getDownloadUrl: getDocumentDownloadUrl }}
        defaultLegalName={[profile?.first_name, profile?.last_name].filter(Boolean).join(" ")}
      />
    );
  } else if (hasIncompleteProfile) {
    mainContent = <ProfileGate profile={profileFields} actions={{ updateRequiredFields }} />;
  } else if (needsShelterWizard) {
    mainContent = (
      <ShelterWizard
        firstName={profile?.first_name ?? "Camper"}
        actions={{
          markShelterWizardDone,
          createShelterAndMarkWizardDone,
          createRvShelterAndMarkWizardDone,
          searchMembers,
          searchShelters,
          requestJoinShelter,
          requestPayerShelter,
          getPendingPayerRequests,
          resolvePendingPayerRequests,
        }}
      />
    );
  } else {
    mainContent = children;
  }

  const memberShell = (
    <MemberShellLayout
      navbarLogo={
        <Image
          src="/images/mascots/disco-ball-logo.webp"
          alt="Waffles & House logo"
          width={927}
          height={888}
          className="h-8 w-auto"
          priority
        />
      }
      sidebarLogo={
        <Image
          src="/images/mascots/disco-ball-logo.webp"
          alt="Waffles & House logo"
          width={927}
          height={888}
          className="w-[180px]"
          priority
        />
      }
      userMenuSlot={
        <UserMenu
          name={profile?.name ?? ""}
          email={profile?.email ?? ""}
          photoUrl={profile?.profile_photo_path}
          backend={globalBackend()}
        />
      }
      nav={<MemberNav portalOrigin={playaosPortalOrigin()} />}
      sidebarFooter={
        isAdmin ? (
          <Link href="/admin/dashboard" className="btn btn-outline w-full">
            Admin Panel
          </Link>
        ) : undefined
      }
    >
      {mainContent}
      {inFullMemberPortal && <BikeInterestModalGate actions={{ submitBikeInterest }} />}
    </MemberShellLayout>
  );

  // Everything under this shell follows the scope it rendered for (#2509 review, r4559518328): links
  // carry it, and a page read for another scope reloads both.
  return (
    <ShellScopeProvider scope={shellScope}>
      <ToastProvider>
        {remember}
        <NotificationToastListener targetRole="member" />
        {onboarding && !legacyOnboarding ? (
          <PlayaosOnboarding
            key={onboardingScopeKey(onboarding)}
            snapshot={onboarding}
            header={onboardingHeader}
            accountSettingsUrl={getPlayaosPortalUrl("/member/settings/account")}
            readyContent={memberShell}
          />
        ) : (
          memberShell
        )}
      </ToastProvider>
    </ShellScopeProvider>
  );
}

/**
 * The shell before an event is chosen: logo, sign-out and the picker, no member navigation. When the
 * camp's event list could not be read, a notice with a reload link stands in for the picker.
 */
function EventPickerShell({ events, year }: { events: EventSummary[] | "unavailable"; year?: number }) {
  return (
    <ToastProvider>
      <div className="flex min-h-screen flex-col bg-base-200">
        <div className="navbar sticky top-0 z-40 w-full bg-base-200">
          <div className="flex-1 px-2">
            <Image
              src="/images/mascots/disco-ball-logo.webp"
              alt="Waffles & House logo"
              width={927}
              height={888}
              className="h-8 w-auto"
              priority
            />
          </div>
          <div className="flex flex-none items-center gap-2">
            <UserMenu backend={globalBackend()} name="" email="" />
          </div>
        </div>
        <main className="flex flex-1 items-center justify-center p-4 md:p-8">
          {events === "unavailable" ? <EventListUnavailable /> : <EventPicker events={events} year={year} />}
        </main>
      </div>
    </ToastProvider>
  );
}

function EventListUnavailable() {
  return (
    <div role="status" className="alert max-w-md">
      <span>We could not load this year&apos;s events. Try again in a moment.</span>
      {/* A plain anchor to the dashboard in the default scope: a full reload, with no event in the link. */}
      <a href="/member/dashboard" className="btn btn-sm">
        Reload
      </a>
    </div>
  );
}
