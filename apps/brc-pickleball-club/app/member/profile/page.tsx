// app/member/profile/page.tsx
import { redirect } from "next/navigation";

import { getMemberSession } from "@/lib/playaos/session";
import { readMemberCampYear } from "@/lib/playaos/member-context";
import { readMemberProfile } from "@/lib/playaos/member-profile";
import { ProfileEditForm } from "./_components/ProfileEditForm";

export const dynamic = "force-dynamic";

export default async function ProfilePage() {
  const ctx = await getMemberSession();
  if (!ctx) redirect("/sign-in?return_to=/member/profile");

  const year = await readMemberCampYear(ctx);
  const details = await readMemberProfile(ctx, year);
  const member = details.profile;
  const preferences = await ctx.client.members.getPreferences().catch(() => null);
  const displayName = member.name ?? [member.firstName, member.lastName].filter(Boolean).join(" ").trim();

  return (
    <section className="mx-auto max-w-2xl px-2 py-8">
      <h1 className="font-display text-3xl uppercase tracking-tight text-base-content sm:text-4xl">Profile</h1>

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
          <ProfileEditForm
            initialProfile={details}
            year={year}
            preferences={preferences}
            subjectKey={`${ctx.claims.orgId}:${ctx.claims.profileId}`}
          />
        </div>
      </div>
    </section>
  );
}
