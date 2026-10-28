# Anti-pattern: Overlapping unbounded validation on a development laptop

## Problem
A large Vitest suite, Next.js compilation and dependency installation ran concurrently on a 15 GiB laptop. Worker fan-out filled RAM and 23 GiB swap; the desktop stalled and even the OOM-management daemon timed out.

## Use Instead
On the dev laptop, run heavy installs/builds/tests through `~/.local/bin/playa-validate`, one at a time across worktrees. It serializes commands and sets a 6 GiB memory cap, 512 MiB swap cap, two-CPU quota, task limit and Node heap limit. Keep Vitest at two workers and native Rayon/libuv pools at two threads. A failed bounded job is evidence to inspect, not permission to relaunch it unbounded.

Pass script flags directly with pnpm, for example `pnpm test --run --pool=forks --maxWorkers=2`. An extra standalone `--` is forwarded to Vitest and hides the worker flags; do not count that invocation as a bounded two-worker run.

The machine's earlyoom fallback is additional protection, not a substitute for limiting workloads. Do not deliberately exhaust memory to test it.

For a Next build that retains compiler memory during type checking, run compile, standalone typecheck and generate in separate bounded processes locally. CI and deployment builds retain the normal full-build gate; report the local cap termination honestly.

## Related
- [Decision: Camp sites share the workspace](../../decisions/046-camp-sites-workspace.md)
- [Feature: Branded camp websites](../../intent/feature-camp-websites.md)

## Status
- **Created**: 2026-10-22
- **Status**: Active
