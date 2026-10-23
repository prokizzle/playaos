# Pattern: Component-Action Props

## Description
Components receive their server actions as **props** (via a `FooActions` interface), not via direct import. The parent (page/server component) wires the real actions; tests inject `vi.fn()`.

## When to Use
Any interactive client component that triggers server actions.

## Pattern
Define `interface FooActions { doThing: (input) => Promise<Result<T>> }`; component takes `actions: FooActions`; parent renders `<Foo actions={{ doThing: myAction }} />`.

## Example
```tsx
interface FooActions { save: (v: V) => Promise<Result<T>>; }
export function Foo({ actions }: { actions: FooActions }) { /* actions.save(...) */ }
// test: render(<Foo actions={{ save: vi.fn() }} />)
```

## Related
- [Feature: Camp communications](../../intent/feature-camp-communications.md)
- [Decision: Queued broadcast feedback](../../decisions/017-queued-broadcast-feedback.md)
- [Project Intent](../../intent/project-intent.md)
- [Decision: Tech Stack](../../decisions/001-tech-stack.md)

## Status
- **Created**: 2026-06-26
- **Status**: Active
