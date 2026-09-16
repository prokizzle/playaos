/**
 * Burning Man public-data sync consumer (PLA-990).
 *
 * Reads `{ resource, year }` jobs from `bm_sync`, fetches one resource-year from
 * the BM Public API, validates each item with Zod (mirrors packages/shared/src/playa.ts),
 * and upserts into `bm_camps` / `bm_art` / `bm_events`. Every attempt writes a
 * `bm_sync_runs` row at START (status `running`) so a mid-fetch crash is
 * distinguishable from a cron that never fired (pg_cron's net.http_post is
 * fire-and-forget).
 *
 * Edge Functions cannot import workspace packages — keep the item schemas below
 * in sync with `playaCampSchema` / `playaArtSchema` / `playaEventSchema`.
 */

import { z } from "https://esm.sh/zod@3.23.8";

import {
  type BmResource,
  hasRequiredFields,
  mapRows,
  parseBmSyncMessage,
} from "./bm-sync-map.ts";
import { DeferredError } from "../deferral.ts";

const BURNING_MAN_API_BASE = "https://api.burningman.org/api";
const UPSERT_CHUNK = 200;

const occurrenceSchema = z
  .object({
    start_time: z.string(),
    end_time: z.string(),
  })
  .passthrough();

const eventTypeSchema = z
  .object({
    id: z.string().nullish(),
    label: z.string(),
    abbr: z.string().nullish(),
  })
  .passthrough();

const playaEventSchema = z
  .object({
    uid: z.string(),
    event_id: z.number().nullish(),
    title: z.string(),
    slug: z.string().nullish(),
    description: z.string().nullish(),
    event_type: eventTypeSchema.nullish(),
    year: z.number(),
    occurrence_set: z.array(occurrenceSchema).nullish(),
    hosted_by_camp: z.string().nullish(),
    located_at_art: z.string().nullish(),
    other_location: z.string().nullish(),
    print_description: z.string().nullish(),
    all_day: z.boolean().nullish(),
    check_location: z.boolean().nullish(),
    url: z.string().nullish(),
    contact: z.string().nullish(),
  })
  .passthrough();

const artLocationSchema = z
  .object({
    hour: z.number().nullish(),
    minute: z.number().nullish(),
    distance: z.number().nullish(),
    category: z.string().nullish(),
    gps_latitude: z.number().nullish(),
    gps_longitude: z.number().nullish(),
  })
  .passthrough();

const imageSchema = z
  .object({
    thumbnail_url: z.string().nullish(),
    gallery_ref: z.string().nullish(),
  })
  .passthrough();

const playaArtSchema = z
  .object({
    uid: z.string(),
    name: z.string(),
    year: z.number(),
    artist: z.string().nullish(),
    hometown: z.string().nullish(),
    description: z.string().nullish(),
    category: z.string().nullish(),
    program: z.string().nullish(),
    donation_link: z.string().nullish(),
    location: artLocationSchema.nullish(),
    location_string: z.string().nullish(),
    images: z.array(imageSchema).nullish(),
    url: z.string().nullish(),
    contact_email: z.string().nullish(),
    guided_tours: z.boolean().nullish(),
    self_guided_tour_map: z.boolean().nullish(),
    needs_volunteers: z.boolean().nullish(),
  })
  .passthrough();

const campLocationSchema = z
  .object({
    frontage: z.string().nullish(),
    intersection: z.string().nullish(),
    intersection_type: z.string().nullish(),
    dimensions: z.string().nullish(),
    exact_location: z.string().nullish(),
  })
  .passthrough();

const playaCampSchema = z
  .object({
    uid: z.string(),
    name: z.string(),
    year: z.number(),
    url: z.string().nullish(),
    contact_email: z.string().nullish(),
    hometown: z.string().nullish(),
    description: z.string().nullish(),
    landmark: z.string().nullish(),
    accepting_campers: z.boolean().nullish(),
    location: campLocationSchema.nullish(),
    location_string: z.string().nullish(),
    images: z.array(imageSchema).nullish(),
  })
  .passthrough();

