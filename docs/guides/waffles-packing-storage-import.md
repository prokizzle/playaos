# Waffles packing and storage import

The default migration plan supports `pack_bins` → `containers` and `pack_bin_items` → `packing_item_placements` under [ADR-103 D1](../decisions/103-waffles-cutover-open-decisions.md#d1-packing-bins--playaos-containers-pla-1387). Containers preserve names and use type `other`. Transport and order metadata are dropped. Containers, including empty bins, are visible across all years; placements retain their explicit source year. Every deliberately skipped source placement is identified in its table warning report. Missing bins/auth mappings are also reported; invalid years, cross-owner custom items and competing placements fail visibly.

Ownership comes exclusively from the durable `authuser:members` map, not source auth ids or assumed profile ids. The concrete adapter verifies a membership in the migration's target org, provisions the matching global account when necessary, and verifies the target container belongs to it. Target packing rows and their id maps commit in one transaction. Conflicting target placements fail instead of overwriting an existing account's packing. An operator must reconcile conflicts before rerunning. Existing tenant targets still receive the bound `org_id` stamp.

Run profiles and bins before placements. A placements-only retry requires existing `pack_bins` id mappings. Personal custom items are imported into `personal_items`; source categories retain their names, and original item notes are retained with readable legacy priority/cost/buy-location lines because those have no canonical target columns. Personal items become account-global across years; both `member_packing_items` and custom-item progress import into `packing_item_status` with their explicit source year. The legacy `review` status maps to `need` with an identified warning; member notes are retained. Other statuses retain `have`, `need`, `nope`, `packed` and `camp_has`.

Placements and progress resolve camp/custom references through durable imported row ids, then read the real canonical slug from the org/account-owned target row. Standalone adds use the resolver's `camp:<target uuid>` / `me:<target uuid>` identities; overrides use the target's `overrides_slug`. Source slugs and name guesses are never used. Custom item ownership must match the bin owner. Missing durable item mappings are reported instead of guessed. Source bin assignments and source statuses are retained independently; disagreement warnings require rehearsal reconciliation. The importer does not change a source `need` to `packed` merely because the legacy item was assigned to a bin.

## Resumable storage copy

The server-only entry point is `runStorageCopy(session, references, manifestPath)` in `apps/platform/src/lib/migration-storage-adapter.ts`. Invoke from a trusted operator tool with an opened migration session, an explicit reviewed field inventory and an absolute private checkpoint path outside the repository. It does not run automatically as part of a DB import and has not been operated against production.

Each `StorageReference` contains `sourceTable`, `sourceId`, `column`, `sourceBucket`, `sourcePath`, and `previousValue`. `previousValue` is the exact field value currently imported into the mapped target row; it may be a legacy URL while `sourcePath` is the parsed bucket-relative object key. Inventory both cropped and original photos. Resolve stored URLs to object keys against the source project before producing this inventory. Do not inventory arbitrary external URLs or enumerate all buckets.

Only these references are accepted:

| Imported field | Approved source buckets | Destination bucket |
|---|---|---|
| profiles.profile_photo_path | photos | photos |
| profiles.profile_photo_original_path | photos | photos |
| documents.file_path | documents | documents |
| document_signatures.signed_pdf_path | documents, signatures, signed-pdfs | signed-pdfs |
| document_signatures.signature_image_path | signatures | signature-images |

Retired listing objects are excluded. Destination keys are bound to org, imported row, field and source filename; no source object is removed. Photo keys use `<targetProfileId>/<orgId>-migration-<field>-<sourceFilename>` (one filename below the profile folder), satisfying the real profile-photo ownership/download and cleanup sentinel. JPEG source extensions normalize to `.jpg`; jpg/png/webp are accepted, while unsupported photo formats require explicit disposition/conversion before copy. Document/signature keys use the org-prefixed migration namespace. External document links remain external and require separate download checks.

The entry point loads durable row maps and either creates or validates the private manifest against them and the supplied inventory. It checkpoints source SHA-256 and byte count, downloads an existing destination or uploads without overwrite, re-downloads destination bytes, verifies checksum and length, then performs an org-scoped field compare-and-set. A field already containing the destination key is an idempotent success; an edited field fails visibly. Each checkpoint is written with mode 0600, fsynced and atomically renamed; its directory is mode 0700 when created. Existing parent directories must already be private. No credentials are serialized into the manifest.

For a newly added original-photo field that is still null on an already-mapped profile, record `previousValue: null` from a fresh target preflight while retaining the reviewed source object path. The rewrite uses SQL `IS NULL`, scoped to the mapped profile and organization, after byte verification. A concurrent upload is rejected; no preliminary backfill or unconditional overwrite is required.

A rerun uses the same inventory and manifest path, verifies source/checkpoint/destination again, and resumes without a duplicate upload. An altered source checksum or destination mismatch fails; it never overwrites unknown target content. Entries expose `pending`, `verified`, `rewritten` or `error`, checksum, byte count and error text. A readiness report must require every entry to be `rewritten`; merely resolving the function is not a successful copy.

One process holds an exclusive `<manifestPath>.lock`. After a killed process, verify it is no longer running before removing the stale lock and rerunning. Keep the manifest, restricted source snapshot, prior field values and original source objects as rollback evidence. Rollback requires a reviewed org-scoped compare-and-set from destination keys back to recorded prior values; source retention makes that possible. Do not delete copied/source objects during cutover.

## Required rehearsal evidence

Legacy `review` progress imports as `need` with `Not yet reviewed (imported from Waffles).` prefixed to member notes. Existing notes remain intact after the reminder, so long notes cannot hide it behind the member page's two-line clamp. The annotation preserves the undecided meaning in member-facing data without adding a new status. Retain the original source snapshot and review the conversion counts. Previously mapped rows are skipped on rerun; any earlier imports lacking the annotation require a separate reviewed repair that preserves later member edits.

For each of two snapshots, record full source/target counts, mapping revision, identity reconciliation, packing table warnings, skipped placement ids, placement years and all-year empty-bin visibility. Test a second run against the same snapshot and verify no duplicate bins/placements. Resolve target uniqueness conflicts and unmapped owners before accepting the report.

Prepare the reviewed object inventory; verify destination buckets/configuration and private checkpoint permissions. Run copy against the rehearsal target, require all entries rewritten, and inspect member/admin downloads of cropped/original photos, documents, signed PDFs and signature images. Check checksums by downloading through the actual application path as well as the service adapter. Restore a field from recorded prior value in rehearsal to exercise rollback. Run member-bound organizer reads/writes and cross-account rejection checks through the v1 API.

These live operations, snapshot reconciliation, review-status conversion and placement/progress disagreement reconciliation, and production storage/bucket configuration remain gates until actual evidence is recorded. Unit tests do not substitute for those observations. The controller owns full platform build and shared Context Mesh updates in the final cutover PR.
