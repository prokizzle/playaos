import type { ToolAnnotations } from "@modelcontextprotocol/server";

/**
 * Shared tool annotation shapes (PLA-1044).
 *
 * Annotations are how a host decides what it may run WITHOUT asking the user. Before this,
 * every PlayaOS tool shipped with none — and the spec's defaults are the pessimistic ones
 * (`destructiveHint` defaults to true, `openWorldHint` to true), so a pure read like
 * `playaos_list_events` looked exactly as risky as sending email to the whole camp. A
 * reviewer reading the tool list had no way to tell them apart either.
 *
 * Five shapes cover every tool we register. Naming them here rather than repeating literals
 * at 30 call sites keeps the classification reviewable in one place, and makes a
 * miscategorised tool a one-line diff instead of a hunt.
 *
 * Semantics, per the MCP spec:
 *   - `readOnlyHint`     — the tool does not modify its environment.
 *   - `destructiveHint`  — may perform destructive/irreversible updates. Only meaningful
 *                          when `readOnlyHint` is false.
 *   - `idempotentHint`   — repeating the call with the same arguments changes nothing
 *                          further. Only meaningful when `readOnlyHint` is false.
 *   - `openWorldHint`    — interacts with entities outside this system.
 *
 * `destructiveHint` / `idempotentHint` are deliberately omitted from {@link READS}: the spec
 * defines them only for non-read-only tools, and stating them would imply a meaning they
 * don't carry.
 */

/**
 * Queries PlayaOS data and returns it. Mutates nothing.
 *
 * `openWorldHint: false` because these read our own database. External API reads
 * use READS_EXTERNAL instead.
 */
export const READS: ToolAnnotations = {
  readOnlyHint: true,
  openWorldHint: false,
};

/** Read-only tools that may call an external API, including official Burning Man data. */
export const READS_EXTERNAL: ToolAnnotations = { readOnlyHint: true, openWorldHint: true };

/**
 * Creates a new record each time. Calling twice with identical arguments produces two rows,
 * so it is explicitly NOT idempotent — a host that retries on timeout will duplicate.
 * Reversible: the user can delete what was created.
 */
export const CREATES: ToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: false,
};

/**
 * Sets existing state to a requested value. Repeating the call leaves the same state, so a
 * retry is safe. Reversible — the previous value can be set again.
 */
export const UPDATES: ToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

/**
 * Causes an irreversible effect outside PlayaOS — in practice, sends mail to a real person.
 *
 * `destructiveHint: true` not because it deletes anything, but because the effect cannot be
 * taken back and is visible to third parties — the property a host is actually deciding on
 * when it chooses whether to confirm.
 *
 * Not idempotent: a repeat call either delivers a second message or is rejected outright, and
 * neither is the "no additional effect" the hint promises. Applies to any tool that mails as a
 * side effect, not just the ones whose name says so — `playaos_approve_member` passes
 * `notify: true` into `transitionApplicationForOrg`, which sends an ApplicationStatusEmail
 * after commit, and was initially misfiled as a plain update because its own body has no
 * `sendEmail` call.
 */
export const SENDS_EXTERNAL: ToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: true,
  idempotentHint: false,
  openWorldHint: true,
};
