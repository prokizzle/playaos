import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { ShelterNameInput } from "./shelter-name-input";

const base = { id: "name", value: "", onChange: vi.fn(), shelterType: "tent", firstName: "Camper" };
beforeEach(() => vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false })));
afterEach(() => vi.unstubAllGlobals());
it("hides name generation when no host action is supplied", () => {
  render(<ShelterNameInput {...base} />);
  expect(screen.queryByRole("button", { name: /generate a fun name/i })).toBeNull();
});
it("uses the injected generator without a host-relative fetch", async () => {
  const generateName = vi.fn().mockResolvedValue({ success: true, data: { name: "Dust Haven" } });
  const onChange = vi.fn();
  render(<ShelterNameInput {...base} onChange={onChange} generateName={generateName} />);
  fireEvent.click(screen.getByRole("button", { name: /generate a fun name/i }));
  await waitFor(() => expect(onChange).toHaveBeenCalledWith("Dust Haven"));
  expect(generateName).toHaveBeenCalledWith({ shelterType: "tent", firstName: "Camper" });
  expect(fetch).not.toHaveBeenCalled();
});
it("displays generator failures", async () => {
  render(
    <ShelterNameInput {...base} generateName={async () => ({ success: false, error: "Generator unavailable" })} />,
  );
  fireEvent.click(screen.getByRole("button", { name: /generate a fun name/i }));
  await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Generator unavailable"));
});
