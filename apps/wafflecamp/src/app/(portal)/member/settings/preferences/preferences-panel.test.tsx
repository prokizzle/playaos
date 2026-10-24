import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

const { save, load } = vi.hoisted(() => ({ save: vi.fn(), load: vi.fn() }));
vi.mock("../../profile/preferences-actions", () => ({ saveMemberPreferences: save, loadMemberPreferences: load }));

import { PreferencesPanel } from "./preferences-panel";

beforeEach(() => {
  save.mockReset();
  load.mockReset();
});
it("displays a serializable server validation failure without Next production error sanitization", async () => {
  save.mockResolvedValue({ success: false, error: "Consent update is unavailable", code: "VALIDATION" });
  render(<PreferencesPanel preferences={{ emailMarketingOptIn: false }} />);
  fireEvent.click(screen.getByRole("checkbox", { name: "Community Updates" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Consent update is unavailable");
  expect(screen.getByRole("checkbox", { name: "Community Updates" })).not.toBeDisabled();
  expect(load).not.toHaveBeenCalled();
});
it("uses successful read envelopes to remove revoked admin controls", async () => {
  save.mockResolvedValue({ success: true, data: undefined });
  load.mockResolvedValue({ success: true, data: { emailMarketingOptIn: false } });
  render(
    <PreferencesPanel
      preferences={{
        emailMarketingOptIn: false,
        adminNotifications: {
          applications: true,
          payments: true,
          shifts: true,
          logistics: true,
          shiftCoverageAlerts: false,
        },
      }}
    />,
  );
  fireEvent.click(screen.getByRole("checkbox", { name: "Applications" }));
  await screen.findByRole("status");
  expect(screen.queryByRole("checkbox", { name: "Applications" })).toBeNull();
});
