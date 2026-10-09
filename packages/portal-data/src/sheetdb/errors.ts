/**
 * Typed SheetDB failures (PLA-1187).
 *
 * `SheetdbError` and its subclasses mean the vendor or the target sheet failed:
 * a network error, a timeout, a non-2xx response, or a tab that does not exist
 * or has no header row. Routes should map every `SheetdbError` to 502.
 *
 * `SheetdbNotEnabledError` is deliberately NOT a `SheetdbError`: a camp with no
 * active SheetDB integration or active camp year is a 403 (incomplete export setup), not
 * a vendor outage — an `instanceof SheetdbError` check must never swallow it and
 * report a misleading 502.
 *
 * Messages carry no API id and no row payload. SheetDB error bodies can echo the
 * API key or the rows back, so the client inspects the body to classify the
 * failure but never includes it in the thrown message.
 */

/** Vendor or target-sheet failure. Downstream this is a 502. */
export class SheetdbError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "SheetdbError";
  }
}

/** The configured sheet has no tab with this name (SheetDB responds 404). */
export class SheetdbSheetNotFoundError extends SheetdbError {
  readonly sheet: string;

  constructor(sheet: string) {
    super(`Sheet not found: "${sheet}"`);
    this.name = "SheetdbSheetNotFoundError";
    this.sheet = sheet;
  }
}

/** The tab exists but has no header row, so a write cannot be mapped (SheetDB responds 400). */
export class SheetdbSheetEmptyError extends SheetdbError {
  readonly sheet: string;

  constructor(sheet: string) {
    super(`Sheet is empty (no header row): "${sheet}"`);
    this.name = "SheetdbSheetEmptyError";
    this.sheet = sheet;
  }
}

/** The camp export setup is incomplete. Not a vendor failure — see the file docblock. */
export class SheetdbNotEnabledError extends Error {
  constructor(message = "Google Sheets export is not enabled for this camp") {
    super(message);
    this.name = "SheetdbNotEnabledError";
  }
}
