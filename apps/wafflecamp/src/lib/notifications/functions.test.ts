import { describe, expect, it } from "vitest";

import { EXPO_PUSH_FUNCTION_NAME, getExpoPushFunctionUrl } from "./functions";
import { readFileSync } from "node:fs";
import path from "node:path";

describe("notification edge function configuration", () => {
  it("builds the expected Expo edge function URL", () => {
    expect(getExpoPushFunctionUrl("https://example.supabase.co")).toBe(
      "https://example.supabase.co/functions/v1/send-expo-notification",
    );
  });

  it("registers the Expo push function in Supabase config", () => {
    const configPath = path.join(process.cwd(), "supabase", "config.toml");
    const config = readFileSync(configPath, "utf8").replace(/\r\n/g, "\n");
    const functionsSectionMatch = config.match(/^\[functions\]\s*\n([\s\S]*?)(?=^\[|$)/m);

    expect(functionsSectionMatch?.[1]).toMatch(
      new RegExp(`^\\s*${EXPO_PUSH_FUNCTION_NAME}\\s*=\\s*\\{\\s*\\}\\s*$`, "m"),
    );
  });
});