const PATHS: Record<BmResource, string> = {
  camp: "/camp",
  art: "/art",
  event: "/event",
};

const TABLES: Record<BmResource, string> = {
  camp: "bm_camps",
  art: "bm_art",
  event: "bm_events",
};

const SCHEMAS: Record<BmResource, z.ZodTypeAny> = {
  camp: playaCampSchema,
  art: playaArtSchema,
  event: playaEventSchema,
};

class BmApiError extends Error {
  readonly httpStatus: number;

  constructor(message: string, httpStatus: number) {
    super(message);
    this.name = "BmApiError";
    this.httpStatus = httpStatus;
  }
}

function restHeaders(serviceKey: string, prefer?: string): Record<string, string> {
  const headers: Record<string, string> = {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    "Content-Type": "application/json",
  };
  if (prefer) headers.Prefer = prefer;
  return headers;
}

async function readErrorBody(res: Response): Promise<string> {
  return res.text().catch(() => "");
}

async function insertSyncRun(
  supabaseUrl: string,
  serviceKey: string,
  resource: BmResource,
  year: number,
): Promise<string> {
  const res = await fetch(`${supabaseUrl}/rest/v1/bm_sync_runs`, {
    method: "POST",
    headers: restHeaders(serviceKey, "return=representation"),
    body: JSON.stringify({ resource, year, status: "running" }),
  });
  if (!res.ok) {
    throw new Error(`Failed to insert bm_sync_runs: ${res.status} ${await readErrorBody(res)}`);
  }
  const rows = (await res.json()) as Array<{ id: string }>;
  const id = rows[0]?.id;
  if (!id) throw new Error("bm_sync_runs insert returned no id");
  return id;
}

async function finishSyncRun(
  supabaseUrl: string,
  serviceKey: string,
  runId: string,
  patch: {
    status: "success" | "failed";
    rows_upserted?: number | null;
    http_status?: number | null;
    error?: string | null;
  },
): Promise<void> {
  const res = await fetch(`${supabaseUrl}/rest/v1/bm_sync_runs?id=eq.${runId}`, {
    method: "PATCH",
    headers: restHeaders(serviceKey, "return=minimal"),
    body: JSON.stringify({ ...patch, finished_at: new Date().toISOString() }),
  });
  if (!res.ok) {
    console.error(`Failed to update bm_sync_runs ${runId}: ${res.status} ${await readErrorBody(res)}`);
  }
}

async function hasSuccessfulSync(
  supabaseUrl: string,
  serviceKey: string,
  resource: BmResource,
  year: number,
): Promise<boolean> {
  const params = new URLSearchParams({
    resource: `eq.${resource}`,
    year: `eq.${year}`,
    status: "eq.success",
    select: "id",
    limit: "1",
  });
  const res = await fetch(`${supabaseUrl}/rest/v1/bm_sync_runs?${params}`, {
    headers: restHeaders(serviceKey),
  });
  if (!res.ok) {
    throw new Error(
      `Failed to check prior sync for ${resource}/${year}: ${res.status} ${await readErrorBody(res)}`,
    );
  }
  const rows = (await res.json()) as unknown[];
  return rows.length > 0;
}

