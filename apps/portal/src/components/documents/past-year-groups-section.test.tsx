import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { PastYearGroupsSection } from "./past-year-groups-section";
import type { PastYearGroup } from "./types";

const doc = (id: string, eventName: string | null, eventId: string | null = eventName) => ({
  id,
  name: `Doc ${id}`,
  description: null,
  file_path: `${id}.pdf`,
  external_url: null as string | null,
  content: null,
  event_id: eventId,
  event_name: eventName,
});

function renderGroups(groups: PastYearGroup[], onPreview = vi.fn()) {
  render(<PastYearGroupsSection groups={groups} open onToggle={vi.fn()} onView={vi.fn()} onPreview={onPreview} />);
}

it("lists one past event's resources under its year with no sub-heading (playa-0i3qp.11.2.68)", () => {
  renderGroups([{ year: 2026, documents: [doc("a", "Burn"), doc("b", "Burn")] }]);
  expect(screen.getByRole("heading", { level: 3, name: "2026" })).toBeTruthy();
  expect(screen.queryByRole("heading", { level: 4 })).toBeNull();
  expect(screen.getByText("Doc a")).toBeTruthy();
});

it("heads each source when two events, or an event and annual resources, share a year", () => {
  renderGroups([{ year: 2026, documents: [doc("a", null), doc("b", "Main burn"), doc("c", "Spring burn")] }]);
  expect(screen.getAllByRole("heading", { level: 4 }).map((heading) => heading.textContent)).toEqual([
    "General",
    "Main burn",
    "Spring burn",
  ]);
});

it("keeps two same-named events of a year apart, heading each by its name", () => {
  renderGroups([{ year: 2026, documents: [doc("a", "Burn", "ev-1"), doc("b", "Burn", "ev-2")] }]);
  expect(screen.getAllByRole("heading", { level: 4 }).map((heading) => heading.textContent)).toEqual(["Burn", "Burn"]);
});

it("opens a content-only past resource read-only, rendered in its year", () => {
  const onPreview = vi.fn();
  const body = { title: "Rules", sections: [] };
  renderGroups([{ year: 2025, documents: [{ ...doc("c", "Burn"), file_path: null, content: body }] }], onPreview);
  fireEvent.click(screen.getByRole("button", { name: /view/i }));
  expect(onPreview).toHaveBeenCalledWith(
    expect.objectContaining({ id: "c", content: body, is_signed: false, waiver_year: 2025 }),
  );
});

it("opens a link-only past resource in a new tab, as the hub does", () => {
  const url = "https://example.org/camp-guide";
  renderGroups([{ year: 2025, documents: [{ ...doc("l", "Burn"), file_path: null, external_url: url }] }]);
  const link = screen.getByRole("link", { name: /open/i });
  expect(link.getAttribute("href")).toBe(url);
  expect(link.getAttribute("target")).toBe("_blank");
  expect(link.getAttribute("rel")).toBe("noopener noreferrer");
  expect(screen.queryByRole("button", { name: /view/i })).toBeNull();
});

it.each(["javascript:alert(1)", "data:text/html,<p>x</p>", "/relative/path", "not a url"])(
  "renders no link for a past resource URL that is not http(s): %s",
  (url) => {
    renderGroups([{ year: 2025, documents: [{ ...doc("x", "Burn"), file_path: null, external_url: url }] }]);
    expect(screen.queryByRole("link")).toBeNull();
  },
);
