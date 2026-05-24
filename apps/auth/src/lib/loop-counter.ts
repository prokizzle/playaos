/**
 * Per-slug bounce counter for the auth-app /complete page's loop breaker.
 *
 * Lives in sessionStorage so it survives the post-auth redirect back to
 * /complete but resets cleanly when the user closes the tab.
 *
 * Window is **fixed-from-first-bounce**: the timer starts at the first
 * bump and runs for LOOP_WINDOW_MS regardless of subsequent activity.
 * Once 30s pass after the initial bump, the next bump starts a new window.
 * This is intentional for loop detection — a bounce every 31s isn't really
 * a loop, just a flaky one-off; a sliding window would never let those
 * slow flakes age out.
 *
 * Used by apps/auth/src/app/c/[slug]/login/complete/page.tsx to detect the
 * portal-doesn't-recognize-the-Supabase-session loop and render a sign-out UI
 * instead of redirecting forever.
 */

export const LOOP_COUNTER_KEY = "auth_loop_counter";
export const LOOP_WINDOW_MS = 30_000;
export const LOOP_MAX = 2;

export interface LoopCounter {
  slug: string;
  count: number;
  firstAt: number;
}

export function readLoopCounter(now: number = Date.now()): LoopCounter | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(LOOP_COUNTER_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (typeof parsed?.slug === "string" && typeof parsed?.count === "number" && typeof parsed?.firstAt === "number") {
      // Auto-purge entries past the window so storage doesn't accumulate stale
      // entries and devtools inspection reflects the actual logical state.
      if (now - parsed.firstAt >= LOOP_WINDOW_MS) {
        try {
          window.sessionStorage.removeItem(LOOP_COUNTER_KEY);
        } catch {
          // ignored — storage disabled
        }
        return null;
      }
      return parsed as LoopCounter;
    }
  } catch {
    // ignored — bad JSON or storage disabled
  }
  return null;
}

export function bumpLoopCounter(slug: string, now: number = Date.now()): number {
  if (typeof window === "undefined") return 0;
  const existing = readLoopCounter(now);
  const next: LoopCounter =
    existing && existing.slug === slug
      ? { slug, count: existing.count + 1, firstAt: existing.firstAt }
      : { slug, count: 1, firstAt: now };
  try {
    window.sessionStorage.setItem(LOOP_COUNTER_KEY, JSON.stringify(next));
  } catch {
    // ignored — storage disabled
  }
  return next.count;
}

export function clearLoopCounter(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(LOOP_COUNTER_KEY);
  } catch {
    // ignored
  }
}
