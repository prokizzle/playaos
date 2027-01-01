#!/usr/bin/env node
// Packs and publishes the public @playaos/* packages. Used by .github/workflows/publish-packages.yml.
//
//   node scripts/ci/publish-packages.mjs pack <dir>      write tarballs and manifest.json
//   node scripts/ci/publish-packages.mjs publish <dir>   publish them to npm
//
// `pack` edits package.json files in place, so run it on a throwaway checkout.
//
// Each run publishes:
//   - `latest`: any package whose package.json version is not on npm yet
//   - `next`:   a matching prerelease of every package, pinned to each other
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

// Dependencies come before dependents.
// Not listed: @playaos/sdk has never been published, and @playaos/mcp has its own workflow.
export const PACKAGES = ["api-client", "embed-sdk", "react", "ui", "ui-default", "ui-kit"];

const DEPENDENCY_FIELDS = ["dependencies", "peerDependencies", "optionalDependencies"];

/** 1.0.0 -> 1.0.1-next.42, which sorts above the current stable version. */
export function nextVersion(version, runNumber) {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  if (!match) throw new Error(`Expected a stable version, got "${version}"`);
  if (!/^[1-9]\d*$/.test(String(runNumber))) throw new Error(`Invalid run number "${runNumber}"`);
  return `${match[1]}.${match[2]}.${Number(match[3]) + 1}-next.${runNumber}`;
}

/** Give every manifest its prerelease version and pin the packages to each other. */
export function toPrerelease(manifests, runNumber) {
  const versions = new Map(manifests.map((m) => [m.name, nextVersion(m.version, runNumber)]));
  return manifests.map((manifest) => {
    const result = { ...manifest, version: versions.get(manifest.name) };
    for (const field of DEPENDENCY_FIELDS) {
      if (!manifest[field]) continue;
      result[field] = Object.fromEntries(
        Object.entries(manifest[field]).map(([name, range]) => [name, versions.get(name) ?? range]),
      );
    }
    return result;
  });
}

/** Only a 404 means "not published". Any other failure must stop the run. */
export async function isPublished(name, version, fetchImpl = fetch) {
  const response = await fetchImpl(`https://registry.npmjs.org/${name.replace("/", "%2f")}/${version}`);
  if (response.status === 404) return false;
  if (response.ok) return true;
  throw new Error(`npm registry returned ${response.status} for ${name}@${version}`);
}

const manifestPath = (dir) => join("packages", dir, "package.json");

function packOne(dir, manifest, tag, outDir) {
  execFileSync("pnpm", ["pack", "--pack-destination", outDir], { cwd: join("packages", dir), stdio: "inherit" });
  const file = `${manifest.name.replace("@", "").replace("/", "-")}-${manifest.version}.tgz`;
  return { name: manifest.name, version: manifest.version, tag, file };
}

async function pack(outDir, runNumber) {
  mkdirSync(outDir, { recursive: true });
  const manifests = PACKAGES.map((dir) => JSON.parse(readFileSync(manifestPath(dir), "utf8")));
  const prereleases = toPrerelease(manifests, runNumber);
  const entries = [];

  for (const [i, dir] of PACKAGES.entries()) {
    if (!(await isPublished(manifests[i].name, manifests[i].version))) {
      entries.push(packOne(dir, manifests[i], "latest", outDir));
    }
  }
  for (const [i, dir] of PACKAGES.entries()) {
    writeFileSync(manifestPath(dir), `${JSON.stringify(prereleases[i], null, 2)}\n`);
  }
  for (const [i, dir] of PACKAGES.entries()) {
    entries.push(packOne(dir, prereleases[i], "next", outDir));
  }
  writeFileSync(join(outDir, "manifest.json"), `${JSON.stringify(entries, null, 2)}\n`);
}

async function publish(dir) {
  for (const { name, version, tag, file } of JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"))) {
    if (await isPublished(name, version)) {
      console.log(`${name}@${version} is already on npm`);
      continue;
    }
    console.log(`Publishing ${name}@${version} (${tag})`);
    execFileSync("npm", ["publish", join(dir, file), "--access", "public", "--tag", tag], { stdio: "inherit" });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [command, dir] = process.argv.slice(2);
  if (!dir || !["pack", "publish"].includes(command)) {
    console.error("Usage: publish-packages.mjs <pack|publish> <dir>");
    process.exit(1);
  }
  await (command === "pack" ? pack(resolve(dir), process.env.GITHUB_RUN_NUMBER) : publish(resolve(dir)));
}
