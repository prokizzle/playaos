import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";

import { dbAdmin } from "@playa-os/db/client";
import { profiles } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { hasAdminRole } from "@playa-os/portal-auth/roles";
import { PageHeader } from "@playaos/ui-kit";
import { and, asc, eq, isNotNull, ne } from "drizzle-orm";

export default async function AdminPhotosPage() {
  if (!(await hasAdminRole("membership"))) {
    redirect("/admin/dashboard");
  }

  const { orgId } = await requireAdminContext();
  const members = await dbAdmin
    .select({
      id: profiles.id,
      name: profiles.name,
      profilePhotoPath: profiles.profilePhotoPath,
    })
    .from(profiles)
    .where(and(eq(profiles.orgId, orgId), isNotNull(profiles.profilePhotoPath), ne(profiles.profilePhotoPath, "")))
    .orderBy(asc(profiles.name));

  return (
    <div className="space-y-6">
      <PageHeader title="Photos" subtitle="Member profile photos" />
      {members.length === 0 ? (
        <p className="text-base-content/60">No member photos yet.</p>
      ) : (
        <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4">
          {members.map((member) => (
            <li key={member.id}>
              <Link href={`/admin/members/${member.id}`} className="card bg-base-100 shadow">
                <figure className="relative aspect-square overflow-hidden">
                  {member.profilePhotoPath ? (
                    <Image
                      src={member.profilePhotoPath}
                      alt={member.name ?? "Member"}
                      fill
                      className="object-cover"
                      unoptimized
                    />
                  ) : null}
                </figure>
                <div className="card-body p-3">
                  <p className="truncate font-medium text-sm">{member.name ?? "Unnamed"}</p>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
