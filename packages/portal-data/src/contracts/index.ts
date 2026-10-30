/**
 * Design by Contract utilities
 *
 * Provides runtime contract checking for preconditions, postconditions, and invariants.
 * These assertions help catch bugs early and document expected behavior.
 */

export class ContractError extends Error {
  readonly type: "precondition" | "postcondition" | "invariant";

  constructor(message: string, type: "precondition" | "postcondition" | "invariant") {
    super(`Contract violation (${type}): ${message}`);
    this.name = "ContractError";
    this.type = type;
  }
}

/**
 * Assert a precondition is true before executing logic.
 * Use for validating inputs and state before an operation.
 */
export function requires(condition: boolean, message: string): asserts condition {
  if (!condition) {
    throw new ContractError(message, "precondition");
  }
}

/**
 * Assert a postcondition is true after executing logic.
 * Use for validating outputs and state after an operation.
 */
export function ensures(condition: boolean, message: string): asserts condition {
  if (!condition) {
    throw new ContractError(message, "postcondition");
  }
}

/**
 * Assert an invariant that must always be true.
 * Use for domain rules that should never be violated.
 */
export function invariant(condition: boolean, message: string): asserts condition {
  if (!condition) {
    throw new ContractError(message, "invariant");
  }
}

/**
 * Validate that a value is a valid UUID.
 */
export function requireUUID(value: string, name: string): void {
  requires(
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value),
    `${name} must be a valid UUID, got: ${value}`,
  );
}

/**
 * Validate that a value is not null or undefined.
 */
export function requireDefined<T>(value: T | null | undefined, name: string): asserts value is T {
  requires(value !== null && value !== undefined, `${name} must be defined`);
}

/**
 * Validate that a string is not empty.
 */
export function requireNonEmpty(value: string, name: string): void {
  requires(value.trim().length > 0, `${name} must not be empty`);
}

export * from "./application-profile-sync";
export * from "./application-status";
export * from "./attendance";
export * from "./camp-year-status";
export * from "./custom-fields";
export * from "./dues";
export * from "./dues-perks";
export * from "./emails";
export * from "./event-participation";
export * from "./event-requirements";
export * from "./events";
export * from "./givebutter-widgets";
export * from "./important-dates";
export * from "./interview-booking";
export * from "./inventory";
export * from "./login-redirect";
export * from "./notifications";
export * from "./packing-list";
export * from "./profile-role";
export * from "./profile-status";
export * from "./scholarship-status";
export * from "./shelters";
export * from "./shift-signup";
export * from "./summer-camp";
export * from "./tasks";
export * from "./vendor-payments";
