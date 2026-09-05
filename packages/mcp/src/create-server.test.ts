import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockRegisterTools, mockRegisterResources, mockRegisterPublicTools } = vi.hoisted(() => ({
  mockRegisterTools: vi.fn(),
  mockRegisterResources: vi.fn(),
  mockRegisterPublicTools: vi.fn(),
}));

vi.mock("./tools/index.js", () => ({
  registerTools: (...args: unknown[]) => mockRegisterTools(...args),
}));

vi.mock("./resources/index.js", () => ({
  registerResources: (...args: unknown[]) => mockRegisterResources(...args),
}));

vi.mock("./tools/public.js", () => ({
  registerPublicTools: (...args: unknown[]) => mockRegisterPublicTools(...args),
}));

import { createServer } from "./index.js";

describe("createServer", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("publicOnly registers gift-layer tools and skips camp-admin surfaces", () => {
    const server = createServer({ publicOnly: true });

    expect(mockRegisterPublicTools).toHaveBeenCalledOnce();
    expect(mockRegisterPublicTools).toHaveBeenCalledWith(server);
    expect(mockRegisterTools).not.toHaveBeenCalled();
    expect(mockRegisterResources).not.toHaveBeenCalled();
  });

  it("default mode registers private tools and resources, not the public-only shortcut", () => {
    const server = createServer();

    expect(mockRegisterTools).toHaveBeenCalledOnce();
    expect(mockRegisterTools).toHaveBeenCalledWith(server);
    expect(mockRegisterResources).toHaveBeenCalledOnce();
    expect(mockRegisterResources).toHaveBeenCalledWith(server);
    expect(mockRegisterPublicTools).not.toHaveBeenCalled();
  });
});
