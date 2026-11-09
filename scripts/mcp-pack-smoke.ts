/**
 * Drive the installed `playaos-mcp` CLI over stdio against a local Supabase database
 * (playa-0i3qp.11.2.51). Run by scripts/mcp-pack-smoke.sh, which builds, packs and installs the
 * tarball outside the repo first. Inside the repo, bare `@playa-os/*` imports resolve through the
 * workspace, so only an installed tarball shows what an npm user gets.
 *
 * Each newly bundled portal-data module gets a real tool call. A module the package cannot resolve
 * fails only when its tool runs, so starting the server proves nothing.
 *
 * Usage: node scripts/mcp-pack-smoke.ts <path to installed playaos-mcp>
 */
import postgres from "postgres";

import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";

const REQUEST_TIMEOUT_MS = 15_000;
const MODULE_FAILURE = /ERR_MODULE_NOT_FOUND|Cannot find (package|module)/;
/** Registered by the hosted MCP only; the stdio CLI must never list them (PORTAL_DATA_EXTERNAL). */
const HOSTED_ONLY_TOOLS = ["playaos_approve_member", "playaos_my_camps"];
const STDIO_TOOLS = [
  "playaos_update_application",
  "playaos_signup_shift",
  "playaos_list_groups",
  "playaos_create_group",
];

const bin = process.argv[2];
// biome-ignore lint/suspicious/noUndeclaredEnvVars: set by scripts/test-rls.sh to its local stack.
const databaseUrl = process.env.DATABASE_URL ?? "";
if (!bin) fail("Pass the installed playaos-mcp path");
const host = (() => {
  try {
    return new URL(databaseUrl).hostname;
  } catch {
    return "";
  }
})();
if (!["localhost", "127.0.0.1", "[::1]"].includes(host)) fail("DATABASE_URL must be an isolated local database");

function fail(message: string): never {
  process.stderr.write(`mcp pack smoke: ${message}\n`);
  process.exit(1);
}

const sql = postgres(databaseUrl, { max: 2, prepare: false });
const ids = { org: randomUUID(), leader: randomUUID(), applicant: randomUUID(), application: randomUUID() };
const rawKey = `pk_live_${randomBytes(24).toString("hex")}`;

