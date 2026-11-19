/**
 * A step an import must complete before it writes any table (playa-0i3qp.11.5.13). The run aborts,
 * its lease is released as `failed`, and the run row's `summary.error` is {@link reason}.
 */
export class RunPrerequisiteError extends Error {
  constructor(
    readonly reason:
      | "provenance_unrecorded"
      | "source_project_mismatch"
      | "origin_unrecorded"
      | "requirement_unresolvable"
      | "reference_unowned"
      | "column_aliased"
      | "key_conflict",
    message: string,
  ) {
    super(message);
    this.name = "RunPrerequisiteError";
  }
}

/**
 * A source read that could not prove it saw every row (playa-0i3qp.11.5.13, round ten). Import and
 * finalize share the reader, so neither treats a short read as the whole table:
 * - `source_read_truncated`: the source reported no usable total, or an empty page came before it.
 * - `source_read_unstable`: the total moved between pages, or a primary key was read twice, so
 *   shifted offsets may have repeated one row and skipped another.
 * - `source_no_primary_key`: the table spans more than one page but exposes no primary key, so offset
 *   paging has no stable order.
 */
export class SourceReadError extends Error {
  constructor(
    readonly reason: "source_read_truncated" | "source_read_unstable" | "source_no_primary_key",
    readonly table: string,
    message: string,
  ) {
    super(message);
    this.name = "SourceReadError";
  }
}
