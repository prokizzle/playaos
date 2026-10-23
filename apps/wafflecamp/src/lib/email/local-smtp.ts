import { render } from "@react-email/render";
import nodemailer from "nodemailer";

import { logError, logInfo } from "@/lib/errors/logger";

import type { SendEmailOptions } from "./client";

const SMTP_HOST = process.env.SMTP_HOST || "127.0.0.1";
const SMTP_PORT = Number(process.env.SMTP_PORT) || 54325;

const transporter = nodemailer.createTransport({
  host: SMTP_HOST,
  port: SMTP_PORT,
  secure: false,
});

export async function sendViaSmtp({
  to,
  subject,
  react,
  replyTo,
  attachments,
}: Pick<SendEmailOptions, "to" | "subject" | "react" | "replyTo" | "attachments">) {
  try {
    const html = await render(react);

    const info = await transporter.sendMail({
      from: `"Waffles & House (Dev)" <dev@wafflecamp.local>`,
      to,
      subject,
      html,
      ...(replyTo && { replyTo }),
      ...(attachments && {
        attachments: attachments.map((a) => ({
          filename: a.filename,
          content: a.content,
          contentType: a.contentType,
        })),
      }),
    });

    logInfo(`[local-smtp] Sent "${subject}" to ${to}, messageId: ${info.messageId}`, {
      action: "sendViaSmtp",
    });

    return { success: true as const, id: info.messageId };
  } catch (error) {
    logError(error, { action: "sendViaSmtp", extra: { to, subject } });
    return {
      success: false as const,
      error: error instanceof Error ? error.message : "Unknown SMTP error",
    };
  }
}
