import Link from "next/link";

import { Button } from "@playaos/ui-kit";
import { eq } from "drizzle-orm";

import { getPlatformUser } from "@/lib/auth/platform";
import { db } from "@/lib/drizzle";
import { organizations } from "@/lib/drizzle/schema/schema";

const BASE_DOMAIN = process.env.NEXT_PUBLIC_BASE_DOMAIN ?? "playaos.app";

export default async function OrgsPage() {
  const user = await getPlatformUser();

  const orgs = user
    ? await db.query.organizations.findMany({
        where: eq(organizations.ownerSupabaseUserId, user.id),
      })
    : [];

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-y-3">
        <h1 className="font-bold text-2xl md:text-3xl">Your Organizations</h1>
        <Button asChild variant="primary" size="sm" className="md:btn-md">
          <Link href="/orgs/new">Register a camp</Link>
        </Button>
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {orgs.map((org) => (
          <div key={org.id} className="card bg-base-100 shadow-sm">
            <div className="card-body">
              <h2 className="card-title">{org.name}</h2>
              <p className="text-base-content/60 text-sm">
                {org.slug}.{BASE_DOMAIN}
              </p>
              <div className="card-actions justify-end">
                <Button asChild variant="ghost" size="sm">
                  <a href={`https://${org.slug}.${BASE_DOMAIN}/admin`}>Open portal →</a>
                </Button>
              </div>
            </div>
          </div>
        ))}
        {orgs.length === 0 && (
          <div className="col-span-full py-16 text-center text-base-content/60">
            No organizations yet.{" "}
            <Link className="link" href="/orgs/new">
              Register your camp.
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
