import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";
import SettingsPage from "./page";
const { read, guard } = vi.hoisted(() => ({ read: vi.fn(), guard: vi.fn() }));
vi.mock("@/lib/playaos/admin-operations", () => ({ requireOperationsAdmin: guard }));
vi.mock("@/lib/playaos/admin-context", () => ({ readAdminCamp: read }));
vi.mock("@playaos/ui", () => ({ PageHeader: () => null }));
vi.mock("./_components/OrgSettingsForm", () => ({
  OrgSettingsForm: ({ defaults }: { defaults: { tagline: string; description: string } }) => (
    <form>
      <input name="tagline" defaultValue={defaults.tagline} />
      <textarea name="description" defaultValue={defaults.description} />
    </form>
  ),
}));
beforeEach(() => {
  read.mockReset();
  guard.mockReset().mockResolvedValue({ claims: { orgId: "camp" } });
});
it("reads back canonical saved branding rather than stale settings", async () => {
  read.mockResolvedValue({
    name: "Camp",
    tagline: "Saved tagline",
    description: "Saved description",
    logoUrl: null,
    settings: { tagline: "Stale", description: "Stale" },
  });
  const html = renderToStaticMarkup(await SettingsPage());
  expect(html).toContain('value="Saved tagline"');
  expect(html).toContain("Saved description</textarea>");
  expect(html).not.toContain("Stale");
});
it("preserves explicit clears as editable blanks", async () => {
  read.mockResolvedValue({
    name: "Camp",
    tagline: null,
    description: null,
    logoUrl: null,
    settings: { tagline: "Stale" },
  });
  const html = renderToStaticMarkup(await SettingsPage());
  expect(html).toContain("<form>");
  expect(html).toContain('value=""');
  expect(html).not.toContain("Stale");
});
it("does not invent blank editable fields when an older API omits branding", async () => {
  read.mockResolvedValue({ name: "Camp", settings: { tagline: "Stale" } });
  const html = renderToStaticMarkup(await SettingsPage());
  expect(html).toContain("Settings are read-only");
  expect(html).not.toContain("<form>");
});
it("does not turn a failed read into an empty form", async () => {
  read.mockRejectedValue(new Error("Unavailable"));
  const html = renderToStaticMarkup(await SettingsPage());
  expect(html).toContain("Settings are read-only");
  expect(html).not.toContain("<form>");
});

it("propagates identity guard errors before any resource read", async () => {
  guard.mockRejectedValue(new Error("Identity unavailable"));
  await expect(SettingsPage()).rejects.toThrow("Identity unavailable");
  expect(read).not.toHaveBeenCalled();
});
