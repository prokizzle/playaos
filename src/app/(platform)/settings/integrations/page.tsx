import Link from "next/link";
import { redirect } from "next/navigation";

import { auth } from "@clerk/nextjs/server";
import { and, eq, isNull } from "drizzle-orm";
import { ArrowLeft, Check, Mail, Server } from "lucide-react";

import { db } from "@/lib/drizzle";
import { orgIntegrations } from "@/lib/drizzle/schema/schema";

import { disconnectPlatformIntegration, savePlatformResend, savePlatformSmtp } from "./actions";

export default async function PlatformIntegrationsPage() {
  const { userId } = await auth();
  if (!userId) redirect("/login");

  const integrations = await db.query.orgIntegrations.findMany({
    where: and(isNull(orgIntegrations.orgId), eq(orgIntegrations.scope, "platform")),
  });

  const resendIntegration = integrations.find((i) => i.provider === "resend");
  const smtpIntegration = integrations.find((i) => i.provider === "smtp");

  const activeProvider = resendIntegration?.isActive ? "resend" : smtpIntegration?.isActive ? "smtp" : null;

  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-6">
        <Link href="/settings" className="link link-primary flex items-center gap-1 text-sm">
          <ArrowLeft className="h-4 w-4" /> Back to settings
        </Link>
      </div>

      <h1 className="mb-2 font-bold text-3xl">Platform Email</h1>
      <p className="mb-8 text-base-content/60">
        Configure the email provider used for platform-level emails (password resets, system notifications, etc.).
        {!activeProvider && (
          <span className="ml-1">
            Currently using <code className="rounded bg-base-200 px-1">RESEND_API_KEY</code> environment variable as
            fallback.
          </span>
        )}
      </p>

      {activeProvider && (
        <div className="alert alert-success mb-8">
          <Check className="h-5 w-5" />
          <span>
            Platform emails are sent via <strong>{activeProvider === "resend" ? "Resend" : "SMTP"}</strong>.
          </span>
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        {/* Resend Card */}
        <div className="card bg-base-100 shadow-sm">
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
            <p className="mb-4 text-base-content/60 text-sm">Use a Resend API key for platform email delivery</p>

            {!resendIntegration?.isActive && (
              <form
                action={async (fd: FormData) => {
                  "use server";
                  await savePlatformResend(fd);
                }}
              >
                <fieldset className="fieldset mb-2">
                  <label className="fieldset-legend" htmlFor="platform-resend-key">
                    Resend API Key
                  </label>
                  <input
                    id="platform-resend-key"
                    name="apiKey"
                    className="input input-bordered w-full"
                    placeholder="re_..."
                  />
                </fieldset>
                <button type="submit" className="btn btn-primary btn-sm">
                  Connect
                </button>
              </form>
            )}

            {resendIntegration?.isActive && (
              <form
                action={async () => {
                  "use server";
                  await disconnectPlatformIntegration("resend");
                }}
              >
                <button type="submit" className="btn btn-outline btn-error btn-sm">
                  Disconnect
                </button>
              </form>
            )}
          </div>
        </div>

        {/* SMTP Card */}
        <div className="card bg-base-100 shadow-sm">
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
            <p className="mb-4 text-base-content/60 text-sm">Connect any SMTP server (SES, Postmark, SendGrid, etc.)</p>

            {!smtpIntegration?.isActive && (
              <form
                action={async (fd: FormData) => {
                  "use server";
                  await savePlatformSmtp(fd);
                }}
              >
                <fieldset className="fieldset mb-2">
                  <label className="fieldset-legend" htmlFor="platform-smtp-host">
                    Host
                  </label>
                  <input
                    id="platform-smtp-host"
                    name="host"
                    className="input input-bordered w-full"
                    placeholder="smtp.example.com"
                  />
                </fieldset>
                <div className="mb-2 flex gap-2">
                  <fieldset className="fieldset flex-1">
                    <label className="fieldset-legend" htmlFor="platform-smtp-port">
                      Port
                    </label>
                    <input
                      id="platform-smtp-port"
                      name="port"
                      type="number"
                      className="input input-bordered w-full"
                      defaultValue="587"
                    />
                  </fieldset>
                  <fieldset className="fieldset">
                    <label className="fieldset-legend" htmlFor="platform-smtp-secure">
                      TLS
                    </label>
                    <input id="platform-smtp-secure" name="secure" type="checkbox" className="checkbox" />
                  </fieldset>
                </div>
                <fieldset className="fieldset mb-2">
                  <label className="fieldset-legend" htmlFor="platform-smtp-user">
                    Username
                  </label>
                  <input id="platform-smtp-user" name="user" className="input input-bordered w-full" />
                </fieldset>
                <fieldset className="fieldset mb-2">
                  <label className="fieldset-legend" htmlFor="platform-smtp-pass">
                    Password
                  </label>
                  <input id="platform-smtp-pass" name="pass" type="password" className="input input-bordered w-full" />
                </fieldset>
                <button type="submit" className="btn btn-primary btn-sm">
                  Connect
                </button>
              </form>
            )}

            {smtpIntegration?.isActive && (
              <form
                action={async () => {
                  "use server";
                  await disconnectPlatformIntegration("smtp");
                }}
              >
                <button type="submit" className="btn btn-outline btn-error btn-sm">
                  Disconnect
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
