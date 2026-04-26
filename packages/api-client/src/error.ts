export class ApiClientError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "ApiClientError";
  }
}

export async function parseError(res: Response): Promise<ApiClientError> {
  try {
    const body = (await res.json()) as { error?: string; code?: string };
    return new ApiClientError(res.status, body.code ?? "UNKNOWN", body.error ?? res.statusText);
  } catch {
    return new ApiClientError(res.status, "UNKNOWN", res.statusText);
  }
}
