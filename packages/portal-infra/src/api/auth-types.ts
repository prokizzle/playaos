import type { ApiKeyContext } from "@playa-os/db";
import type { profiles } from "@playa-os/db/schema";

type AuthenticatedProfile = typeof profiles.$inferSelect;

export type AuthenticatedUserResult =
  | { user: AuthenticatedProfile; error: null; status?: never }
  | { user: null; error: string; status: 400 | 401 };

export type ApiKeyAuthResult =
  | { ctx: ApiKeyContext; error: null; status?: never }
  | { ctx: null; error: string; status: 401 | 403 | 500 };
