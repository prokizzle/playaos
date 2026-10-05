/** Generate the API reference, navigation, resource overview and scope table from their canonical sources. */

import { API_KEY_SCOPES } from "../packages/db/src/api-keys";
import { DEVELOPER_SETUP_INSTRUCTIONS } from "../packages/shared/src/developer-setup";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

interface Operation {
  summary?: string;
  tags?: string[];
}
interface Spec {
  paths: Record<string, Record<string, Operation>>;
}
interface NavigationGroup {
  group: string;
  pages: string[];
}

const METHODS = new Set(["get", "post", "put", "patch", "delete", "options", "head", "trace"]);
const LEGACY_PAGES: Record<string, string> = {
  "GET /members": "members/list",
  "GET /members/{id}": "members/get",
  "GET /applications": "applications/list",
  "GET /dues": "dues/list",
  "GET /shifts": "shifts/list",
  "GET /org": "org/get",
};
const SCOPE_RESOURCES: Record<string, string> = {
  members: "member records",
  dues: "dues records",
  applications: "camp applications",
  shifts: "shift schedules and signups",
  documents: "camp documents and signatures",
  emails: "camp email",
  org: "organization configuration",
  kitchen: "kitchen assignments",
  inventory: "camp inventory",
  budget: "camp budget",
  bookkeeping: "bookkeeping records",
  tasks: "camp tasks",
  checkins: "member check-ins",
  logistics: "camp logistics",
  "vehicle-passes": "vehicle passes",
  sap: "Setup Access Pass allocations and assignments",
  vendors: "camp vendors",
  tickets: "camp tickets",
  scholarships: "scholarship requests",
  meetings: "camp meetings",
  onboarding: "member onboarding progress",
  audit: "audit logs",
  reports: "camp reports",
  export: "camp data exports",
};

