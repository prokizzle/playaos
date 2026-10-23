import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const search = vi.hoisted(() => ({ params: new URLSearchParams() }));
vi.mock("next/navigation", () => ({ useSearchParams: () => search.params }));

import { PlayaosLoginContent } from "./playaos-login-content";

afterEach(() => {
  search.params = new URLSearchParams();
  document.cookie = "auth_redirect=; path=/; max-age=0";
});

describe("PlayaosLoginContent", () => {
  it("offers a single PlayaOS sign-in action", () => {
    render(<PlayaosLoginContent brandTitle="Waffles & House" />);

    expect(screen.getByRole("link", { name: "Sign in with PlayaOS" })).toHaveAttribute("href", "/auth/playaos/start");
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("carries a relative ?redirect= through as next", () => {
    search.params = new URLSearchParams({ redirect: "/admin/members?tab=1" });
    render(<PlayaosLoginContent brandTitle="Waffles & House" />);

    expect(screen.getByRole("link", { name: "Sign in with PlayaOS" })).toHaveAttribute(
      "href",
      `/auth/playaos/start?next=${encodeURIComponent("/admin/members?tab=1")}`,
    );
  });

  it("stores a cross-app redirect in the auth_redirect cookie instead", () => {
    search.params = new URLSearchParams({ redirect: "https://camp-list.example.com/x" });
    render(<PlayaosLoginContent brandTitle="Waffles & House" />);

    expect(screen.getByRole("link", { name: "Sign in with PlayaOS" })).toHaveAttribute("href", "/auth/playaos/start");
    expect(document.cookie).toContain(`auth_redirect=${encodeURIComponent("https://camp-list.example.com/x")}`);
  });

  it("explains a declined consent", () => {
    search.params = new URLSearchParams({ error: "access_denied" });
    render(<PlayaosLoginContent brandTitle="Waffles & House" />);

    expect(screen.getByRole("alert")).toHaveTextContent(/cancelled/i);
  });
});
