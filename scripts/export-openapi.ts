/**
 * Export the OpenAPI spec from the API service and write it to
 * apps/docs/openapi.json for Mintlify to consume.
 *
 * Usage: pnpm build:packages && pnpm export-openapi (Node >=22.15).
 * Verify the committed spec without writing: pnpm export-openapi --check.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));

async function main() {
  // This CLI is a server process. Resolve the server-only marker's server
  // export without changing React's condition for transitive Next.js imports.
  registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier !== "server-only") return nextResolve(specifier, context);
      const conditions = context.conditions ?? [];
      return nextResolve(specifier, {
        ...context,
        conditions: conditions.includes("react-server") ? conditions : [...conditions, "react-server"],
      });
    },
  });

  // Load the router from source; workspace dependencies must be built first.
  const { v1Router, openApiDocConfig } = await import("../services/api/src/routes/v1/index.js");

  // Reuse the same metadata the live `/openapi.json` route serves — single
  // source of truth, so the exported spec can't drift from the running API.
  const spec = v1Router.getOpenAPIDocument(openApiDocConfig);

  // Inject servers section — @hono/zod-openapi doesn't include this in the generated spec
  spec.servers = [
    {
      url: "https://api.playaos.app/api/v1",
      description: "PlayaOS REST API",
    },
  ];

  const outPath = resolve(__dirname, "../apps/docs/openapi.json");
  const normalizedSpec = JSON.stringify(spec);
  if (process.argv.includes("--check")) {
    if (JSON.stringify(JSON.parse(readFileSync(outPath, "utf8"))) !== normalizedSpec) {
      throw new Error("OpenAPI spec is stale. Run pnpm export-openapi and commit apps/docs/openapi.json.");
    }
    return;
  }
  const contents = JSON.stringify(spec, null, 2);
  writeFileSync(outPath, contents);
  // biome-ignore lint/suspicious/noConsole: CLI script output
  console.log(`OpenAPI spec written to ${outPath}`);
}

main().catch((err) => {
  // biome-ignore lint/suspicious/noConsole: CLI script fatal error
  console.error(err);
  process.exit(1);
});
