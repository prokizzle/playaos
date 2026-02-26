import { headers } from "next/headers";
import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";

import { Menu } from "lucide-react";

import { MemberNav } from "@/components/member-nav";
import { NotificationToastListener } from "@/components/notification-toast-listener";
import { SignOutButton } from "@/components/sign-out-button";
import { ToastProvider } from "@/components/ui/toast";
import type { AttendanceResponse } from "@/lib/queries/camp-years";
import { createClient } from "@/lib/supabase/server";

import { createSigningRequestForDocument, signDocument } from "./documents/actions";
import { setAttendanceResponse, updateRequiredFields } from "./onboarding/actions";
import { AttendanceGate } from "./onboarding/attendance-gate";
import { DocumentSigningGate } from "./onboarding/document-signing-gate";
import { ProfileGate } from "./onboarding/profile-gate";

export default async function MemberLayout({ children }: { children: React.ReactNode }) {
  // Storyblok Visual Editor preview: render children directly with minimal shell
  // (third-party cookies are blocked in iframe so auth cannot work)
  const headerList = await headers();
  if (headerList.get("x-storyblok-preview") === "1") {
    return <main className="flex-1 p-4 md:p-8">{children}</main>;
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  // Profile id = auth user id (1:1 relationship)
  // Note: is_developer grants admin portal access without changing role
  const currentYear = new Date().getFullYear();
  const [{ data: profileData }, { data: campYearData }] = await Promise.all([
    supabase
      .from("profiles")
      .select(
        "name, email, role, is_developer, first_name, last_name, phone, emergency_contact_name, emergency_contact_phone, dietary_restrictions, tshirt_size",
      )
      .eq("id", user.id)
      .single(),
    supabase
      .from("member_camp_years")
	      .select("transport_mode, attendance_response")
      .eq("user_id", user.id)
      .eq("year", currentYear)
      .maybeSingle(),
  ]);

	  const campYear = campYearData as {
	    transport_mode?: string | null;
	    attendance_response?: AttendanceResponse | null;
	  } | null;

	  const hasAnsweredAttendance = campYear?.attendance_response != null;
	  const isAttendingThisYear = campYear?.attendance_response === "attending";

  // Cast to include fields that may not be in generated types yet
  const profile = profileData as {
    name: string | null;
    email: string;
    role: string | null;
    is_developer?: boolean | null;
    first_name?: string | null;
    last_name?: string | null;
    phone?: string | null;
    emergency_contact_name?: string | null;
    emergency_contact_phone?: string | null;
    dietary_restrictions?: string[] | null;
    tshirt_size?: string | null;
  } | null;

  const isAdmin = profile?.role === "admin" || profile?.role === "super_admin" || profile?.is_developer === true;

	  // Onboarding gate: require an attendance response before accessing member portal
	  // Skip for applicants (still in application process)
	  const needsAttendanceConfirmation = profile?.role !== "applicant" && !hasAnsweredAttendance;
  const firstName = (profile?.name ?? "").split(" ")[0];

  // Document signing gate: check for unsigned e-signable required documents (only after attendance confirmed)
  // Only documents with requires_esignature = true block portal access (uses embedded Documenso signing)
  let unsignedDocs: { id: string; name: string; description: string | null; requires_esignature?: boolean }[] = [];
  if (!needsAttendanceConfirmation && profile?.role !== "applicant") {
    const year = new Date().getFullYear();
    const [{ data: requiredDocs }, { data: signatures }] = await Promise.all([
      supabase
        .from("documents")
        .select("id, name, description, requires_esignature")
        .eq("year", year)
        .eq("is_active", true)
        .eq("document_type", "required")
        .eq("requires_esignature", true),
      supabase.from("document_signatures").select("document_id").eq("user_id", user.id),
    ]);

    const signedDocIds = new Set((signatures ?? []).map((s) => s.document_id));
    unsignedDocs = (requiredDocs ?? [])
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

  // Determine what to render in the main content area
  let mainContent: React.ReactNode;
	  if (needsAttendanceConfirmation) {
	    mainContent = <AttendanceGate memberName={firstName} actions={{ setAttendanceResponse }} />;
  } else if (hasUnsignedDocs) {
    mainContent = (
      <DocumentSigningGate
        documents={unsignedDocs}
        actions={{ sign: signDocument, createSigningRequest: createSigningRequestForDocument }}
      />
    );
  } else if (hasIncompleteProfile) {
    mainContent = <ProfileGate profile={profileFields} actions={{ updateRequiredFields }} />;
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
          {/* Mobile navbar with hamburger */}
          <div className="navbar sticky top-0 z-40 w-full bg-base-200 lg:hidden">
            <div className="flex-none">
              <label htmlFor="member-drawer" aria-label="open sidebar" className="btn btn-square btn-ghost">
                <Menu className="h-6 w-6" />
              </label>
            </div>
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
              <Image
                src="/images/mascots/disco-ball-logo.webp"
                alt="Waffles & House logo"
                width={927}
                height={888}
                className="w-[180px]"
                priority
              />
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

            {/* Sign Out */}
            <div className="mt-auto pt-8">
              <SignOutButton />
            </div>
          </aside>
        </div>
      </div>
    </ToastProvider>
  );
}
