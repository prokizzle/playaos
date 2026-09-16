/** Apple Sign In server-to-server notification event types.
 * Apple docs use `account-deleted`; some older references use `account-delete`.
 */
export type AppleEventType =
  | "consent-revoked"
  | "account-deleted"
  | "account-delete"
  | "email-disabled"
  | "email-enabled";

export interface AppleEvent {
  type: AppleEventType;
  /** Apple user identifier (`sub`). */
  sub: string;
  email?: string;
  is_private_email?: string;
  event_time: number;
}

export interface AppleJwtPayload {
  iss: string;
  aud: string;
  iat: number;
  /** Present on some Apple JWTs; docs samples often omit it. */
  exp?: number;
  jti: string;
  /** Apple may send this as an object or a JSON-encoded string. */
  events: string | AppleEvent;
}

export interface JwksKey {
  kty: string;
  kid: string;
  use: string;
  alg: string;
  n: string;
  e: string;
}

export type AppleWebhookAction =
  | "no_user_found"
  | "consent-revoked"
  | "account-deleted"
  | "email-disabled"
  | "email-enabled"
  | "ignored";
