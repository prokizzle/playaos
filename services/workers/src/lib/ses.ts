/**
 * SES email helper — thin re-export from the canonical email adapter.
 *
 * Use sendEmail from ./email.ts instead. This file exists to avoid
 * breaking existing imports that reference "./ses".
 */

export type { BulkEmailResult, EmailProvider, SendEmailParams, SendEmailResult } from "./email";
export { getEmailProvider, sendBulkEmails, sendEmail } from "./email";
