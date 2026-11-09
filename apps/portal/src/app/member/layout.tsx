import { headers } from "next/headers";
import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";

import { listMemberEvents } from "@playa-os/db/queries";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { isNotAttending } from "@playa-os/portal-data/contracts/attendance";
import { validateCustomFieldAnswers } from "@playa-os/portal-data/contracts/custom-fields";
import { countUnreadNotificationsForNav } from "@playa-os/portal-data/notifications/inbox";
import { getLeadGroup } from "@playa-os/portal-data/queries/member-groups";
import { getMemberGroupMembership } from "@playa-os/portal-data/queries/member-groups-lifecycle";
import { isPathAllowed } from "@playa-os/portal-data/settings/member-features";
import { getMemberFeatureAccess } from "@playa-os/portal-data/settings/member-features-store";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { ToastProvider } from "@playa-os/portal-ui/ui/toast";
import { Button, Card, MemberShellLayout } from "@playaos/ui-kit";

import { GateShellLayout } from "@/components/gate-shell-layout";
import { MemberEventPicker } from "@/components/member-event-picker";
import { MemberNav } from "@/components/member-nav";
import { NotificationToastListener } from "@/components/notification-toast-listener";
import { UserMenu } from "@/components/user-menu";
import { redirectMissingProfileToNoAccess } from "@/lib/auth/no-access";
import { getLogoProps } from "@/lib/branding/site-images";
import { getRequestEventFeatures } from "@/lib/event-features";
import { getGravatarUrl } from "@/lib/gravatar";
import { getRequestEventContext, MEMBER_EVENT_OPTIONS } from "@/lib/request-event-context";

