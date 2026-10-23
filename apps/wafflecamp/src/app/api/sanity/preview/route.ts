let handler: ((req: Request) => Promise<Response>) | null = null;

export async function GET(req: Request) {
  // Lazy initialization — avoids module-scope errors when Sanity env vars are missing (e.g., CI)
  if (!handler) {
    const { sanityConfig } = await import("@/lib/sanity/env");
    if (!sanityConfig.projectId) {
      return new Response(JSON.stringify({ error: "Sanity not configured" }), {
        status: 501,
        headers: { "Content-Type": "application/json" },
      });
    }

    const { createClient } = await import("next-sanity");
    const { defineEnableDraftMode } = await import("next-sanity/draft-mode");

    const client = createClient({
      projectId: sanityConfig.projectId,
      dataset: sanityConfig.dataset,
      apiVersion: sanityConfig.apiVersion,
      useCdn: false,
      token: sanityConfig.token,
      stega: { studioUrl: sanityConfig.studioUrl },
    });

    handler = defineEnableDraftMode({ client }).GET;
  }

  return handler(req);
}
