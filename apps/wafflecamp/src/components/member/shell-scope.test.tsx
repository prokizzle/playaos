import type { ReactNode } from "react";

import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { refresh } = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

import { ShellScopeMatch, ShellScopeProvider, useShellHref } from "./shell-scope";

const EVENT_A = "11111111-1111-4111-8111-111111111111";
const EVENT_B = "22222222-2222-4222-8222-222222222222";

function PinnedLink({ href }: { href: string }) {
  return <a href={useShellHref()(href)}>link</a>;
}

let replace: ReturnType<typeof vi.fn>;

beforeEach(() => {
  refresh.mockReset();
  window.sessionStorage.clear();
  replace = vi.fn();
  vi.stubGlobal("location", { ...window.location, href: window.location.href, replace });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

// Next keeps the member layout across a soft navigation, so its gates can belong to another event than
// the page's new request (#2509 review, r4559518328). The shell's rendered scope wins: a page whose
// scope differs is never shown under the shell's gates; the route reloads so both render for one scope.
describe("ShellScopeMatch", () => {
  it("shows the page when its scope is the shell's", () => {
    render(
      <ShellScopeProvider scope={{ eventId: EVENT_A, year: 2031 }}>
        <ShellScopeMatch scope={{ eventId: EVENT_A, year: 2031 }}>
          <p>dashboard A</p>
        </ShellScopeMatch>
      </ShellScopeProvider>,
    );
    expect(screen.getByText("dashboard A")).toBeInTheDocument();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("shell rendered for A, cookie flipped to B, soft navigation: B's page is not shown and the route reloads", () => {
    const tree = (
      <ShellScopeProvider scope={{ eventId: EVENT_A, year: 2031 }}>
        <ShellScopeMatch scope={{ eventId: EVENT_B }}>
          <p>dashboard B</p>
        </ShellScopeMatch>
      </ShellScopeProvider>
    );
    const { rerender } = render(tree);
    expect(screen.queryByText("dashboard B")).toBeNull();
    expect(refresh).toHaveBeenCalledTimes(1);
    rerender(tree);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("reloads a configured-year shell whose page read a remembered event", () => {
    render(
      <ShellScopeProvider scope={undefined}>
        <ShellScopeMatch scope={{ eventId: EVENT_B }}>
          <p>dashboard B</p>
        </ShellScopeMatch>
      </ShellScopeProvider>,
    );
    expect(screen.queryByText("dashboard B")).toBeNull();
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("never leaves the page blank: a mismatch shows a notice, and one the refresh did not fix offers a full reload", () => {
    // router.refresh() re-renders layout and page from one request, so they normally converge. A
    // refresh that never lands (offline, a failed RSC fetch) keeps the old pair, so the notice stays.
    // The link is a plain anchor to this URL, so following it is a full page load: the proxy then
    // resolves one selection for layout and page together.
    const tree = (
      <ShellScopeProvider scope={{ eventId: EVENT_A, year: 2031 }}>
        <ShellScopeMatch scope={{ eventId: EVENT_B }}>
          <p>dashboard B</p>
        </ShellScopeMatch>
      </ShellScopeProvider>
    );
    const { rerender } = render(tree);
    expect(screen.getByRole("status")).toHaveTextContent("Loading the selected event");
    rerender(tree);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("dashboard B")).toBeNull();
    expect(screen.getByRole("link", { name: "Reload page" })).toHaveAttribute("href", window.location.href);
  });

  it("shows the page as is outside a member shell", () => {
    render(
      <ShellScopeMatch scope={{ eventId: EVENT_B }}>
        <p>dashboard B</p>
      </ShellScopeMatch>,
    );
    expect(screen.getByText("dashboard B")).toBeInTheDocument();
    expect(refresh).not.toHaveBeenCalled();
  });
});

/**
 * The tree the server sends. Each call builds new scope objects, as a landed refresh does: the flight
 * payload is deserialized into fresh objects. Re-rendering the same element keeps the same objects,
 * as a client re-render before the refresh lands does.
 */
function served(shell: string, page: string): ReactNode {
  return (
    <ShellScopeProvider scope={{ eventId: shell }}>
      <ShellScopeMatch scope={{ eventId: page }}>
        <p>page {page}</p>
      </ShellScopeMatch>
    </ShellScopeProvider>
  );
}

// Copilot overview on 677f2e635: the refresh memory was per mismatch pair for the component's life, so
// the same pair recurring later on this page never refreshed again and stayed on "Loading the selected
// event…". It is now per occurrence, with bounded steps: one refresh, then one hard navigation, then stop.
describe("ShellScopeMatch repairs each mismatch occurrence in bounded steps", () => {
  it("the same mismatch recurring after a match refreshes again", () => {
    const { rerender } = render(served(EVENT_A, EVENT_B));
    expect(refresh).toHaveBeenCalledTimes(1);
    rerender(served(EVENT_A, EVENT_A));
    expect(screen.getByText(`page ${EVENT_A}`)).toBeInTheDocument();

    rerender(served(EVENT_A, EVENT_B));
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(replace).not.toHaveBeenCalled();
  });

  it("a refresh that lands still mismatched: one hard navigation, no second soft refresh", () => {
    const { rerender } = render(served(EVENT_A, EVENT_B));
    rerender(served(EVENT_A, EVENT_B));
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(replace).toHaveBeenCalledTimes(1);
    expect(replace).toHaveBeenCalledWith(window.location.href);

    rerender(served(EVENT_A, EVENT_B));
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(replace).toHaveBeenCalledTimes(1);
  });

  it("a re-render with the same mismatch before the refresh lands neither refreshes nor navigates", () => {
    const tree = served(EVENT_A, EVENT_B);
    const { rerender } = render(tree);
    rerender(tree);
    rerender(tree);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(replace).not.toHaveBeenCalled();
  });

  it("the reloaded page still mismatched: stays on the notice and runs nothing more", () => {
    const first = render(served(EVENT_A, EVENT_B));
    first.rerender(served(EVENT_A, EVENT_B));
    expect(replace).toHaveBeenCalledTimes(1);
    first.unmount();

    // The hard navigation's new document mounts the boundary afresh.
    const reloaded = render(served(EVENT_A, EVENT_B));
    reloaded.rerender(served(EVENT_A, EVENT_B));
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(replace).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("link", { name: "Reload page" })).toBeInTheDocument();
  });

  it("without session storage, skips the hard navigation so reloads cannot repeat", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("storage disabled");
    });
    const { rerender } = render(served(EVENT_A, EVENT_B));
    rerender(served(EVENT_A, EVENT_B));
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(replace).not.toHaveBeenCalled();
    expect(screen.getByRole("status")).toHaveTextContent("Loading the selected event");
    vi.mocked(Storage.prototype.setItem).mockRestore();
  });
});

describe("useShellHref", () => {
  it("pins member links to the shell's scope, so the next request is for that event whatever the cookie says", () => {
    render(
      <ShellScopeProvider scope={{ eventId: EVENT_A, year: 2031 }}>
        <PinnedLink href="/member/dashboard" />
      </ShellScopeProvider>,
    );
    expect(screen.getByRole("link")).toHaveAttribute("href", `/member/dashboard?eventId=${EVENT_A}&year=2031`);
  });

  it("leaves links bare for a configured-year shell and outside a shell", () => {
    const { unmount } = render(
      <ShellScopeProvider scope={undefined}>
        <PinnedLink href="/member/dashboard" />
      </ShellScopeProvider>,
    );
    expect(screen.getByRole("link")).toHaveAttribute("href", "/member/dashboard");
    unmount();
    render(<PinnedLink href="/member/dashboard" />);
    expect(screen.getByRole("link")).toHaveAttribute("href", "/member/dashboard");
  });
});
