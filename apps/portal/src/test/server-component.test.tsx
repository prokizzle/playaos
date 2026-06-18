// @vitest-environment jsdom
import type { ReactElement } from "react";

import { describe, expect, it } from "vitest";

import { renderServerComponent } from "./server-component";

describe("renderServerComponent", () => {
  it("awaits an async Server Component and renders its output", async () => {
    async function AsyncGreeting({ name }: { name: string }): Promise<ReactElement> {
      const greeting = await Promise.resolve(`Hello, ${name}`);
      return <div role="status">{greeting}</div>;
    }

    const view = await renderServerComponent(AsyncGreeting({ name: "Playa" }));

    // getByRole throws if absent, so this both finds and asserts.
    expect(view.getByRole("status").textContent).toBe("Hello, Playa");
  });

  it("passes a synchronous element through unchanged", async () => {
    const view = await renderServerComponent(<span role="note">sync</span>);

    expect(view.getByRole("note").textContent).toBe("sync");
  });
});
