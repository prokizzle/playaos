/**
 * PLA-1158 — structural coverage for queue-worker readiness gating.
 *
 * The migration replaces unconditional per-minute Edge invocations with an
 * in-database probe. These tests lock the load-bearing invariants so a future
 * edit cannot silently reintroduce the no-op poll or fail-closed behaviour
 * that would strand queues.
 */

import { describe, expect, it } from "vitest";

import { readFileSync } from "node:fs";
import { join } from "node:path";

const REPO_ROOT = join(__dirname, "../../../..");
const MIGRATION = join(REPO_ROOT, "supabase/migrations/20260910040000_pla1158_gate_queue_worker_on_pending_work.sql");

describe("PLA-1158 queue worker readiness gating migration", () => {
  const sql = readFileSync(MIGRATION, "utf8");

  it("replaces public._invoke_queue_worker(text) with a readiness gate", () => {
    expect(sql).toMatch(/CREATE OR REPLACE FUNCTION public\._invoke_queue_worker\s*\(\s*queue_name text\s*\)/i);
  });

  it("probes the pgmq queue table for messages readable now (vt <= now)", () => {
    expect(sql).toMatch(/q_playaos_['"] \|\| queue_name \|\| ['"]_queue/i);
    expect(sql).toMatch(/pg_catalog\.to_regclass/i);
    expect(sql).toMatch(/vt <= pg_catalog\.now\(\)/i);
    expect(sql).toMatch(/IF v_has_work IS NOT TRUE THEN\s+RETURN;/i);
  });

  it("fails open when the readiness probe errors so queues keep draining", () => {
    expect(sql).toMatch(/EXCEPTION WHEN OTHERS THEN/i);
    expect(sql).toMatch(/RAISE WARNING '_invoke_queue_worker\(%\): readiness probe failed \(%\), invoking anyway'/i);
  });

  it("keeps SECURITY DEFINER hardening and service_role-only execute", () => {
    expect(sql).toMatch(/SECURITY DEFINER/i);
    expect(sql).toMatch(/SET search_path = ''/i);
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\._invoke_queue_worker\(text\) FROM PUBLIC/i);
    expect(sql).toMatch(/GRANT EXECUTE ON FUNCTION public\._invoke_queue_worker\(text\) TO service_role/i);
  });

  it("still posts to process-queue with Vault secrets and both auth headers", () => {
    expect(sql).toMatch(/vault\.decrypted_secrets/i);
    expect(sql).toMatch(/ORDER BY created_at DESC LIMIT 1/i);
    expect(sql).toMatch(/net\.http_post/i);
    expect(sql).toMatch(/\/functions\/v1\/process-queue/i);
    expect(sql).toMatch(/'apikey', v_key/i);
    expect(sql).toMatch(/'Authorization', 'Bearer ' \|\| v_key/i);
  });
});
