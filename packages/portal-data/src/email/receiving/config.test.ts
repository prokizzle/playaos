import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ org: vi.fn(), integration: vi.fn(), vault: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@playa-os/db", () => ({ getVaultSecret: mocks.vault }));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: { query: { organizations: { findFirst: mocks.org }, orgIntegrations: { findFirst: mocks.integration } } },
}));

import { PgDialect } from "drizzle-orm/pg-core";

import { type EmailIntegrationDatabase, loadEmailIntegration, loadReceivingContext } from "./config";

const id = "11111111-1111-4111-8111-111111111111";
const config = {
  enabled: true,
  provider: "ses",
  inboundDomain: "updates.example.com",
  integrationId: id,
  forwardingIntegrationId: id,
};
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("NEXT_PUBLIC_BASE_DOMAIN", "playaos.app");
  mocks.org.mockResolvedValue({ id, settings: { emailReceiving: config } });
  mocks.integration.mockResolvedValue({ id, provider: "ses", credentialsVaultId: id });
  mocks.vault.mockResolvedValue({ receiving: { region: "us-east-1" } });
});
describe("camp receiving configuration", () => {
  it("resolves integration and Vault through the caller's transaction instead of taking another pool connection", async () => {
    const findFirst = vi.fn().mockResolvedValue({ id, provider: "ses", credentialsVaultId: id });
    const tx = { query: { orgIntegrations: { findFirst } }, execute: vi.fn() };
    await loadEmailIntegration(id, id, tx as unknown as EmailIntegrationDatabase);
    expect(findFirst).toHaveBeenCalledOnce();
    expect(mocks.integration).not.toHaveBeenCalled();
    expect(mocks.vault).toHaveBeenCalledWith(id, { db: tx });
  });
  it("loads explicit camp-owned integration selection independently of outbound provider", async () => {
    const context = await loadReceivingContext("camp.playaos.app", "ses");
    expect(context.orgId).toBe(id);
    expect(context.config).toEqual(config);
    const where = new PgDialect().sqlToQuery(mocks.integration.mock.calls[0][0].where);
    expect(where.params).toEqual([id, id, "org", true]);
  });
  it.each(["playaos.app", "camp.attacker.example", "nested.camp.playaos.app"])(
    "rejects untrusted host %s",
    async (host) => {
      await expect(loadReceivingContext(host, "ses")).rejects.toMatchObject({ status: 503 });
      expect(mocks.vault).not.toHaveBeenCalled();
    },
  );
  it("does not use a different adapter or global credential when provider is unselected", async () => {
    await expect(loadReceivingContext("camp.playaos.app", "resend")).rejects.toMatchObject({ status: 403 });
    expect(mocks.vault).not.toHaveBeenCalled();
  });
  it("keeps receiving off until explicitly enabled", async () => {
    mocks.org.mockResolvedValue({ id, settings: { emailReceiving: { ...config, enabled: false } } });
    await expect(loadReceivingContext("camp.playaos.app", "ses")).rejects.toMatchObject({ status: 503 });
    expect(mocks.integration).not.toHaveBeenCalled();
  });
  it("fails closed for missing Vault credentials", async () => {
    mocks.vault.mockResolvedValue(null);
    await expect(loadReceivingContext("camp.playaos.app", "ses")).rejects.toMatchObject({ status: 503 });
  });
});
