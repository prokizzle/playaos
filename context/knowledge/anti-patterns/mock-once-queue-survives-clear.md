# Anti-pattern: `mockResolvedValueOnce` queue survives `clearAllMocks`

## What not to do

```ts
beforeEach(() => {
  vi.clearAllMocks();
  findFirst.mockResolvedValueOnce(rowA);
  findFirst.mockResolvedValueOnce(rowB);
});

it("early exit", async () => {
  // only consumes the first Once
  await handler();
});
```

`vi.clearAllMocks()` clears call history. It does **not** clear the Once
implementation queue. Under `--sequence.shuffle`, a later test inherits the
leftover Once and fails with a symptom that looks like product logic (wrong
status, empty list) rather than mock pollution.

## Fix

Reset the mock before re-queuing:

```ts
beforeEach(() => {
  vi.clearAllMocks();
  findFirst.mockReset();
  findFirst.mockResolvedValueOnce(rowA).mockResolvedValueOnce(rowB);
});
```

Or use a persistent `mockResolvedValue` / `mockImplementation` and override
per-test with `mockResolvedValueOnce` only when the override is fully consumed
or followed by `mockReset()`.

## Seen in

PLA-1201 — `apps/portal/.../documents/sign/route.test.ts` returned 400
("inactive") when a prior shuffled test left a full-document Once without
`isActive` at the head of the queue.
