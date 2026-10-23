export type GivebutterErrorCode =
  | "rate_limited"
  | "not_found"
  | "validation"
  | "auth"
  | "client_error"
  | "server"
  | "network"
  | "readonly";

export class GivebutterApiError extends Error {
  readonly status: number;
  readonly code: GivebutterErrorCode;
  readonly responseBody: unknown;

  constructor(message: string, status: number, code: GivebutterErrorCode, responseBody: unknown) {
    super(message);
    this.name = "GivebutterApiError";
    this.status = status;
    this.code = code;
    this.responseBody = responseBody;
  }
}

export function classifyStatus(status: number): GivebutterErrorCode {
  if (status === 401 || status === 403) return "auth";
  if (status === 404) return "not_found";
  if (status === 422) return "validation";
  if (status === 429) return "rate_limited";
  if (status >= 500) return "server";
  if (status >= 400 && status < 500) return "client_error";
  return "validation";
}
