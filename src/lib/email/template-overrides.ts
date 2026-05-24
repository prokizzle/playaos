import type { EmailType } from "@playa-os/portal-data/contracts/emails";

import { REACT_ONLY_TYPES } from "./template-variables";

export interface TemplateOverride {
  /** Resend template ID (stable UUID from syncTemplatesToResend) */
  resendTemplateId: string;
  /** Whether to use the Resend-hosted template instead of React rendering.
   *  Flip to true after variable mapping is validated per template. */
  enabled: boolean;
}

/**
 * Mapping of EmailType to Resend template overrides.
 *
 * When enabled, sendEmail() sends via `template: { id, variables }` instead
 * of rendering the React component. This lets admins edit email copy in
 * Resend's dashboard without code deploys.
 *
 * Populated after running syncTemplatesToResend(). All start disabled —
 * enable individually after validating variable mapping per template.
 *
 * React-only types (shift_assignment_notification, onboarding_reminder,
 * member_logistics_notification) are excluded via REACT_ONLY_TYPES and
 * will always return null from getTemplateOverride().
 */
const TEMPLATE_OVERRIDES: Partial<Record<EmailType, TemplateOverride>> = {
  // After running syncTemplatesToResend(), paste template IDs here:
  // "application_received": { resendTemplateId: "tmpl_xxx", enabled: false },
  // "payment_reminder": { resendTemplateId: "tmpl_xxx", enabled: false },
  // ... etc.
};

/**
 * Look up the Resend template override for an email type.
 * Returns null if no override is configured or if the type is React-only.
 */
export function getTemplateOverride(emailType: EmailType): TemplateOverride | null {
  if (REACT_ONLY_TYPES.has(emailType)) return null;
  return TEMPLATE_OVERRIDES[emailType] ?? null;
}
