#!/usr/bin/env bash
# Local verify (ADR-134): runs the suites CI no longer runs on pull requests, then posts the
# required `Local verify` commit status on HEAD.
#
# GitHub-hosted minutes are capped at 3,000/month, so pull requests run only CI gate and Lint on
# GitHub. Type Check, Unit Tests and Build run here instead. The status is what branch protection
# requires, so a PR cannot merge until someone has run this on its exact head commit.
#
# Usage (from the pushed PR branch with no uncommitted tracked changes):
#   pnpm verify:local            # suites selected from the diff against origin/main
#   LOCAL_VERIFY_FULL=1 pnpm verify:local   # full unit suite instead of the affected tests
#   LOCAL_VERIFY_NO_POST=1 pnpm verify:local  # run everything, post nothing
#
# Runs one heavy step at a time under `nice`, with Vitest capped at 2 workers, so the machine stays
# usable. Never run two of these at once on the same machine.
set -euo pipefail

cd "$(git rev-parse --show-toplevel)"

REPO="${LOCAL_VERIFY_REPO:-prokizzle/playa-os}"
CONTEXT="Local verify"
NICE="nice -n 10"

die() {
  echo "local-verify: $*" >&2
  exit 1
}

# The status attests to a commit, so tracked files must match it exactly. Untracked files are
# allowed (build output, local env files); commit or remove any that the suites would pick up.
if ! git diff --quiet || ! git diff --cached --quiet; then
  die "tracked changes are not committed; the status would not describe what was tested."
fi

# One run per machine: two concurrent runs thrash memory and can exhaust it.
LOCK_DIR="${TMPDIR:-/tmp}/playa-os-local-verify.lock"
if ! mkdir "$LOCK_DIR" 2>/dev/null; then
  die "another local verify is running (lock $LOCK_DIR). If none is, remove the lock and retry."
fi
# Released on every exit; on_exit below replaces this trap and releases it too.
trap 'rmdir "$LOCK_DIR" 2>/dev/null || true' EXIT

sha="$(git rev-parse HEAD)"
post_status() {
  [ -n "${LOCAL_VERIFY_NO_POST:-}" ] && return 0
  gh api --silent "repos/$REPO/statuses/$sha" \
    -f state="$1" -f context="$CONTEXT" -f description="$2" >/dev/null
}

if [ -z "${LOCAL_VERIFY_NO_POST:-}" ]; then
  command -v gh >/dev/null || die "gh CLI not found; install it or set LOCAL_VERIFY_NO_POST=1."
  gh auth status >/dev/null 2>&1 || die "gh is not authenticated; run 'gh auth login'."
  gh api --silent "repos/$REPO/commits/$sha" >/dev/null 2>&1 || die "commit $sha is not on GitHub yet; push first."
fi

git fetch -q origin main
base="$(git merge-base HEAD origin/main)"
changed="$(git diff --name-only "$base" HEAD)"

# Same selection as ci_gate (scripts/ci/camp-scope.mjs). Fail-safe: any error selects everything.
scope="$(
  printf '%s\n' "$changed" | node --input-type=module -e '
    import { readFileSync } from "node:fs";
    const { selectScope, selectsScannerTests } = await import(process.cwd() + "/scripts/ci/camp-scope.mjs");
    const paths = readFileSync(0, "utf8").split("\n").filter(Boolean);
    const scope = selectScope(paths);
    const scan = selectsScannerTests(paths);
    const docsOnly = paths.length > 0 && !scan && paths.every((p) => /^docs\/|\.md$/.test(p));
    const out = { core: scope.core, camps: JSON.stringify(scope.camps), scan, docs_only: docsOnly };
    for (const [k, v] of Object.entries(out)) console.log(`${k.toUpperCase()}=${v}`);
  ' 2>/dev/null
)" || scope=""
# CAMPS=ALL runs every camp app this checkout has (scripts/ci/camp-apps.mjs discovers them).
CORE=true CAMPS=ALL SCAN=true DOCS_ONLY=false
# Parse rather than eval: accept only known keys with a literal true/false value, and CAMPS only as
# a JSON array of camp scopes.
camps_pattern='^\[("[a-z][a-z0-9-]*"(,"[a-z][a-z0-9-]*")*)?\]$'
while IFS='=' read -r key value; do
  case "$key=$value" in
    CORE=true | CORE=false) CORE="$value" ;;
    SCAN=true | SCAN=false) SCAN="$value" ;;
    DOCS_ONLY=true | DOCS_ONLY=false) DOCS_ONLY="$value" ;;
    CAMPS=*) [[ "$value" =~ $camps_pattern ]] && CAMPS="$value" ;;
  esac