async function seed() {
  await sql.begin(async (tx) => {
    await tx`INSERT INTO public.organizations (id, name, slug, preset)
      VALUES (${ids.org}, 'MCP Pack Smoke Camp', ${`mcp-pack-smoke-${ids.org}`}, 'theme_camp')`;
    for (const id of [ids.leader, ids.applicant]) {
      await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status)
        VALUES (${id}, ${ids.org}, ${id.slice(0, 8)}, 'member', 'active')`;
    }
    await tx`INSERT INTO public.applications (id, org_id, user_id, year, status)
      VALUES (${ids.application}, ${ids.org}, ${ids.applicant}, 2099, 'pending')`;
    const scopes = ["members:read", "members:write", "applications:write", "shifts:write"];
    await tx`INSERT INTO public.api_keys (org_id, key_hash, name, scopes)
      VALUES (${ids.org}, ${createHash("sha256").update(rawKey).digest("hex")}, 'mcp pack smoke', ${scopes})`;
  });
}

async function cleanup() {
  await sql.begin(async (tx) => {
    await tx`DELETE FROM public.member_group_members WHERE org_id = ${ids.org}`;
    await tx`DELETE FROM public.member_groups WHERE org_id = ${ids.org}`;
    await tx`DELETE FROM public.application_audit_logs WHERE org_id = ${ids.org}`;
    await tx`DELETE FROM public.applications WHERE org_id = ${ids.org}`;
    await tx`DELETE FROM public.api_keys WHERE org_id = ${ids.org}`;
    await tx`DELETE FROM public.profiles WHERE org_id = ${ids.org}`;
    await tx`DELETE FROM public.organizations WHERE id = ${ids.org}`;
  });
}

interface RpcResponse {
  id: number;
  result?: { tools?: { name: string }[]; isError?: boolean; content?: { text: string }[] };
  error?: { message: string };
}

/** A newline-delimited JSON-RPC client over the CLI's stdin and stdout. */
function connect(child: ChildProcessWithoutNullStreams) {
  const pending = new Map<number, (response: RpcResponse) => void>();
  let buffer = "";
  let nextId = 1;
  child.stdout.on("data", (chunk: Buffer) => {
    buffer += chunk.toString("utf8");
    for (let at = buffer.indexOf("\n"); at >= 0; at = buffer.indexOf("\n")) {
      const line = buffer.slice(0, at).trim();
      buffer = buffer.slice(at + 1);
      if (!line) continue;
      const message = JSON.parse(line) as RpcResponse;
      pending.get(message.id)?.(message);
      pending.delete(message.id);
    }
  });
  const send = (payload: object) => child.stdin.write(`${JSON.stringify(payload)}\n`);
  return {
    notify: (method: string) => send({ jsonrpc: "2.0", method }),
    request: (method: string, params: object) =>
      new Promise<RpcResponse>((resolve, reject) => {
        const id = nextId++;
        const timer = setTimeout(() => reject(new Error(`${method} timed out`)), REQUEST_TIMEOUT_MS);
        pending.set(id, (response) => {
          clearTimeout(timer);
          resolve(response);
        });
        send({ jsonrpc: "2.0", id, method, params });
      }),
  };
}

function toolText(response: RpcResponse): string {
  return response.result?.content?.map((part) => part.text).join("\n") ?? response.error?.message ?? "";
}

async function run() {
  const child = spawn(bin as string, [], {
    // Only what the CLI needs, so nothing from the workspace shell leaks in.
    env: {
      PATH: process.env.PATH ?? "",
      HOME: process.env.HOME ?? "",
      DATABASE_URL: databaseUrl,
      PLAYAOS_API_KEY: rawKey,
    },
    stdio: ["pipe", "pipe", "pipe"],
  });
  let stderr = "";
  child.stderr.on("data", (chunk: Buffer) => {
    stderr += chunk.toString("utf8");
  });
  // stdout and stderr are separate pipes: a tool's reply can arrive before the log line it wrote to
  // stderr. "close" fires only after the child's stdio streams have closed, so every stderr check
  // below waits for it.
  const closed = new Promise<void>((resolve) => child.once("close", () => resolve()));
  const rpc = connect(child);
  const problems: string[] = [];
  const call = async (name: string, args: object) => {
    const response = await rpc.request("tools/call", { name, arguments: args });
    if (MODULE_FAILURE.test(toolText(response))) problems.push(`${name}: ${toolText(response)}`);
    return response;
  };
  const expectSuccess = (name: string, response: RpcResponse) => {
    if (response.error || response.result?.isError) problems.push(`${name} failed: ${toolText(response)}`);
  };

  try {
    await rpc.request("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "mcp-pack-smoke", version: "0" },
    });
    rpc.notify("notifications/initialized");

    const listed = (await rpc.request("tools/list", {})).result?.tools?.map((tool) => tool.name) ?? [];
    for (const name of STDIO_TOOLS) if (!listed.includes(name)) problems.push(`tools/list is missing ${name}`);
    for (const name of HOSTED_ONLY_TOOLS)
      if (listed.includes(name)) problems.push(`tools/list has hosted-only ${name}`);

    // queries/member-groups-admin, read and write.
    expectSuccess("playaos_list_groups", await call("playaos_list_groups", {}));
    expectSuccess(
      "playaos_create_group",
      await call("playaos_create_group", { name: "Smoke Crew", leaderProfileId: ids.leader }),
    );

    // applications/event-write-lock and org/event-writable, on the stdio surface.
    expectSuccess(
      "playaos_update_application",
      await call("playaos_update_application", { applicationId: ids.application, status: "waitlisted" }),
    );
    const [application] = await sql<{ status: string }[]>`
      SELECT status FROM public.applications WHERE org_id = ${ids.org} AND id = ${ids.application}`;
    if (application?.status !== "waitlisted") problems.push(`application status is ${application?.status}`);

    // shifts/signup-guards. The org has no camp year, so the guard refuses with "No active camp
    // year". The sanitizer hides that from the reply, so the CLI's stderr log is the proof the
    // module loaded and ran its first query.
    const signup = await call("playaos_signup_shift", { shiftId: randomUUID(), memberId: ids.leader });
    if (!signup.result?.isError) problems.push("playaos_signup_shift unexpectedly succeeded");
  } finally {
    child.stdin.end();
    child.kill();
    await closed;
  }

  if (!stderr.includes("No active camp year")) problems.push("playaos_signup_shift never reached its guard");
  if (MODULE_FAILURE.test(stderr)) problems.push(`CLI stderr reports an unresolved module:\n${stderr}`);
  return problems;
}

await seed();
let problems: string[];
try {
  problems = await run();
} finally {
  await cleanup();
  await sql.end();
}
if (problems.length > 0) fail(`\n  ${problems.join("\n  ")}`);
process.stdout.write("mcp pack smoke: installed CLI listed and ran every bundled portal-data tool\n");
