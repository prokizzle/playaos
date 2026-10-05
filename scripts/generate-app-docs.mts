import { generateFiles } from "fumadocs-openapi";

import { openapi } from "../src/lib/openapi";
import { readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";

const output = "content/docs/api-reference";

for (const entry of readdirSync(output, { withFileTypes: true })) {
  if (entry.name !== "index.mdx") rmSync(`${output}/${entry.name}`, { recursive: true, force: true });
}

await generateFiles({
  input: openapi,
  output,
  groupBy: "tag",
  includeDescription: true,
  meta: true,
});

const metaPath = `${output}/meta.json`;
const meta = JSON.parse(readFileSync(metaPath, "utf8")) as { pages: string[] };
meta.pages = ["index", ...meta.pages.filter((page) => page !== "index")];
writeFileSync(metaPath, `${JSON.stringify({ title: "API Reference", ...meta }, null, 2)}\n`);