done <<<"$scope"

host="$(hostname -s)"
short_base="$(git rev-parse --short "$base")"

if [ "$DOCS_ONLY" = "true" ]; then
  post_status success "docs-only on $host (base $short_base)"
  echo "local-verify: docs-only change; posted success."
  exit 0
fi

step=""
on_exit() {
  code=$?
  rmdir "$LOCK_DIR" 2>/dev/null || true
  if [ "$code" -ne 0 ]; then
    post_status failure "failed at: ${step:-setup} on $host" || true
    echo "local-verify: FAILED at: ${step:-setup}" >&2
  fi
}
trap on_exit EXIT

run() {
  step="$1"
  shift
  echo
  echo "==> $step"
  $NICE "$@"
}

post_status pending "running on $host (base $short_base)"

run "install" pnpm install --frozen-lockfile

if [ "$CORE" = "true" ]; then
  run "build packages" pnpm build:packages
  run "openapi check" pnpm export-openapi --check
  run "generated docs check" pnpm generate:docs --check
  step="select camp exclusions"
  # Captured first so a selector failure fails here instead of type-checking the camps with core.
  camp_filters="$(node scripts/ci/camp-suites.mjs exclude-filters)"
  # shellcheck disable=SC2086 # word splitting is intended: one argument per token
  run "typecheck packages" pnpm $camp_filters -r typecheck
  run "typecheck root" pnpm run typecheck
  if [ -n "${LOCAL_VERIFY_FULL:-}" ]; then
    run "unit tests (full)" pnpm test --pool=forks --maxWorkers=2
  else
    run "unit tests (affected)" pnpm test --changed="$base" --passWithNoTests --pool=forks --maxWorkers=2
  fi
  run "application action coverage" pnpm test:application-actions --pool=forks --maxWorkers=2
fi

# The full suite already includes the scanner tests.
if [ "$SCAN" = "true" ] && [ -z "${LOCAL_VERIFY_FULL:-}" ]; then
  step="select scanner tests"
  # Capture first so a selector failure fails the step; macOS ships bash 3.2, so no mapfile.
  list="$(node scripts/ci/scanner-tests.mjs)"
  scanners=()
  while IFS= read -r line; do [ -n "$line" ] && scanners+=("$line"); done <<<"$list"
  [ "${#scanners[@]}" -gt 0 ] || die "no scanner tests selected."
  run "tests that read source from disk" pnpm test --pool=forks --maxWorkers=2 "${scanners[@]/#/./}"
fi

if [ "$CORE" = "true" ]; then
  run "build platform" env NEXT_PUBLIC_APP_URL=https://app.playaos.app pnpm --filter @playa-os/platform run build
  run "build portal" env NEXT_PUBLIC_APP_URL=https://playaos.app pnpm --filter @playa-os/portal run build
  run "build auth-app" pnpm --filter @playa-os/auth-app run build
  run "build apex" env NEXT_PUBLIC_APP_URL=https://app.playaos.app pnpm run build:ci
  run "build api" pnpm --filter @playa-os/api run build
  run "build ai" pnpm --filter @playa-os/ai exec tsc
fi

# Each selected camp app's typecheck, tests and build (web apps build their own workspace
# dependencies first when core did not; native apps add the Expo check). camp-suites.mjs prints the
# failing app and script.
if [ "$CAMPS" != "[]" ]; then
  run "camp apps" env CAMPS="$CAMPS" CORE="$CORE" node scripts/ci/camp-suites.mjs all
fi

step=""
selected="core=$CORE camps=$CAMPS"
[ -n "${LOCAL_VERIFY_FULL:-}" ] && selected="$selected full"
post_status success "passed on $host (base $short_base, $selected)"
echo
echo "local-verify: all selected suites passed; posted '$CONTEXT' success on $sha."
