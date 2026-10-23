// @vitest-environment node

import ts from "typescript";
import { describe, expect, it, vi } from "vitest";

import { legacyFunctionPausedResponse } from "../../supabase/functions/_shared/legacy-function-paused";
import { legacyWriteFreezeResponse } from "../../supabase/functions/_shared/legacy-write-freeze";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";

const PAUSED_FUNCTIONS = ["send-push-notification", "send-onesignal-notification", "transfer-signed-pdfs"];

const FUNCTIONS = [
  "delete-account",
  "sync-burn-data",
  "email-drain",
  "photo-export-drain",
  "givebutter-queue-consumer",
  "send-expo-notification",
];

/** Execute the real registered handler, replacing network SDK imports with tripwires. */
function loadHandler(name: string, frozen: string | undefined) {
  const source = readFileSync(join(process.cwd(), "supabase/functions", name, "index.ts"), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  });
  const createClient = vi.fn(() => {
    throw new Error("Privileged client reached");
  });
  const fetch = vi.fn(() => {
    throw new Error("External request reached");
  });
  const env: Record<string, string | undefined> = {
    LEGACY_WRITE_FREEZE: frozen,
    SUPABASE_URL: "http://127.0.0.1:58921",
    SUPABASE_ANON_KEY: "anon-test",
    SUPABASE_SERVICE_ROLE_KEY: "service-test",
    CRON_SECRET: "service-test",
    SYNC_CRON_SECRET: "service-test",
    BURNING_MAN_API_KEY: "burn-test",
    RESEND_API_KEY: "resend-test",
  };
  let handler: ((request: Request) => Promise<Response>) | undefined;
  const serve = (fn: (request: Request) => Promise<Response>) => {
    handler = fn;
  };
  runInNewContext(compiled.outputText, {
    exports: {},
    require: (specifier: string) => {
      if (specifier.includes("supabase-js")) return { createClient };
      if (specifier.includes("http/server.ts")) return { serve };
      if (specifier.endsWith("/legacy-write-freeze.ts")) return { legacyWriteFreezeResponse };
      if (specifier.endsWith("/legacy-function-paused.ts")) return { legacyFunctionPausedResponse };
      if (specifier.endsWith("/member-photo-export.ts")) return {};
      if (specifier.endsWith("/diff.ts")) return {};
      throw new Error(`Unexpected Edge dependency: ${specifier}`);
    },
    serve,
    Deno: { serve, env: { get: (key: string) => env[key] } },
    createClient,
    fetch,
    legacyWriteFreezeResponse,
    Response,
    TextEncoder,
    console: { ...console, error: vi.fn() },
  });
  if (!handler) throw new Error(`No handler registered by ${name}`);
  return { handler, createClient, fetch };
}

function request(name: string, method?: string) {
  return new Request(`http://127.0.0.1/functions/v1/${name}`, {
    method: method ?? (name === "delete-account" ? "DELETE" : "POST"),
    headers: { Authorization: "Bearer service-test", "Content-Type": "application/json" },
    body: ["GET", "HEAD", "OPTIONS"].includes(method ?? "")
      ? undefined
      : JSON.stringify({ title: "test", body: "test", category: "test", role: "all" }),
  });
}

describe("privileged Edge Function freeze", () => {
  it.each(FUNCTIONS)("%s refuses before any SDK client, queue or external request", async (name) => {
    const { handler, createClient, fetch } = loadHandler(name, "true");
    const response = await handler(request(name));
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ success: false, code: "LEGACY_WRITE_FREEZE" });
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.get("Retry-After")).toBe("3600");
    expect(createClient).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    if (["delete-account", "sync-burn-data", "send-expo-notification"].includes(name)) {
      expect(response.headers.get("Access-Control-Allow-Origin")).toBe("*");
    }
  });

  it.each(FUNCTIONS)("%s resumes its original handler when disabled", async (name) => {
    const { handler, createClient, fetch } = loadHandler(name, undefined);
    await handler(request(name)).catch(() => undefined);
    expect(createClient).toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each(
    FUNCTIONS.filter((name) => name !== "givebutter-queue-consumer"),
  )("%s keeps preflight available during freeze", async (name) => {
    const { handler, createClient, fetch } = loadHandler(name, "true");
    const response = await handler(request(name, "OPTIONS"));
    expect(response.status).toBe(200);
    expect(createClient).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([undefined, "", "false", "TRUE"])("is default-off for %s", (value) => {
    expect(legacyWriteFreezeResponse(value)).toBeNull();
  });
});

describe("retired deployment quarantine", () => {
  it.each(
    PAUSED_FUNCTIONS,
  )("%s pauses all old mutation paths before reading payloads or creating clients", async (name) => {
    for (const method of ["GET", "POST", "DELETE"]) {
      const { handler, createClient, fetch } = loadHandler(name, "true");
      const req = request(name, method);
      const readBody = vi.spyOn(req, "json");
      const response = await handler(req);
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({
        success: false,
        error: "This legacy service is paused.",
        code: "LEGACY_FUNCTION_PAUSED",
      });
      expect(response.headers.get("Cache-Control")).toBe("no-store");
      expect(response.headers.get("Retry-After")).toBe("3600");
      expect(response.headers.get("Access-Control-Allow-Origin")).toBe("*");
      expect(readBody).not.toHaveBeenCalled();
      expect(createClient).not.toHaveBeenCalled();
      expect(fetch).not.toHaveBeenCalled();
    }
  });

  it.each(PAUSED_FUNCTIONS)("%s stays paused when the migration flag is cleared", async (name) => {
    const { handler, createClient, fetch } = loadHandler(name, undefined);
    expect((await handler(request(name))).status).toBe(503);
    expect(createClient).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each(PAUSED_FUNCTIONS)("%s preserves preflight without starting work", async (name) => {
    const { handler, createClient, fetch } = loadHandler(name, undefined);
    const response = await handler(request(name, "OPTIONS"));
    expect(response.status).toBe(200);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(createClient).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });
});
