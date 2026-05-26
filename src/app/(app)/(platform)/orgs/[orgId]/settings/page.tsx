import Link from "next/link";
import { notFound } from "next/navigation";

import { Button } from "@playaos/ui-kit";
import { eq } from "drizzle-orm";

import { requirePlatformUser } from "@/lib/auth/platform";
import { db } from "@/lib/drizzle";
import { organizations } from "@/lib/drizzle/schema/schema";

import { saveCustomDomain } from "./actions";

export default async function OrgSettingsPage({ params }: { params: Promise<{ orgId: string }> }) {
  const user = await requirePlatformUser();

  const { orgId } = await params;

  const org = await db.query.organizations.findFirst({
    where: eq(organizations.id, orgId),
  });

  if (!org || org.ownerSupabaseUserId !== user.id) notFound();

  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="mb-8 font-bold text-3xl">Settings — {org.name}</h1>

      <div className="card mb-8 bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title">Custom Domain</h2>
          <p className="mb-4 text-base-content/60 text-sm">
            Point your own domain to your portal. Add a CNAME record pointing to{" "}
            <code className="rounded bg-base-200 px-1">cname.vercel-dns.com</code>.
          </p>

          <form
            action={async (fd) => {
              "use server";
              fd.set("orgId", orgId);
              await saveCustomDomain(fd);
            }}
          >
            <fieldset className="fieldset mb-4">
              <label className="fieldset-legend" htmlFor="customDomain">
                Custom domain
              </label>
              <input
                id="customDomain"
                name="customDomain"
                className="input input-bordered w-full"
                defaultValue={org.customDomain ?? ""}
                placeholder="portal.yourcamp.com"
              />
            </fieldset>
            <Button type="submit" variant="primary">
              Save domain
            </Button>
          </form>

          {org.customDomain && (
            <div className="alert alert-info mt-4">
              <span>
                Current domain: <strong>{org.customDomain}</strong>. Add a CNAME record pointing{" "}
                <code>{org.customDomain}</code> → <code>cname.vercel-dns.com</code>
              </span>
            </div>
          )}
        </div>
      </div>

      <div className="card mb-8 bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title">Email Integrations</h2>
          <p className="mb-4 text-base-content/60 text-sm">
            Connect your own email provider (Resend or SMTP) to send emails from your domain.
          </p>
          <Button asChild variant="outline">
            <Link href={`/orgs/${orgId}/integrations`}>Manage integrations</Link>
          </Button>
        </div>
      </div>
    </div>
  );
}
