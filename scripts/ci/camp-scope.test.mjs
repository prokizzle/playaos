import { selectScope } from "./camp-scope.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";

const all = { core: true, wafflecamp: true, brc: true, mobile: true };
test("camp edits select only their own app", () => {
  assert.deepEqual(selectScope(["apps/wafflecamp/src/app/page.tsx"]), {
    core: false,
    wafflecamp: true,
    brc: false,
    mobile: false,
  });
  assert.deepEqual(selectScope(["apps/brc-pickleball-club/app/page.tsx"]), {
    core: false,
    wafflecamp: false,
    brc: true,
    mobile: false,
  });
});
test("mixed app edits select both camps", () => {
  assert.deepEqual(selectScope(["apps/wafflecamp/package.json", "apps/brc-pickleball-club/lib/auth.ts"]), {
    core: false,
    wafflecamp: true,
    brc: true,
    mobile: false,
  });
});
test("shared contracts, global config and unknown paths conservatively select everything", () => {
  for (const path of [
    "packages/ui/src/button.tsx",
    "services/api/src/index.ts",
    "apps/auth/src/page.tsx",
    "pnpm-lock.yaml",
    "new-directory/file.ts",
  ]) {
    assert.deepEqual(selectScope([path]), all);
  }
});
test("renames preserve the previous path's scope", () => {
  assert.deepEqual(selectScope(["apps/wafflecamp/src/new.ts", "packages/api-client/src/old.ts"]), all);
});
test("empty, malformed, or incomplete detection selects everything", () => {
  for (const paths of [[], null, [null], ["../file"], ["/absolute"], [""]]) assert.deepEqual(selectScope(paths), all);
});

test("root documentation updates do not broaden camp-only changes", () => {
  assert.deepEqual(
    selectScope(["apps/wafflecamp/src/page.tsx", "context/evolution/changelog.md", "docs/plans/rollout.md"]),
    { core: false, wafflecamp: true, brc: false, mobile: false },
  );
});

test("mobile-only edits stay isolated while shared contracts check mobile too", () => {
  assert.deepEqual(selectScope(["apps/wafflecamp-mobile/app/index.tsx", "context/evolution/changelog.md"]), {
    core: false,
    wafflecamp: false,
    brc: false,
    mobile: true,
  });
  assert.deepEqual(selectScope(["apps/wafflecamp-mobile/app/index.tsx", "services/api/src/index.ts"]), all);
  assert.deepEqual(selectScope(["docs/mobile.md", "apps/wafflecamp-mobile/lib/old.ts"]), {
    core: false,
    wafflecamp: false,
    brc: false,
    mobile: true,
  });
});
