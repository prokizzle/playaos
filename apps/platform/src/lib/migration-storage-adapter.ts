import "server-only";

import { dbAdmin, documentSignatures, documents, profiles } from "@playa-os/db";
import { createServiceClient } from "@playa-os/portal-infra/supabase/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { and, eq, getTableColumns, isNull, or } from "drizzle-orm";

import { loadLookup } from "./migration-id-map";
import type { MigrationSessionPayload } from "./migration-session";
import { normalizeSourceUrl } from "./migration-source";
import {
  buildStorageManifest,
  copyStorageManifest,
  type StorageManifest,
  type StorageReference,
} from "./migration-storage-manifest";
import { mkdir, open, readFile, rename, unlink } from "node:fs/promises";
import { dirname, extname } from "node:path";

const STORAGE_MIME_TYPES: Record<string, string> = {
  ".pdf": "application/pdf",
  ".doc": "application/msword",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".ogv": "video/ogg",
  ".ogg": "video/ogg",
  ".mov": "video/quicktime",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
};

const TABLES = { profiles, documents, document_signatures: documentSignatures };

async function download(client: SupabaseClient, bucket: string, path: string, allowMissing = false) {
  const { data, error } = await client.storage.from(bucket).download(path);
  if (error) {
    if (allowMissing && "statusCode" in error && String(error.statusCode) === "404") return null;
    throw new Error(`Storage download failed (${bucket}): ${error.message}`);
  }
  if (!data) throw new Error("Storage download returned no object");
  return new Uint8Array(await data.arrayBuffer());
}

/** Restricted, atomic on-disk checkpoint. Contents are private migration evidence, never git/logs. */
export async function saveStorageManifest(path: string, manifest: StorageManifest): Promise<void> {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const temporary = `${path}.tmp`;
  try {
    const file = await open(temporary, "w", 0o600);
    try {
      await file.writeFile(JSON.stringify(manifest, null, 2));
      await file.sync();
    } finally {
      await file.close();
    }
    await rename(temporary, path);
  } catch (error) {
    await unlink(temporary).catch(() => undefined);
    throw error;
  }
  const directory = await open(dirname(path), "r");
  try {
    await directory.sync();
  } finally {
    await directory.close();
  }
}

/** Real copy-and-rewrite entry point; caller supplies the reviewed, explicit field inventory. */
export async function runStorageCopy(
  session: MigrationSessionPayload,
  references: StorageReference[],
  path: string,
): Promise<StorageManifest> {
  const url = normalizeSourceUrl(session.projectUrl);
  if (!url) throw new Error("Invalid source Supabase URL");
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const lock = await open(`${path}.lock`, "wx", 0o600);
  try {
    const lookups = new Map<string, Map<string, string>>();
    for (const table of new Set(references.map((reference) => reference.sourceTable)))
      lookups.set(table, await dbAdmin.transaction((tx) => loadLookup(tx, session.orgId, table)));
    const expected = buildStorageManifest(session.orgId, references, lookups);
    let manifest = expected;
    try {
      const persisted: StorageManifest = JSON.parse(await readFile(path, "utf8"));
      // Only checkpoints may differ; identities, paths and field references must match current durable maps.
      const identity = (value: StorageManifest) =>
        JSON.stringify({
          ...value,
          entries: value.entries.map(
            ({ checksum: _checksum, bytes: _bytes, status: _status, error: _error, ...entry }) => entry,
          ),
        });
      if (persisted.version !== 1 || identity(persisted) !== identity(expected))
        throw new Error("Stored manifest does not match inventory and durable id map");
      manifest = persisted;
    } catch (error) {
      if (!(error && typeof error === "object" && "code" in error && error.code === "ENOENT")) throw error;
    }
    const source = createClient(url, session.serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const target = createServiceClient();
    await saveStorageManifest(path, manifest);
    await copyStorageManifest(manifest, {
      save: (value) => saveStorageManifest(path, value),
      downloadSource: async (entry) => {
        const bytes = await download(source, entry.sourceBucket, entry.sourcePath);
        if (!bytes) throw new Error("Missing source storage object");
        return bytes;
      },
      downloadDestination: (entry) => download(target, entry.destinationBucket, entry.destinationPath, true),
      upload: async (entry, bytes) => {
        const { error } = await target.storage.from(entry.destinationBucket).upload(entry.destinationPath, bytes, {
          upsert: false,
          contentType: STORAGE_MIME_TYPES[extname(entry.sourcePath).toLowerCase()] ?? "application/octet-stream",
        });
        if (error) throw new Error(`Storage upload failed: ${error.message}`);
      },
      rewrite: async (entry) => {
        if (!(entry.sourceTable in TABLES)) throw new Error("Unsupported storage target");
        const table = TABLES[entry.sourceTable as keyof typeof TABLES];
        const columns = getTableColumns(table);
        const property = Object.entries(columns).find(([, column]) => column.name === entry.column)?.[0];
        if (!property) throw new Error("Missing storage target column");
        const column = columns[property as keyof typeof columns];
        // Profile fields are rendered directly by avatars; private document fields remain object keys.
        const value =
          entry.sourceTable === "profiles"
            ? target.storage.from(entry.destinationBucket).getPublicUrl(entry.destinationPath).data.publicUrl
            : entry.destinationPath;
        const rewritten = await dbAdmin
          .update(table)
          .set({ [property]: value })
          .where(
            and(
              eq(table.id, entry.targetId),
              eq(table.orgId, session.orgId),
              or(
                entry.previousValue === null ? isNull(column) : eq(column, entry.previousValue),
                eq(column, value),
                value !== entry.destinationPath ? eq(column, entry.destinationPath) : undefined,
              ),
            ),
          )
          .returning({ id: table.id });
        if (rewritten.length !== 1)
          throw new Error("Imported storage field changed or target row is outside this organization");
      },
    });
    return manifest;
  } finally {
    await lock.close();
    await unlink(`${path}.lock`);
  }
}
