import { readFile } from "node:fs/promises";
import path from "node:path";

// Rendered at build time, so the repo-root llms.txt (the canonical agent-facing
// product guide) is baked into the static response — one source, no drift.
// Serving it at /llms.txt makes PlayaOS discoverable to AI agents and answer
// engines (see docs/ai-visibility-audit.md).
export const dynamic = "force-static";

export async function GET() {
  const content = await readFile(path.join(process.cwd(), "llms.txt"), "utf8");
  return new Response(content, {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}
