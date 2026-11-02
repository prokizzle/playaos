import { headers } from "next/headers";
import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";

import { listMemberEvents } from "@playa-os/db/queries";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { isNotAttending } from "@playa-os/portal-data/contracts/attendance";
import { validateCustomFieldAnswers } from "@playa-os/portal-data/contracts/custom-fields";
import { countUnreadNotificationsForNav } from "@playa-os/portal-data/notifications/inbox";
import { getActiveYear } from "@playa-os/portal-data/queries/active-year";
import { upsertCampYear } from "@playa-os/portal-data/queries/camp-years";
import { getLeadGroup } from "@playa-os/portal-data/queries/member-groups";
import { getMemberGroupMembership } from "@playa-os/portal-data/queries/member-groups-lifecycle";
import { isPathAllowed } from "@playa-os/portal-data/settings/member-features";
import { getMemberFeatureAccess } from "@playa-os/portal-data/settings/member-features-store";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { ToastProvider } from "@playa-os/portal-ui/ui/toast";
import { Button, MemberShellLayout } from "@playaos/ui-kit";

import { GateShellLayout } from "@/components/gate-shell-layout";
import { MemberEventPicker } from "@/components/member-event-picker";
import { MemberNav } from "@/components/member-nav";
import { NotificationToastListener } from "@/components/notification-toast-listener";
import { UserMenu } from "@/components/user-menu";
import { redirectMissingProfileToNoAccess } from "@/lib/auth/no-access";
import { getLogoProps } from "@/lib/branding/site-images";
import { getGravatarUrl } from "@/lib/gravatar";
import { getRequestEventContext } from "@/lib/request-event-context";

import { signDocument } from "./documents/actions";
import { loadMemberContext } from "./load-member-context";
import { MemberProviders } from "./member-providers";
import {
  createRvShelterAndMarkWizardDone,
  createShelterAndMarkWizardDone,
  markShelterWizardDone,
  requestShelterJoin,
  setAttendanceResponse,
  setPasswordAndMarkDone,
  skipPasswordGate,
  updateQuestionnaire,
  updateRequiredFields,
} from "./onboarding/actions";
import { AttendanceGate } from "./onboarding/attendance-gate";
import { DocumentSigningGate } from "./onboarding/document-signing-gate";
import { PasswordGate } from "./onboarding/password-gate";
import { ProfileGate } from "./onboarding/profile-gate";
import { QuestionnaireGate } from "./onboarding/questionnaire-gate";
import { ShelterWizard } from "./onboarding/shelter-wizard";

