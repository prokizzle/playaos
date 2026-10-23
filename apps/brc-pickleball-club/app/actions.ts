"use server";

import * as Sentry from "@sentry/nextjs";
import { headers } from "next/headers";
import type { InterestFormState } from "./form-state";
import {
  sendApplicantConfirmation,
  sendOrganizerNotification,
  type InterestApplication,
} from "../lib/email";
import { appendInterestRow } from "../lib/sheetdb";
import { capturePostHogServer } from "../lib/posthog";
import { playaos } from "../lib/playaos/client";
import { buildApplicationPayload } from "../lib/playaos/application-payload";

const VALID_BURN_YEARS = ["0", "1-2", "3-5", "6-10", "10+"] as const;
const VALID_SKILL = ["never", "beginner", "3.0", "3.5", "4.0", "4.5+"] as const;
const VALID_HOUSING = ["own-rv", "tent", "shared-rv"] as const;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function createPlayaosApplication(
  data: InterestApplication,
): Promise<
  | { ok: true; applicationId: string }
  | { ok: false; reason: string }
> {
  try {
    // Shape adapter — map InterestApplication's camelCase + boolean
    // bikeInterest onto the shared BrcApplicantInput (strings throughout).
    // The shared helper (lib/playaos/application-payload.ts) also serves the
    // SheetDB backfill path in app/admin/applications/actions.ts; see Task 16c.
    const payload = buildApplicationPayload({
      name: data.name,
      playaName: data.playaName,
      email: data.email,
      phone: data.phone,
      city: data.city,
      burnYears: data.burnYears,
      pickleballLevel: data.skill,
      housing: data.housing,
      bikeInterest: data.bikeInterest ? "yes" : "",
      contribution: data.contribution,
      notes: data.notes,
    });
    const res = await playaos.applications.create(payload);
    return { ok: true, applicationId: res.applicationId };
  } catch (err) {
    Sentry.captureException(err, {
      tags: { kind: "playaos", op: "applications-create" },
    });
    return {
      ok: false,
      reason: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function submitInterest(
  _prev: InterestFormState,
  formData: FormData,
): Promise<InterestFormState> {
  return Sentry.withServerActionInstrumentation(
    "submitInterest",
    {
      headers: await headers(),
      recordResponse: false,
    },
    async () => runSubmitInterest(formData),
  );
}

async function runSubmitInterest(
  formData: FormData,
): Promise<InterestFormState> {
  // Honeypot — bots fill hidden fields; humans don't.
  if (formData.get("website")) {
    return { status: "success", message: "Thanks — we'll be in touch." };
  }

  const data: InterestApplication = {
    name: String(formData.get("name") ?? "").trim(),
    email: String(formData.get("email") ?? "").trim(),
    phone: String(formData.get("phone") ?? "").trim(),
    playaName: String(formData.get("playaName") ?? "").trim(),
    city: String(formData.get("city") ?? "").trim(),
    burnYears: String(formData.get("burnYears") ?? ""),
    skill: String(formData.get("skill") ?? ""),
    housing: String(formData.get("housing") ?? ""),
    bikeInterest: formData.get("bikeInterest") === "yes",
    contribution: String(formData.get("contribution") ?? "").trim(),
    notes: String(formData.get("notes") ?? "").trim(),
  };

  const errors: Record<string, string> = {};
  if (!data.name) errors.name = "Required";
  if (!data.email) errors.email = "Required";
  else if (!EMAIL_RE.test(data.email)) errors.email = "Doesn't look like an email";
  if (!data.city) errors.city = "Required";
  if (!VALID_BURN_YEARS.includes(data.burnYears as (typeof VALID_BURN_YEARS)[number]))
    errors.burnYears = "Pick one";
  if (!VALID_SKILL.includes(data.skill as (typeof VALID_SKILL)[number]))
    errors.skill = "Pick one";
  if (!VALID_HOUSING.includes(data.housing as (typeof VALID_HOUSING)[number]))
    errors.housing = "Pick one";

  if (Object.keys(errors).length > 0) {
    return {
      status: "error",
      message: "A few fields need attention.",
      errors,
    };
  }

  // Email + SheetDB + PlayaOS are the persistence mechanisms for v1 (see
  // ADR-0002 + ADR-0005). PlayaOS is the new authoritative store; SheetDB
  // stays as a mirror for camp-specific fields the SDK doesn't expose
  // (see Task 7b enrichment). All four pipe failures are surfaced through
  // Sentry; the user still sees success so they don't double-submit.
  // Organizers can replay missed applications from Sentry events if any
  // downstream pipe has an outage.
  const [organizerResult, applicantResult, sheetdbResult, playaosResult] =
    await Promise.all([
      sendOrganizerNotification(data),
      sendApplicantConfirmation({ name: data.name, email: data.email }),
      appendInterestRow(data),
      createPlayaosApplication(data),
    ]);

  if (
    !organizerResult.ok ||
    !applicantResult.ok ||
    !sheetdbResult.ok ||
    !playaosResult.ok
  ) {
    Sentry.addBreadcrumb({
      category: "interest-form",
      level: "warning",
      message: "interest submission partial/failed",
      data: {
        organizer: organizerResult.ok ? "sent" : organizerResult.reason,
        applicant: applicantResult.ok ? "sent" : applicantResult.reason,
        sheetdb: sheetdbResult.ok ? "appended" : sheetdbResult.reason,
        playaos: playaosResult.ok
          ? `created:${playaosResult.applicationId}`
          : playaosResult.reason,
      },
    });
  }

  // Authoritative count of real submissions. Captured server-side so ad
  // blockers can't drop it. Properties stay metadata-only (no free-text
  // fields like notes/contribution) so the event is safe to fan out to
  // dashboards without PII leakage.
  await capturePostHogServer({
    distinctId: data.email,
    event: "interest_form_submitted",
    properties: {
      burn_years: data.burnYears,
      skill: data.skill,
      housing: data.housing,
      bike_interest: data.bikeInterest,
      city: data.city,
      has_phone: data.phone.length > 0,
      has_playa_name: data.playaName.length > 0,
      has_contribution: data.contribution.length > 0,
      has_notes: data.notes.length > 0,
      organizer_email_ok: organizerResult.ok,
      applicant_email_ok: applicantResult.ok,
      sheetdb_ok: sheetdbResult.ok,
      playaos_ok: playaosResult.ok,
    },
  });

  return {
    status: "success",
    message:
      "Application received. We review on a rolling basis and reply within a week.",
    applicantEmail: data.email,
    applicantCity: data.city,
  };
}

