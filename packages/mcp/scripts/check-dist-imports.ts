/**
 * Fail the build when the built MCP output still imports a workspace `@playa-os/*` module at runtime
 * (playa-0i3qp.11.2.51). The published package declares no dependencies, so an npm install cannot
 * resolve one. It fails only when the tool that loads it is called, which no `--help` or startup
 * check catches. The modules left external on purpose come from src/portal-data-bundled.ts.
 *
 * Run by `pnpm build` after tsdown, with Node's built-in TypeScript type stripping.
 */

import { PORTAL_DATA_EXTERNAL } from "../src/portal-data-bundled.ts";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const DIST = join(dirname(fileURLToPath(import.meta.url)), "..", "dist");
const ALLOWED = new Set(Object.keys(PORTAL_DATA_EXTERNAL).map((path) => `@playa-os/portal-data/${path}`));
// Quoted specifiers only: the bundled comments name modules in backticks, which are not imports.
const RUNTIME_IMPORT = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*)["'](@playa-os\/[^"']+)["']/g;

const offending = readdirSync(DIST)
  .filter((name) => name.endsWith(".js"))
  .flatMap((name) =>
    [...readFileSync(join(DIST, name), "utf8").matchAll(RUNTIME_IMPORT)]
      .map((match) => match[1] ?? "")
      .filter((specifier) => !ALLOWED.has(specifier))
      .map((specifier) => `${name}: ${specifier}`),
  );

if (offending.length > 0) {
  process.stderr.write(
    "dist imports workspace modules the npm package cannot resolve. Bundle them in " +
      "src/portal-data-bundled.ts, or list them there as external with a reason:\n",
  );
  for (const line of [...new Set(offending)]) process.stderr.write(`  ${line}\n`);
  process.exit(1);
}
process.stdout.write(`dist imports: no unresolvable @playa-os/* module (${ALLOWED.size} external by design)\n`);
