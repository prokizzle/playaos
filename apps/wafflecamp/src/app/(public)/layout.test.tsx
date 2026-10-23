import { createElement, type ImgHTMLAttributes } from "react";

import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockGetUser, mockCreateClient, mockGetCurrentMember } = vi.hoisted(() => ({
  mockGetUser: vi.fn(),
  mockCreateClient: vi.fn(),
  mockGetCurrentMember: vi.fn(),
}));

const backendFlag = vi.hoisted(() => ({ backend: "legacy" as "legacy" | "playaos" }));
vi.mock("@/lib/playaos/flag", () => ({ globalBackend: () => backendFlag.backend }));
vi.mock("@/lib/playaos/current-member", () => ({ getCurrentMember: mockGetCurrentMember }));

vi.mock("next/image", () => ({
  default: (props: ImgHTMLAttributes<HTMLImageElement>) => createElement("img", { ...props, alt: props.alt ?? "" }),
}));

vi.mock("@/components/user-menu", () => ({
  UserMenu: ({ email, name, backend }: { email: string; name: string; backend?: string }) => (
    <div data-testid="user-menu" data-backend={backend}>
      {name}
      {email}
    </div>
  ),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: mockCreateClient,
}));

function legacyClient() {
  return {
    auth: {
      getUser: mockGetUser,
    },
    from: vi.fn(() => ({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          single: vi.fn(async () => ({ data: null })),
        })),
      })),
    })),
  };
}

import PublicLayout from "./layout";

describe("PublicLayout", () => {
  beforeEach(() => {
    backendFlag.backend = "legacy";
    mockGetUser.mockReset();
    mockGetUser.mockResolvedValue({ data: { user: null } });
    mockCreateClient.mockReset();
    mockCreateClient.mockImplementation(async () => legacyClient());
    mockGetCurrentMember.mockReset();
  });

  it("includes the public support link in the footer", async () => {
    render(await PublicLayout({ children: <p>Public content</p> }));

    expect(screen.getByText("Public content")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Support" })).toHaveAttribute("href", "/support");
  });

  it("under playaos, shows the PlayaOS member with PlayaOS sign-out and never reads the legacy session", async () => {
    backendFlag.backend = "playaos";
    mockGetCurrentMember.mockResolvedValue({
      id: "m1",
      email: "ada@example.com",
      name: "Ada",
      role: "member",
      adminRoles: [],
      isDeveloper: false,
      profilePhotoPath: null,
    });

    render(await PublicLayout({ children: <p>Public content</p> }));

    expect(screen.getByTestId("user-menu")).toHaveAttribute("data-backend", "playaos");
    expect(screen.getByText(/ada@example.com/)).toBeInTheDocument();
    expect(mockCreateClient).not.toHaveBeenCalled();
  });
});
