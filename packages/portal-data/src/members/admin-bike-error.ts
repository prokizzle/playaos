export class AdminBikeError extends Error {
  constructor(
    public code: "not_found" | "validation" | "conflict" | "delivery",
    message: string,
  ) {
    super(message);
  }
}