import { signDocument } from "./documents/actions";
import { loadMemberContext } from "./load-member-context";
import { MemberProviders } from "./member-providers";
import {
  completeEventRequirement,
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
import { EventRequirementsGate } from "./onboarding/event-requirements-gate";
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
    getRequestEventContext(eventActor, "read_member_event", MEMBER_EVENT_OPTIONS),
    listMemberEvents(orgId, profileId),
  ]);

  // Member-feature ACL: if this route belongs to a feature an admin disabled,
  // bounce to the dashboard — can't be bypassed by typing the URL. The nav below
  // also hides disabled items. Core routes (dashboard/profile/settings) and
  // onboarding always pass.
  const featureAccess = await getMemberFeatureAccess(orgId);
  // Leader-only "My group" nav item (PLA-970). Indexed lookup on (profile, org, role, status).
  // True for leaders AND managed members — the group page serves both (PLA-976).
  const [ledGroup, managedMembership, unreadNotifications, eventFeatures] = await Promise.all([
    getLeadGroup(profileId, orgId),
    getMemberGroupMembership(profileId, orgId),
    // Nav badge for the notification inbox (PLA-984). Counts rows in notification_log
    // addressed to this profile that postdate its notifications_last_seen_at high-water mark.
    // Single query on purpose — this layout renders on every member page.
    countUnreadNotificationsForNav({ orgId, profileId }),
    getRequestEventFeatures("member"),
  ]);
  const inGroup = ledGroup !== null || managedMembership !== null;
  const requestPathname = headerList.get("x-pathname") ?? "";
  if (!isPathAllowed(featureAccess, requestPathname)) {
    redirect("/member/dashboard");
  }

  // Load shared profile data plus readiness for only the selected event.
  // Non-blocking read failures come back in `errors` so the shell still renders.
  const eventYear = selectedEvent?.startDate ? Number(selectedEvent.startDate.slice(0, 4)) : undefined;
  const { profile, eventReadiness, org, unsignedDocs, questionnaireDefinitions, errors } = await loadMemberContext(
    profileId,
    orgId,
    selectedEvent?.id,
  );
  for (const [step, error] of Object.entries(errors)) {
    if (error) logError(error, { action: "member/layout/loadMemberContext", extra: { step, profileId, orgId } });
  }

  const logo = getLogoProps(org ?? undefined);
  // Event year is display metadata only; it never resolves operational event identity.
  const waiverVars = { campName: org?.name ?? "", eventYear: eventYear ?? "" };

  const attendanceResponse = eventReadiness?.participation.attendanceResponse ?? null;
  const isNotAttendingThisEvent = isNotAttending(attendanceResponse);

  const isAdmin = profile?.role === "admin" || profile?.role === "super_admin" || profile?.isDeveloper === true;

  // Supabase Auth owns account credentials; password setup is handled from
  // account settings rather than blocking portal navigation.
  const needsPasswordSetup = false;

  // Onboarding gate: require an attendance response before accessing member portal.
  // Skip for applicants (still in application process).
  const needsAttendanceConfirmation =
    !!selectedEvent &&
    !!eventReadiness &&
    !needsPasswordSetup &&
    profile?.role !== "applicant" &&
    attendanceResponse === null;
  const needsEventSelection = !selectedEvent && memberEvents.length > 0 && profile?.role !== "applicant";
  const firstName = (profile?.name ?? "").split(" ")[0];
  // Bind gate writes to the event this page rendered, not the shared preference cookie.
  const renderedEventId = selectedEvent?.id ?? null;

  // Document signing gate: unsignedDocs is already empty for applicants, members who
  // haven't answered attendance, and members who opted out of this event (see loader).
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
    transport_mode: eventReadiness?.campDetails?.transportMode ?? null,
  };
  const requiresTransportMode = !!selectedEvent && !!eventReadiness?.campLogisticsEnabled;
  // Shirts ship with camp logistics; dietary feeds the kitchen. The annual view (no event) asks for both.
  const requiresTshirtSize = !selectedEvent || !!eventReadiness?.campLogisticsEnabled;
  const requiresDietary = !selectedEvent || !!eventReadiness?.kitchenEnabled;
  const hasIncompleteProfile =
    !needsPasswordSetup &&
    !needsAttendanceConfirmation &&
    !hasUnsignedDocs &&
    !isNotAttendingThisEvent &&
    profile?.role !== "applicant" &&
    (!profileFields.first_name ||
      !profileFields.last_name ||
      !profileFields.phone ||
      !profileFields.emergency_contact_name ||
      !profileFields.emergency_contact_phone ||
      (requiresDietary && !profileFields.dietary_restrictions?.length) ||
      (requiresTshirtSize && !profileFields.tshirt_size) ||
      (requiresTransportMode && !profileFields.transport_mode));

  const sharedQuestionnaireValues =
    profile?.customFields && typeof profile.customFields === "object" && !Array.isArray(profile.customFields)
      ? profile.customFields
      : {};
  // Transport answers persist only on a selected event with camp logistics, so hide them otherwise;
  // a visible required question that cannot be saved would come back forever.
  const activeQuestionnaireDefinitions =
    !selectedEvent || !eventReadiness?.campLogisticsEnabled
      ? questionnaireDefinitions.filter((definition) => definition.target !== "campYear.transportMode")
      : questionnaireDefinitions;
  const eventTransportAnswers =
    selectedEvent && eventReadiness?.campLogisticsEnabled
      ? Object.fromEntries(
          activeQuestionnaireDefinitions
            .filter((definition) => definition.target === "campYear.transportMode")
            .map((definition) => [definition.key, eventReadiness.campDetails?.transportMode ?? null]),
        )
      : {};
  const questionnaireValues = { ...sharedQuestionnaireValues, ...eventTransportAnswers };
  const hasIncompleteQuestionnaire =
    !needsPasswordSetup &&
    !needsAttendanceConfirmation &&
    !hasUnsignedDocs &&
    !hasIncompleteProfile &&
    !isNotAttendingThisEvent &&
    profile?.role !== "applicant" &&
    activeQuestionnaireDefinitions.length > 0 &&
    validateCustomFieldAnswers(activeQuestionnaireDefinitions, questionnaireValues).errors.length > 0;

  const attendingSelectedEvent = eventReadiness !== null && attendanceResponse === "attending";
  const hasIncompleteEventRequirements =
    attendingSelectedEvent &&
    eventReadiness.participation.status === "confirmed" &&
    profile?.role !== "applicant" &&
    eventReadiness.requirements.some(
      (requirement) => requirement.completionMode === "self_attest" && !requirement.completed,
    );

  // Shelter readiness is tied to this event participation and its event-scoped assignments.
  const needsShelterWizard =
    attendingSelectedEvent &&
    eventReadiness.participation.status === "confirmed" &&
    eventReadiness.campLogisticsEnabled &&
    !needsPasswordSetup &&
    !needsAttendanceConfirmation &&
    !hasUnsignedDocs &&
    !hasIncompleteProfile &&
    !hasIncompleteQuestionnaire &&
    profile?.role !== "applicant" &&
    !eventReadiness.campDetails?.shelterWizardDone &&
    !eventReadiness.hasConfirmedShelter;

  const isGateActive =
    needsEventSelection ||
    needsPasswordSetup ||
    needsAttendanceConfirmation ||
    hasUnsignedDocs ||
    hasIncompleteProfile ||
    hasIncompleteQuestionnaire ||
    hasIncompleteEventRequirements ||
    needsShelterWizard;

  // Onboarding gate order (password setup is no longer part of it, PLA-815+). Only the first unmet
  // gate renders, so its position tells the member where they are in the sequence.
  const gateSequence = [
    "attendance",
    "documents",
    "profile",
    "questionnaire",
    "event_requirements",
    "shelter",
  ] as const;
  const GATE_LABELS: Record<(typeof gateSequence)[number], string> = {
    attendance: "Confirm your attendance",
    documents: "Sign required documents",
    profile: "Complete your profile",
    questionnaire: "Answer the questionnaire",
    event_requirements: "Complete event requirements",
    shelter: "Tell us about your shelter",
  };
  const activeGate =
    !isGateActive || needsEventSelection
      ? null
      : needsAttendanceConfirmation
        ? "attendance"
        : hasUnsignedDocs
          ? "documents"
          : hasIncompleteProfile
            ? "profile"
            : hasIncompleteQuestionnaire
              ? "questionnaire"
              : hasIncompleteEventRequirements
                ? "event_requirements"
                : "shelter";
  const gateStep =
    activeGate !== null
      ? { index: gateSequence.indexOf(activeGate) + 1, total: gateSequence.length, label: GATE_LABELS[activeGate] }
      : undefined;

  // Determine what to render in the main content area
  // Fail closed without crashing the shell: when the selected event's readiness can't load, no
  // gate can be evaluated, so hold the member on a retry card instead of rendering the portal.
  const eventReadinessUnavailable = !!selectedEvent && !!errors.eventReadiness;

  // Event registration and its preparation checklist are how a volunteer joins, leaves and gets
  // ready for an event, so no event-selection or prep gate may replace them.
  const isEventRegistrationRoute =
    requestPathname === "/member/events" || requestPathname.startsWith("/member/events/");

  let mainContent: React.ReactNode;
  if (isEventRegistrationRoute) {
    mainContent = children;
  } else if (eventReadinessUnavailable) {
    mainContent = (
      <Card title="We couldn't load your event status">
        <p className="text-base-content/60">Refresh the page to try again.</p>
      </Card>
    );
  } else if (needsEventSelection) {
    mainContent = (
      <Card title="Choose an event">
        <p className="text-base-content/60">Select an event above to continue to your member portal.</p>
      </Card>
    );
  } else if (needsPasswordSetup) {
    mainContent = (
      <PasswordGate memberName={firstName} actions={{ setPasswordAndMarkDone, skipPasswordGate }} logoSrc={logo.src} />
    );
  } else if (needsAttendanceConfirmation) {
    mainContent = (
      <AttendanceGate
        memberName={firstName}
        eventName={selectedEvent?.name ?? "this event"}
        actions={{ setAttendanceResponse: setAttendanceResponse.bind(null, renderedEventId) }}
        logoSrc={logo.src}
      />
    );
  } else if (hasUnsignedDocs) {
    mainContent = (
      <DocumentSigningGate
        documents={unsignedDocs}
        signerName={profile?.name ?? ""}
        vars={waiverVars}
        actions={{ sign: signDocument.bind(null, renderedEventId ?? "") }}
        logoSrc={logo.src}
      />
    );
  } else if (hasIncompleteProfile) {
    mainContent = (
      <ProfileGate
        profile={profileFields}
        requireTransportMode={requiresTransportMode}
        requireDietary={requiresDietary}
        requireTshirtSize={requiresTshirtSize}
        eventName={selectedEvent?.name}
        actions={{ updateRequiredFields: updateRequiredFields.bind(null, renderedEventId) }}
        logoSrc={logo.src}
      />
    );
  } else if (hasIncompleteQuestionnaire) {
    mainContent = (
      <QuestionnaireGate
        definitions={activeQuestionnaireDefinitions}
        values={questionnaireValues}
        actions={{ updateQuestionnaire: updateQuestionnaire.bind(null, renderedEventId) }}
        logoSrc={logo.src}
      />
    );
  } else if (hasIncompleteEventRequirements && eventReadiness) {
    mainContent = (
      <EventRequirementsGate
        requirements={eventReadiness.requirements}
        actions={{ completeRequirement: completeEventRequirement.bind(null, renderedEventId) }}
        logoSrc={logo.src}
      />
    );
  } else if (needsShelterWizard) {
    mainContent = (
      <ShelterWizard
        memberName={firstName}
        currentUserId={profileId}
        actions={{
          markShelterWizardDone: markShelterWizardDone.bind(null, renderedEventId),
          createShelterAndMarkWizardDone: createShelterAndMarkWizardDone.bind(null, renderedEventId),
          createRvShelterAndMarkWizardDone: createRvShelterAndMarkWizardDone.bind(null, renderedEventId),
          requestShelterJoin: requestShelterJoin.bind(null, renderedEventId),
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
            nav={
              <MemberNav
                access={featureAccess}
                eventFeatures={eventFeatures}
                inGroup={inGroup}
                unreadNotifications={unreadNotifications}
              />
            }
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
