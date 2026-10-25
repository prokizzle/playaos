import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";
import GivebutterPage from "./page";
const m = vi.hoisted(() => ({ session: vi.fn(), campaigns: vi.fn(), codes: vi.fn() }));
vi.mock("@/lib/playaos/session", () => ({ getSession: m.session }));
vi.mock("./_components/DiscountCodeForm", () => ({ DiscountCodeForm: () => <p>Discount form</p> }));
vi.mock("./_components/TicketForm", () => ({ TicketForm: () => <p>Ticket form</p> }));
vi.mock("@playaos/ui", () => ({ PageHeader: ({ title }: { title: string }) => <h1>{title}</h1> }));
vi.mock("next/navigation", () => ({
  redirect: () => {
    throw new Error("REDIRECT");
  },
}));
beforeEach(() => {
  vi.resetAllMocks();
  m.session.mockResolvedValue({
    claims: { role: "admin" },
    client: { admin: { givebutter: { campaigns: { list: m.campaigns, discountCodes: { list: m.codes } } } } },
  });
});
it("keeps missing provider or read failures distinct from configured empty campaigns", async () => {
  m.campaigns.mockRejectedValue(new Error("503"));
  const html = renderToStaticMarkup(await GivebutterPage());
  expect(html).toContain("campaigns are unavailable");
  expect(html).not.toContain("No Givebutter campaigns");
  m.campaigns.mockResolvedValue([]);
  expect(renderToStaticMarkup(await GivebutterPage())).toContain("No Givebutter campaigns configured");
});
it("validates unknown provider data and preserves separate discount failure", async () => {
  m.campaigns.mockResolvedValue([{ id: 1, title: "Camp dues" }]);
  m.codes.mockRejectedValue(new Error("503"));
  const html = renderToStaticMarkup(await GivebutterPage());
  expect(html).toContain("Camp dues");
  expect(html).toContain("Discount codes are unavailable");
  expect(html).not.toContain("No discount codes");
  m.campaigns.mockResolvedValue([{ id: "invalid" }]);
  expect(renderToStaticMarkup(await GivebutterPage())).toContain("campaigns are unavailable");
});
it("does not invoke provider APIs for a nonadministrator", async () => {
  m.session.mockResolvedValue({ claims: { role: "member" } });
  await expect(GivebutterPage()).rejects.toThrow("REDIRECT");
  expect(m.campaigns).not.toHaveBeenCalled();
});

it("normalizes numeric-string provider campaign IDs before rendering and reading their codes", async () => {
  m.campaigns.mockResolvedValue([
    { id: "123", title: "Provider string ID" },
    { id: 456, title: "Provider number ID" },
  ]);
  m.codes.mockResolvedValue([]);
  const html = renderToStaticMarkup(await GivebutterPage());
  expect(html).toContain("Provider string ID");
  expect(html).toContain("Provider number ID");
  expect(html).not.toContain("campaigns are unavailable");
  expect(m.codes).toHaveBeenCalledWith(123);
  expect(m.codes).toHaveBeenCalledWith(456);
});
it.each(["", "invalid", "1.5", "-1", "Infinity", "9007199254740993"])(
  "rejects invalid provider campaign IDs (%s)",
  async (id) => {
    m.campaigns.mockResolvedValue([{ id, title: "Invalid campaign" }]);
    expect(renderToStaticMarkup(await GivebutterPage())).toContain("campaigns are unavailable");
    expect(m.codes).not.toHaveBeenCalled();
  },
);
