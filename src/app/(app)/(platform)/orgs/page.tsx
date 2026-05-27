import Link from "next/link";

import { Button, Card } from "@playaos/ui-kit";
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
          <Card key={org.id} className="shadow-sm" title={org.name} subtitle={`${org.slug}.${BASE_DOMAIN}`}>
            <div className="flex justify-end gap-2">
              <Button asChild variant="ghost" size="sm">
                <a href={`https://${org.slug}.${BASE_DOMAIN}/admin`}>Open portal →</a>
              </Button>
            </div>
          </Card>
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
