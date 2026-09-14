"use client";

import { useState, useTransition } from "react";

import { useRouter } from "next/navigation";

import { Button } from "@playaos/ui-kit";

import type { CustomDomainInput } from "./actions";
import type { OrgCustomDomainState } from "./data";
import { FormFeedback } from "./form-feedback";

interface CustomDomainFormProps {
  initialValues: {
    customDomain: string | null;
    authCustomDomain: string | null;
    customDomainVerifiedAt: string | null;
    authCustomDomainVerifiedAt: string | null;
    dns: OrgCustomDomainState["dns"];
    authDns: OrgCustomDomainState["authDns"];
    vercelConfigured: boolean;
  };
  actions: {
    saveCustomDomain: (
      input: CustomDomainInput,
    ) => Promise<{ success: boolean; error?: string; warning?: string; data?: OrgCustomDomainState }>;
    refreshCustomDomain: () => Promise<{
      success: boolean;
      error?: string;
      data?: OrgCustomDomainState;
    }>;
  };
}

function VerificationBadge({ verifiedAt }: { verifiedAt: string | null }) {
  if (verifiedAt) {
    return <span className="badge badge-success badge-sm">Verified</span>;
  }
  return <span className="badge badge-warning badge-sm">Pending DNS</span>;
}

function DnsPanel({
  label,
  domain,
  dns,
  verifiedAt,
}: {
  label: string;
  domain: string | null;
  dns: OrgCustomDomainState["dns"];
  verifiedAt: string | null;
}) {
  if (!domain || !dns) return null;
  return (
    <div className="rounded-lg border border-base-300 bg-base-200/60 p-3 text-sm">
      <div className="mb-2 flex items-center gap-2 font-medium">
        <span>{label}</span>
        <VerificationBadge verifiedAt={verifiedAt} />
      </div>
      {dns.vercelRecords && dns.vercelRecords.length > 0 ? (
        <>
          <p className="mb-2 text-base-content/70">Add the records Vercel requested for this domain:</p>
          <ul className="space-y-2 font-mono text-xs">
            {dns.vercelRecords.map((rec) => (
              <li key={`${rec.type}:${rec.domain}:${rec.value}`} className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
                <span className="text-base-content/60">Type</span>
                <span>{rec.type}</span>
                <span className="text-base-content/60">Name</span>
                <span>{rec.domain}</span>
                <span className="text-base-content/60">Value</span>
                <span>{rec.value}</span>
              </li>
            ))}
          </ul>
        </>
      ) : dns.cname ? (
        <>
          <p className="mb-2 text-base-content/70">Point this subdomain at Vercel:</p>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 font-mono text-xs">
            <dt className="text-base-content/60">Type</dt>
            <dd>{dns.cname.type}</dd>
            <dt className="text-base-content/60">Name</dt>
            <dd>{dns.cname.name}</dd>
            <dt className="text-base-content/60">Value</dt>
            <dd>{dns.cname.value}</dd>
          </dl>
        </>
      ) : dns.apexHint ? (
        <p className="text-base-content/70">{dns.apexHint}</p>
      ) : null}
    </div>
  );
}

