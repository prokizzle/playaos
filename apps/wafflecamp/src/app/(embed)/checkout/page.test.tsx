import { isValidElement, type ReactElement, type ReactNode } from "react";

import { afterEach, describe, expect, it, vi } from "vitest";

const backendFlag = vi.hoisted(() => ({ backend: "legacy" as "legacy" | "playaos" }));
vi.mock("@/lib/playaos/flag", () => ({ globalBackend: () => backendFlag.backend }));
vi.mock("./checkout-embed", () => ({ CheckoutEmbed: () => null }));

import { CheckoutEmbed } from "./checkout-embed";
import CheckoutEmbedPage from "./page";

function embedProps(): Record<string, unknown> | undefined {
  const page = CheckoutEmbedPage();
  const child = isValidElement<{ children?: ReactNode }>(page) ? page.props.children : null;
  return isValidElement(child) && child.type === CheckoutEmbed
    ? (child as ReactElement<Record<string, unknown>>).props
    : undefined;
}

describe("CheckoutEmbedPage", () => {
  afterEach(() => {
    backendFlag.backend = "legacy";
  });

  it("legacy: passes the legacy backend to the Givebutter embed", () => {
    expect(embedProps()).toEqual({ backend: "legacy" });
  });

  it("playaos: passes the playaos backend so the widget refuses the legacy lookup", () => {
    backendFlag.backend = "playaos";
    expect(embedProps()).toEqual({ backend: "playaos" });
  });
});
