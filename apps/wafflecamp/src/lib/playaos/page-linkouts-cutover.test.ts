// @vitest-environment node
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const legacy = vi.hoisted(() =>
  vi.fn(() => {
    throw new Error("LEGACY_PATH");
  }),
);
vi.mock("@/lib/supabase/server", () => ({ createClient: legacy, createServiceClient: legacy }));
vi.mock("@/lib/playaos/flag", () => ({ globalBackend: () => "playaos", resolveBackend: () => "playaos" }));
vi.mock("@/lib/playaos", () => ({ getPlayaos: legacy, getCurrentMember: legacy }));
vi.mock("@/lib/playaos/token", () => ({ getMemberToken: legacy }));
vi.mock("@/lib/errors/helpers", async (original) => ({
  ...(await original<typeof import("@/lib/errors/helpers")>()),
  requireAuth: legacy,
}));
vi.mock("@/components/page-header", () => ({ PageHeader: () => null }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));
const pageProps = {
  params: Promise.resolve({ id: "id", year: "2026", date: "2026-08-30" }),
  searchParams: Promise.resolve({}),
};
type PageModule = { default: (props: typeof pageProps) => unknown };
const cases: [() => Promise<PageModule>, string][] = [
  [() => import("@/app/(portal)/admin/applications/[id]/page"), "/admin/applications/id"],
  [() => import("@/app/(portal)/admin/bookkeeping/archive/page"), "/admin/bookkeeping/archive"],
  [() => import("@/app/(portal)/admin/bookkeeping/archive/[year]/page"), "/admin/bookkeeping/archive/2026"],
  [() => import("@/app/(portal)/admin/headcounts/page"), "/admin/headcounts"],
  [() => import("@/app/(portal)/admin/headcounts/[date]/page"), "/admin/headcounts/2026-08-30"],
  [() => import("@/app/(portal)/admin/headcounts/arrivals/page"), "/admin/headcounts/arrivals"],
  [() => import("@/app/(portal)/admin/headcounts/build-week/page"), "/admin/roster/build-week"],
  [() => import("@/app/(portal)/admin/headcounts/dietary/page"), "/admin/headcounts/dietary"],
  [() => import("@/app/(portal)/admin/headcounts/strike/page"), "/admin/roster/strike-crew"],
  [() => import("@/app/(portal)/admin/headcounts/tshirts/page"), "/admin/headcounts/tshirts"],
  [() => import("@/app/(portal)/admin/logistics/unsure-dates/page"), "/admin/logistics/unsure-dates"],
  [() => import("@/app/(portal)/member/referrals/page"), "/member/referrals"],
  [() => import("@/app/(portal)/member/directory/[id]/page"), "/member/directory/id"],
  [() => import("@/app/(portal)/member/playa/page"), "/member/playa"],
];
beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_PLAYAOS_ORG_SLUG", "wafflecamp");
  legacy.mockClear();
});
beforeAll(async () => {
  await Promise.all(cases.map(([load]) => load()));
}, 60000);
describe("verified portal-owned page destinations", () => {
  it.each(cases)("redirects to %s %s before legacy reads", async (load, path) => {
    const page = await load();
    await expect(page.default(pageProps)).rejects.toThrow(`REDIRECT:https://wafflecamp.playaos.app${path}`);
    expect(legacy).not.toHaveBeenCalled();
  });
});
