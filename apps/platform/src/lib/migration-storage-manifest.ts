import { createHash } from "node:crypto";

/** Explicit field inventory only: retired listing buckets can never be copied. */
export const STORAGE_FIELDS = {
  "profiles.profile_photo_path": { source: ["photos"], destination: "photos" },
  "profiles.profile_photo_original_path": { source: ["photos"], destination: "photos" },
  "documents.file_path": { source: ["documents"], destination: "documents" },
  "document_signatures.signed_pdf_path": {
    source: ["documents", "signed-pdfs", "signatures"],
    destination: "signed-pdfs",
  },
  "document_signatures.signature_image_path": { source: ["signatures"], destination: "signature-images" },
} as const;

export interface StorageReference {
  sourceTable: string;
  sourceId: string;
  column: string;
  sourceBucket: string;
  sourcePath: string;
  /** Exact imported field value, used for compare-and-set rather than overwriting edits. */
  previousValue: string | null;
}
export interface StorageManifestEntry extends StorageReference {
  targetId: string;
  destinationBucket: string;
  destinationPath: string;
  checksum?: string;
  bytes?: number;
  status: "pending" | "verified" | "rewritten" | "error";
  error?: string;
}
export interface StorageManifest {
  version: 1;
  orgId: string;
  entries: StorageManifestEntry[];
}
export interface StorageCopyPorts {
  downloadSource(entry: StorageManifestEntry): Promise<Uint8Array>;
  /** Null only for a proven missing object; network/permission errors must throw. */
  downloadDestination(entry: StorageManifestEntry): Promise<Uint8Array | null>;
  /** Must create without overwriting existing objects. */
  upload(entry: StorageManifestEntry, bytes: Uint8Array): Promise<void>;
  /** Org-scoped, id-map-bound compare-and-set; already-rewritten is an idempotent success. */
  rewrite(entry: StorageManifestEntry): Promise<void>;
  /** Durably persist a checkpoint before any subsequent operation. */
  save(manifest: StorageManifest): Promise<void>;
}

function safePath(path: string): boolean {
  return (
    Boolean(path) &&
    !path.startsWith("/") &&
    !path.includes("\\") &&
    !path.includes("%") &&
    !path.includes("?") &&
    !path.includes("#") &&
    path.split("/").every((part) => part !== ".." && part !== "." && Boolean(part))
  );
}
function field(reference: StorageReference) {
  const key = `${reference.sourceTable}.${reference.column}`;
  if (!(key in STORAGE_FIELDS)) throw new Error(`Unsupported storage field ${key}`);
  const rule = STORAGE_FIELDS[key as keyof typeof STORAGE_FIELDS];
  if (!(rule.source as readonly string[]).includes(reference.sourceBucket))
    throw new Error("Unapproved source storage bucket");
  if (!safePath(reference.sourcePath)) throw new Error("Unsafe source object path");
  return rule;
}

export function buildStorageManifest(
  orgId: string,
  references: StorageReference[],
  lookups: ReadonlyMap<string, ReadonlyMap<string, string>>,
): StorageManifest {
  if (!safePath(orgId) || orgId.includes("/")) throw new Error("Unsafe organization id");
  const seen = new Set<string>();
  const entries = references.map((reference): StorageManifestEntry => {
    const rule = field(reference);
    const targetId = lookups.get(reference.sourceTable)?.get(reference.sourceId);
    if (!targetId) throw new Error(`Missing durable id map for ${reference.sourceTable}:${reference.sourceId}`);
    if (!safePath(targetId) || targetId.includes("/")) throw new Error("Unsafe mapped id");
    const identity = `${reference.sourceTable}:${targetId}:${reference.column}`;
    if (seen.has(identity)) throw new Error("Duplicate storage field inventory");
    seen.add(identity);
    const sourceName = reference.sourcePath.split("/").at(-1) ?? "";
    if (reference.sourceTable === "profiles" && !/\.(jpe?g|png|webp)$/i.test(sourceName))
      throw new Error("Imported profile photos require a supported jpg/png/webp object");
    const photoName = sourceName.replace(/\.jpeg$/i, ".jpg");
    const destinationPath =
      reference.sourceTable === "profiles"
        ? `${targetId}/${orgId}-migration-${reference.column}-${photoName}`
        : `${orgId}/migration/${reference.sourceTable}/${targetId}/${reference.column}/${sourceName}`;
    return {
      ...reference,
      targetId,
      destinationBucket: rule.destination,
      destinationPath,
      status: "pending",
    };
  });
  return { version: 1, orgId, entries };
}

const checksum = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

/** Copy, re-download and verify, then rewrite. No delete operation exists on this interface. */
export async function copyStorageManifest(manifest: StorageManifest, ports: StorageCopyPorts): Promise<void> {
  if (manifest.version !== 1) throw new Error("Unsupported storage manifest version");
  for (const entry of manifest.entries) {
    const rule = field(entry);
    const expected = buildStorageManifest(
      manifest.orgId,
      [entry],
      new Map([[entry.sourceTable, new Map([[entry.sourceId, entry.targetId]])]]),
    ).entries[0];
    if (entry.destinationBucket !== rule.destination || entry.destinationPath !== expected.destinationPath)
      throw new Error("Storage manifest destination was altered");
    try {
      const source = await ports.downloadSource(entry);
      const hash = checksum(source);
      if (entry.checksum && entry.checksum !== hash) throw new Error("Source checksum changed since checkpoint");
      entry.checksum = hash;
      entry.bytes = source.byteLength;
      await ports.save(manifest);
      let destination = await ports.downloadDestination(entry);
      if (destination === null) {
        await ports.upload(entry, source);
        destination = await ports.downloadDestination(entry);
      }
      if (destination === null || checksum(destination) !== hash || destination.byteLength !== source.byteLength)
        throw new Error("Destination download checksum mismatch");
      entry.status = "verified";
      delete entry.error;
      await ports.save(manifest);
      await ports.rewrite(entry);
      entry.status = "rewritten";
      await ports.save(manifest);
    } catch (error) {
      entry.status = "error";
      entry.error = error instanceof Error ? error.message : "Storage copy failed";
      await ports.save(manifest);
    }
  }
}
