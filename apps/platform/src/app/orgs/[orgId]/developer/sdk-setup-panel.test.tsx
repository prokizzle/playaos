import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { SdkConfig } from "./actions";
import { SdkSetupPanel } from "./sdk-setup-panel";

const ORG_ID = "00000000-0000-4000-8000-000000000010";

function baseConfig(overrides?: Partial<SdkConfig>): SdkConfig {
  return {
    orgId: ORG_ID,
    orgSlug: "demo-camp",
    clientId: "client_abc123",
    apiBaseUrl: "https://demo-camp.playaos.app",
    authBaseUrl: "https://auth.playaos.app",
    skillUrl: "https://playaos.app/skills/playaos-sdk-setup.md",
    hasConfidentialClient: false,
    confidentialClientId: null,
    ...overrides,
  };
}

function mockClipboard() {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText },
    configurable: true,
    writable: true,
  });
  return writeText;
}

describe("SdkSetupPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it("renders all six env var names", () => {
    render(<SdkSetupPanel config={baseConfig()} />);
    for (const name of [
      "PLAYAOS_API_KEY",
      "PLAYAOS_API_BASE_URL",
      "PLAYAOS_ORG_ID",
      "NEXT_PUBLIC_PLAYAOS_CLIENT_ID",
      "NEXT_PUBLIC_PLAYAOS_ORG_SLUG",
      "NEXT_PUBLIC_PLAYAOS_AUTH_BASE_URL",
    ]) {
      expect(screen.getAllByText(new RegExp(name)).length).toBeGreaterThan(0);
    }
  });

  it("renders the resolved config values", () => {
    render(<SdkSetupPanel config={baseConfig()} />);
    expect(screen.getAllByText(/https:\/\/demo-camp\.playaos\.app/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(new RegExp(ORG_ID)).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/client_abc123/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/demo-camp/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/https:\/\/auth\.playaos\.app/).length).toBeGreaterThan(0);
  });

  it("includes the skill url and all values in the AI-agent block", () => {
    render(<SdkSetupPanel config={baseConfig()} />);
    const aiBlock = screen.getByTestId("sdk-ai-block");
    expect(aiBlock.textContent).toContain("https://playaos.app/skills/playaos-sdk-setup.md");
    expect(aiBlock.textContent).toContain("https://demo-camp.playaos.app");
    expect(aiBlock.textContent).toContain(ORG_ID);
    expect(aiBlock.textContent).toContain("client_abc123");
    expect(aiBlock.textContent).toContain("demo-camp");
    expect(aiBlock.textContent).toContain("https://auth.playaos.app");
  });

  it("renders both copy buttons", () => {
    render(<SdkSetupPanel config={baseConfig()} />);
    expect(screen.getByRole("button", { name: /copy \.env/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /copy prompt/i })).toBeInTheDocument();
  });

  it("copies the full combined .env block to the clipboard", async () => {
    const writeText = mockClipboard();
    render(<SdkSetupPanel config={baseConfig()} />);

    fireEvent.click(screen.getByRole("button", { name: /copy \.env/i }));

    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    const copied = writeText.mock.calls[0]?.[0] as string;
    expect(copied).toContain("PLAYAOS_API_KEY=");
    expect(copied).toContain("PLAYAOS_API_BASE_URL=https://demo-camp.playaos.app");
    expect(copied).toContain(`PLAYAOS_ORG_ID=${ORG_ID}`);
    expect(copied).toContain("NEXT_PUBLIC_PLAYAOS_CLIENT_ID=client_abc123");
    expect(copied).toContain("NEXT_PUBLIC_PLAYAOS_ORG_SLUG=demo-camp");
    expect(copied).toContain("NEXT_PUBLIC_PLAYAOS_AUTH_BASE_URL=https://auth.playaos.app");
  });

  it("copies the AI-agent prompt block to the clipboard", async () => {
    const writeText = mockClipboard();
    render(<SdkSetupPanel config={baseConfig()} />);

    fireEvent.click(screen.getByRole("button", { name: /copy prompt/i }));

    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    const copied = writeText.mock.calls[0]?.[0] as string;
    expect(copied).toContain("https://playaos.app/skills/playaos-sdk-setup.md");
    expect(copied).toContain("@playaos/sdk");
    expect(copied).toContain("client_abc123");
  });

  it("shows a placeholder and integrations hint when clientId is null", () => {
    render(<SdkSetupPanel config={baseConfig({ clientId: null })} />);

    expect(screen.getAllByText(/provision the Camp portal OAuth client first/i).length).toBeGreaterThan(0);

    const link = screen.getByRole("link", { name: /provision.*camp portal oauth client/i });
    expect(link).toHaveAttribute("href", `/orgs/${ORG_ID}/integrations`);
  });

  it("uses the placeholder for the client id in the copied blocks when null", async () => {
    const writeText = mockClipboard();
    render(<SdkSetupPanel config={baseConfig({ clientId: null })} />);

    fireEvent.click(screen.getByRole("button", { name: /copy \.env/i }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    const copied = writeText.mock.calls[0]?.[0] as string;
    expect(copied).toContain("NEXT_PUBLIC_PLAYAOS_CLIENT_ID=<provision the Camp portal OAuth client first>");
  });
});
