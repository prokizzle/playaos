/**
 * Test helpers for Next.js server components.
 *
 * Pairs with `supabase-mock.ts` (query mocking) for loader tests, and
 * `@testing-library/react` (already a project dep) for render tests.
 *
 * Render-tests typically `vi.mock()` the data loader directly using the
 * `vi.hoisted()` pattern at the top of the test file — see
 * `src/app/(portal)/admin/scholarships/page.test.tsx` for the canonical
 * example. (We don't ship a "setupRedirectMock" helper because `vi.mock`
 * is statically hoisted; calling it from inside a runtime function would
 * mock too late.)
 */

import type { ReactElement } from "react";

import { type RenderResult, render } from "@testing-library/react";

/**
 * Renders an async server component by awaiting it first. Next.js's RSC
 * runtime does this internally — for tests, we resolve the promise into
 * a JSX element and hand it to @testing-library/react.
 *
 *     const view = await renderServerComponent(MyPage({ searchParams }));
 *     expect(view.getByRole("alert")).toHaveTextContent("...");
 */
export async function renderServerComponent(
  componentPromise: Promise<ReactElement> | ReactElement,
): Promise<RenderResult> {
  const element = await componentPromise;
  return render(element);
}
