// app/member/profile/page.tsx
import { redirect } from "next/navigation";

import { getMemberSession } from "@/lib/playaos/session";
import { getMyMember } from "@/lib/playaos/member";
import { ProfileEditForm } from "./_components/ProfileEditForm";

export const dynamic = "force-dynamic";

export default async function ProfilePage() {
  const ctx = await getMemberSession();
  if (!ctx) redirect("/sign-in?return_to=/member/profile");

  const member = await getMyMember(ctx.claims.profileId);
  const displayName =
    member.name ?? [member.firstName, member.lastName].filter(Boolean).join(" ").trim();

  return (
    <section className="mx-auto max-w-2xl px-2 py-8">
      <h1 className="font-display text-3xl uppercase tracking-tight text-base-content sm:text-4xl">
        Profile
      </h1>

      {/* Read-only summary */}
      <div className="mt-6 card border border-base-300 bg-base-100">
        <div className="card-body">
          <h2 className="card-title text-base">{displayName || "—"}</h2>
          <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-sm">
            <dt className="text-base-content/50">Email</dt>
            <dd>{member.email ?? "—"}</dd>
            {member.role && (
              <>
                <dt className="text-base-content/50">Role</dt>
                <dd className="capitalize">{member.role}</dd>
              </>
            )}
            {member.status && (
              <>
                <dt className="text-base-content/50">Status</dt>
                <dd className="capitalize">{member.status}</dd>
              </>
            )}
          </dl>
        </div>
      </div>

      {/* Edit form */}
      <div className="mt-6 card border border-base-300 bg-base-100">
        <div className="card-body">
          <h2 className="card-title text-base">Edit profile</h2>
          <ProfileEditForm defaults={{
            bio: member.bio,
            playaName: member.playaName,
            phone: member.phone,
            emergencyContactName: member.emergencyContactName,
            emergencyContactRelationship: member.emergencyContactRelationship,
            emergencyContactPhone: member.emergencyContactPhone,
            profilePhotoPath: member.profilePhotoPath,
            yearJoined: member.yearJoined,
            showSocialsInDirectory: member.showSocialsInDirectory,
          }} />
        </div>
      </div>
    </section>
  );
}
