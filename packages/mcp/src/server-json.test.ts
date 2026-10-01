import { describe, expect, it } from "vitest";

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * `server.json` is the official MCP registry manifest (PLA-892). The registry rejects a publish
 * when it drifts from `package.json`, and the failure surfaces only at publish time — long after
 * the change that caused it.
 *
 * Two couplings matter:
 *
 *   1. `package.json.mcpName` must equal `server.json.name`. That pairing is the ownership proof:
 *      the registry reads `mcpName` from the PUBLISHED npm package to confirm the package belongs
 *      to the server entry claiming it. If they diverge, the npm package is no longer recognised
 *      as this server's, and nothing in a normal build or test run would notice.
 *   2. The version must match in three places — `package.json`, `server.json`, and the entry in
 *      `server.json.packages[]`. A version bump that updates only `package.json` publishes a
 *      registry entry pointing at a version of the package that does not exist yet.
 */

const pkgDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const readJson = (name: string) => JSON.parse(readFileSync(resolve(pkgDir, name), "utf8"));

interface EnvVar {
  name: string;
  isRequired?: boolean;
  isSecret?: boolean;
}

interface PackageEntry {
  registryType?: string;
  identifier?: string;
  version?: string;
  environmentVariables?: EnvVar[];
}

interface RemoteEntry {
  type?: string;
  url?: string;
}

/**
 * Literal constraints from `RemoteTransport` / `StreamableHttpTransport` in
 * https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json — the exact
 * version `server.json`'s `$schema` points at. Transcribed rather than validated with ajv,
 * which is not a dependency of this package (it resolves only transitively behind a pnpm
 * override) and would not add much here: the schema does not set `additionalProperties: false`,
 * so a validator would not catch a stray property either. What it WOULD catch is the enum
 * value, the required fields and the URL pattern — which is exactly what these assert.
 *
 * From the schema, verbatim:
 *   StreamableHttpTransport.required = ["type", "url"]
 *   StreamableHttpTransport.properties.type.enum = ["streamable-http"]
 *   StreamableHttpTransport.properties.url.pattern = "^https?://[^\\s]+$"
 */
const SCHEMA_URL = "https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json";
const STREAMABLE_HTTP_TYPE = "streamable-http";
const REMOTE_URL_PATTERN = /^https?:\/\/[^\s]+$/;

/**
 * The npm entry from `server.json`, or a clear failure.
 *
 * Throwing here rather than letting each caller index into `undefined`: if `packages` is missing
 * or has no npm entry, a bare `npmPackage.version` fails with `TypeError: Cannot read properties
 * of undefined`, which says nothing about what is actually wrong with the manifest.
 */
function npmPackageEntry(server: { packages?: PackageEntry[] }): PackageEntry {
  const entry = server.packages?.find((p) => p.registryType === "npm");
  if (!entry) throw new Error("server.json declares no npm package entry in `packages`");
  return entry;
}

