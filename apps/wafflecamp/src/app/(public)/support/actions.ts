"use server";

import { headers } from "next/headers";

import { z } from "zod";

import { sendEmail } from "@/lib/email/client";
import { SupportRequestEmail } from "@/lib/email/templates/support-request";
import { ValidationError } from "@/lib/errors/errors";
import { withErrorHandling } from "@/lib/errors/handler";
import { logWarning } from "@/lib/errors/logger";
import type { Result } from "@/lib/errors/result";
import { checkRateLimit } from "@/lib/google/rate-limit";

import { SUPPORT_TOPICS } from "./constants";

const supportRequestSchema = z.object({
  name: z.string().trim().min(1, "Name is required.").max(120, "Name must be 120 characters or fewer."),
  email: z.string().trim().email("Enter a valid email address.").max(254, "Email must be 254 characters or fewer."),
  topic: z.enum(SUPPORT_TOPICS, { errorMap: () => ({ message: "Choose a support topic." }) }),
  message: z.string().trim().min(10, "Message must be at least 10 characters.").max(4000, "Message is too long."),
  device: z.string().trim().max(160, "Device must be 160 characters or fewer.").optional(),
  appVersion: z.string().trim().max(80, "App version must be 80 characters or fewer.").optional(),
});

export type SupportRequestResult = Result<void>;

function getString(formData: FormData, key: string): string {
  return formData.get(key)?.toString() ?? "";
}

async function getSupportRequestKey(email: string): Promise<string> {
  const requestHeaders = await headers();
  const forwardedFor = requestHeaders.get("x-forwarded-for")?.split(",")[0]?.trim();
  const realIp = requestHeaders.get("x-real-ip")?.trim();
  return `support:${forwardedFor || realIp || email.toLowerCase() || "unknown"}`;
}

export async function submitSupportRequest(formData: FormData): Promise<SupportRequestResult> {
  return withErrorHandling(
    async () => {
      const website = getString(formData, "website").trim();

      // Honeypot: report success to bots without validating or sending a support email.
      if (website) return;

      const email = getString(formData, "email").trim();
      const parsed = supportRequestSchema.safeParse({
        name: getString(formData, "name"),
        email,
        topic: getString(formData, "topic"),
        message: getString(formData, "message"),
        device: getString(formData, "device") || undefined,
        appVersion: getString(formData, "appVersion") || undefined,
      });

      if (!parsed.success) {
        throw new ValidationError(parsed.error.errors[0]?.message ?? "Please check the support form.");
      }

      const data = parsed.data;

      if (!checkRateLimit(await getSupportRequestKey(data.email))) {
        logWarning("support request rate limited", { action: "submitSupportRequest.rateLimit" });
        throw new ValidationError("Too many support requests. Please wait a few minutes before trying again.");
      }

      const submittedAt = new Date().toISOString();
      const result = await sendEmail({
        to: "info@wafflecamp.com",
        subject: `Support request: ${data.topic}`,
        replyTo: data.email,
        react: SupportRequestEmail({
          name: data.name,
          email: data.email,
          topic: data.topic,
          message: data.message,
          device: data.device,
          appVersion: data.appVersion,
          submittedAt,
        }),
        emailType: "support_request",
        templateVariables: {
          name: data.name,
          email: data.email,
          topic: data.topic,
          message: data.message,
          device: data.device,
          appVersion: data.appVersion,
          submittedAt,
        },
      });

      if (!result.success) {
        throw new Error(result.error ?? "Failed to send support request.");
      }
    },
    { action: "submitSupportRequest" },
  );
}
