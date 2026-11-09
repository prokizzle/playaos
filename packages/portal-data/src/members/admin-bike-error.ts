export class AdminBikeError extends Error {
  constructor(
    public code: "not_found" | "validation" | "conflict" | "delivery",
    message: string,
    /** A machine-readable reason an API caller can branch on, such as `BIKE_NOT_AVAILABLE`. */
    public reason?: string,
  ) {
    super(message);
  }
}