export default async function MemberLayout({ children }: { children: React.ReactNode }) {
  // Sanity draft preview: render children directly with minimal shell when ?_sanity_c is present
  const headerList = await headers();
  if (headerList.get("x-sanity-preview") === "1") {
    return <main className="flex-1 p-4 md:p-8">{children}</main>;
  }

  let authContext: Awaited<ReturnType<typeof requireOrgContext>>;
  try {
    authContext = await requireOrgContext();
  } catch (err) {
    // Only handles AuthError("Profile not found") → redirect to /no-access.
    // All other errors must propagate to the Next.js error boundary —
    // do NOT remove this re-throw.
    redirectMissingProfileToNoAccess(err);
    throw err;
  }
  const { profileId, orgId } = authContext;
  const eventActor = { orgId, profileId, role: authContext.role };
  const [selectedEvent, memberEvents] = await Promise.all([
    getRequestEventContext(eventActor, "read_member_event", {
      allowEvent: (event) => event.status === "published",
    }),
    listMemberEvents(orgId, profileId),
  ]);

  // Member-feature ACL: if this route belongs to a feature an admin disabled,
  // bounce to the dashboard — can't be bypassed by typing the URL. The nav below
  // also hides disabled items. Core routes (dashboard/profile/settings) and
  // onboarding always pass.
  const featureAccess = await getMemberFeatureAccess(orgId);
  // Leader-only "My group" nav item (PLA-970). Indexed lookup on (profile, org, role, status).
  // True for leaders AND managed members — the group page serves both (PLA-976).
  const [ledGroup, managedMembership, unreadNotifications] = await Promise.all([
    getLeadGroup(profileId, orgId),
    getMemberGroupMembership(profileId, orgId),
    // Nav badge for the notification inbox (PLA-984). Counts rows in notification_log
    // addressed to this profile that postdate its notifications_last_seen_at high-water mark.
    // Single query on purpose — this layout renders on every member page.
    countUnreadNotificationsForNav({ orgId, profileId }),
  ]);
  const inGroup = ledGroup !== null || managedMembership !== null;
  const requestPathname = headerList.get("x-pathname") ?? "";
  if (!isPathAllowed(featureAccess, requestPathname)) {
    redirect("/member/dashboard");
  }

  const activeYear = await getActiveYear(orgId);
  const year = activeYear?.year ?? new Date().getFullYear();

  // Load profile / camp-year / org + the gate-relevant doc & shelter data in one place.
  // Non-blocking read failures come back in `errors` so the shell still renders.
  const { profile, campYear, org, unsignedDocs, hasConfirmedShelter, questionnaireDefinitions, errors } =
    await loadMemberContext(profileId, orgId, year);
  for (const [step, error] of Object.entries(errors)) {
    if (error) logError(error, { action: "member/layout/loadMemberContext", extra: { step, profileId, orgId } });
  }

  const logo = getLogoProps(org ?? undefined);
  // Waiver placeholder values from data already loaded (org name + active year).
  const waiverVars = { campName: org?.name ?? "", eventYear: year };

  const hasAnsweredAttendance = campYear?.attendanceResponse != null;
  const isNotAttendingThisYear = isNotAttending(campYear?.attendanceResponse ?? null);

  const isAdmin = profile?.role === "admin" || profile?.role === "super_admin" || profile?.isDeveloper === true;

  // A: Ensure a camp year row exists for any non-applicant member on the active year.
  // approveApplication creates it, but manual creates and backfills may not. Guard on
  // !errors.campYear so a transient read failure (campYear null because the read threw,
  // not because the row is missing) doesn't trigger a spurious upsert.
  if (!campYear && !errors.campYear && activeYear && profile?.role !== "applicant") {
    try {
      await upsertCampYear(profileId, activeYear.year, orgId);
    } catch (err) {
      logError(err, { action: "member/layout/upsertCampYear", extra: { profileId, year: activeYear.year, orgId } });
    }
  }

  // Supabase Auth owns account credentials; password setup is handled from
  // account settings rather than blocking portal navigation.
  const needsPasswordSetup = false;

  // Onboarding gate: require an attendance response before accessing member portal.
  // Skip for applicants (still in application process).
  const needsAttendanceConfirmation = !needsPasswordSetup && profile?.role !== "applicant" && !hasAnsweredAttendance;
  const firstName = (profile?.name ?? "").split(" ")[0];

  // Document signing gate: unsignedDocs is already empty for applicants, members who
  // haven't answered attendance, and members who opted out for the year (see loader).
  const hasUnsignedDocs = unsignedDocs.length > 0;

  // Camp-prep gates (documents / profile completeness / shelter) don't apply to members
  // who answered "not_attending" — they've opted out of camp this year (PLA-815).
  const profileFields = {
    first_name: profile?.firstName ?? null,
    last_name: profile?.lastName ?? null,
    phone: profile?.phone ?? null,
    emergency_contact_name: profile?.emergencyContactName ?? null,
    emergency_contact_phone: profile?.emergencyContactPhone ?? null,
    dietary_restrictions: profile?.dietaryRestrictions ?? null,
    tshirt_size: profile?.tshirtSize ?? null,
    transport_mode: campYear?.transportMode ?? null,
  };
  const hasIncompleteProfile =
    !needsPasswordSetup &&
    !needsAttendanceConfirmation &&
    !hasUnsignedDocs &&
    !isNotAttendingThisYear &&
    profile?.role !== "applicant" &&
    (!profileFields.first_name ||
      !profileFields.last_name ||
      !profileFields.phone ||
      !profileFields.emergency_contact_name ||
      !profileFields.emergency_contact_phone ||
      !profileFields.dietary_restrictions?.length ||
      !profileFields.tshirt_size ||
      !profileFields.transport_mode);

  const questionnaireValues =
    profile?.customFields && typeof profile.customFields === "object" && !Array.isArray(profile.customFields)
      ? profile.customFields
      : {};
  const hasIncompleteQuestionnaire =
    !needsPasswordSetup &&
    !needsAttendanceConfirmation &&
    !hasUnsignedDocs &&
    !hasIncompleteProfile &&
    !isNotAttendingThisYear &&
    profile?.role !== "applicant" &&
    questionnaireDefinitions.length > 0 &&
    validateCustomFieldAnswers(questionnaireDefinitions, questionnaireValues).errors.length > 0;

  // Shelter wizard gate: shown after the profile gate when the member has no confirmed
  // shelter assignment for the year (hasConfirmedShelter comes from the loader).
  const needsShelterWizard =
    !needsPasswordSetup &&
    !needsAttendanceConfirmation &&
    !hasUnsignedDocs &&
    !hasIncompleteProfile &&
    !hasIncompleteQuestionnaire &&
    !isNotAttendingThisYear &&
    profile?.role !== "applicant" &&
    !campYear?.shelterWizardDone &&
    !hasConfirmedShelter;

  const isGateActive =
    needsPasswordSetup ||
    needsAttendanceConfirmation ||
    hasUnsignedDocs ||
    hasIncompleteProfile ||
    hasIncompleteQuestionnaire ||
    needsShelterWizard;

  // Onboarding gate order (password setup is no longer part of it, PLA-815+). Only the first unmet
  // gate renders, so its position tells the member where they are in the sequence.
  const gateSequence = ["attendance", "documents", "profile", "questionnaire", "shelter"] as const;
  const GATE_LABELS: Record<(typeof gateSequence)[number], string> = {
    attendance: "Confirm your attendance",
    documents: "Sign required documents",
    profile: "Complete your profile",
    questionnaire: "Answer the questionnaire",
    shelter: "Tell us about your shelter",
  };
  const activeGate = !isGateActive
    ? null
    : needsAttendanceConfirmation
      ? "attendance"
      : hasUnsignedDocs
        ? "documents"
        : hasIncompleteProfile
          ? "profile"
          : hasIncompleteQuestionnaire
            ? "questionnaire"
            : "shelter";
  const gateStep =
    activeGate !== null
      ? { index: gateSequence.indexOf(activeGate) + 1, total: gateSequence.length, label: GATE_LABELS[activeGate] }
      : undefined;

  // Determine what to render in the main content area
  let mainContent: React.ReactNode;
  if (needsPasswordSetup) {
    mainContent = (
      <PasswordGate memberName={firstName} actions={{ setPasswordAndMarkDone, skipPasswordGate }} logoSrc={logo.src} />
    );
  } else if (needsAttendanceConfirmation) {
    mainContent = (
      <AttendanceGate memberName={firstName} year={year} actions={{ setAttendanceResponse }} logoSrc={logo.src} />
    );
  } else if (hasUnsignedDocs) {
    mainContent = (
      <DocumentSigningGate
        documents={unsignedDocs}
        signerName={profile?.name ?? ""}
        vars={waiverVars}
        actions={{ sign: signDocument }}
        logoSrc={logo.src}
      />
    );
  } else if (hasIncompleteProfile) {
    mainContent = <ProfileGate profile={profileFields} actions={{ updateRequiredFields }} logoSrc={logo.src} />;
  } else if (hasIncompleteQuestionnaire) {
    mainContent = (
      <QuestionnaireGate
        definitions={questionnaireDefinitions}
        values={questionnaireValues}
        actions={{ updateQuestionnaire }}
        logoSrc={logo.src}
      />
    );
  } else if (needsShelterWizard) {
    mainContent = (
      <ShelterWizard
        memberName={firstName}
        currentUserId={profileId}
        actions={{
          markShelterWizardDone,
          createShelterAndMarkWizardDone,
          createRvShelterAndMarkWizardDone,
          requestShelterJoin,
        }}
        logoSrc={logo.src}
      />
    );
  } else {
    mainContent = children;
  }

  const navbarLogo = <Image src={logo.src} alt={logo.alt} width={927} height={888} className="h-8 w-auto" priority />;
  const sidebarLogo = <Image src={logo.src} alt={logo.alt} width={927} height={888} className="w-[180px]" priority />;

  const userMenuSlot = (
    <UserMenu
      name={profile?.name ?? null}
      profilePhotoPath={profile?.profilePhotoPath ?? null}
      gravatarUrl={getGravatarUrl(profile?.email ?? "", 64)}
    />
  );

  return (
    <MemberProviders>
      <ToastProvider>
        <NotificationToastListener orgId={orgId} />
        {isGateActive ? (
          <GateShellLayout navbarLogo={navbarLogo} userMenuSlot={userMenuSlot} step={gateStep}>
            <div className="mx-auto w-full max-w-5xl space-y-4">
              <MemberEventPicker events={memberEvents} selectedEventId={selectedEvent?.id} />
              {mainContent}
            </div>
          </GateShellLayout>
        ) : (
          <MemberShellLayout
            navbarLogo={navbarLogo}
            sidebarLogo={sidebarLogo}
            profileName={profile?.name ?? undefined}
            userMenuSlot={userMenuSlot}
            nav={<MemberNav access={featureAccess} inGroup={inGroup} unreadNotifications={unreadNotifications} />}
            sidebarFooter={
              isAdmin && (
                <Button asChild variant="outline" className="w-full">
                  <Link href="/admin/dashboard">Admin Panel</Link>
                </Button>
              )
            }
          >
            <div className="space-y-4">
              <MemberEventPicker events={memberEvents} selectedEventId={selectedEvent?.id} />
              {mainContent}
            </div>
          </MemberShellLayout>
        )}
      </ToastProvider>
    </MemberProviders>
  );
}
