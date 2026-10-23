/** Real Auth/REST/Storage probes. Only a fresh, explicitly named local disposable stack is accepted. */

import { createClient } from "@supabase/supabase-js";

import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";

async function main() {
  const index = process.argv.indexOf("--workdir");
  assert(index >= 0 && process.argv[index + 1], "Pass --workdir for a disposable local Supabase project");
  const workdir = resolve(process.argv[index + 1]);
  const config = readFileSync(join(workdir, "supabase/config.toml"), "utf8");
  const project = config.match(/^project_id\s*=\s*"(waffles-write-freeze-[a-z0-9-]+)"/m)?.[1];
  assert(project, "Refusing a project outside the waffles-write-freeze-* test namespace");
  const status = JSON.parse(
    execFileSync("supabase", ["status", "--workdir", workdir, "--output", "json"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }),
  );
  const origin = new URL(status.API_URL);
  assert(origin.protocol === "http:" && ["localhost", "127.0.0.1"].includes(origin.hostname), "Local HTTP only");
  const container = `supabase_db_${project}`;
  function sql(statement: string, user = "postgres") {
    return execFileSync(
      "docker",
      [
        "exec",
        "-e",
        "PGPASSWORD=postgres",
        container,
        "psql",
        "-h",
        "127.0.0.1",
        "-U",
        user,
        "-d",
        "postgres",
        "-At",
        "-v",
        "ON_ERROR_STOP=1",
        "-c",
        statement,
      ],
      { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 15000 },
    ).trim();
  }
  assert.equal(sql("SELECT count(*) FROM auth.users"), "0", "Refusing an Auth database containing existing accounts");
  assert.equal(sql("SELECT count(*) FROM storage.buckets"), "0", "Refusing existing storage buckets");
  assert.equal(
    sql("SELECT enabled FROM waffles_maintenance.write_freeze"),
    "f",
    "Start with the reviewed migration default",
  );

  const options = { auth: { persistSession: false, autoRefreshToken: false } };
  const admin = createClient(status.API_URL, status.SERVICE_ROLE_KEY, options);
  const member = createClient(status.API_URL, status.ANON_KEY, options);
  const anonymous = createClient(status.API_URL, status.ANON_KEY, options);
  const bucket = `freeze-${randomUUID()}`;
  const email = `freeze-${randomUUID()}@example.test`;
  const password = `${randomUUID()}aA1!`;
  const checks: string[] = [];
  let userId: string | undefined;
  function passed(name: string) {
    checks.push(name);
  }
  function freeze(enabled: boolean) {
    assert.equal(sql(`SELECT waffles_maintenance.set_write_freeze(${enabled})`), enabled ? "t" : "f");
  }

  sql(`CREATE TABLE public.freeze_http_probe (id integer PRIMARY KEY, owner_id uuid, value integer NOT NULL);
    ALTER TABLE public.freeze_http_probe ENABLE ROW LEVEL SECURITY;
    CREATE POLICY own_probe ON public.freeze_http_probe TO authenticated USING (owner_id = auth.uid()) WITH CHECK (owner_id = auth.uid());
    CREATE POLICY anonymous_probe ON public.freeze_http_probe FOR INSERT TO anon WITH CHECK (true);
    GRANT ALL ON public.freeze_http_probe TO authenticated, service_role;
    GRANT INSERT ON public.freeze_http_probe TO anon;
    CREATE TRIGGER legacy_write_freeze BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON public.freeze_http_probe
      FOR EACH STATEMENT EXECUTE FUNCTION waffles_maintenance.guard_statement();
    CREATE FUNCTION public.freeze_http_rpc() RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = ''
      AS 'UPDATE public.freeze_http_probe SET value = value + 1 WHERE id = 1';
    GRANT EXECUTE ON FUNCTION public.freeze_http_rpc() TO authenticated;
    CREATE POLICY freeze_storage ON storage.objects TO authenticated USING (bucket_id = '${bucket}') WITH CHECK (bucket_id = '${bucket}');
    NOTIFY pgrst, 'reload schema';`);

  try {
    const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    assert.ifError(created.error);
    assert(created.data.user);
    userId = created.data.user.id;
    const signedIn = await member.auth.signInWithPassword({ email, password });
    assert.ifError(signedIn.error);
    for (let attempt = 0; attempt < 20; attempt++) {
      const probe = await member.from("freeze_http_probe").select("id");
      if (!probe.error) break;
      assert.equal(probe.error.code, "PGRST205");
      assert(attempt < 19, "PostgREST did not reload the fixture schema");
      await new Promise((done) => setTimeout(done, 100));
    }
    assert.ifError((await member.from("freeze_http_probe").insert({ id: 1, owner_id: userId, value: 1 })).error);
    assert.ifError((await admin.storage.createBucket(bucket)).error);
    assert.ifError(
      (await member.storage.from(bucket).upload("saved.txt", "original bytes", { contentType: "text/plain" })).error,
    );
    passed("unfrozen real Auth, member RLS write and Storage upload");

    freeze(true);
    for (const [name, operation] of [
      ["insert", () => member.from("freeze_http_probe").insert({ id: 2, owner_id: userId, value: 2 })],
      ["update", () => member.from("freeze_http_probe").update({ value: 2 }).eq("id", 1)],
      ["delete", () => member.from("freeze_http_probe").delete().eq("id", 1)],
      ["upsert", () => member.from("freeze_http_probe").upsert({ id: 1, owner_id: userId, value: 9 })],
      ["security-definer RPC", () => member.rpc("freeze_http_rpc")],
      ["anonymous submission", () => anonymous.from("freeze_http_probe").insert({ id: 3, value: 3 })],
    ] as const) {
      const result = await operation();
      assert.equal(result.error?.code, "PT503", `${name}: ${result.error?.message}; ${result.error?.details}`);
      passed(`frozen REST ${name} rejected`);
    }
    const read = await member.from("freeze_http_probe").select("value").eq("id", 1).single();
    assert.ifError(read.error);
    assert.equal(read.data?.value, 1);
    passed("all denied REST writes preserve original data and reads");

    for (const [name, operation] of [
      ["new upload", () => member.storage.from(bucket).upload("new.txt", "not saved")],
      [
        "overwrite",
        () => member.storage.from(bucket).update("saved.txt", "changed bytes", { contentType: "text/plain" }),
      ],
      ["delete", () => member.storage.from(bucket).remove(["saved.txt"])],
    ] as const) {
      assert((await operation()).error, `Frozen Storage ${name} unexpectedly succeeded`);
      passed(`frozen Storage ${name} rejected`);
    }
    const download = await member.storage.from(bucket).download("saved.txt");
    assert.ifError(download.error);
    assert.equal(await download.data?.text(), "original bytes");
    passed("rejected Storage overwrite/delete preserve actual original bytes");
    assert.ifError((await admin.from("freeze_http_probe").update({ value: 4 }).eq("id", 1)).error);
    assert.ifError((await admin.storage.from(bucket).upload("system.txt", "owned system bytes")).error);
    passed("explicit service-role REST/Storage writers remain available");

    assert(
      (await member.auth.updateUser({ data: { changed_during_freeze: true } })).error,
      "Identity update escaped freeze",
    );
    assert(
      (
        await admin.auth.admin.createUser({
          email: `blocked-${randomUUID()}@example.test`,
          password,
          email_confirm: true,
        })
      ).error,
      "Auth signup escaped freeze",
    );
    assert((await admin.auth.admin.deleteUser(userId)).error, "Auth deletion escaped freeze");
    assert.equal(sql("SELECT count(*) FROM auth.users"), "1");
    passed("Auth service identity update, signup and deletion rejected without changing accounts");
    sql(
      `UPDATE auth.identities SET identity_data=identity_data,last_sign_in_at=now() WHERE user_id='${userId}';
      UPDATE auth.users SET email=email,last_sign_in_at=now() WHERE id='${userId}';`,
      "supabase_auth_admin",
    );
    passed("Auth service timestamp updates with unchanged identity fields remain available");
    const returningMember = createClient(status.API_URL, status.ANON_KEY, options);
    assert.ifError((await returningMember.auth.signInWithPassword({ email, password })).error);
    passed("real password sign-in preserves operational identity timestamps while frozen");
    assert.throws(
      () =>
        sql(
          `UPDATE auth.identities SET identity_data=identity_data || '{"changed_during_freeze":true}' WHERE user_id='${userId}'`,
          "supabase_auth_admin",
        ),
      /Legacy camp writes are temporarily paused/,
    );
    passed("Auth identity data remains protected while sign-in timestamps are allowed");
    assert.ifError((await member.auth.refreshSession()).error);
    assert.ifError((await member.auth.getUser()).error);
    passed("real Auth token refresh and account reads remain available");
    freeze(false);
    assert.ifError((await member.from("freeze_http_probe").update({ value: 5 }).eq("id", 1)).error);
    assert.ifError((await member.auth.updateUser({ data: { after_freeze: true } })).error);
    assert.ifError((await member.storage.from(bucket).update("saved.txt", "after freeze")).error);
    passed("disabling freeze restores member database, identity and storage writes");

    // A writer holds the control row's shared lock until its transaction ends.
    const writer = spawn(
      "docker",
      ["exec", "-i", container, "psql", "-U", "postgres", "-d", "postgres", "-At", "-v", "ON_ERROR_STOP=1"],
      { stdio: ["pipe", "pipe", "pipe"] },
    );
    const ended = new Promise<number | null>((done) => writer.once("close", done));
    const ready = new Promise<void>((done, reject) => {
      let output = "";
      writer.stdout.on("data", (chunk) => {
        output += chunk.toString();
        if (output.includes("writer-ready")) done();
      });
      writer.once("error", reject);
      writer.once("close", () => reject(new Error("Writer exited before acquiring its lock")));
    });
    writer.stdin.end(`BEGIN; SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claims','{"role":"authenticated","sub":"${userId}"}',true);
      UPDATE public.freeze_http_probe SET value=6 WHERE id=1; SELECT 'writer-ready'; SELECT pg_sleep(2); COMMIT;`);
    await ready;
    const started = Date.now();
    freeze(true);
    assert(Date.now() - started >= 1400, "Activation did not drain the earlier write transaction");
    assert.equal(await ended, 0);
    assert.equal((await member.from("freeze_http_probe").update({ value: 7 }).eq("id", 1)).error?.code, "PT503");
    passed("activation drains an in-flight writer and rejects subsequent writes");

    freeze(false);
    const stale = spawn(
      "docker",
      [
        "exec",
        "-i",
        container,
        "psql",
        "-U",
        "postgres",
        "-d",
        "postgres",
        "-At",
        "-v",
        "ON_ERROR_STOP=1",
        "-v",
        "VERBOSITY=verbose",
      ],
      { stdio: ["pipe", "pipe", "pipe"] },
    );
    let staleError = "";
    stale.stderr.on("data", (chunk) => {
      staleError += chunk.toString();
    });
    const staleEnded = new Promise<number | null>((done) => stale.once("close", done));
    const snapshotReady = new Promise<void>((done, reject) => {
      let output = "";
      stale.stdout.on("data", (chunk) => {
        output += chunk.toString();
        if (output.includes("snapshot-ready")) done();
      });
      stale.once("error", reject);
      stale.once("close", () => reject(new Error("Stale snapshot connection exited early")));
    });
    stale.stdin.write(`BEGIN ISOLATION LEVEL REPEATABLE READ; SET LOCAL ROLE authenticated;
      SELECT set_config('request.jwt.claims','{"role":"authenticated","sub":"${userId}"}',true);
      SELECT value FROM public.freeze_http_probe WHERE id=1; SELECT 'snapshot-ready';\n`);
    await snapshotReady;
    freeze(true);
    stale.stdin.end("UPDATE public.freeze_http_probe SET value=99 WHERE id=1; COMMIT;\n");
    assert.notEqual(await staleEnded, 0);
    assert.match(staleError, /40001/, "Stale snapshot must not observe an old unfrozen control value");
    assert.equal(sql("SELECT value FROM public.freeze_http_probe WHERE id=1"), "6");
    passed("repeatable-read snapshot predating activation fails serialization without changing data");

    freeze(false);
    sql("ALTER TABLE auth.users DISABLE TRIGGER legacy_identity_write_freeze", "supabase_auth_admin");
    try {
      assert.throws(() => freeze(true), /trigger coverage is incomplete/);
    } finally {
      sql("ALTER TABLE auth.users ENABLE TRIGGER legacy_identity_write_freeze", "supabase_auth_admin");
    }
    passed("disabled Auth identity guard prevents activation");
    sql("ALTER TABLE auth.identities DISABLE TRIGGER legacy_write_freeze", "supabase_auth_admin");
    try {
      assert.throws(() => freeze(true), /trigger coverage is incomplete/);
    } finally {
      sql("ALTER TABLE auth.identities ENABLE TRIGGER legacy_write_freeze", "supabase_auth_admin");
    }
    passed("disabled provider identity guard prevents activation");
    console.log(
      JSON.stringify(
        {
          passed: checks.length,
          checks,
          scope: "Fresh local fixture using real Auth/REST/Storage; not full legacy schema or production acceptance",
        },
        null,
        2,
      ),
    );
  } finally {
    freeze(false);
    await admin.storage.from(bucket).remove(["saved.txt", "system.txt", "new.txt"]);
    await admin.storage.deleteBucket(bucket);
    if (userId) await admin.auth.admin.deleteUser(userId);
    sql(
      "DROP POLICY freeze_storage ON storage.objects; DROP FUNCTION public.freeze_http_rpc(); DROP TABLE public.freeze_http_probe;",
    );
  }
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Legacy freeze rehearsal failed");
  process.exitCode = 1;
});
