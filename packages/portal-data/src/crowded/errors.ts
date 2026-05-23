export class CrowdedApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly body: unknown,
  ) {
    super(message);
    this.name = "CrowdedApiError";
  }
}

export class CrowdedNotFoundError extends CrowdedApiError {}
export class CrowdedAuthError extends CrowdedApiError {}
