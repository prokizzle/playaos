export const BM_EMBEDDING_MODEL = "openai/text-embedding-3-small";
export const BM_EMBEDDING_DIMENSIONS = 512;
const AI_GATEWAY_EMBEDDINGS_URL = "https://ai-gateway.vercel.sh/v1/embeddings";

/**
 * Embed a live search query without making semantic search an availability
 * dependency. Missing credentials, quota exhaustion, and provider failures all
 * return null; the SQL ranker then has an empty semantic leg and serves ranked
 * full-text results alone.
 */
export async function embedBmSearchQuery(query: string): Promise<number[] | null> {
  try {
    const apiKey = process.env.AI_GATEWAY_API_KEY || process.env.VERCEL_OIDC_TOKEN;
    if (!apiKey) throw new Error("AI Gateway credentials are not set");

    const response = await fetch(AI_GATEWAY_EMBEDDINGS_URL, {
      method: "POST",
      signal: AbortSignal.timeout(2_000),
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: BM_EMBEDDING_MODEL,
        input: query,
        dimensions: BM_EMBEDDING_DIMENSIONS,
        encoding_format: "float",
      }),
    });
    if (!response.ok) throw new Error(`AI Gateway embeddings returned ${response.status}`);

    const body = (await response.json()) as { data?: Array<{ embedding: number[] }> };
    const embedding = body.data?.[0]?.embedding;
    if (!embedding) throw new Error("AI Gateway returned no embedding");
    if (embedding.length !== BM_EMBEDDING_DIMENSIONS) {
      throw new Error(`expected ${BM_EMBEDDING_DIMENSIONS} dimensions, received ${embedding.length}`);
    }
    return embedding;
  } catch (error) {
    // biome-ignore lint/suspicious/noConsole: structured degradation signal at the shared DB boundary
    console.warn(
      JSON.stringify({
        level: "warn",
        event: "bm_query_embedding_failed",
        area: "bm-search",
        model: BM_EMBEDDING_MODEL,
        error: error instanceof Error ? error.message : String(error),
      }),
    );
    return null;
  }
}