describe("server.json ↔ package.json", () => {
  const pkg = readJson("package.json");
  const server = readJson("server.json");

  it("mcpName equals the registry server name", () => {
    // The ownership proof. Not cosmetic.
    expect(pkg.mcpName).toBe(server.name);
  });

  it("the registry name is in the namespace GitHub auth can actually claim", () => {
    // `mcp-publisher login github` can only publish names under the authenticated org, so a
    // name outside io.github.feeling-mindful/ would be rejected at publish time.
    expect(server.name).toMatch(/^io\.github\.feeling-mindful\//);
  });

  it("the npm identifier is this package", () => {
    expect(npmPackageEntry(server).identifier).toBe(pkg.name);
  });

  it("the version matches in all three places", () => {
    // Bumping package.json alone would point the registry at a version npm does not have.
    expect(server.version, "server.json version").toBe(pkg.version);
    expect(npmPackageEntry(server).version, "server.json packages[].version").toBe(pkg.version);
  });

  it("publishes the website as the non-redirecting apex, not www. (PLA-1235)", () => {
    // The apex `playaos.app` serves 200; `www.playaos.app` 307-redirects to it. The manifest's
    // `websiteUrl` is what directory UIs link — advertising the redirecting `www.` form wastes
    // a hop and is the wrong canonical form (and the same rule keeps MCP clients from POSTing
    // /mcp through a redirect).
    expect(server.websiteUrl).toBe("https://playaos.app");
    expect(String(server.websiteUrl), "websiteUrl must not use the redirecting www. form").not.toContain("www.");
  });

  it("the description fits the registry's 100-character limit", () => {
    // The published schema caps this; exceeding it fails validation at publish time with no
    // other symptom. Caught exactly this way while authoring the manifest.
    expect(server.description.length).toBeLessThanOrEqual(100);
  });

  it("declares the env vars the server actually requires", () => {
    const envVars = npmPackageEntry(server).environmentVariables ?? [];
    const names = envVars.map((v) => v.name);
    // These are what the CLI reads; a client configured from the manifest must be told about both.
    expect(names).toContain("PLAYAOS_API_KEY");
    expect(names).toContain("PLAYAOS_API_URL");

    const apiKey = envVars.find((v) => v.name === "PLAYAOS_API_KEY");
    // Registry clients use isSecret to decide whether to mask the value in their UI.
    expect(apiKey?.isSecret, "PLAYAOS_API_KEY must be marked secret").toBe(true);
  });
});

/**
 * The hosted server is a second, independent way to reach PlayaOS: `packages[]` describes the
 * stdio npm CLI a user runs locally with their own API key, `remotes[]` describes the
 * OAuth-protected endpoint at api.playaos.app. Declaring only the former made the hosted server
 * invisible to any directory that lists remote servers (PLA-1041).
 *
 * These assertions exist because a shape error here is silent: nothing in a build, typecheck or
 * normal test run reads `server.json`, so a wrong enum value or a malformed URL would surface
 * only when someone next runs the interactive `mcp-publisher publish` — potentially weeks later.
 */
describe(`server.json remotes[] against ${SCHEMA_URL}`, () => {
  const server = readJson("server.json") as { remotes?: RemoteEntry[] };

  const remote = (): RemoteEntry => {
    const entry = server.remotes?.[0];
    if (!entry) throw new Error("server.json declares no `remotes` entry for the hosted server");
    return entry;
  };

  it("declares exactly one streamable-http remote", () => {
    expect(server.remotes).toHaveLength(1);
    // The enum permits only this literal; "streamable_http" or "http" fail registry validation.
    expect(remote().type).toBe(STREAMABLE_HTTP_TYPE);
  });

  it("points at the endpoint the deployed server actually serves", () => {
    // Matches the `resource` value advertised by the live protected-resource metadata at
    // https://api.playaos.app/.well-known/oauth-protected-resource/mcp — a client that follows
    // the 401 discovery chain must land on the same URL it was told to connect to.
    expect(remote().url).toBe("https://api.playaos.app/mcp");
  });

  it("uses a URL the schema pattern accepts", () => {
    const url = remote().url ?? "";
    expect(url, "must satisfy the schema's url pattern").toMatch(REMOTE_URL_PATTERN);
    // The schema pattern allows http; the real endpoint is TLS-only and a plaintext URL here
    // would hand a bearer token to an unencrypted hop.
    expect(new URL(url).protocol).toBe("https:");
    // No unresolved {curly_brace} template variables — we declare no `variables` to fill them.
    expect(url).not.toMatch(/[{}]/);
  });

  it("carries no fabricated auth fields", () => {
    // RemoteTransport defines only `type`, `url`, `headers` and `variables`. There is no
    // authentication/oauth property, so clients discover the OAuth requirement at runtime from
    // the 401 + WWW-Authenticate + protected-resource metadata. Inventing a field here would be
    // dropped silently by the registry and mislead anyone reading the manifest.
    expect(Object.keys(remote()).sort()).toEqual(["type", "url"]);
  });
});
