# Anti-pattern: Retry guard tested against an error shape production never raises

## What not to do

Pin a retry/matching predicate with a hand-rolled error that *resembles* the
failure — then treat the green test as proof the mitigation fires.

The predicate usually reads `err.code` and `err.message`. Real callers never see
that error: an ORM/driver wrapper sits in between, so both live on `cause`.

## How it showed up here

PLAYA-OS-15 (Supavisor `ECHECKOUTTIMEOUT`, "unable to check out connection from
the pool"). The mitigation wrapped the hot `/mcp` auth query in `withPoolRetry`,
whose predicate checked only the outer error:

```ts
const run = vi.fn().mockRejectedValueOnce(
  Object.assign(new Error("(ECHECKOUTTIMEOUT) …"), { code: "ECHECKOUTTIMEOUT" }),
);
```

Production raises something else entirely — `drizzle-orm` wraps the driver error
(`DrizzleQueryError: Failed query: <sql>`) and hangs the `PostgresError` — the
only carrier of `code: "ECHECKOUTTIMEOUT"` — off `cause` (reproduced against
postgres@3.4.9 + drizzle-orm@0.45.2). So `isPoolCheckoutTimeout` returned false
for every real failure and the retry never ran once. Tests were green.

## Fix

1. Build the fixture from the real wrapper: import the real error class
   (`new DrizzleQueryError(sql, params, driverError)`) instead of asserting
   against a shape you invented. Shared fixture:
   `packages/db/src/pool-timeout.fixture.ts`.
2. Walk `cause` (bounded, so cycles terminate) when matching a wrapped code.
3. Prove the guard: run the new test against the **old** implementation and
   watch it fail before you claim it pins the regression.

If the wrapper is a dependency's, the fixture is the only thing keeping the
predicate honest — when the wrapper changes, the test should be what breaks.
