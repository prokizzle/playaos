import type { Tx } from "@playa-os/db";
import type { DbSchema } from "@playa-os/db/client";
import { applicationAuditLogs, applicationNotes, applicationScores, applications } from "@playa-os/db/schema";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

/** The pooled client, or a caller's transaction so a route can lock the event first (ADR-128/132). */
type Db = PostgresJsDatabase<DbSchema> | Tx;

/** SQL fragment: the application exists in the org — used to gate INSERTs. */
function appExistsSql(appId: string, orgId: string) {
  return sql`EXISTS (SELECT 1 FROM ${applications} WHERE ${applications.id} = ${appId} AND ${applications.orgId} = ${orgId})`;
}

export interface ApplicationNote {
  id: string;
  authorId: string;
  authorName: string | null;
  body: string;
  createdAt: string;
}
export interface ApplicationScore {
  adminId: string;
  adminName: string | null;
  value: number;
  updatedAt: string;
}
export interface ApplicationAnnotations {
  notes: ApplicationNote[];
  tags: string[];
  scores: ApplicationScore[];
}

export type AnnotationErrorCode = "not_found" | "validation" | "internal";
export type AnnotationResult<T> = { ok: true; value: T } | { ok: false; code: AnnotationErrorCode; error: string };

export async function getAnnotations(input: {
  db: Db;
  orgId: string;
  applicationId: string;
}): Promise<AnnotationResult<ApplicationAnnotations>> {
  const { db, orgId, applicationId } = input;
  try {
    const [appRows, noteRows, scoreRows] = await Promise.all([
      db
        .select({ tags: applications.tags })
        .from(applications)
        .where(and(eq(applications.id, applicationId), eq(applications.orgId, orgId))),
      db
        .select({
          id: applicationNotes.id,
          authorId: applicationNotes.authorId,
          authorName: applicationNotes.authorName,
          body: applicationNotes.body,
          createdAt: applicationNotes.createdAt,
        })
        .from(applicationNotes)
        .where(and(eq(applicationNotes.applicationId, applicationId), eq(applicationNotes.orgId, orgId)))
        .orderBy(applicationNotes.createdAt),
      db
        .select({
          adminId: applicationScores.adminId,
          adminName: applicationScores.adminName,
          value: applicationScores.value,
          updatedAt: applicationScores.updatedAt,
        })
        .from(applicationScores)
        .where(and(eq(applicationScores.applicationId, applicationId), eq(applicationScores.orgId, orgId))),
    ]);

    const app = appRows[0];
    if (!app) return { ok: false, code: "not_found", error: "Application not found" };

    return {
      ok: true,
      value: {
        tags: app.tags ?? [],
        notes: noteRows as ApplicationNote[],
        scores: scoreRows as ApplicationScore[],
      },
    };
  } catch (err) {
    logError(err, { action: "applications/annotations/getAnnotations", extra: { orgId, applicationId } });
    return { ok: false, code: "internal", error: "Failed to load annotations" };
  }
}

export async function addNote(input: {
  db: Db;
  orgId: string;
  applicationId: string;
  authorId: string;
  authorName: string | null;
  body: string;
}): Promise<AnnotationResult<ApplicationNote>> {
  const { db, orgId, applicationId, authorId, authorName, body } = input;
  if (!body.trim()) return { ok: false, code: "validation", error: "Note body is required" };
  try {
    // INSERT gated on the application existing in the org (no separate SELECT
    // round-trip — Drizzle doesn't support .where() on INSERT, so use raw SQL).
    const inserted = await db.execute(sql`
      INSERT INTO ${applicationNotes} (application_id, org_id, author_id, author_name, body)
      SELECT ${applicationId}, ${orgId}, ${authorId}, ${authorName}, ${body}::text
      WHERE ${appExistsSql(applicationId, orgId)}
      RETURNING
        id, author_id AS "authorId", author_name AS "authorName", body, created_at AS "createdAt"
    `);
    const note = inserted[0] as
      | { id: string; authorId: string; authorName: string | null; body: string; createdAt: string }
      | undefined;
    if (!note) return { ok: false, code: "not_found", error: "Application not found" };

    await db.insert(applicationAuditLogs).values({
      applicationId,
      actorUserId: authorId,
      action: "note_added",
      details: { noteId: note.id },
      orgId,
    });

    return { ok: true, value: note as ApplicationNote };
  } catch (err) {
    logError(err, { action: "applications/annotations/addNote", extra: { orgId, applicationId } });
    return { ok: false, code: "internal", error: "Failed to add note" };
  }
}

export async function setTags(input: {
  db: Db;
  orgId: string;
  applicationId: string;
  tags: string[];
}): Promise<AnnotationResult<string[]>> {
  const { db, orgId, applicationId, tags } = input;
  try {
    const updated = await db
      .update(applications)
      .set({ tags })
      .where(and(eq(applications.id, applicationId), eq(applications.orgId, orgId)))
      .returning({ tags: applications.tags });
    const row = updated[0];
    if (!row) return { ok: false, code: "not_found", error: "Application not found" };
    return { ok: true, value: row.tags ?? [] };
  } catch (err) {
    logError(err, { action: "applications/annotations/setTags", extra: { orgId, applicationId } });
    return { ok: false, code: "internal", error: "Failed to set tags" };
  }
}

export async function setScore(input: {
  db: Db;
  orgId: string;
  applicationId: string;
  adminId: string;
  adminName: string | null;
  value: number;
}): Promise<AnnotationResult<ApplicationScore>> {
  const { db, orgId, applicationId, adminId, adminName, value } = input;
  if (!Number.isInteger(value) || value < 1 || value > 5) {
    return { ok: false, code: "validation", error: "Score must be an integer from 1 to 5" };
  }
  try {
    // Upsert gated on the application existing in the org.
    const upserted = await db.execute(sql`
      INSERT INTO ${applicationScores} (application_id, org_id, admin_id, admin_name, value)
      SELECT ${applicationId}, ${orgId}, ${adminId}, ${adminName}, ${value}::smallint
      WHERE ${appExistsSql(applicationId, orgId)}
      ON CONFLICT (application_id, admin_id) DO UPDATE SET
        value = ${value}::smallint, admin_name = ${adminName}, updated_at = now()
      RETURNING
        admin_id AS "adminId", admin_name AS "adminName", value, updated_at AS "updatedAt"
    `);
    const score = upserted[0] as
      | { adminId: string; adminName: string | null; value: number; updatedAt: string }
      | undefined;
    if (!score) return { ok: false, code: "not_found", error: "Application not found" };
    return { ok: true, value: score as ApplicationScore };
  } catch (err) {
    logError(err, { action: "applications/annotations/setScore", extra: { orgId, applicationId } });
    return { ok: false, code: "internal", error: "Failed to set score" };
  }
}
