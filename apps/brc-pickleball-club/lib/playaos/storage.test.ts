import { afterEach, expect, it, vi } from "vitest";
import { publicStorageHostname, publicStoragePhoto } from "./storage";
vi.mock("@sentry/nextjs", () => ({ withSentryConfig: (config: unknown) => config }));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

it("permits only the exact configured project's public objects", () => {
  const origin = "https://fixture.supabase.co";
  expect(publicStorageHostname(origin)).toBe("fixture.supabase.co");
  expect(publicStoragePhoto(`${origin}/storage/v1/object/public/avatars/member.png`, origin)).toBe(
    `${origin}/storage/v1/object/public/avatars/member.png`,
  );
  for (const source of [
    "https://other.supabase.co/storage/v1/object/public/avatars/member.png",
    `${origin}/storage/v1/object/sign/private/member.png`,
    "https://fixture.supabase.co.evil.test/storage/v1/object/public/member.png",
  ])
    expect(publicStoragePhoto(source, origin)).toBeNull();
});
it.each([
  "",
  "http://fixture.supabase.co",
  "https://*.supabase.co",
  "https://user:pass@fixture.supabase.co",
  "https://fixture.supabase.co/private",
  "not-a-url",
])("fails closed for invalid origin %s", (origin) => {
  expect(publicStorageHostname(origin)).toBeNull();
  expect(publicStoragePhoto("https://fixture.supabase.co/storage/v1/object/public/member.png", origin)).toBeNull();
  expect(publicStoragePhoto("/member.png", origin)).toBe("/member.png");
});
it.each([undefined, "https://fixture.supabase.co"])(
  "aligns Next's exact optimizer pattern with public configuration %s",
  async (origin) => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", origin);
    vi.resetModules();
    const { default: config } = await import("../../next.config");
    expect(config.images?.remotePatterns).toEqual(
      origin
        ? [{ protocol: "https", hostname: "fixture.supabase.co", port: "", pathname: "/storage/v1/object/public/**" }]
        : [],
    );
    expect(publicStoragePhoto("https://fixture.supabase.co/storage/v1/object/public/avatar.png")).toBe(
      origin ? "https://fixture.supabase.co/storage/v1/object/public/avatar.png" : null,
    );
  },
);