export function CustomDomainForm({ initialValues, actions }: CustomDomainFormProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [customDomain, setCustomDomain] = useState(initialValues.customDomain ?? "");
  const [authCustomDomain, setAuthCustomDomain] = useState(initialValues.authCustomDomain ?? "");
  const [state, setState] = useState({
    customDomain: initialValues.customDomain,
    authCustomDomain: initialValues.authCustomDomain,
    customDomainVerifiedAt: initialValues.customDomainVerifiedAt,
    authCustomDomainVerifiedAt: initialValues.authCustomDomainVerifiedAt,
    dns: initialValues.dns,
    authDns: initialValues.authDns,
    vercelConfigured: initialValues.vercelConfigured,
  });
  const [warning, setWarning] = useState<string | null>(null);
  const [refreshPending, setRefreshPending] = useState(false);

  const applyState = (next: OrgCustomDomainState) => {
    setState({
      customDomain: next.customDomain,
      authCustomDomain: next.authCustomDomain,
      customDomainVerifiedAt: next.customDomainVerifiedAt,
      authCustomDomainVerifiedAt: next.authCustomDomainVerifiedAt,
      dns: next.dns,
      authDns: next.authDns,
      vercelConfigured: next.vercelConfigured,
    });
    setCustomDomain(next.customDomain ?? "");
    setAuthCustomDomain(next.authCustomDomain ?? "");
  };

  const isDirty =
    customDomain.trim() !== (state.customDomain ?? "") ||
    (authCustomDomain.trim() || null) !== (state.authCustomDomain ?? null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(false);
    setWarning(null);
    startTransition(async () => {
      try {
        const result = await actions.saveCustomDomain({
          customDomain: customDomain.trim(),
          authCustomDomain: authCustomDomain.trim() || null,
        });
        if (!result.success) {
          setError(result.error ?? "Failed to save custom domain");
          return;
        }
        setSuccess(true);
        if (result.warning) setWarning(result.warning);
        if (result.data) applyState(result.data);
        router.refresh();
      } catch {
        setError("Something went wrong. Please try again.");
      }
    });
  };

  const handleRefresh = () => {
    setRefreshPending(true);
    setError(null);
    void actions
      .refreshCustomDomain()
      .then((result) => {
        if (!result.success) {
          setError(result.error ?? "Failed to refresh verification");
          return;
        }
        if (result.data) applyState(result.data);
        router.refresh();
      })
      .catch(() => {
        setError("Something went wrong. Please try again.");
      })
      .finally(() => setRefreshPending(false));
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      <FormFeedback error={error} success={success} successMessage="Custom domain saved" />
      {warning ? <p className="text-sm text-warning">{warning}</p> : null}
      {!state.vercelConfigured ? (
        <p className="text-base-content/70 text-sm">
          Vercel domain attach is not configured in this environment. Domains save to the org but stay unverified until
          <code className="mx-1">VERCEL_TOKEN</code> and <code className="mx-1">VERCEL_PORTAL_PROJECT_ID</code> are set.
        </p>
      ) : null}

      <fieldset className="fieldset">
        <legend className="fieldset-legend">Custom domain</legend>
        <input
          type="text"
          aria-label="Custom domain"
          className="input input-bordered w-full bg-base-200"
          value={customDomain}
          onChange={(e) => setCustomDomain(e.target.value)}
          placeholder="camp.example.com"
          disabled={isPending}
        />
      </fieldset>

      <fieldset className="fieldset">
        <legend className="fieldset-legend">Auth custom domain</legend>
        <input
          type="text"
          aria-label="Auth custom domain"
          className="input input-bordered w-full bg-base-200"
          value={authCustomDomain}
          onChange={(e) => setAuthCustomDomain(e.target.value)}
          placeholder="auth.camp.example.com"
          disabled={isPending}
        />
      </fieldset>

      <div className="space-y-3">
        <DnsPanel
          label="Camp domain DNS"
          domain={state.customDomain}
          dns={state.dns}
          verifiedAt={state.customDomainVerifiedAt}
        />
        <DnsPanel
          label="Auth domain DNS"
          domain={state.authCustomDomain}
          dns={state.authDns}
          verifiedAt={state.authCustomDomainVerifiedAt}
        />
        {isDirty ? (
          <p className="text-base-content/60 text-sm">
            Save changes before checking DNS — verification applies to the saved hostname.
          </p>
        ) : null}
      </div>

      <div className="flex justify-end gap-2">
        <Button
          variant="secondary"
          type="button"
          loading={refreshPending}
          disabled={isPending || isDirty || (!state.customDomain && !state.authCustomDomain)}
          onClick={handleRefresh}
        >
          {refreshPending ? "Checking…" : "Check DNS"}
        </Button>
        <Button variant="primary" type="submit" loading={isPending}>
          {isPending ? "Saving..." : "Save Changes"}
        </Button>
      </div>
    </form>
  );
}
