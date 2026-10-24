import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

vi.mock("@/app/(portal)/member/profile/preferences-actions", () => ({ loadMemberPreferences: vi.fn() }));

import { CommunicationPreferences } from "./communication-preferences";

it("keeps an accessible consent toggle usable after an action rejects", async () => {
  const onToggle = vi.fn().mockRejectedValue(new Error("network unavailable"));
  render(<CommunicationPreferences emailMarketingOptIn={false} onToggle={onToggle} />);
  fireEvent.click(screen.getByRole("checkbox", { name: "Community Updates" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("network unavailable");
  expect(screen.getByRole("checkbox", { name: "Community Updates" })).not.toBeDisabled();
  expect(screen.getByRole("checkbox", { name: "Community Updates" })).not.toBeChecked();
});
