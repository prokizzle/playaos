import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockRefresh = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mockRefresh }) }));

import { ApiKeysPanel } from "./api-keys-panel";

const ORG_ID = "00000000-0000-4000-8000-000000000010";

function setup(overrides?: {
  keys?: Parameters<typeof ApiKeysPanel>[0]["keys"];
  sdkConfig?: Parameters<typeof ApiKeysPanel>[0]["sdkConfig"];
}) {
  const createKey = vi.fn().mockResolvedValue({ success: true, rawKey: "pk_live_secret123", id: "k1" });
  const revokeKey = vi.fn().mockResolvedValue({ success: true });
  render(
    <ApiKeysPanel
      orgId={ORG_ID}
      oauthClientsHref={`/orgs/${ORG_ID}/integrations`}
      keys={overrides?.keys ?? []}
      sdkConfig={overrides?.sdkConfig}
      mcpUrl="https://test-camp.playaos.app"
      availableScopes={["members:read", "applications:read"]}
      actions={{ createKey, revokeKey }}
    />,
  );
  return { createKey, revokeKey };
}

describe("ApiKeysPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("creates a key with the org id and reveals the raw key once", async () => {
    const { createKey } = setup();

    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Claude Desktop" } });
    fireEvent.click(screen.getByLabelText("members:read"));
    fireEvent.click(screen.getByRole("button", { name: /create key/i }));

    await waitFor(() => expect(createKey).toHaveBeenCalled());
    expect(createKey).toHaveBeenCalledWith({
      orgId: ORG_ID,
      name: "Claude Desktop",
      scopes: ["members:read"],
      expiresAt: null,
    });
    expect(await screen.findByText(/it will not be shown again/i)).toBeInTheDocument();
  });

  it("renders existing keys in the table", () => {
    setup({
      keys: [
        {
          id: "k1",
          name: "Existing",
          scopes: ["members:read"],
          lastUsedAt: null,
          expiresAt: null,
          createdAt: "2026-04-01T12:00:00.000Z",
        },
      ],
    });
    expect(screen.getByText("Existing")).toBeInTheDocument();
  });

  it("links to the OAuth clients page", () => {
    setup();
    const link = screen.getByRole("link", { name: /oauth clients/i });
    expect(link).toHaveAttribute("href", `/orgs/${ORG_ID}/integrations`);
  });

  it("revokes a key with the org id after confirmation", async () => {
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);
    const { revokeKey } = setup({
      keys: [
        {
          id: "k1",
          name: "Existing",
          scopes: ["members:read"],
          lastUsedAt: null,
          expiresAt: null,
          createdAt: null,
        },
      ],
    });

    fireEvent.click(screen.getByRole("button", { name: /revoke key existing/i }));
    await waitFor(() => expect(revokeKey).toHaveBeenCalledWith({ orgId: ORG_ID, keyId: "k1" }));
    confirmSpy.mockRestore();
  });
  it("fills setup with the newly created key and clears the setup when the key is dismissed", async () => {
    setup({
      sdkConfig: {
        orgId: ORG_ID,
        orgSlug: "camp",
        clientId: "public-client",
        confidentialClientId: null,
        hasConfidentialClient: false,
        apiBaseUrl: "https://api.playaos.app",
        embedBaseUrl: "https://camp.playaos.app",
        authBaseUrl: "https://auth.playaos.app",
        skillUrl: "https://playaos.app/skills/playaos-sdk-setup.md",
      },
    });
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Camp app" } });
    fireEvent.click(screen.getByLabelText("members:read"));
    fireEvent.click(screen.getByRole("button", { name: /create key/i }));
    await waitFor(() =>
      expect(screen.getByTestId("sdk-ai-block")).toHaveTextContent("PLAYAOS_API_KEY=pk_live_secret123"),
    );
    expect(mockRefresh).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.queryByTestId("sdk-ai-block")).not.toBeInTheDocument();
  });
});
