import { Resend } from "resend";
import * as Sentry from "@sentry/nextjs";

export type InterestApplication = {
  name: string;
  email: string;
  phone: string;
  playaName: string;
  city: string;
  burnYears: string;
  skill: string;
  housing: string;
  bikeInterest: boolean;
  contribution: string;
  notes: string;
};

export type SendResult =
  | { ok: true; id?: string }
  | { ok: false; reason: string };

const DEFAULT_FROM = "Ellis from Black Rock City Pickleball Club <info@brcpickleballclub.com>";
const DEFAULT_ORGANIZER = "info@example.org";

const fromAddress = () => process.env.RESEND_FROM ?? DEFAULT_FROM;
const organizerAddress = () =>
  process.env.ORGANIZER_EMAIL ?? DEFAULT_ORGANIZER;

let cached: Resend | null | undefined;

function client(): Resend | null {
  if (cached !== undefined) return cached;
  const key = process.env.RESEND_API_KEY;
  if (!key) {
    cached = null;
    return null;
  }
  cached = new Resend(key);
  return cached;
}

function applicationToText(app: InterestApplication): string {
  return [
    `Name:           ${app.name}`,
    app.playaName ? `Playa name:     ${app.playaName}` : null,
    `Email:          ${app.email}`,
    app.phone ? `Phone:          ${app.phone}` : null,
    `Home city:      ${app.city}`,
    `Burns:          ${app.burnYears}`,
    `Pickleball:     ${app.skill}`,
    `Housing:        ${app.housing}`,
    `Needs bike:     ${app.bikeInterest ? "Yes" : "No"}`,
    "",
    "What they can bring:",
    app.contribution || "(nothing listed)",
    "",
    "Notes:",
    app.notes || "(none)",
  ]
    .filter((line): line is string => line !== null)
    .join("\n");
}

export async function sendOrganizerNotification(
  app: InterestApplication,
): Promise<SendResult> {
  const r = client();
  if (!r) {
    console.warn("[email] RESEND_API_KEY missing — skipping organizer email");
    return { ok: false, reason: "no-api-key" };
  }
  try {
    const { data, error } = await r.emails.send({
      from: fromAddress(),
      to: [organizerAddress()],
      replyTo: app.email,
      subject: `New camp application: ${app.name}${
        app.playaName ? ` (${app.playaName})` : ""
      }`,
      text: applicationToText(app),
    });
    if (error) {
      Sentry.captureException(error, {
        tags: { kind: "email", op: "organizer-notify" },
      });
      return { ok: false, reason: error.name ?? "send-error" };
    }
    return { ok: true, id: data?.id };
  } catch (err) {
    Sentry.captureException(err, {
      tags: { kind: "email", op: "organizer-notify" },
    });
    return { ok: false, reason: "exception" };
  }
}

export async function sendApplicantConfirmation(
  app: Pick<InterestApplication, "name" | "email">,
): Promise<SendResult> {
  const r = client();
  if (!r) {
    console.warn("[email] RESEND_API_KEY missing — skipping applicant email");
    return { ok: false, reason: "no-api-key" };
  }
  const firstName = app.name.trim().split(/\s+/)[0] || app.name;
  const text = [
    `Hey ${firstName},`,
    "",
    "Got your application for Black Rock City Pickleball Club. We review on a rolling basis and reply within a week.",
    "",
    "Questions in the meantime? Just reply to this email — it goes straight to camp leadership.",
    "",
    "— Black Rock City Pickleball Club",
  ].join("\n");
  try {
    const { data, error } = await r.emails.send({
      from: fromAddress(),
      to: [app.email],
      replyTo: organizerAddress(),
      subject: "Got your Black Rock City Pickleball Club application",
      text,
    });
    if (error) {
      Sentry.captureException(error, {
        tags: { kind: "email", op: "applicant-confirm" },
      });
      return { ok: false, reason: error.name ?? "send-error" };
    }
    return { ok: true, id: data?.id };
  } catch (err) {
    Sentry.captureException(err, {
      tags: { kind: "email", op: "applicant-confirm" },
    });
    return { ok: false, reason: "exception" };
  }
}

type InboundEmail = {
  from: string;
  subject: string | null;
  text: string | null;
  html: string | null;
};

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export async function forwardInboundEmail(
  email: InboundEmail,
): Promise<SendResult> {
  const r = client();
  if (!r) {
    console.warn("[email] RESEND_API_KEY missing — skipping inbound forward");
    return { ok: false, reason: "no-api-key" };
  }
  const subject = `[BRC PB inbound] ${email.subject ?? "(no subject)"}`;
  const banner = `From: ${email.from}\n----- forwarded message -----\n\n`;
  try {
    const { data, error } = await r.emails.send({
      from: fromAddress(),
      to: [organizerAddress()],
      replyTo: email.from,
      subject,
      text: banner + (email.text ?? "(empty body)"),
      html: email.html
        ? `<p style="color:#666;font-family:sans-serif;font-size:13px;margin:0 0 8px;">From: ${escapeHtml(
            email.from,
          )}</p><hr>${email.html}`
        : undefined,
    });
    if (error) {
      Sentry.captureException(error, {
        tags: { kind: "email", op: "inbound-forward" },
      });
      return { ok: false, reason: error.name ?? "send-error" };
    }
    return { ok: true, id: data?.id };
  } catch (err) {
    Sentry.captureException(err, {
      tags: { kind: "email", op: "inbound-forward" },
    });
    return { ok: false, reason: "exception" };
  }
}