async function fetchBmResource(
  apiKey: string,
  resource: BmResource,
  year: number,
): Promise<{ items: unknown[]; httpStatus: number }> {
  const path = PATHS[resource];
  const response = await fetch(`${BURNING_MAN_API_BASE}${path}?year=${year}`, {
    headers: { "X-API-Key": apiKey, Accept: "application/json" },
  });
  const httpStatus = response.status;
  if (!response.ok) {
    const body = await readErrorBody(response);
    throw new BmApiError(`BM API ${path} returned ${httpStatus}: ${body.slice(0, 200)}`, httpStatus);
  }
  const json = await response.json();
  if (!Array.isArray(json)) {
    throw new BmApiError(`BM API ${path} response is not an array`, httpStatus);
  }

  const schema = SCHEMAS[resource];
  const valid: unknown[] = [];
  let dropped = 0;
  for (const item of json) {
    if (!hasRequiredFields(resource, item)) {
      dropped += 1;
      continue;
    }
    const parsed = schema.safeParse(item);
    if (parsed.success) valid.push(parsed.data);
    else dropped += 1;
  }
  if (json.length > 0 && valid.length === 0) {
    throw new BmApiError(`BM API ${path}: all ${json.length} items failed schema validation`, httpStatus);
  }
  if (dropped > 0) {
    console.warn(
      JSON.stringify({
        event: "bm_sync_schema_partial",
        resource,
        year,
        dropped,
        total: json.length,
      }),
    );
  }
  return { items: valid, httpStatus };
}

/** Last occurrence wins for duplicate (uid, year) — BM API has returned dupes in prod. */
function dedupeBmRowsByUidYear(rows: Record<string, unknown>[]): Record<string, unknown>[] {
  const byKey = new Map<string, Record<string, unknown>>();
  for (const row of rows) byKey.set(`${row.uid}::${row.year}`, row);
  return [...byKey.values()];
}

async function upsertRows(
  supabaseUrl: string,
  serviceKey: string,
  table: string,
  rows: Record<string, unknown>[],
): Promise<number> {
  // PostgREST posts each chunk as a single INSERT, so an in-chunk duplicate fails
  // the whole sync with 21000 "ON CONFLICT DO UPDATE command cannot affect row a
  // second time". Callers should pass already-deduped rows for event rebuild parity.
  const deduped = dedupeBmRowsByUidYear(rows);

  // PostgREST derives insert columns from the whole JSON array. Mixing rows that
  // include occurrence_set with rows that omit it nulls the column for the omitters
  // (NOT NULL / wipe). Upsert those shapes in separate requests.
  const batches =
    table === "bm_events"
      ? [
          deduped.filter((row) => !Object.prototype.hasOwnProperty.call(row, "occurrence_set")),
          deduped.filter((row) => Object.prototype.hasOwnProperty.call(row, "occurrence_set")),
        ].filter((batch) => batch.length > 0)
      : [deduped];

  for (const batch of batches) {
    for (let i = 0; i < batch.length; i += UPSERT_CHUNK) {
      const chunk = batch.slice(i, i + UPSERT_CHUNK);
      const res = await fetch(`${supabaseUrl}/rest/v1/${table}?on_conflict=uid,year`, {
        method: "POST",
        headers: restHeaders(serviceKey, "resolution=merge-duplicates,return=minimal"),
        body: JSON.stringify(chunk),
      });
      if (!res.ok) {
        throw new Error(`Upsert into ${table} failed: ${res.status} ${await readErrorBody(res)}`);
      }
    }
  }
  return deduped.length;
}

async function replaceOccurrencesForYear(
  supabaseUrl: string,
  serviceKey: string,
  year: number,
): Promise<number> {
  // Rebuild from bm_events for the year (not the API payload) so a partial/empty
  // BM response cannot wipe occurrences for events that remain in the table.
  const res = await fetch(`${supabaseUrl}/rest/v1/rpc/rebuild_bm_occurrences`, {
    method: "POST",
    headers: restHeaders(serviceKey),
    body: JSON.stringify({ p_year: year }),
  });
  if (!res.ok) {
    throw new Error(`rebuild_bm_occurrences failed: ${res.status} ${await readErrorBody(res)}`);
  }
  const inserted = Number(await res.json());
  console.log(
    JSON.stringify({
      level: "info",
      event: "bm_occurrences_rebuilt",
      area: "bm-ingest",
      year,
      rows: Number.isFinite(inserted) ? inserted : 0,
    }),
  );
  return Number.isFinite(inserted) ? inserted : 0;
}

