"use client";

import { createContext, Fragment, type ReactNode, useCallback, useContext, useEffect, useRef } from "react";

import { useRouter } from "next/navigation";

import { type EventSelectionScope, hrefInScope, scopeKey } from "@/lib/playaos/event-selection";

/**
 * The scope the member layout rendered its shell and gates for (#2509 review, r4559518328). Next keeps
 * that layout across soft navigations, so a page's new request can read another selection, for
 * example a cookie another tab changed. The shell's scope is the authority for everything under it:
 * links from it name that scope, and a page rendered for another scope reloads the route instead of
 * showing under the wrong gates. `null` means no member shell is around.
 */
const ShellScopeContext = createContext<{ scope: EventSelectionScope | undefined } | null>(null);

export function ShellScopeProvider({
  scope,
  children,
}: {
  scope: EventSelectionScope | undefined;
  children: ReactNode;
}) {
  return <ShellScopeContext.Provider value={{ scope }}>{children}</ShellScopeContext.Provider>;
}

/** Pins in-app member links to the shell's scope; outside a shell, links stay as they are. */
export function useShellHref(): (href: string) => string {
  const shell = useContext(ShellScopeContext);
  const scope = shell?.scope;
  return useCallback((href: string) => hrefInScope(href, scope), [scope]);
}

/**
 * Renders a page that read the event selection only when it read the shell's scope. Until they meet it
 * shows a notice, never a blank page. The notice's link is a full page load of this URL.
 *
 * Each mismatch occurrence is repaired in bounded steps (#2509 review, Copilot overview on 677f2e635):
 * 1. One `router.refresh()`. It re-renders layout and page from one request, which carries one
 *    selection, so they normally meet again.
 * 2. If that refresh lands and the pair still disagrees, one hard navigation to this URL (skipped
 *    when this tab has no session storage to remember it by).
 * 3. If the reloaded page still disagrees (only a server disagreement can cause that), the notice
 *    stays and nothing more runs.
 * A render where the scopes match ends the occurrence, so the same pair recurring later on this page
 * starts again at step 1 instead of staying on the notice.
 *
 * A refresh has landed when a scope prop is a new object: the server payload is deserialized into
 * fresh objects, while a client re-render before the refresh lands passes the same ones. So a
 * re-render with the same mismatch does not refresh twice. No timers.
 *
 * The children are keyed on the scope (#2509 review, r4560677942 / r4560678089): a refresh that moves
 * shell and page together from event A to B matches again, and without the key React would keep the
 * page's client components mounted with A's local state (a form's typed answers, a list's optimistic
 * overrides) under B's bound actions. Keyed, every subtree under this boundary remounts with B's
 * initial state, so no component below has to remember to reset itself.
 */
export function ShellScopeMatch({ scope, children }: { scope: EventSelectionScope | undefined; children: ReactNode }) {
  const shell = useContext(ShellScopeContext);
  const router = useRouter();
  const shellScope = shell?.scope;
  const mismatch =
    shell !== null && scopeKey(shellScope) !== scopeKey(scope) ? `${scopeKey(shellScope)}|${scopeKey(scope)}` : null;
  const occurrence = useRef<MismatchOccurrence | null>(null);

  useEffect(() => {
    if (mismatch === null) {
      occurrence.current = null;
      writeHardNavigated(null);
      return;
    }
    const current = occurrence.current?.mismatch === mismatch ? occurrence.current : null;
    // The same scope objects: the last step has not landed yet.
    if (current && current.shellScope === shellScope && current.scope === scope) return;
    if (current === null) {
      // This pair already had its hard navigation, and the reloaded page still disagrees: stop.
      if (readHardNavigated() === mismatch) return;
      occurrence.current = { mismatch, step: "refreshed", shellScope, scope };
      router.refresh();
      return;
    }
    if (current.step === "refreshed") {
      occurrence.current = { mismatch, step: "hard-navigated", shellScope, scope };
      // Without the marker the reloaded page could not tell it already had its hard navigation, and
      // the two steps would repeat across reloads: then stay on the notice instead.
      if (writeHardNavigated(mismatch)) window.location.replace(window.location.href);
    }
  }, [mismatch, shellScope, scope, router]);

  return mismatch === null ? <Fragment key={scopeKey(scope)}>{children}</Fragment> : <ScopeReloadNotice />;
}

interface MismatchOccurrence {
  mismatch: string;
  step: "refreshed" | "hard-navigated";
  shellScope: EventSelectionScope | undefined;
  scope: EventSelectionScope | undefined;
}

/** Survives the hard navigation, so the reloaded page knows its pair already had one. Per tab. */
const HARD_NAVIGATED_KEY = "wafflecamp-scope-hard-navigated";

function readHardNavigated(): string | null {
  try {
    return window.sessionStorage.getItem(HARD_NAVIGATED_KEY);
  } catch {
    return null;
  }
}

/** Whether the marker was written (or cleared); false when this tab has no session storage. */
function writeHardNavigated(mismatch: string | null): boolean {
  try {
    if (mismatch === null) window.sessionStorage.removeItem(HARD_NAVIGATED_KEY);
    else window.sessionStorage.setItem(HARD_NAVIGATED_KEY, mismatch);
    return true;
  } catch {
    return false;
  }
}

/** "Loading the selected event…" plus a full-page reload link, for a page that cannot render its scope. */
export function ScopeReloadNotice() {
  return (
    <div role="status" className="alert">
      <span>Loading the selected event…</span>
      {/* A plain anchor, not next/link: following it reloads the whole page for one selection. */}
      <a href={typeof window === "undefined" ? "" : window.location.href} className="btn btn-sm">
        Reload page
      </a>
    </div>
  );
}
