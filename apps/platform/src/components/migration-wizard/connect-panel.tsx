"use client";

import { type FormEvent, useId, useState, useTransition } from "react";

import { Button, Card, Field, Input } from "@playaos/ui-kit";

import type { ConnectMigrationSourceAction } from "@/lib/migration-types";

import { useMigrationWizard } from "./wizard-context";

interface ConnectPanelProps {
  connectAction: ConnectMigrationSourceAction;
}

/** Next surfaces redirect() throws (e.g. requirePlatformUser → /login) with a NEXT_REDIRECT digest. */
function isRedirectError(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "digest" in err &&
    typeof (err as { digest: unknown }).digest === "string" &&
    (err as { digest: string }).digest.startsWith("NEXT_REDIRECT")
  );
}

/**
 * Step 1 panel: collect the source Supabase URL + service role key, validate the
 * connection via the server action, and show the row-count preview. The successful
 * connection (sealed handle + counts) is stored in wizard state; the shell's
 * "Continue" button stays disabled until that happens. `orgId` is bound into
 * `connectAction` server-side, so the panel never sends it.
 */
export function ConnectPanel({ connectAction }: ConnectPanelProps) {
  const { connection, setConnection } = useMigrationWizard();
  const urlFieldId = useId();
  const keyFieldId = useId();
  const [projectUrl, setProjectUrl] = useState("");
  const [serviceRoleKey, setServiceRoleKey] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  if (connection) {
    return (
      <Card title="Source connected" className="shadow-sm">
        <p className="text-base-content/70">
          Found {connection.totalTableCount.toLocaleString()} {connection.totalTableCount === 1 ? "table" : "tables"} in
          the source project:
        </p>
        <ul className="mt-3 space-y-1">
          {connection.tables.map((table) => (
            <li key={table.name} className="flex justify-between text-sm">
              <span className="font-mono">{table.name}</span>
              <span className="tabular-nums">
                {table.count === null ? "—" : `${table.count.toLocaleString()} rows`}
              </span>
            </li>
          ))}
        </ul>
        {connection.truncated ? (
          <p className="mt-2 text-base-content/50 text-sm">
            Showing the first {connection.tables.length.toLocaleString()} of{" "}
            {connection.totalTableCount.toLocaleString()} tables.
          </p>
        ) : null}
        <p className="mt-3 text-base-content/50 text-sm">Continue to preview the import.</p>
      </Card>
    );
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    startTransition(async () => {
      try {
        const result = await connectAction({ projectUrl, serviceRoleKey });
        if (result.ok) {
          // Drop the raw key from component state once the sealed handle is in wizard
          // state — keep it as short-lived in memory as possible.
          setServiceRoleKey("");
          setConnection(result.connection);
        } else {
          setError(result.error);
        }
      } catch (err) {
        // Let Next's redirect (e.g. requirePlatformUser → /login) propagate; only a real
        // failure should surface the inline alert instead of silently resetting the form.
        if (isRedirectError(err)) throw err;
        setError("Something went wrong connecting to the source. Try again.");
      }
    });
  }

  return (
    <Card title="Connect source" className="shadow-sm">
      <form onSubmit={handleSubmit} className="space-y-4">
        <Field htmlFor={urlFieldId} label="Project URL">
          <Input
            id={urlFieldId}
            type="url"
            placeholder="https://abcdefgh.supabase.co"
            value={projectUrl}
            onChange={(event) => setProjectUrl(event.target.value)}
            required
          />
        </Field>
        <Field htmlFor={keyFieldId} label="Service Role Key">
          <Input
            id={keyFieldId}
            type="password"
            placeholder="service_role key"
            value={serviceRoleKey}
            onChange={(event) => setServiceRoleKey(event.target.value)}
            autoComplete="off"
            required
          />
        </Field>
        {error ? (
          <p className="text-error text-sm" role="alert">
            {error}
          </p>
        ) : null}
        <Button type="submit" variant="primary" disabled={pending}>
          {pending ? "Connecting…" : "Connect"}
        </Button>
      </form>
    </Card>
  );
}
