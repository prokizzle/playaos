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
