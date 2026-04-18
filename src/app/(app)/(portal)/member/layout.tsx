import { headers } from "next/headers";
import Image from "next/image";
import Link from "next/link";

import { currentUser } from "@clerk/nextjs/server";
import { and, eq } from "drizzle-orm";
import { Menu } from "lucide-react";

import { MemberNav } from "@/components/member-nav";
import { NotificationToastListener } from "@/components/notification-toast-listener";
import { ToastProvider } from "@/components/ui/toast";
import { UserMenu } from "@/components/user-menu";
import { requireOrgContext } from "@/lib/auth/clerk";
import { getLogoProps } from "@/lib/cms/site-settings";
import { db } from "@/lib/drizzle";
import {
  documentSignatures,
  documents,
  memberCampYears,
  profiles,
  shelterAssignments,
  shelters,
} from "@/lib/drizzle/schema/schema";
import { getGravatarUrl } from "@/lib/gravatar";
import type { AttendanceResponse } from "@/lib/queries/camp-years";

import { signDocument } from "./documents/actions";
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

  const logo = getLogoProps();
  const [{ profileId, orgId }, clerkUser] = await Promise.all([requireOrgContext(), currentUser()]);

  // Profile id = auth user id (1:1 relationship)
  // Note: is_developer grants admin portal access without changing role
  const currentYear = new Date().getFullYear();
  const [profileData, campYearData] = await Promise.all([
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
        eq(memberCampYears.year, currentYear),
        eq(memberCampYears.orgId, orgId),
      ),
      columns: { transportMode: true, attendanceResponse: true, shelterWizardDone: true },
    }),
  ]);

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

  // Password gate: prompt magic-link users to set a password (first gate).
  // Only show for users without a password in Clerk, and who haven't completed/skipped the gate.
  // Skip for applicants (still in application process).
  const needsPasswordSetup =
    profile?.role !== "applicant" && !profile?.onboardingPasswordDone && clerkUser?.passwordEnabled === false;

  // Onboarding gate: require an attendance response before accessing member portal
  // Skip for applicants (still in application process)
  const needsAttendanceConfirmation = !needsPasswordSetup && profile?.role !== "applicant" && !hasAnsweredAttendance;
  const firstName = (profile?.name ?? "").split(" ")[0];

  // Document signing gate: check for unsigned e-signable required documents (only after attendance confirmed)
  // Only documents with requires_esignature = true block portal access (uses embedded Documenso signing)
  let unsignedDocs: { id: string; name: string; description: string | null; requires_esignature?: boolean }[] = [];
  if (!needsPasswordSetup && !needsAttendanceConfirmation && profile?.role !== "applicant") {
    const year = new Date().getFullYear();
    const [requiredDocs, signatures] = await Promise.all([
      db.query.documents.findMany({
        where: and(
          eq(documents.year, year),
          eq(documents.isActive, true),
          eq(documents.documentType, "required"),
          eq(documents.requiresEsignature, true),
          eq(documents.orgId, orgId),
        ),
        columns: { id: true, name: true, description: true, requiresEsignature: true },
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
          eq(shelters.year, currentYear),
        ),
      )
      .limit(1);
    needsShelterWizard = confirmedAssignment.length === 0;
  }

  // Determine what to render in the main content area
  let mainContent: React.ReactNode;
  if (needsPasswordSetup) {
    mainContent = (
      <PasswordGate memberName={firstName} actions={{ setPasswordAndMarkDone, skipPasswordGate }} logoSrc={logo.src} />
    );
  } else if (needsAttendanceConfirmation) {
    mainContent = <AttendanceGate memberName={firstName} actions={{ setAttendanceResponse }} logoSrc={logo.src} />;
  } else if (hasUnsignedDocs) {
    mainContent = (
      <DocumentSigningGate
        documents={unsignedDocs}
        signerName={profile?.name ?? ""}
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

  return (
    <ToastProvider>
      <NotificationToastListener targetRole="member" />
      <div className="drawer lg:drawer-open">
        <input id="member-drawer" type="checkbox" className="drawer-toggle" />

        {/* Main content area */}
        <div className="drawer-content flex flex-col">
          {/* Top navbar */}
          <div className="navbar sticky top-0 z-40 w-full bg-base-200">
            <div className="flex-none lg:hidden">
              <label htmlFor="member-drawer" aria-label="open sidebar" className="btn btn-square btn-ghost">
                <Menu className="h-6 w-6" />
              </label>
            </div>
            <div className="flex-1 px-2 lg:hidden">
              <Image src={logo.src} alt={logo.alt} width={927} height={888} className="h-8 w-auto" priority />
            </div>
            <div className="hidden flex-1 lg:block" />
            <div className="flex-none">
              <UserMenu
                name={profile?.name ?? null}
                profilePhotoPath={profile?.profilePhotoPath ?? null}
                gravatarUrl={getGravatarUrl(profile?.email ?? "", 64)}
              />
            </div>
          </div>

          {/* Page content */}
          <main className="flex-1 p-4 md:p-8">{mainContent}</main>
        </div>

        {/* Sidebar drawer */}
        <div className="drawer-side z-50">
          <label htmlFor="member-drawer" aria-label="close sidebar" className="drawer-overlay" />
          <aside className="min-h-full w-64 bg-base-200 p-4">
            {/* Header */}
            <div className="mb-8">
              <Image src={logo.src} alt={logo.alt} width={927} height={888} className="w-[180px]" priority />
              <p className="text-base-content/60 text-sm">{profile?.name}</p>
            </div>

            {/* Navigation */}
            <MemberNav />

            {/* Admin Panel Link */}
            {isAdmin && (
              <div className="mt-8 border-t pt-4">
                <Link href="/admin/dashboard" className="btn btn-outline w-full">
                  Admin Panel
                </Link>
              </div>
            )}

            {/* Sign out available via UserMenu in navbar */}
          </aside>
        </div>
      </div>
    </ToastProvider>
  );
}