async function enqueueEmbeddingRefresh(
  supabaseUrl: string,
  serviceKey: string,
  resource: BmResource,
  year: number,
): Promise<void> {
  const res = await fetch(`${supabaseUrl}/rest/v1/rpc/enqueue_bm_embedding_job`, {
    method: "POST",
    headers: restHeaders(serviceKey),
    body: JSON.stringify({ p_resource: resource, p_year: year }),
  });
  if (!res.ok) {
    throw new Error(`Failed to enqueue BM embedding refresh: ${res.status} ${await readErrorBody(res)}`);
  }
}

export async function processBmSyncMessage(message: Record<string, unknown>): Promise<void> {
  const { resource, year } = parseBmSyncMessage(message);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceKey) {
    throw new Error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
  }

  // Events soft-join camp/art uids; require prior successful syncs so a first
  // enqueue doesn't briefly orphan every join (PLA-989 / PLA-991). This is a
  // wait, not a failure — DeferredError re-enqueues instead of spending a retry,
  // so a slow camp+art run can't dead-letter the event job.
  if (resource === "event") {
    const campOk = await hasSuccessfulSync(supabaseUrl, serviceKey, "camp", year);
    const artOk = await hasSuccessfulSync(supabaseUrl, serviceKey, "art", year);
    if (!campOk || !artOk) {
      throw new DeferredError(
        `Deferring event sync for ${year}: need successful camp+art runs first (camp=${campOk}, art=${artOk})`,
      );
    }
  }

  const runId = await insertSyncRun(supabaseUrl, serviceKey, resource, year);

  const apiKey = Deno.env.get("BURNING_MAN_API_KEY");
  if (!apiKey) {
    await finishSyncRun(supabaseUrl, serviceKey, runId, {
      status: "failed",
      http_status: null,
      error: "BURNING_MAN_API_KEY is not set",
      rows_upserted: null,
    });
    console.error(
      JSON.stringify({
        level: "error",
        event: "bm_sync_failed",
        area: "bm-ingest",
        resource,
        year,
        state: "never_configured",
        error: "BURNING_MAN_API_KEY is not set",
      }),
    );
    throw new Error("BURNING_MAN_API_KEY is not set");
  }

  try {
    const { items, httpStatus } = await fetchBmResource(apiKey, resource, year);
    const syncedAt = new Date().toISOString();
    const rows = dedupeBmRowsByUidYear(mapRows(resource, items, syncedAt));
    const upserted = await upsertRows(supabaseUrl, serviceKey, TABLES[resource], rows);
    if (resource === "event") {
      await replaceOccurrencesForYear(supabaseUrl, serviceKey, year);
    }
    await finishSyncRun(supabaseUrl, serviceKey, runId, {
      status: "success",
      rows_upserted: upserted,
      http_status: httpStatus,
      error: null,
    });
    // Embeddings have their own queue and failure domain. A broken gateway (or
    // embedding queue) must not turn a successful source mirror refresh into a
    // failed ingest; search will continue with ranked FTS until the next enqueue.
    await enqueueEmbeddingRefresh(supabaseUrl, serviceKey, resource, year).catch((error) => {
      console.warn(
        JSON.stringify({
          level: "warn",
          event: "bm_embedding_enqueue_failed",
          area: "bm-search",
          resource,
          year,
          error: error instanceof Error ? error.message : String(error),
        }),
      );
    });
  } catch (err) {
    const httpStatus = err instanceof BmApiError ? err.httpStatus : null;
    const error = err instanceof Error ? err.message : String(err);
    await finishSyncRun(supabaseUrl, serviceKey, runId, {
      status: "failed",
      http_status: httpStatus,
      error,
      rows_upserted: null,
    });
    // Structured line for Supabase function logs / log drains (PLA-993). Edge
    // has no Sentry client; the API /status/bm-sync path adds the matching
    // breadcrumb tagged area: "bm-ingest".
    console.error(
      JSON.stringify({
        level: "error",
        event: "bm_sync_failed",
        area: "bm-ingest",
        resource,
        year,
        httpStatus,
        error,
      }),
    );
    throw err;
  }
}
