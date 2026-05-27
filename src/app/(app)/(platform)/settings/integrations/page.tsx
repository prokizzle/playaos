import Link from "next/link";

import { Button, Card, Field, Input } from "@playaos/ui-kit";
import { and, eq, isNull } from "drizzle-orm";
import { ArrowLeft, Check, Mail, Server } from "lucide-react";

import { requirePlatformUser } from "@/lib/auth/platform";
import { db } from "@/lib/drizzle";
import { orgIntegrations } from "@/lib/drizzle/schema/schema";

import { disconnectPlatformIntegration, savePlatformResend, savePlatformSmtp } from "./actions";

export default async function PlatformIntegrationsPage() {
  await requirePlatformUser();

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
        <Card
          className="shadow-sm"
          title={
            <span className="flex items-center gap-2">
              <Mail className="h-5 w-5" />
              Resend
              {resendIntegration?.isActive && (
                <span className="badge badge-success gap-1">
                  <Check className="h-3 w-3" /> Active
                </span>
              )}
            </span>
          }
        >
          <p className="mb-4 text-base-content/60 text-sm">Use a Resend API key for platform email delivery</p>

          {!resendIntegration?.isActive && (
            <form
              action={async (fd: FormData) => {
                "use server";
                await savePlatformResend(fd);
              }}
            >
              <Field htmlFor="platform-resend-key" label="Resend API Key" className="mb-2">
                <Input id="platform-resend-key" name="apiKey" placeholder="re_..." />
              </Field>
              <Button type="submit" variant="primary" size="sm">
                Connect
              </Button>
            </form>
          )}

          {resendIntegration?.isActive && (
            <form
              action={async () => {
                "use server";
                await disconnectPlatformIntegration("resend");
              }}
            >
              <Button type="submit" variant="outline" size="sm" className="btn-error">
                Disconnect
              </Button>
            </form>
          )}
        </Card>

        {/* SMTP Card */}
        <Card
          className="shadow-sm"
          title={
            <span className="flex items-center gap-2">
              <Server className="h-5 w-5" />
              SMTP
              {smtpIntegration?.isActive && (
                <span className="badge badge-success gap-1">
                  <Check className="h-3 w-3" /> Active
                </span>
              )}
            </span>
          }
        >
          <p className="mb-4 text-base-content/60 text-sm">Connect any SMTP server (SES, Postmark, SendGrid, etc.)</p>

          {!smtpIntegration?.isActive && (
            <form
              action={async (fd: FormData) => {
                "use server";
                await savePlatformSmtp(fd);
              }}
            >
              <Field htmlFor="platform-smtp-host" label="Host" className="mb-2">
                <Input id="platform-smtp-host" name="host" placeholder="smtp.example.com" />
              </Field>
              <div className="mb-2 flex gap-2">
                <Field htmlFor="platform-smtp-port" label="Port" className="flex-1">
                  <Input id="platform-smtp-port" name="port" type="number" defaultValue="587" />
                </Field>
                <Field htmlFor="platform-smtp-secure" label="TLS">
                  <input id="platform-smtp-secure" name="secure" type="checkbox" className="checkbox" />
                </Field>
              </div>
              <Field htmlFor="platform-smtp-user" label="Username" className="mb-2">
                <Input id="platform-smtp-user" name="user" />
              </Field>
              <Field htmlFor="platform-smtp-pass" label="Password" className="mb-2">
                <Input id="platform-smtp-pass" name="pass" type="password" />
              </Field>
              <Button type="submit" variant="primary" size="sm">
                Connect
              </Button>
            </form>
          )}

          {smtpIntegration?.isActive && (
            <form
              action={async () => {
                "use server";
                await disconnectPlatformIntegration("smtp");
              }}
            >
              <Button type="submit" variant="outline" size="sm" className="btn-error">
                Disconnect
              </Button>
            </form>
          )}
        </Card>
      </div>
    </div>
  );
}
