import { getSupportContactEmail, supportRequestSchema } from "@playa-os/portal-data/email/support-request";
import type { Metadata } from "next";

import { submitSupportRequest } from "./actions";
import { SupportForm } from "./support-form";

/**
 * Public support page (PLA-492).
 *
 * Sits in the `(public)` group alongside /privacy and /terms — unauthenticated, no org context.
 * It exists to be a stable, linkable support URL: app stores require one (Guideline 1.5, the
 * original driver for this page in waffles-admin), and the published npm packages need one for
 * their `bugs` field.
 *
 * Camp sites redirect their own support page here with `?camp=<slug>`, which labels the request.
 */
export const metadata: Metadata = {
  title: "Support",
  description: "Get help with PlayaOS — send us a message and we'll reply by email.",
};

export default async function SupportPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const camp = supportRequestSchema.shape.camp.safeParse((await searchParams).camp).data;
  // null when CONTACT_EMAIL is unset — never render a mailto: to the placeholder domain.
  const contactEmail = getSupportContactEmail();

  return (
    <div className="w-full max-w-xl">
      <h1 className="mb-2 font-bold text-3xl">Support</h1>
      <p className="mb-6 text-base-content/70">
        Tell us what's going wrong and we'll get back to you by email.
        {contactEmail && (
          <>
            {" "}
            If you'd rather write to us directly, use{" "}
            <a href={`mailto:${contactEmail}`} className="link">
              {contactEmail}
            </a>
            .
          </>
        )}
      </p>

      <SupportForm actions={{ submitSupportRequest }} camp={camp} />
    </div>
  );
}
