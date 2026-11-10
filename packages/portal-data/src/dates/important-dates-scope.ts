/**
 * The important dates a resolved scope owns (ADR-132). The rule lives in `@playa-os/db` so the
 * portal pages, the member dashboard and both REST reads apply one predicate (playa-0i3qp.11.19).
 * A `ResolvedReadScope` is accepted as is; the event path ignores its `year`.
 */
export { importantDatesScopeCondition } from "@playa-os/db";
