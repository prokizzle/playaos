export const PHONE_VERIFICATION_UNAVAILABLE_MESSAGE =
  "Phone verification is temporarily unavailable because SMS delivery is not configured.";

/**
 * Returns whether member phone verification can create and validate OTPs.
 * This flag is public because the client UI must hide the flow consistently with server actions.
 */
export const isPhoneVerificationEnabled = (): boolean => process.env.NEXT_PUBLIC_PHONE_VERIFICATION_ENABLED === "true";
