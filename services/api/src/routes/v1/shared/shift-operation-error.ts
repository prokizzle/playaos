import { ShiftAdminOperationError } from "@playa-os/portal-data/shifts/admin-operations";

import { ApiError, type ErrorCode } from "../../../lib/errors";

const STATUS: Record<ShiftAdminOperationError["code"], { code: ErrorCode; status: number }> = {
  not_found: { code: "NOT_FOUND", status: 404 },
  conflict: { code: "CONFLICT", status: 409 },
  validation: { code: "VALIDATION", status: 400 },
  not_participant: { code: "NOT_PARTICIPANT", status: 403 },
};

/** Map a planner/workflow domain error to the API envelope; anything else is rethrown untouched. */
export function toShiftApiError(error: unknown): unknown {
  if (!(error instanceof ShiftAdminOperationError)) return error;
  const { code, status } = STATUS[error.code] ?? STATUS.validation;
  return new ApiError(error.message, code, status);
}
