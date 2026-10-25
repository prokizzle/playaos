"use server";

import * as Sentry from "@sentry/nextjs";
import { ApiClientError } from "@playaos/api-client";
import { z } from "zod";
import type { InterestFormState } from "./form-state";
import { sendApplicantConfirmation, sendOrganizerNotification, type InterestApplication } from "../lib/email";
import { appendInterestRow } from "../lib/sheetdb";
import { capturePostHogServer } from "../lib/posthog";
import { playaos } from "../lib/playaos/client";
import { buildApplicationPayload } from "../lib/playaos/application-payload";
import type { BrcAnswers } from "../lib/playaos/brc-answers";

const receiptSchema = z.object({
  applicationId: z.string().uuid(),
  year: z.number().int().positive().optional(),
  replayed: z.boolean().optional(),
});
const choices = {
  burnYears: ["0", "1-2", "3-5", "6-10", "10+"],
  skill: ["never", "beginner", "3.0", "3.5", "4.0", "4.5+"],
  housing: ["own-rv", "tent", "shared-rv"],
};
function deliveryOutcome(
  result: PromiseSettledResult<{ ok: boolean; reason?: string }>,
): "accepted" | "not_attempted" | "unknown" {
  if (result.status === "rejected") return "unknown";
  if (result.value.ok) return "accepted";
  return result.value.reason === "no-api-key" || result.value.reason === "no-endpoint" ? "not_attempted" : "unknown";
}

export async function submitInterest(_prev: InterestFormState, formData: FormData): Promise<InterestFormState> {
  if (formData.get("website")) return { status: "success", message: "Thanks — we'll be in touch." };
  const text = (name: string) => String(formData.get(name) ?? "");
  const data: InterestApplication = {
    name: text("name"),
    email: text("email"),
    phone: text("phone"),
    playaName: text("playaName"),
    city: text("city"),
    burnYears: text("burnYears"),
    skill: text("skill"),
    housing: text("housing"),
    bikeInterest: formData.get("bikeInterest") === "yes",
    contribution: text("contribution"),
    notes: text("notes"),
  };
  const errors: Record<string, string> = {};
  const principlesConsent = formData.get("principlesConsent") === "yes";
  if (!principlesConsent) errors.principlesConsent = "Please read and agree to the 10 Principles to apply.";
  for (const field of ["name", "email", "city"] as const) if (!data[field].trim()) errors[field] = "Required";
  if (data.email.trim() && !z.string().email().safeParse(data.email.trim()).success)
    errors.email = "Doesn't look like an email";
  for (const field of ["burnYears", "skill", "housing"] as const)
    if (!choices[field].includes(data[field])) errors[field] = "Pick one";
  const submissionId = text("submissionId");
  if (!z.string().uuid().safeParse(submissionId).success)
    errors.submissionId = "Reload this page to initialize your submission.";
  if (Object.keys(errors).length)
    return { status: "error", message: errors.submissionId ?? "A few fields need attention.", errors };
  const answers: BrcAnswers = {
    schemaVersion: 1,
    name: data.name,
    playaName: data.playaName,
    email: data.email,
    phone: data.phone,
    city: data.city,
    burnYears: data.burnYears,
    pickleballLevel: data.skill,
    housing: data.housing,
    bikeInterest: data.bikeInterest,
    principlesConsent,
    contribution: data.contribution,
    notes: data.notes,
  };
  let receipt: z.infer<typeof receiptSchema>;
  try {
    receipt = receiptSchema.parse(await playaos.applications.create(buildApplicationPayload(answers, submissionId)));
  } catch (error) {
    const conflict = error instanceof ApiClientError && error.code === "submission_conflict";
    const duplicate = error instanceof ApiClientError && error.code === "duplicate";
    Sentry.addBreadcrumb({
      category: "interest-form",
      level: "warning",
      message: "Canonical submission not confirmed",
      data: { outcome: conflict ? "submission_conflict" : duplicate ? "duplicate" : "unconfirmed" },
    });
    Sentry.captureMessage("BRC canonical submission not confirmed", {
      level: "warning",
      tags: {
        op: "interest-create",
        outcome: conflict ? "submission_conflict" : duplicate ? "duplicate" : "unconfirmed",
      },
    });
    return {
      status: "error",
      message: conflict
        ? "An earlier submission was saved with different answers. Your draft has been kept. Contact camp leadership before starting another application."
        : duplicate
          ? "An application already exists, but these answers could not be confirmed. Contact camp leadership before trying again."
          : "We could not confirm your application was saved. Your draft has been kept. Try again with the same answers.",
    };
  }

  let delivery: InterestFormState["delivery"] = "unknown";
  let outcomes: Record<string, string> = { organizer: "unknown", applicant: "unknown", sheetdb: "unknown" };
  if (receipt.replayed === false) {
    const deliverable = { ...data, name: data.name.trim(), email: data.email.trim() };
    const results = await Promise.allSettled([
      Promise.resolve().then(() =>
        sendOrganizerNotification(deliverable, { idempotencyKey: `brc-interest/${receipt.applicationId}/organizer` }),
      ),
      Promise.resolve().then(() =>
        sendApplicantConfirmation(deliverable, { idempotencyKey: `brc-interest/${receipt.applicationId}/applicant` }),
      ),
      Promise.resolve().then(() => appendInterestRow(data)),
    ]);
    outcomes = {
      organizer: deliveryOutcome(results[0]),
      applicant: deliveryOutcome(results[1]),
      sheetdb: deliveryOutcome(results[2]),
    };
    delivery = Object.values(outcomes).every((outcome) => outcome === "accepted") ? "attempted" : "unknown";
  }
  Sentry.addBreadcrumb({
    category: "interest-form",
    level: delivery === "unknown" ? "warning" : "info",
    message: "Canonical application saved",
    data: {
      applicationId: receipt.applicationId,
      receipt: receipt.replayed === true ? "replayed" : receipt.replayed === false ? "fresh" : "legacy",
      ...outcomes,
    },
  });
  if (delivery === "unknown")
    Sentry.captureMessage("BRC application delivery requires review", {
      level: "warning",
      contexts: { delivery: { applicationId: receipt.applicationId, ...outcomes } },
    });
  try {
    await capturePostHogServer({
      distinctId: receipt.applicationId,
      event: receipt.replayed === true ? "interest_form_receipt_recovered" : "interest_form_saved",
      properties: { application_id: receipt.applicationId, year: receipt.year, ...outcomes },
    });
  } catch {
    // Analytics cannot revoke canonical acceptance or trigger a repeat submission.
  }
  return {
    status: "success",
    applicationId: receipt.applicationId,
    year: receipt.year,
    replayed: receipt.replayed,
    delivery,
    message:
      receipt.replayed === true
        ? "Your previously saved application has been confirmed. There is no need to submit it again."
        : delivery === "unknown"
          ? "Application saved. Your confirmation email may be delayed; there is no need to submit again."
          : "Application saved. We review on a rolling basis and reply within a week.",
  };
}
