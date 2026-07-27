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
 */

export type ApplicationTransitionResult =
  | { ok: true; value: { applicationId: string; status: string } }
  | { ok: false; code: "not_found" | "invalid_transition" | "capacity" | "internal"; error: string };

export interface TransitionApplicationInput {
  db: unknown;
  orgId: string;
  applicationId: string;
  to: string;
  actorProfileId: string;
  rejectionReason?: string;
  notify?: boolean;
}

export declare function transitionApplicationForOrg(
  input: TransitionApplicationInput,
): Promise<ApplicationTransitionResult>;
