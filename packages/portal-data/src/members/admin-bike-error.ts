export class AdminBikeError extends Error {
  constructor(
    public code: "not_found" | "validation" | "delivery",
    message: string,
  ) {
    super(message);
  }
}
