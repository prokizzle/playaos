export interface RequestLogLine {
  level: "info" | "warn";
  timestamp: string;
  method: string;
  path: string;
  status: number;
  duration_ms: number;
  requestId: string | undefined;
  orgId?: string;
  keyId?: string;
}

export interface SlowRequestLogLine extends Omit<RequestLogLine, "level"> {
  level: "warn";
  event: "slow_request";
}

interface RequestLogLineInput {
  timestamp: string;
  method: string;
  path: string;
  status: number;
  durationMs: number;
  requestId: string | undefined;
  orgId?: string;
  keyId?: string;
}

export function buildRequestLogLine(input: RequestLogLineInput): RequestLogLine {
  return {
    level: input.status >= 400 ? "warn" : "info",
    timestamp: input.timestamp,
    method: input.method,
    path: input.path,
    status: input.status,
    duration_ms: input.durationMs,
    requestId: input.requestId,
    ...(input.orgId ? { orgId: input.orgId } : {}),
    ...(input.keyId ? { keyId: input.keyId } : {}),
  };
}

export function buildSlowRequestLogLine(line: RequestLogLine): SlowRequestLogLine {
  return {
    level: "warn",
    event: "slow_request",
    timestamp: line.timestamp,
    method: line.method,
    path: line.path,
    status: line.status,
    duration_ms: line.duration_ms,
    requestId: line.requestId,
    ...(line.orgId ? { orgId: line.orgId } : {}),
    ...(line.keyId ? { keyId: line.keyId } : {}),
  };
}
