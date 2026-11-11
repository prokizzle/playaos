import type { ReactNode } from "react";

import type { ApplicationCreateResponse } from "@playaos/api-client";

/** Token overrides — each maps to a `--paf-*` CSS custom property on the root. */
export interface ApplicationFormTheme {
  primary?: string;
  primaryContrast?: string;
  fg?: string;
  muted?: string;
  bg?: string;
  surface?: string;
  border?: string;
  error?: string;
  radius?: string;
  fontFamily?: string;
}

export interface ApplicationFormProps {
  /**
   * The org the application belongs to. Routing to the org's API is handled by the
   * configured `PlayaOSClient` (per-org base URL); `orgId` is forwarded for
   * analytics/telemetry and rendered as `data-org-id` on the root element.
   */
  orgId: string;
  /** Called with the API response after a successful submission. */
  onSubmitted?: (result: ApplicationCreateResponse) => void;
  /** Token-based theming via CSS custom properties — no Tailwind config required. */
  theme?: ApplicationFormTheme;
  /** Referral code to prefill on the application. */
  referralCode?: string;
  /**
   * Override the step-0 acknowledgment body with your camp's expectations copy.
   * The acknowledgment checkbox is always rendered (required by the schema).
   */
  acknowledgmentContent?: ReactNode;
  /**
   * The event the application is for. Required when the camp has several events in its configured
   * year: without it the commitments read and the submit answer 409 EVENT_REQUIRED. Sent as
   * `event_id` on the commitments read and the submit.
   */
  eventId?: string;
  /** PlayaOS IdP JWT to submit on behalf of a known profile (otherwise anonymous). */
  accessToken?: string;
  className?: string;
}
