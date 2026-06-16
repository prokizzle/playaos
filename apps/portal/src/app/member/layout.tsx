import { headers } from "next/headers";
import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";

import { db } from "@playa-os/db/client";
import {
  documentSignatures,
  documents,
  memberCampYears,
  organizations,
  profiles,
  shelterAssignments,
  shelters,
} from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { SIGNABLE_DOCUMENT_TYPES } from "@playa-os/portal-data/documents/document-types";
import { getActiveYear } from "@playa-os/portal-data/queries/active-year";
import type { AttendanceResponse } from "@playa-os/portal-data/queries/camp-years";
import { upsertCampYear } from "@playa-os/portal-data/queries/camp-years";
import { isPathAllowed } from "@playa-os/portal-data/settings/member-features";
import { getMemberFeatureAccess } from "@playa-os/portal-data/settings/member-features-store";
import type { WaiverContent } from "@playa-os/portal-data/waivers/types";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { ToastProvider } from "@playa-os/portal-ui/ui/toast";
import { Button, MemberShellLayout } from "@playaos/ui-kit";
import { and, eq, inArray } from "drizzle-orm";

import { GateShellLayout } from "@/components/gate-shell-layout";
import { MemberNav } from "@/components/member-nav";
import { NotificationToastListener } from "@/components/notification-toast-listener";
import { UserMenu } from "@/components/user-menu";
import { redirectMissingProfileToNoAccess } from "@/lib/auth/no-access";
import { getLogoProps } from "@/lib/branding/site-images";
import { getGravatarUrl } from "@/lib/gravatar";

