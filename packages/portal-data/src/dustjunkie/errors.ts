/**
 * Typed DustJunkie failures (PLA-1180).
 *
 * `DustjunkieError` and its subclasses mean the VENDOR failed: network error,
 * timeout, non-2xx, non-JSON body, or a body that doesn't match our schema.
 * Routes map every `DustjunkieError` to 502.
 *
 * `DustjunkieNotEnabledError` is deliberately NOT a `DustjunkieError`: a camp
 * without an active DustJunkie integration is a 403, not a vendor outage, so an
 * `instanceof DustjunkieError` check must never swallow it.
 *
 * Messages carry no request input or renter PII — they are logged and sent to
 * Sentry as-is.
 */
export class DustjunkieError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "DustjunkieError";
  }
}

/** DustJunkie answered with a non-2xx status. */
export class DustjunkieHttpError extends DustjunkieError {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
    this.name = "DustjunkieHttpError";
  }
}

/** DustJunkie answered 2xx, but the body was not JSON or not the shape we expect. */
export class DustjunkieResponseError extends DustjunkieError {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "DustjunkieResponseError";
  }
}

/** The request exceeded its timeout budget and was aborted. */
export class DustjunkieTimeoutError extends DustjunkieError {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "DustjunkieTimeoutError";
  }
}

/** The request never got a response (DNS, connection reset, TLS, …). */
export class DustjunkieNetworkError extends DustjunkieError {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "DustjunkieNetworkError";
  }
}

/** The camp has no active DustJunkie integration. Not a vendor failure (see file docblock). */
export class DustjunkieNotEnabledError extends Error {
  constructor(message = "DustJunkie bike rentals are not enabled for this camp") {
    super(message);
    this.name = "DustjunkieNotEnabledError";
  }
}
