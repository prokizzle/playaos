import { ValidationError } from "@playa-os/portal-infra/errors/errors";
import { describe, expect, it } from "vitest";

import { parseEventFormPatch } from "./event-form-input";

describe("parseEventFormPatch", () => {
  it("leaves fields the form did not send out of the patch, even when sent as undefined", () => {
    const patch = parseEventFormPatch({ name: "Renamed", capacity: undefined, registrationMode: undefined });
    expect(patch).toEqual({ name: "Renamed" });
    expect(Object.keys(patch)).toEqual(["name"]);
  });

  it("keeps an emptied field as null so it clears", () => {
    expect(parseEventFormPatch({ location: "", capacity: "" })).toEqual({ location: null, capacity: null });
  });

  it("rejects a capacity beyond the int4 column as a capacity field error", () => {
    expect(parseEventFormPatch({ capacity: "2147483647" })).toEqual({ capacity: 2_147_483_647 });
    let error: unknown;
    try {
      parseEventFormPatch({ capacity: "2147483648" });
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(ValidationError);
    expect((error as ValidationError).fields).toEqual({ capacity: expect.any(String) });
  });
});
