import { isPublished, nextVersion, PACKAGES, toPrerelease } from "./publish-packages.mjs";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";

const manifests = PACKAGES.map((dir) => JSON.parse(readFileSync(`packages/${dir}/package.json`, "utf8")));

test("nextVersion sorts above the stable version", () => {
  assert.equal(nextVersion("1.0.0", 42), "1.0.1-next.42");
  assert.throws(() => nextVersion("1.0.0-beta.1", 42));
  assert.throws(() => nextVersion("1.0.0", undefined));
});

test("prereleases pin each other and leave other dependencies alone", () => {
  const [client, kit] = toPrerelease(
    [
      { name: "@playaos/api-client", version: "1.0.0" },
      {
        name: "@playaos/ui-kit",
        version: "2.1.0",
        dependencies: { "@playaos/api-client": "workspace:^", zod: "^4.0.0" },
        peerDependencies: { "@playaos/api-client": ">=0.57.0" },
      },
    ],
    7,
  );
  assert.equal(client.version, "1.0.1-next.7");
  assert.deepEqual(kit.dependencies, { "@playaos/api-client": "1.0.1-next.7", zod: "^4.0.0" });
  assert.deepEqual(kit.peerDependencies, { "@playaos/api-client": "1.0.1-next.7" });
});

test("only a 404 counts as unpublished", async () => {
  const respond = (status) => async () => new Response(null, { status });
  assert.equal(await isPublished("@playaos/ui", "1.0.0", respond(404)), false);
  assert.equal(await isPublished("@playaos/ui", "1.0.0", respond(200)), true);
  await assert.rejects(isPublished("@playaos/ui", "1.0.0", respond(503)));
});

test("packages are listed after the packages they depend on", () => {
  const names = manifests.map((m) => m.name);
  for (const [i, manifest] of manifests.entries()) {
    for (const field of ["dependencies", "peerDependencies"]) {
      for (const name of Object.keys(manifest[field] ?? {}).filter((n) => n.startsWith("@playaos/"))) {
        assert.ok(names.slice(0, i).includes(name), `${manifest.name} needs ${name} published first`);
      }
    }
  }
});

test("each package has the metadata npm needs", () => {
  for (const [i, manifest] of manifests.entries()) {
    const dir = `packages/${PACKAGES[i]}`;
    // npm rejects a trusted publish when repository.url does not match the GitHub repository.
    assert.deepEqual(manifest.repository, {
      type: "git",
      url: "git+https://github.com/prokizzle/playaos.git",
      directory: dir,
    });
    // Without its own LICENSE, pnpm packs the root AGPL one.
    assert.equal(manifest.license, "MIT");
    assert.ok(existsSync(`${dir}/LICENSE`), `${dir} needs a LICENSE file`);
  }
});