import { signDocument } from "./documents/actions";
import { MemberProviders } from "./member-providers";
import {
  createRvShelterAndMarkWizardDone,
  createShelterAndMarkWizardDone,
  markShelterWizardDone,
  requestShelterJoin,
  setAttendanceResponse,
  setPasswordAndMarkDone,
  skipPasswordGate,
  updateRequiredFields,
} from "./onboarding/actions";
import { AttendanceGate } from "./onboarding/attendance-gate";
import { DocumentSigningGate } from "./onboarding/document-signing-gate";
import { PasswordGate } from "./onboarding/password-gate";
import { ProfileGate } from "./onboarding/profile-gate";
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

  // Member-feature ACL: if this route belongs to a feature an admin disabled,
  // bounce to the dashboard — can't be bypassed by typing the URL. The nav below
  // also hides disabled items. Core routes (dashboard/profile/settings) and
  // onboarding always pass.
  const featureAccess = await getMemberFeatureAccess(orgId);
  const requestPathname = headerList.get("x-pathname") ?? "";
  if (!isPathAllowed(featureAccess, requestPathname)) {
    redirect("/member/dashboard");
  }

  const activeYear = await getActiveYear(orgId);
  const year = activeYear?.year ?? new Date().getFullYear();

  // Profile id = auth user id (1:1 relationship)
  // Note: is_developer grants admin portal access without changing role
  const [profileData, campYearData, orgData] = await Promise.all([
    db.query.profiles.findFirst({
      where: and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)),
      columns: {
        name: true,
        email: true,
        role: true,
        isDeveloper: true,
        firstName: true,
        lastName: true,
        phone: true,
        emergencyContactName: true,
        emergencyContactPhone: true,
        dietaryRestrictions: true,
        tshirtSize: true,
        profilePhotoPath: true,
        onboardingPasswordDone: true,
      },
    }),
    db.query.memberCampYears.findFirst({
      where: and(
        eq(memberCampYears.userId, profileId),
        eq(memberCampYears.year, year),
        eq(memberCampYears.orgId, orgId),
      ),
      columns: { transportMode: true, attendanceResponse: true, shelterWizardDone: true },
    }),
    db.query.organizations.findFirst({
      where: eq(organizations.id, orgId),
      columns: { logoUrl: true, heroUrl: true, name: true },
    }),
  ]);

  const logo = getLogoProps(orgData ?? undefined);
  // Build waiver placeholder values from data already loaded above (org name +
  // active year) — no extra query, and runs after the parallel reads.
  const waiverVars = { campName: orgData?.name ?? "", eventYear: year };

  const campYear = campYearData as {
    transportMode?: string | null;
    attendanceResponse?: AttendanceResponse | null;
    shelterWizardDone?: boolean | null;
  } | null;

  const hasAnsweredAttendance = campYear?.attendanceResponse != null;
  const _isAttendingThisYear = campYear?.attendanceResponse === "attending";

  const profile = profileData as {
    name: string | null;
    email: string;
    role: string | null;
    isDeveloper?: boolean | null;
    firstName?: string | null;
    lastName?: string | null;
    phone?: string | null;
    emergencyContactName?: string | null;
    emergencyContactPhone?: string | null;
    dietaryRestrictions?: string[] | null;
    tshirtSize?: string | null;
    onboardingPasswordDone?: boolean | null;
    profilePhotoPath?: string | null;
  } | null;

  const isAdmin = profile?.role === "admin" || profile?.role === "super_admin" || profile?.isDeveloper === true;

  // A: Ensure a camp year row exists for any non-applicant member on the active year.
  // approveApplication creates it, but manual creates and backfills may not.
  if (!campYearData && activeYear && profile?.role !== "applicant") {
    try {
      await upsertCampYear(profileId, activeYear.year, orgId);
    } catch (err) {
      logError(err, { action: "member/layout/upsertCampYear", extra: { profileId, year: activeYear.year, orgId } });
    }
  }

  // Supabase Auth owns account credentials; password setup is handled from
  // account settings rather than blocking portal navigation.
  const needsPasswordSetup = false;

  // Onboarding gate: require an attendance response before accessing member portal
  // Skip for applicants (still in application process)
  const needsAttendanceConfirmation = !needsPasswordSetup && profile?.role !== "applicant" && !hasAnsweredAttendance;
  const firstName = (profile?.name ?? "").split(" ")[0];

  // Document signing gate: check for unsigned e-signable required documents (only after attendance confirmed)
  // Only documents with requires_esignature = true block portal access (uses embedded Documenso signing)
  let unsignedDocs: {
    id: string;
    name: string;
    description: string | null;
    content?: WaiverContent | null;
    requires_esignature?: boolean;
  }[] = [];
  if (!needsPasswordSetup && !needsAttendanceConfirmation && profile?.role !== "applicant") {
    const [requiredDocs, signatures] = await Promise.all([
      db.query.documents.findMany({
        where: and(
          eq(documents.year, year),
          eq(documents.isActive, true),
          inArray(documents.documentType, SIGNABLE_DOCUMENT_TYPES),
          eq(documents.requiresEsignature, true),
          eq(documents.orgId, orgId),
        ),
        columns: { id: true, name: true, description: true, content: true, requiresEsignature: true },
      }),
      db.query.documentSignatures.findMany({
        where: and(eq(documentSignatures.userId, profileId), eq(documentSignatures.orgId, orgId)),
        columns: { documentId: true },
      }),
    ]);

    const signedDocIds = new Set(signatures.map((s) => s.documentId));
    unsignedDocs = requiredDocs
      .filter((d) => !signedDocIds.has(d.id))
      .map((d) => ({
        id: d.id,
        name: d.name,
        description: d.description,
        content: (d.content ?? null) as WaiverContent | null,
        requires_esignature: true,
      }));
  }

  const hasUnsignedDocs = unsignedDocs.length > 0;

  // Profile completeness gate: check required fields (only after attendance + documents)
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
    profile?.role !== "applicant" &&
    (!profileFields.first_name ||
      !profileFields.last_name ||
      !profileFields.phone ||
      !profileFields.emergency_contact_name ||
      !profileFields.emergency_contact_phone ||
      !profileFields.dietary_restrictions?.length ||
      !profileFields.tshirt_size ||
      !profileFields.transport_mode);

  // Shelter wizard gate: shown after profile gate when member has no confirmed shelter assignment for the current year
  let needsShelterWizard = false;
  if (
    !needsPasswordSetup &&
    !needsAttendanceConfirmation &&
    !hasUnsignedDocs &&
    !hasIncompleteProfile &&
    profile?.role !== "applicant" &&
    !campYear?.shelterWizardDone
  ) {
    const confirmedAssignment = await db
      .select({ id: shelterAssignments.id })
      .from(shelterAssignments)
      .innerJoin(shelters, eq(shelterAssignments.shelterId, shelters.id))
      .where(
        and(
          eq(shelterAssignments.userId, profileId),
          eq(shelterAssignments.orgId, orgId),
          eq(shelterAssignments.status, "confirmed"),
          eq(shelters.year, year),
        ),
      )
      .limit(1);
    needsShelterWizard = confirmedAssignment.length === 0;
  }

  const isGateActive =
    needsPasswordSetup || needsAttendanceConfirmation || hasUnsignedDocs || hasIncompleteProfile || needsShelterWizard;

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
        <NotificationToastListener targetRole="member" />
        {isGateActive ? (
          <GateShellLayout navbarLogo={navbarLogo} userMenuSlot={userMenuSlot}>
            {mainContent}
          </GateShellLayout>
        ) : (
          <MemberShellLayout
            navbarLogo={navbarLogo}
            sidebarLogo={sidebarLogo}
            profileName={profile?.name ?? undefined}
            userMenuSlot={userMenuSlot}
            nav={<MemberNav access={featureAccess} />}
            sidebarFooter={
              isAdmin && (
                <Button asChild variant="outline" className="w-full">
                  <Link href="/admin/dashboard">Admin Panel</Link>
                </Button>
              )
            }
          >
            {mainContent}
          </MemberShellLayout>
        )}
      </ToastProvider>
    </MemberProviders>
  );
}
