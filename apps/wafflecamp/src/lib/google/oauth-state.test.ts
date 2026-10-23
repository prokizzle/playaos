import { beforeEach, describe, expect, it, vi } from "vitest";

import { ValidationError } from "@/lib/errors/errors";

import * as config from "./config";
import { buildSignedGoogleAuthUrl } from "./oauth-state";

vi.mock("./config", () => ({
  getGoogleAuthUrl: vi.fn(),
  signState: vi.fn(),
}));

describe("buildSignedGoogleAuthUrl", () => {
  const SIGNED_STATE = "signed-state-string";
  const FINAL_URL = "https://accounts.google.com/o/oauth2/v2/auth?state=signed-state-string";

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(config.signState).mockReturnValue(SIGNED_STATE);
    vi.mocked(config.getGoogleAuthUrl).mockReturnValue(FINAL_URL);
  });

  // Table covers the input shape variants the previous fast-check tests
  // explored (single/multiple/empty scopes, with/without query in returnUrl,
  // with/without includeGrantedScopes). Fixed inputs are deterministic, run
  // in <10ms, and make the assertion intent obvious to a reader.
  const cases: {
    name: string;
    userId: string;
    opts: Parameters<typeof buildSignedGoogleAuthUrl>[1];
  }[] = [
    // verifyState only treats relative returnUrls (starting with "/" but not
    // "//" or "/\") as safe; absolute URLs get rewritten to the default
    // settings page. Tests use relative paths to mirror real usage.
    {
      name: "single scope, no query, no includeGrantedScopes",
      userId: "user-1",
      opts: {
        scopes: ["https://www.googleapis.com/auth/calendar"],
        returnUrl: "/admin/settings/scheduling",
      },
    },
    {
      name: "multiple scopes",
      userId: "user-2",
      opts: {
        scopes: [
          "https://www.googleapis.com/auth/calendar",
          "https://www.googleapis.com/auth/contacts",
          "https://www.googleapis.com/auth/drive.metadata.readonly",
        ],
        returnUrl: "/admin/settings/integrations",
      },
    },
    {
      name: "returnUrl with query parameters",
      userId: "user-3",
      opts: {
        scopes: ["https://www.googleapis.com/auth/calendar.readonly"],
        returnUrl: "/admin/settings/scheduling?tab=calendar&foo=bar",
      },
    },
    {
      name: "empty scopes array",
      userId: "user-4",
      opts: {
        scopes: [],
        returnUrl: "/admin/settings/scheduling",
      },
    },
    {
      name: "empty returnUrl",
      userId: "user-5",
      opts: {
        scopes: ["https://www.googleapis.com/auth/calendar"],
        returnUrl: "",
      },
    },
    {
      name: "includeGrantedScopes true",
      userId: "user-6",
      opts: {
        scopes: ["https://www.googleapis.com/auth/calendar"],
        returnUrl: "/admin/settings/scheduling",
        includeGrantedScopes: true,
      },
    },
    {
      name: "includeGrantedScopes false",
      userId: "user-7",
      opts: {
        scopes: ["https://www.googleapis.com/auth/calendar"],
        returnUrl: "/admin/settings/scheduling",
        includeGrantedScopes: false,
      },
    },
  ];

  it.each(cases)("propagates state and forwards to getGoogleAuthUrl ($name)", ({ userId, opts }) => {
    const result = buildSignedGoogleAuthUrl(userId, opts);

    expect(result).toBe(FINAL_URL);
    expect(config.signState).toHaveBeenCalledWith({
      userId,
      returnUrl: opts.returnUrl,
      requestedScopes: opts.scopes,
    });
    expect(config.getGoogleAuthUrl).toHaveBeenCalledWith(SIGNED_STATE, opts.scopes, {
      includeGrantedScopes: opts.includeGrantedScopes,
    });
  });

  it("returns whatever getGoogleAuthUrl returns (no transformation)", () => {
    vi.mocked(config.getGoogleAuthUrl).mockReturnValue("https://different.example/auth");
    const result = buildSignedGoogleAuthUrl("user-X", {
      scopes: ["https://www.googleapis.com/auth/calendar"],
      returnUrl: "/admin/settings/scheduling",
    });
    expect(result).toBe("https://different.example/auth");
  });

  describe("scope allowlist validation", () => {
    it("accepts all scopes from the allowlist", () => {
      const allowedScopes = [
        "https://www.googleapis.com/auth/calendar.readonly",
        "https://www.googleapis.com/auth/calendar",
        "https://www.googleapis.com/auth/drive.metadata.readonly",
        "https://www.googleapis.com/auth/contacts",
      ];
      expect(() =>
        buildSignedGoogleAuthUrl("user-1", { scopes: allowedScopes, returnUrl: "/admin/settings/scheduling" }),
      ).not.toThrow();
    });

    it("throws ValidationError for an unknown scope", () => {
      expect(() =>
        buildSignedGoogleAuthUrl("user-1", {
          scopes: ["https://www.googleapis.com/auth/gmail.readonly"],
          returnUrl: "/admin/settings/scheduling",
        }),
      ).toThrow(ValidationError);
      expect(config.signState).not.toHaveBeenCalled();
      expect(config.getGoogleAuthUrl).not.toHaveBeenCalled();
    });

    it("throws ValidationError listing all unknown scopes in the message", () => {
      expect(() =>
        buildSignedGoogleAuthUrl("user-1", {
          scopes: [
            "https://www.googleapis.com/auth/calendar",
            "https://www.googleapis.com/auth/gmail.readonly",
            "https://www.googleapis.com/auth/spreadsheets",
          ],
          returnUrl: "/admin/settings/scheduling",
        }),
      ).toThrow(/gmail\.readonly.*spreadsheets|spreadsheets.*gmail\.readonly/);
      expect(config.signState).not.toHaveBeenCalled();
      expect(config.getGoogleAuthUrl).not.toHaveBeenCalled();
    });

    it("allows empty scopes array without throwing", () => {
      expect(() =>
        buildSignedGoogleAuthUrl("user-1", { scopes: [], returnUrl: "/admin/settings/scheduling" }),
      ).not.toThrow();
    });
  });
});
