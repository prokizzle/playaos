import type { ReactElement } from "react";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { backend, createClient, createServiceClient, redirect, getProfileById } = vi.hoisted(() => ({
  backend: { value: "playaos" },
  createClient: vi.fn(),
  createServiceClient: vi.fn(),
  redirect: vi.fn((path: string) => {
    throw new Error(`redirect:${path}`);
  }),
  getProfileById: vi.fn(),
}));

vi.mock("@/lib/playaos/flag", () => ({ globalBackend: () => backend.value }));
vi.mock("@/lib/supabase/server", () => ({ createClient, createServiceClient }));
vi.mock("@/lib/queries", () => ({ getProfileById }));
vi.mock("next/navigation", () => ({ redirect }));
vi.mock("@/lib/errors/logger", () => ({ logError: vi.fn(), logWarning: vi.fn() }));
vi.mock("./actions", () => ({ sendMagicLink: vi.fn() }));
vi.mock("./application-wizard", () => ({ ApplicationWizard: () => null }));

import ApplyPage from "./page";
import ApplicationStatusPage from "./status/page";

beforeEach(() => {
  vi.clearAllMocks();
  createClient.mockResolvedValue({ auth: { getUser: vi.fn().mockResolvedValue({ data: { user: null } }) } });
});

describe("apply pages under PLAYAOS_BACKEND=playaos", () => {
  beforeEach(() => {
    backend.value = "playaos";
    vi.stubEnv("NEXT_PUBLIC_PLAYAOS_ORG_SLUG", "wafflecamp");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("/apply links out to the PlayaOS portal without touching legacy", async () => {
    await expect(ApplyPage()).rejects.toThrow("redirect:https://wafflecamp.playaos.app/apply");
    expect(createClient).not.toHaveBeenCalled();
    expect(createServiceClient).not.toHaveBeenCalled();
  });

  it("/apply/status links out to the PlayaOS portal without touching legacy", async () => {
    await expect(ApplicationStatusPage()).rejects.toThrow("redirect:https://wafflecamp.playaos.app/apply");
    expect(createClient).not.toHaveBeenCalled();
    expect(getProfileById).not.toHaveBeenCalled();
  });
});

describe("apply pages under PLAYAOS_BACKEND=legacy", () => {
  beforeEach(() => {
    backend.value = "legacy";
  });

  it("/apply runs the legacy session check and shows the signup gate", async () => {
    const element = (await ApplyPage()) as ReactElement;

    expect(element).toBeTruthy();
    expect(redirect).not.toHaveBeenCalled();
    expect(createClient).toHaveBeenCalled();
  });

  it("/apply/status runs the legacy session check", async () => {
    await expect(ApplicationStatusPage()).rejects.toThrow("redirect:/login");
    expect(createClient).toHaveBeenCalled();
  });
});
