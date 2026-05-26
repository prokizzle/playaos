import Link from "next/link";
import { notFound } from "next/navigation";

import { Button } from "@playaos/ui-kit";
import { and, eq } from "drizzle-orm";
import { ArrowLeft, Check, Mail, Server } from "lucide-react";

import { requirePlatformUser } from "@/lib/auth/platform";
import { db } from "@/lib/drizzle";
import { organizations, orgIntegrations } from "@/lib/drizzle/schema/schema";

import {
  disconnectIntegration,
  registerResendDomain,
  saveResendIntegration,
  saveSmtpIntegration,
  verifyResendDomain,
} from "./actions";

export default async function OrgIntegrationsPage({ params }: { params: Promise<{ orgId: string }> }) {
  const user = await requirePlatformUser();

  const { orgId } = await params;

  const org = await db.query.organizations.findFirst({
    where: eq(organizations.id, orgId),
  });

  if (!org || org.ownerSupabaseUserId !== user.id) notFound();

  const planId = org.plan ?? "free";
  const isFree = planId === "free";

  const integrations = await db.query.orgIntegrations.findMany({
    where: and(eq(orgIntegrations.orgId, orgId), eq(orgIntegrations.scope, "org")),
  });

  const resendIntegration = integrations.find((i) => i.provider === "resend");
  const smtpIntegration = integrations.find((i) => i.provider === "smtp");
  const resendMetadata = (resendIntegration?.metadata ?? {}) as Record<string, unknown>;

  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-6">
        <Link href={`/orgs/${orgId}/settings`} className="link link-primary flex items-center gap-1 text-sm">
          <ArrowLeft className="h-4 w-4" /> Back to settings
        </Link>
      </div>

      <h1 className="mb-2 font-bold text-3xl">Integrations — {org.name}</h1>
      <p className="mb-8 text-base-content/60">Configure email sending for your camp</p>

      {isFree && (
        <div className="alert alert-warning mb-8">
          <span>
            Email integrations require a paid plan.{" "}
            <Link href="/billing" className="link">
              Upgrade to Camp or Network
            </Link>{" "}
            to send automated emails.
          </span>
        </div>
      )}

      <h2 className="mb-4 font-semibold text-xl">Email Providers</h2>
      <p className="mb-6 text-base-content/60 text-sm">
        Connect your own email service or use PlayaOS&apos;s shared sending. Only one provider can be active at a time.
      </p>

      <div className="grid gap-4 md:grid-cols-2">
        {/* Resend Card */}
        <div className={`card bg-base-100 shadow-sm ${isFree ? "pointer-events-none opacity-50" : ""}`}>
          <div className="card-body">
            <div className="flex items-center gap-2">
              <Mail className="h-5 w-5" />
              <h3 className="card-title text-lg">Resend</h3>
              {resendIntegration?.isActive && (
                <span className="badge badge-success gap-1">
                  <Check className="h-3 w-3" /> Active
                </span>
              )}
            </div>
            <p className="mb-4 text-base-content/60 text-sm">
              Use your own Resend API key or register your domain through PlayaOS
            </p>

            {!resendIntegration && !isFree && (
              <>
                <details className="collapse-arrow collapse mb-2 bg-base-200">
                  <summary className="collapse-title font-medium text-sm">Use your own API key</summary>
                  <div className="collapse-content">
                    <form
                      action={async (fd) => {
                        "use server";
                        fd.set("orgId", orgId);
                        await saveResendIntegration(orgId, fd);
                      }}
                    >
                      <fieldset className="fieldset mb-2">
                        <label className="fieldset-legend" htmlFor="apiKey">
                          Resend API Key
                        </label>
                        <input id="apiKey" name="apiKey" className="input input-bordered w-full" placeholder="re_..." />
                      </fieldset>
                      <Button type="submit" variant="primary" size="sm">
                        Connect
                      </Button>
                    </form>
                  </div>
                </details>
                <details className="collapse-arrow collapse bg-base-200">
                  <summary className="collapse-title font-medium text-sm">Register domain via PlayaOS</summary>
                  <div className="collapse-content">
                    <form
                      action={async (fd) => {
                        "use server";
                        fd.set("orgId", orgId);
                        await registerResendDomain(orgId, fd);
                      }}
                    >
                      <fieldset className="fieldset mb-2">
                        <label className="fieldset-legend" htmlFor="domain">
                          Domain
                        </label>
                        <input
                          id="domain"
                          name="domain"
                          className="input input-bordered w-full"
                          placeholder="yourcamp.com"
                        />
                      </fieldset>
                      <Button type="submit" variant="primary" size="sm">
                        Register Domain
                      </Button>
                    </form>
                  </div>
                </details>
              </>
            )}

            {resendIntegration?.isActive && (
              <form
                action={async () => {
                  "use server";
                  await disconnectIntegration(orgId, "resend");
                }}
              >
                <Button type="submit" variant="outline" size="sm" className="btn-error">
                  Disconnect
                </Button>
              </form>
            )}
          </div>
        </div>

        {/* SMTP Card */}
        <div className={`card bg-base-100 shadow-sm ${isFree ? "pointer-events-none opacity-50" : ""}`}>
          <div className="card-body">
            <div className="flex items-center gap-2">
              <Server className="h-5 w-5" />
              <h3 className="card-title text-lg">SMTP</h3>
              {smtpIntegration?.isActive && (
                <span className="badge badge-success gap-1">
                  <Check className="h-3 w-3" /> Active
                </span>
              )}
            </div>
            <p className="mb-4 text-base-content/60 text-sm">
              Connect any SMTP server (Gmail, Postmark, SendGrid, etc.)
            </p>

            {!smtpIntegration && !isFree && (
              <form
                action={async (fd) => {
                  "use server";
                  fd.set("orgId", orgId);
                  await saveSmtpIntegration(orgId, fd);
                }}
              >
                <fieldset className="fieldset mb-2">
                  <label className="fieldset-legend" htmlFor="host">
                    Host
                  </label>
                  <input id="host" name="host" className="input input-bordered w-full" placeholder="smtp.example.com" />
                </fieldset>
                <div className="mb-2 flex gap-2">
                  <fieldset className="fieldset flex-1">
                    <label className="fieldset-legend" htmlFor="port">
                      Port
                    </label>
                    <input
                      id="port"
                      name="port"
                      type="number"
                      className="input input-bordered w-full"
                      defaultValue="587"
                    />
                  </fieldset>
                  <fieldset className="fieldset">
                    <label className="fieldset-legend" htmlFor="secure">
                      TLS
                    </label>
                    <input id="secure" name="secure" type="checkbox" className="checkbox" />
                  </fieldset>
                </div>
                <fieldset className="fieldset mb-2">
                  <label className="fieldset-legend" htmlFor="user">
                    Username
                  </label>
                  <input id="user" name="user" className="input input-bordered w-full" />
                </fieldset>
                <fieldset className="fieldset mb-2">
                  <label className="fieldset-legend" htmlFor="pass">
                    Password
                  </label>
                  <input id="pass" name="pass" type="password" className="input input-bordered w-full" />
                </fieldset>
                <Button type="submit" variant="primary" size="sm">
                  Connect
                </Button>
              </form>
            )}

            {smtpIntegration?.isActive && (
              <form
                action={async () => {
                  "use server";
                  await disconnectIntegration(orgId, "smtp");
                }}
              >
                <Button type="submit" variant="outline" size="sm" className="btn-error">
                  Disconnect
                </Button>
              </form>
            )}
          </div>
        </div>
      </div>

      {/* DNS Records Table (shown when Resend domain is pending) */}
      {Array.isArray(resendMetadata?.dnsRecords) && !resendIntegration?.isActive && (
        <div className="mt-8">
          <h3 className="mb-4 font-semibold text-lg">DNS Records for {resendMetadata.domainName as string}</h3>
          <p className="mb-4 text-base-content/60 text-sm">
            Add these records to your domain&apos;s DNS settings, then click &quot;Check verification&quot;.
          </p>
          <div className="overflow-x-auto">
            <table className="table-sm table w-full">
              <thead>
                <tr>
                  <th>Type</th>
                  <th>Name</th>
                  <th>Value</th>
                  <th>TTL</th>
                </tr>
              </thead>
              <tbody>
                {(resendMetadata.dnsRecords as Array<Record<string, string>>).map((record) => (
                  <tr key={`${record.type}-${record.name}`}>
                    <td>
                      <span className="badge badge-outline badge-sm">{record.type}</span>
                    </td>
                    <td className="font-mono text-xs">{record.name}</td>
                    <td className="max-w-xs truncate font-mono text-xs" title={record.value}>
                      {record.value}
                    </td>
                    <td>{record.ttl}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <form
            action={async () => {
              "use server";
              await verifyResendDomain(orgId);
            }}
            className="mt-4"
          >
            <Button type="submit" variant="primary" size="sm">
              Check Verification
            </Button>
          </form>
        </div>
      )}
    </div>
  );
}
