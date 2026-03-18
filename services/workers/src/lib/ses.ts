/**
 * SES email helper — stub implementation.
 *
 * Will be replaced with @aws-sdk/client-ses when SES is configured
 * with verified domain and production access.
 */

export interface SendEmailParams {
  to: string;
  subject: string;
  html: string;
  from?: string;
}

export async function sendEmail({ to, subject, html, from }: SendEmailParams): Promise<void> {
  if (process.env.NODE_ENV === "production") {
    throw new Error("SES stub called in production — configure real SES or use email.ts adapter");
  }
}
