import Link from "next/link";
import { redirect } from "next/navigation";

import { MapPin, Plane } from "lucide-react";

import { Avatar } from "@/components/ui/avatar";
import { getGravatarUrl } from "@/lib/gravatar";
import { createClient } from "@/lib/supabase/server";

function getDirectoryDisplayName(name: string | null, playaName: string | null, preference: string | null): string {
  const parts = (name || "").trim().split(/\s+/);
  const shortName = parts.length <= 1 ? parts[0] || "Unknown" : `${parts[0]} ${parts[parts.length - 1][0]}.`;

  switch (preference) {
    case "playa_name":
      return playaName?.trim() || shortName;
    case "both":
      return playaName?.trim() ? `${shortName} "${playaName.trim()}"` : shortName;
    default:
      return shortName;
  }
}

export default async function DirectoryPage(props: { searchParams: Promise<{ q?: string; filter?: string }> }) {
  const searchParams = await props.searchParams;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  // Check if viewer has paid dues (admins always have access)
  const { data: viewerProfile } = await supabase.from("profiles").select("role").eq("id", user.id).single();

  const isViewerAdmin = viewerProfile?.role === "admin" || viewerProfile?.role === "super_admin";

  if (!isViewerAdmin) {
    const { data: duesStatus } = await supabase
      .from("member_dues_status")
      .select("has_paid_base_dues")
      .eq("user_id", user.id)
      .single();

    if (!duesStatus?.has_paid_base_dues) {
      return (
        <div className="space-y-8">
          <div>
            <h1 className="font-bold text-3xl">Camp Directory</h1>
            <p className="text-base-content/60">Find your fellow campmates</p>
          </div>
          <div className="card bg-base-100 shadow">
            <div className="card-body items-center text-center">
              <h2 className="card-title">Pay Your Dues to Access the Directory</h2>
              <p className="max-w-md text-base-content/60">
                The camp directory is available after you've paid your camp dues. Complete your payment to connect with
                your fellow campmates.
              </p>
              <div className="card-actions mt-4">
                <Link href="/member/pay-dues" className="btn btn-primary">
                  Pay Camp Dues
                </Link>
              </div>
            </div>
          </div>
        </div>
      );
    }
  }

	const currentYear = new Date().getFullYear();

	// Get all camp year data for year badges and attendance filtering
	const { data: allCampYears } = await supabase
	  .from("member_camp_years")
	  .select("user_id, year, attendance_response");
	const attendingThisYearSet = new Set(
	  allCampYears
	    ?.filter((cy) => cy.year === currentYear && cy.attendance_response === "attending")
	    .map((cy) => cy.user_id) ?? [],
	);
  const yearsAttendedMap = new Map<string, number[]>();
  for (const cy of allCampYears ?? []) {
    const arr = yearsAttendedMap.get(cy.user_id) ?? [];
    arr.push(cy.year);
    yearsAttendedMap.set(cy.user_id, arr);
  }

  // Build query
  let query = supabase.from("profiles").select("*").in("role", ["member", "admin", "super_admin"]).order("name");

  // Apply search filter
  if (searchParams.q) {
    query = query.ilike("name", `%${searchParams.q}%`);
  }

  // Apply attending filter
  if (searchParams.filter === "attending") {
    const attendingIds = Array.from(attendingThisYearSet);
    if (attendingIds.length === 0) {
      // No one attending, short-circuit
      query = query.in("id", ["00000000-0000-0000-0000-000000000000"]);
    } else {
      query = query.in("id", attendingIds);
    }
  }

  const { data: members } = await query;

  // Separate admins and regular members
  const admins = members?.filter((m) => m.role === "admin" || m.role === "super_admin") || [];
  const regularMembers = members?.filter((m) => !["admin", "super_admin"].includes(m.role || "")) || [];

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-bold text-3xl">Camp Directory</h1>
        <p className="text-base-content/60">Find your fellow campmates</p>
      </div>

      {/* Camp Leadership Section */}
      {admins.length > 0 && !searchParams.q && (
        <div className="rounded-box bg-base-100 p-6 shadow">
          <div className="grid gap-8 xl:grid-cols-3">
            <div className="max-w-xl">
              <h2 className="font-semibold text-2xl">Camp Leadership</h2>
              <p className="mt-2 text-base-content/60">
                The folks who keep the waffles flowing and the camp running smoothly.
              </p>
            </div>
            <ul className="grid gap-x-8 gap-y-6 sm:grid-cols-2 xl:col-span-2">
              {admins.map((admin) => {
                const gravatarUrl = getGravatarUrl(admin.email || "", 128);
                const displayName = getDirectoryDisplayName(
                  admin.name,
                  admin.playa_name ?? null,
                  admin.directory_name_display ?? null,
                );

                return (
                  <li key={admin.id}>
                    <Link href={`/member/directory/${admin.id}`} className="flex items-center gap-4 hover:opacity-80">
                      <Avatar
                        name={admin.name}
                        photoUrl={admin.profile_photo_path}
                        gravatarUrl={gravatarUrl}
                        size="md"
                      />
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="font-semibold">{displayName}</h3>
                          {admin.is_747_alumni && (
                            <span className="badge badge-secondary badge-xs gap-0.5">
                              <Plane className="h-2.5 w-2.5" />
                              747
                            </span>
                          )}
                        </div>
                        <p className="font-medium text-primary text-sm">{admin.admin_title || "Camp Leadership"}</p>
                      </div>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      )}

      {/* Search and Filter */}
      <div className="flex gap-4">
        <form className="flex-1">
          <input
            name="q"
            placeholder="Search by name..."
            defaultValue={searchParams.q}
            className="input input-bordered w-full"
          />
        </form>
        <div className="flex gap-2">
          <a
            href="/member/directory"
            className={`rounded-md px-3 py-2 text-sm ${
              !searchParams.filter ? "bg-primary text-primary-content" : "bg-base-200"
            }`}
          >
            All
          </a>
          <a
            href="/member/directory?filter=attending"
            className={`rounded-md px-3 py-2 text-sm ${
              searchParams.filter === "attending" ? "bg-primary text-primary-content" : "bg-base-200"
            }`}
          >
            Attending {currentYear}
          </a>
        </div>
      </div>

      {/* Campers Section Header */}
      {regularMembers.length > 0 && <h2 className="font-semibold text-xl">Campers</h2>}

      {/* Directory Grid - Regular Members */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {regularMembers.map((member) => {
          const memberYears = yearsAttendedMap.get(member.id) ?? [];
          const isAttendingThisYear = attendingThisYearSet.has(member.id);
          const pastYears = memberYears.filter((y) => y !== currentYear);
          const gravatarUrl = getGravatarUrl(member.email, 160);
          const displayName = getDirectoryDisplayName(
            member.name,
            member.playa_name ?? null,
            member.directory_name_display ?? null,
          );

          return (
            <Link
              key={member.id}
              href={`/member/directory/${member.id}`}
              className="card bg-base-100 shadow transition-shadow hover:shadow-lg"
            >
              <div className="card-body pt-6">
                <div className="flex flex-col items-center text-center">
                  <Avatar
                    name={member.name}
                    photoUrl={member.profile_photo_path}
                    gravatarUrl={gravatarUrl}
                    size="lg"
                    className="mb-4"
                  />
                  <div className="flex items-center gap-2">
                    <h3 className="font-semibold">{displayName}</h3>
                    {member.is_747_alumni && (
                      <span className="badge badge-secondary badge-xs gap-0.5">
                        <Plane className="h-2.5 w-2.5" />
                        747
                      </span>
                    )}
                  </div>
                  {member.home_city && (
                    <p className="mt-1 flex items-center gap-1 text-base-content/60 text-xs">
                      <MapPin className="h-3 w-3" />
                      {member.home_city}
                    </p>
                  )}
                  {/* Year badges */}
                  <div className="mt-2 flex flex-wrap justify-center gap-1">
                    {isAttendingThisYear && <span className="badge badge-primary badge-sm">{currentYear}</span>}
                    {pastYears
                      .sort((a, b) => b - a)
                      .map((year) => (
                        <span key={year} className="badge badge-outline badge-sm">
                          {year}
                        </span>
                      ))}
                    {!isAttendingThisYear && pastYears.length === 0 && (
                      <span className="text-base-content/60 text-sm">New member</span>
                    )}
                  </div>
                </div>
              </div>
            </Link>
          );
        })}
      </div>

      {(!members || members.length === 0) && (
        <div className="py-12 text-center text-base-content/60">No members found</div>
      )}
    </div>
  );
}
