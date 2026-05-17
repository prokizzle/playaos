/**
 * Shared helpers for surfacing Clerk error state in the auth UI.
 * Used by `useEmailPasswordSignIn`, `useForgotPassword`, and any other hook
 * that consumes Clerk's reactive `errors.fields.<key>` shape.
 */

interface ClerkFieldError {
  longMessage?: string;
  message: string;
}

/**
 * Pick the most descriptive message from a Clerk field-level error, or null
 * if the field has no error. Prefers `longMessage` (user-facing detail) over
 * the shorter `message`.
 */
export function extractFieldMessage(field: ClerkFieldError | null | undefined): string | null {
  if (!field) return null;
  return field.longMessage ?? field.message ?? null;
}
