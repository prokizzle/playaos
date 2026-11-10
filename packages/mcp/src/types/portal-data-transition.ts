/**
 * TS-only type shim for `@playa-os/portal-data/applications/transition`.
 *
 * `@playa-os/portal-data` is a runtime dependency provided by the host
 * (`services/api`, which lists it in `transpilePackages`) and is marked
 * `external` in this package's tsup build. Its source transitively imports a
 * `.tsx` email template and browser (`window`) code that don't typecheck under
 * this package's node-only tsconfig. A `paths` redirect (see `tsconfig.json`)
 * points the import at this minimal declaration so `tsc` checks against the
 * shape we actually use, without pulling portal-data's full source graph.
 * Runtime, tsup (external), and vitest (vi.mock) all resolve the real module.
 *
 * Only the symbols the real module actually exports are `export`ed here
 * (`TransitionApplicationErrorCode`, `TransitionApplicationResult`,
 * `transitionApplicationForOrg`). The rest are local helpers — exporting names
 * the real module lacks would let callers typecheck against symbols that don't
 * exist at runtime, defeating the point of matching the export surface.
 */

/**
 * Mirrors `ApplicationStatus` / `APPLICATION_STATUSES` in
 * `@playa-os/portal-data/contracts/application-status` (a DIFFERENT module — not
 * re-exported by transition). Duplicated (not imported) on purpose — importing
 * the real type would defeat the shim by pulling portal-data's source graph.
 * Keep this list in sync if that union changes.
 */
type ApplicationStatus =
  | "draft"
  | "pending"
  | "invite_sent"
  | "interview_scheduled"
  | "interviewed"
  | "approved"
  | "waitlisted"
  | "rejected"
  | "spam";

export type TransitionApplicationErrorCode =
  | "not_found"
  | "invalid_transition"
  | "capacity"
  | "event_read_only"
  | "event_full"
  | "conflict"
  | "internal";

export type TransitionApplicationSuccess = {
  applicationId: string;
  status: ApplicationStatus;
  previousStatus: ApplicationStatus;
  userId: string;
  profileName: string | null;
  profileEmail: string | null;
  assignedInterviewerId: string | null;
};

// Name mirrors the real module's export surface (`@playa-os/portal-data/applications/transition`).
export type TransitionApplicationResult =
  | { ok: true; value: TransitionApplicationSuccess }
  | { ok: false; code: TransitionApplicationErrorCode; error: string };

/** Minimal transaction-capable client — mirrors what the real fn accepts (a `Tx` or `{ transaction }`). */
interface TransactionCapable {
  transaction: <T>(fn: (tx: unknown) => Promise<T>) => Promise<T>;
}

interface TransitionApplicationInput {
  db: TransactionCapable;
  orgId: string;
  applicationId: string;
  to: ApplicationStatus;
  actorProfileId: string;
  rejectionReason?: string;
  reason?: string;
  notify?: boolean;
}

export declare function transitionApplicationForOrg(
  input: TransitionApplicationInput,
): Promise<TransitionApplicationResult>;
