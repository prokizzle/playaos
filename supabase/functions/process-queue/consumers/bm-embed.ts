/** Asynchronous BM embedding consumer (PLA-1018). */

const AI_GATEWAY_EMBEDDINGS_URL = "https://ai-gateway.vercel.sh/v1/embeddings";
const EMBEDDING_MODEL = "openai/text-embedding-3-small";
const EMBEDDING_DIMENSIONS = 512;
const EMBEDDING_BATCH = 64;

type BmResource = "camp" | "art" | "event";

interface BmEmbedMessage {
  resource: BmResource;
  year: number;
}

interface EmbeddingCandidate {
  uid: string;
  year: number;
  content: string;
  content_hash: string;
}

function parseMessage(message: Record<string, unknown>): BmEmbedMessage {
  const resource = message.resource;
  const year = message.year;
  if (message.type !== "bm_embed" || !["camp", "art", "event"].includes(String(resource))) {
    throw new Error("Invalid bm_embed resource");
  }
  if (!Number.isInteger(year) || Number(year) < 2000 || Number(year) > 2100) {
    throw new Error("Invalid bm_embed year");
  }
  return { resource: resource as BmResource, year: Number(year) };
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

async function errorBody(response: Response): Promise<string> {
  return response.text().catch(() => "");
}

async function insertRun(
  supabaseUrl: string,
  serviceKey: string,
  resource: BmResource,
  year: number,
): Promise<string> {
  const response = await fetch(`${supabaseUrl}/rest/v1/bm_embedding_runs`, {
    method: "POST",
    headers: restHeaders(serviceKey, "return=representation"),
    body: JSON.stringify({ resource, year, status: "running" }),
  });
  if (!response.ok) {
    throw new Error(`Failed to insert bm_embedding_runs: ${response.status} ${await errorBody(response)}`);
  }
  const rows = (await response.json()) as Array<{ id: string }>;
  const id = rows[0]?.id;
  if (!id) throw new Error("bm_embedding_runs insert returned no id");
  return id;
}

async function finishRun(
  supabaseUrl: string,
  serviceKey: string,
  runId: string,
  status: "success" | "failed",
  rowsEmbedded: number | null,
  error: string | null,
): Promise<void> {
  const response = await fetch(`${supabaseUrl}/rest/v1/bm_embedding_runs?id=eq.${runId}`, {
    method: "PATCH",
    headers: restHeaders(serviceKey, "return=minimal"),
    body: JSON.stringify({
      status,
      rows_embedded: rowsEmbedded,
      error,
      finished_at: new Date().toISOString(),
    }),
  });
  if (!response.ok) {
    console.error(`Failed to update bm_embedding_runs ${runId}: ${response.status} ${await errorBody(response)}`);
  }
}

async function getCandidates(
  supabaseUrl: string,
  serviceKey: string,
  resource: BmResource,
  year: number,
): Promise<EmbeddingCandidate[]> {
  const response = await fetch(`${supabaseUrl}/rest/v1/rpc/bm_embedding_candidates`, {
    method: "POST",
    headers: restHeaders(serviceKey),
    body: JSON.stringify({
      p_resource: resource,
      p_year: year,
      p_embedding_model: EMBEDDING_MODEL,
      p_limit: EMBEDDING_BATCH,
    }),
  });
  if (!response.ok) {
    throw new Error(`Failed to read BM embedding candidates: ${response.status} ${await errorBody(response)}`);
  }
  return (await response.json()) as EmbeddingCandidate[];
}

async function generateEmbeddings(apiKey: string, values: string[]): Promise<number[][]> {
  const response = await fetch(AI_GATEWAY_EMBEDDINGS_URL, {
    method: "POST",
    signal: AbortSignal.timeout(20_000),
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: EMBEDDING_MODEL,
      input: values,
      dimensions: EMBEDDING_DIMENSIONS,
      encoding_format: "float",
    }),
  });
  if (!response.ok) {
    throw new Error(`AI Gateway embeddings returned ${response.status}: ${(await errorBody(response)).slice(0, 300)}`);
  }

  const body = (await response.json()) as { data?: Array<{ index: number; embedding: number[] }> };
  const ordered = [...(body.data ?? [])].sort((a, b) => a.index - b.index);
  if (ordered.length !== values.length || ordered.some((item) => item.embedding.length !== EMBEDDING_DIMENSIONS)) {
    throw new Error(`AI Gateway returned an invalid embedding batch (${ordered.length}/${values.length})`);
  }
  return ordered.map((item) => item.embedding);
}

async function upsertEmbeddings(
  supabaseUrl: string,
  serviceKey: string,
  resource: BmResource,
  candidates: EmbeddingCandidate[],
  embeddings: number[][],
): Promise<void> {
  const response = await fetch(`${supabaseUrl}/rest/v1/bm_embeddings?on_conflict=resource,uid,year`, {
    method: "POST",
    headers: restHeaders(serviceKey, "resolution=merge-duplicates,return=minimal"),
    body: JSON.stringify(
      candidates.map((candidate, index) => ({
        resource,
        uid: candidate.uid,
        year: candidate.year,
        content_hash: candidate.content_hash,
        embedding_model: EMBEDDING_MODEL,
        embedding: embeddings[index],
        embedded_at: new Date().toISOString(),
      })),
    ),
  });
  if (!response.ok) {
    throw new Error(`Failed to upsert BM embeddings: ${response.status} ${await errorBody(response)}`);
  }
}

async function enqueueContinuation(
  supabaseUrl: string,
  serviceKey: string,
  resource: BmResource,
  year: number,
): Promise<void> {
  const response = await fetch(`${supabaseUrl}/rest/v1/rpc/enqueue_bm_embedding_job`, {
    method: "POST",
    headers: restHeaders(serviceKey),
    body: JSON.stringify({ p_resource: resource, p_year: year }),
  });
  if (!response.ok) {
    throw new Error(`Failed to enqueue next BM embedding batch: ${response.status} ${await errorBody(response)}`);
  }
}

export async function processBmEmbedMessage(message: Record<string, unknown>): Promise<void> {
  const { resource, year } = parseMessage(message);
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceKey) {
    throw new Error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
  }

  const runId = await insertRun(supabaseUrl, serviceKey, resource, year);
  let rowsEmbedded: number | null = null;
  try {
    const candidates = await getCandidates(supabaseUrl, serviceKey, resource, year);
    if (candidates.length === 0) {
      await finishRun(supabaseUrl, serviceKey, runId, "success", 0, null);
      return;
    }

    const apiKey = Deno.env.get("AI_GATEWAY_API_KEY");
    if (!apiKey) throw new Error("AI_GATEWAY_API_KEY is not set");

    const embeddings = await generateEmbeddings(
      apiKey,
      candidates.map((candidate) => candidate.content),
    );
    await upsertEmbeddings(supabaseUrl, serviceKey, resource, candidates, embeddings);
    rowsEmbedded = candidates.length;
    if (candidates.length === EMBEDDING_BATCH) {
      await enqueueContinuation(supabaseUrl, serviceKey, resource, year);
    }
    await finishRun(supabaseUrl, serviceKey, runId, "success", rowsEmbedded, null);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    await finishRun(supabaseUrl, serviceKey, runId, "failed", rowsEmbedded, reason);
    console.error(
      JSON.stringify({
        level: "error",
        event: "bm_embedding_failed",
        area: "bm-search",
        resource,
        year,
        model: EMBEDDING_MODEL,
        error: reason,
      }),
    );
    throw error;
  }
}