function slug(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export function generateReference(spec: Spec) {
  const pages = new Map<string, string>();
  const groups = new Map<string, NavigationGroup>();
  for (const [path, item] of Object.entries(spec.paths)) {
    for (const [method, operation] of Object.entries(item)) {
      if (!METHODS.has(method)) continue;
      const tag = operation.tags?.[0];
      if (!tag) throw new Error(`Missing resource tag: ${method} ${path}`);
      const groupSlug = slug(tag);
      const group = groups.get(groupSlug) ?? { group: tag, pages: [] };
      groups.set(groupSlug, group);
      const endpoint = `${method.toUpperCase()} ${path}`;
      const page = `api-reference/${LEGACY_PAGES[endpoint] ?? `${groupSlug}/${method}-${slug(path)}`}`;
      if (pages.has(page)) throw new Error(`Duplicate API page: ${page}`);
      pages.set(page, `---\ntitle: ${JSON.stringify(operation.summary ?? endpoint)}\nopenapi: ${endpoint}\n---\n`);
      group.pages.push(page);
    }
  }
  const navigation = [...groups.values()].sort((a, b) => a.group.localeCompare(b.group));
  const resources = [
    "| Resource | API Reference |",
    "|----------|---------------|",
    ...navigation.map(({ group, pages }) => `| ${group} | [Browse endpoints](/${pages[0]}) |`),
  ].join("\n");
  return { pages, navigation, resources };
}

export function generateScopes(scopes: readonly string[]): string {
  return [
    "| Scope | Grants access to |",
    "|-------|------------------|",
    ...[...scopes].sort().map((scope) => {
      const [resource, permission] = scope.split(":");
      const description = SCOPE_RESOURCES[resource];
      if (!description || !["read", "write"].includes(permission)) throw new Error(`Undocumented scope: ${scope}`);
      return `| \`${scope}\` | ${permission === "read" ? "Read" : "Manage"} ${description} |`;
    }),
  ].join("\n");
}

export function replaceGeneratedBlock(contents: string, name: string, generated: string): string {
  const start = `{/* BEGIN GENERATED ${name} */}`;
  const end = `{/* END GENERATED ${name} */}`;
  const from = contents.indexOf(start);
  const to = contents.indexOf(end);
  if (from < 0 || to < from) throw new Error(`Missing generated block: ${name}`);
  return `${contents.slice(0, from)}${start}\n${generated}\n${contents.slice(to)}`;
}

function main() {
  const docs = resolve(dirname(fileURLToPath(import.meta.url)), "../apps/docs");
  const check = process.argv.includes("--check");
  const spec: Spec = JSON.parse(readFileSync(resolve(docs, "openapi.json"), "utf8"));
  const reference = generateReference(spec);
  const mintPath = resolve(docs, "mint.json");
  const mint = JSON.parse(readFileSync(mintPath, "utf8")) as { navigation: NavigationGroup[] };
  mint.navigation = [
    ...mint.navigation.filter(({ pages }) => pages.every((page) => !page.startsWith("api-reference/"))),
    ...reference.navigation,
  ];
  const expected = new Map(reference.pages);
  expected.set(
    "mint",
    execFileSync("pnpm", ["exec", "biome", "format", "--stdin-file-path=apps/docs/mint.json"], {
      cwd: resolve(docs, "../.."),
      input: JSON.stringify(mint),
      encoding: "utf8",
    }),
  );
  for (const [file, name, block] of [
    ["introduction", "RESOURCES", reference.resources],
    ["scopes", "SCOPES", generateScopes(API_KEY_SCOPES)],
    ["external-camps/quickstart", "DEVELOPER_PROMPT", DEVELOPER_SETUP_INSTRUCTIONS],
  ]) {
    expected.set(file, replaceGeneratedBlock(readFileSync(resolve(docs, `${file}.mdx`), "utf8"), name, block));
  }
  const appQuickstartPath = resolve(docs, "../../content/docs/sdk-setup.mdx");
  const appQuickstart = replaceGeneratedBlock(
    readFileSync(appQuickstartPath, "utf8"),
    "DEVELOPER_PROMPT",
    DEVELOPER_SETUP_INSTRUCTIONS,
  );
  if (appQuickstart !== readFileSync(appQuickstartPath, "utf8")) {
    if (check) throw new Error("Developer app quickstart prompt is stale. Run pnpm generate:docs.");
    writeFileSync(appQuickstartPath, appQuickstart);
  }
  const skillPath = resolve(docs, "../../public/skills/playaos-sdk-setup.md");
  const skill = readFileSync(skillPath, "utf8");
  const generatedSkill = replaceGeneratedBlock(
    skill
      .replace("<!-- BEGIN GENERATED DEVELOPER_PROMPT -->", "{/* BEGIN GENERATED DEVELOPER_PROMPT */}")
      .replace("<!-- END GENERATED DEVELOPER_PROMPT -->", "{/* END GENERATED DEVELOPER_PROMPT */}"),
    "DEVELOPER_PROMPT",
    DEVELOPER_SETUP_INSTRUCTIONS,
  )
    .replace("{/* BEGIN GENERATED DEVELOPER_PROMPT */}", "<!-- BEGIN GENERATED DEVELOPER_PROMPT -->")
    .replace("{/* END GENERATED DEVELOPER_PROMPT */}", "<!-- END GENERATED DEVELOPER_PROMPT -->");
  if (generatedSkill !== skill) {
    if (check) throw new Error("Developer skill prompt is stale. Run pnpm generate:docs.");
    writeFileSync(skillPath, generatedSkill);
  }
  const stale: string[] = [];
  for (const entry of readdirSync(resolve(docs, "api-reference"), { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith(".mdx")) continue;
    const file = resolve(entry.parentPath, entry.name);
    const page = file.slice(docs.length + 1, -4);
    if (!reference.pages.has(page)) stale.push(file);
  }
  const drift = [...expected].filter(([page, contents]) => {
    const file = resolve(docs, page === "mint" ? "mint.json" : `${page}.mdx`);
    return !existsSync(file) || readFileSync(file, "utf8") !== contents;
  });
  if (check) {
    if (drift.length || stale.length) {
      throw new Error(
        `Documentation drift (${drift.length} missing/changed, ${stale.length} stale). Run pnpm generate:docs.`,
      );
    }
    return;
  }
  for (const file of stale) unlinkSync(file);
  for (const [page, contents] of drift) {
    const file = resolve(docs, page === "mint" ? "mint.json" : `${page}.mdx`);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, contents);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
