import Link from "next/link";

import { db, organizations } from "@playa-os/db";
import { Button, Card, PageHeader } from "@playaos/ui-kit";
import { eq } from "drizzle-orm";
import { Settings } from "lucide-react";

import { requirePlatformUser } from "@/lib/platform-auth";

export const dynamic = "force-dynamic";

const BASE_DOMAIN = process.env.NEXT_PUBLIC_BASE_DOMAIN ?? "playaos.app";

export default async function OrgsPage() {
  const user = await requirePlatformUser();

  const orgs = await db.query.organizations.findMany({
    where: eq(organizations.ownerSupabaseUserId, user.id),
  });

  return (
    <div>
      <PageHeader
        title="Your Organizations"
        className="mb-6"
        actions={
          <Button asChild size="sm">
            <Link href="/orgs/new">Register a camp</Link>
          </Button>
        }
      />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {orgs.map((org) => (
          <Card
            key={org.id}
            className="shadow-sm"
            title={org.name}
            subtitle={`${org.slug}.${BASE_DOMAIN}`}
            actions={
              <>
                <Button asChild variant="ghost" size="sm">
                  <Link href={`/orgs/${org.id}/settings`}>
                    <Settings className="h-4 w-4" />
                    Settings
                  </Link>
                </Button>
                <Button asChild size="sm" variant="ghost">
                  <a href={`https://${org.slug}.${BASE_DOMAIN}/admin`}>Open portal →</a>
                </Button>
              </>
            }
          >
            {null}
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
