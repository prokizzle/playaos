/**
 * Tiny class-merge helper. Filters out falsy values and joins with spaces.
 *
 * Inlined in `@playaos/sdk` instead of pulling `clsx` so the SDK keeps
 * `react` + `@playaos/api-client` as its only deps. For Tailwind class-
 * conflict resolution (e.g. `text-red-500 text-blue-500` collapsing to
 * the latter), consumers can post-process with `tailwind-merge` — drop-in
 * components don't enforce a particular merge strategy.
 */
export function cn(...classes: (string | false | null | undefined)[]): string {
  return classes.filter(Boolean).join(" ");
}
