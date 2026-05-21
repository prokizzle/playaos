interface ErrorWithStringCode {
  code: string;
}

const hasStringCode = (value: object): value is ErrorWithStringCode =>
  "code" in value && typeof (value as { code?: unknown }).code === "string";

export function isTransientRemoteConfigFailure(error: unknown): boolean {
  if (typeof error !== "object" || error === null) {
    return false;
  }

  const code = hasStringCode(error) ? error.code : "";
  if (
    code === "network-request-failed" ||
    code === "remote-config/fetch-timeout" ||
    code === "remote-config/throttled" ||
    code === "remoteconfig/fetch-timeout" ||
    code === "remoteconfig/throttled"
  ) {
    return true;
  }

  const message = error instanceof Error ? error.message.toLowerCase() : "";
  return (
    code === "" &&
    (message.includes("failed to fetch") || message.includes("fetch-timeout") || message.includes("network error"))
  );
}
