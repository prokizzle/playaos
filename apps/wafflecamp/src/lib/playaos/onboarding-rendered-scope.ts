import type { MemberBootstrap } from "@playaos/api-client";
import { z } from "zod";

import { ValidationError } from "@/lib/errors/errors";

/**
 * The scope of the onboarding snapshot the member's page rendered (playa-0i3qp.11.109). The page
 * binds it into every action and the reload, so a write lands in the event the form showed even
 * when another tab has since changed the shell's remembered event.
 */
export const renderedScopeSchema = z
  .object({
    year: z.number().int().min(2000).max(2100),
    eventId: z.uuid().optional(),
  })
  .strict();

export type RenderedScope = z.infer<typeof renderedScopeSchema>;

export function renderedScope(snapshot: Pick<MemberBootstrap, "year" | "eventId">): RenderedScope {
  return snapshot.eventId ? { year: snapshot.year, eventId: snapshot.eventId } : { year: snapshot.year };
}

/**
 * The React key for an onboarding gate: one per rendered scope. The kit keeps the snapshot it was
 * mounted with, so a retained layout that renders another scope must remount the gate, not hand the
 * mounted one a new prop (#2509 review round 4).
 */
export function onboardingScopeKey(snapshot: Pick<MemberBootstrap, "year" | "eventId">): string {
  return `${snapshot.year}:${snapshot.eventId ?? "annual"}`;
}

export const STALE_SCOPE_MESSAGE = "This page is out of date. Reload and try again.";

/** The rendered scope no longer resolves to itself for this member; the page must reload. */
export class StaleScopeError extends ValidationError {
  constructor() {
    super(STALE_SCOPE_MESSAGE);
  }
}

/**
 * A scoped read that crosses a Server Action boundary. Next.js redacts thrown messages in
 * production, so an expected stale scope travels as a result and the client turns it into the
 * reload instruction; only unexpected failures throw.
 */
export type ScopedRead<T> = { ok: true; data: T } | { ok: false; reason: "stale_scope" };

/** Client side of a `ScopedRead`: a stale scope rejects with the reload instruction, unredacted. */
export function unwrapScopedRead<T>(result: ScopedRead<T>): T {
  if (result.ok) return result.data;
  throw new Error(STALE_SCOPE_MESSAGE);
}
