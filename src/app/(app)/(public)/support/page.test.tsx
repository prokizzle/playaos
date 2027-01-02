// @vitest-environment jsdom

import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("./actions", () => ({ submitSupportRequest: vi.fn() }));

import SupportPage from "./page";

const campField = async (camp?: string | string[]) => {
  const { container } = render(await SupportPage({ searchParams: Promise.resolve({ camp }) }));
  return container.querySelector<HTMLInputElement>('input[name="camp"]')?.value;
};

describe("/support", () => {
  it("passes ?camp= through to the form", async () => {
    expect(await campField("dusty-llamas")).toBe("dusty-llamas");
  });

  it.each([[undefined], ["Not A Slug"], ["a".repeat(31)], [["a", "b"]]])("omits %j", async (camp) => {
    expect(await campField(camp)).toBeUndefined();
  });
});
