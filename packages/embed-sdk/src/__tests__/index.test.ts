// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { PlayaosElement } from "../index";

// Importing the entry point must self-register the custom elements as a
// top-level side effect — that's what makes the classic-script CDN build
// (dist/sdk.global.js loaded via <script src>) work without any init call.
describe("embed SDK entry point", () => {
  const TAGS = ["playaos-dues", "playaos-directory", "playaos-apply"];

  it("registers every widget custom element on import", () => {
    for (const tag of TAGS) {
      expect(customElements.get(tag), `${tag} should be registered`).toBeDefined();
    }
  });

  it("registered widgets derive from PlayaosElement", () => {
    for (const tag of TAGS) {
      const ctor = customElements.get(tag);
      expect(ctor).toBeDefined();
      if (ctor) {
        expect(ctor.prototype instanceof PlayaosElement).toBe(true);
      }
    }
  });
});
