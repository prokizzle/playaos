// Shared Google OAuth constants (safe for client and server)

export const GOOGLE_CALENDAR_SCOPES = [
  "https://www.googleapis.com/auth/calendar.readonly",
  "https://www.googleapis.com/auth/calendar.events",
  "https://www.googleapis.com/auth/calendar",
] as const;

export const GOOGLE_DRIVE_SCOPES = [
  "https://www.googleapis.com/auth/drive.file",
  "https://www.googleapis.com/auth/drive.readonly",
] as const;

export const GOOGLE_CONTACTS_SCOPES = ["https://www.googleapis.com/auth/contacts"] as const;

export type GoogleServiceScope =
  | (typeof GOOGLE_CALENDAR_SCOPES)[number]
  | (typeof GOOGLE_DRIVE_SCOPES)[number]
  | (typeof GOOGLE_CONTACTS_SCOPES)[number];

export const GOOGLE_AUTH_CALLBACK_PATH = "/api/auth/google/callback";

/** Shape of the JSON-encoded OAuth state parameter */
export interface GoogleOAuthState {
  userId: string;
  returnUrl: string;
  requestedScopes: string[];
}
