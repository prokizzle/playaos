# Pattern: Zod API Validation

## Description
API routes validate all JSON bodies with Zod (`schema.safeParse`) and return `apiError()` on failure — no manual `if (!field)`. Multi-action routes use `z.discriminatedUnion("action", [...])`. Webhooks verify the signature first, then validate the payload shape with Zod. Date fields use `z.string().date()` (YYYY-MM-DD).

## When to Use
Every `/api/*` route handling input. Webhooks verify the signature first, then parse the payload with Zod.

## Pattern
`const parsed = schema.safeParse(body); if (!parsed.success) return apiError(parsed.error);` then use `parsed.data`.

## Example
```ts
const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("rsvp"), date: z.string().date() }),
]);
const parsed = schema.safeParse(await req.json());
if (!parsed.success) return apiError(parsed.error);
```

## Related
- [Project Intent](../../intent/project-intent.md)
- [Decision: Tech Stack](../../decisions/001-tech-stack.md)

## Status
- **Created**: 2026-06-26
- **Status**: Active
