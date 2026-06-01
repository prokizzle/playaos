/**
 * Export the OpenAPI spec from the API service and write it to
 * apps/docs/openapi.json for Mintlify to consume.
 *
 * Usage: pnpm tsx scripts/export-openapi.ts
 */
import { writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));

async function main() {
  // Import the v1 router directly from TypeScript source via tsx. No build
  // prerequisite — services/api is now a Next.js shell with no tsc dist/.
  const { v1Router } = await import("../services/api/src/routes/v1/index.js");

  const res = await v1Router.fetch(new Request("http://localhost/openapi.json"));
  if (!res.ok) {
    throw new Error(`Failed to fetch OpenAPI spec: ${res.status}`);
  }

  const spec = await res.json();

  // Inject servers section — @hono/zod-openapi doesn't include this in the generated spec
  spec.servers = [
    {
      url: "https://{camp}.playaos.app/api/v1",
      description: "PlayaOS camp API",
      variables: {
        camp: {
          default: "your-camp",
          description: "Your camp's subdomain slug",
        },
      },
    },
  ];

  const outPath = resolve(__dirname, "../apps/docs/openapi.json");
  writeFileSync(outPath, JSON.stringify(spec, null, 2));
  // biome-ignore lint/suspicious/noConsole: CLI script output
  console.log(`OpenAPI spec written to ${outPath}`);
}

main().catch((err) => {
  // biome-ignore lint/suspicious/noConsole: CLI script fatal error
  console.error(err);
  process.exit(1);
});
