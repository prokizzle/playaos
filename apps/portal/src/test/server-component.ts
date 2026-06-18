/**
 * Test helpers for Next.js Server Components (PLA-812, parity with waffles-admin #328).
 *
 * Two-layer testing pattern for async RSC pages:
 *  - **Loader unit tests** mock the data layer (the Drizzle `db`, via `vi.hoisted()`) and
 *    assert on the data a loader returns — no rendering.
 *  - **Render tests** `vi.mock()` the page's data loader directly (declared at the top of
 *    the test file, since `vi.mock` is statically hoisted — calling it from inside a
 *    runtime function would mock too late) and use `renderServerComponent()` to resolve
 *    the async component into JSX for `@testing-library/react`.
 *
 * This helper is database-agnostic — it knows nothing about Drizzle or Supabase.
 */
import type { ReactElement } from "react";

import { type RenderResult, render } from "@testing-library/react";

/**
 * Renders an async Server Component by awaiting it first. Next.js's RSC runtime does this
 * internally; for tests we resolve the promise into a JSX element and hand it to
 * `@testing-library/react`. A synchronous element is passed through unchanged.
 *
 *     const view = await renderServerComponent(MyPage({ searchParams }));
 *     expect(view.getByRole("alert")).toBeTruthy();
 */
export async function renderServerComponent(component: Promise<ReactElement> | ReactElement): Promise<RenderResult> {
  const element = await component;
  return render(element);
}
