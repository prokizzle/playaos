"use client";

import { type FormEvent, useState } from "react";

import { Button, Field, Input } from "@playaos/ui-kit";

import type { BankingApplicationInput, CrowdedStatus } from "./crowded-data";

type Ok = { success: true };
type Err = { success: false; error: string };

export interface CrowdedPanelActions {
  connectExisting: (input: { crowdedOrgId: string; crowdedChapterId: string }) => Promise<Ok | Err>;
  submitBankingApplication: (
    input: BankingApplicationInput,
  ) => Promise<{ success: true; data: { crowdedOrgId: string; crowdedChapterId: string } } | Err>;
}

interface CrowdedPanelProps {
  actions: CrowdedPanelActions;
  initial: CrowdedStatus;
  onChanged?: () => void;
}

const BANKING_FIELDS: ReadonlyArray<{ key: keyof BankingApplicationInput; label: string }> = [
  { key: "legalName", label: "Legal name" },
  { key: "ein", label: "EIN" },
  { key: "addressLine1", label: "Address line 1" },
  { key: "addressLine2", label: "Address line 2 (optional)" },
  { key: "city", label: "City" },
  { key: "state", label: "State" },
  { key: "zip", label: "ZIP" },
  { key: "officerFirstName", label: "Officer first name" },
  { key: "officerLastName", label: "Officer last name" },
  { key: "officerEmail", label: "Officer email" },
  { key: "officerPhone", label: "Officer phone" },
  { key: "officerDob", label: "Officer date of birth" },
  { key: "officerAddressLine1", label: "Officer address line 1" },
  { key: "officerCity", label: "Officer city" },
  { key: "officerState", label: "Officer state" },
  { key: "officerZip", label: "Officer ZIP" },
];

const OPTIONAL_BANKING_KEY: keyof BankingApplicationInput = "addressLine2";
const REQUIRED_BANKING_KEYS = BANKING_FIELDS.map((f) => f.key).filter((key) => key !== OPTIONAL_BANKING_KEY);

const EMPTY_BANKING: BankingApplicationInput = {
  legalName: "",
  ein: "",
  addressLine1: "",
  addressLine2: "",
  city: "",
  state: "",
  zip: "",
  officerFirstName: "",
  officerLastName: "",
  officerEmail: "",
  officerPhone: "",
  officerDob: "",
  officerAddressLine1: "",
  officerCity: "",
  officerState: "",
  officerZip: "",
};

export function CrowdedPanel({ actions, initial, onChanged }: CrowdedPanelProps) {
  const connected = Boolean(initial.crowdedOrgId && initial.crowdedChapterId);
  const [crowdedOrgId, setCrowdedOrgId] = useState("");
  const [crowdedChapterId, setCrowdedChapterId] = useState("");
  const [banking, setBanking] = useState<BankingApplicationInput>(EMPTY_BANKING);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const bankingComplete = REQUIRED_BANKING_KEYS.every((key) => banking[key]?.trim());

  function setField(key: keyof BankingApplicationInput, value: string) {
    setBanking((prev) => ({ ...prev, [key]: value }));
  }

  async function run(fn: () => Promise<Ok | Err | { success: true; data: unknown }>, okMessage: string) {
    setError(null);
    setSuccess(null);
    setBusy(true);
    try {
      const result = await fn();
      if (result.success) {
        setSuccess(okMessage);
        onChanged?.();
      } else {
        setError(result.error);
      }
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  function handleConnect(e: FormEvent) {
    e.preventDefault();
    void run(() => actions.connectExisting({ crowdedOrgId, crowdedChapterId }), "Crowded account connected.");
  }

  function handleApply(e: FormEvent) {
    e.preventDefault();
    void run(() => actions.submitBankingApplication(banking), "Banking application submitted.");
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-base-content/60">Status:</span>
        <span className={`badge ${initial.crowdedStatus === "active" ? "badge-success" : "badge-ghost"}`}>
          {initial.crowdedStatus ?? "Not connected"}
        </span>
        {connected && (
          <span className="font-mono text-base-content/60 text-xs">
            org {initial.crowdedOrgId} · chapter {initial.crowdedChapterId}
          </span>
        )}
      </div>

      {error && (
        <div className="alert alert-error text-sm" role="alert">
          <span>{error}</span>
        </div>
      )}
      {success && (
        <div className="alert alert-success text-sm" role="alert">
          <span>{success}</span>
        </div>
      )}

      <form onSubmit={handleConnect} className="space-y-3">
        <p className="font-medium text-sm">Connect an existing Crowded account</p>
        <Field htmlFor="crowded-org-id" label="Crowded organization ID">
          <Input
            id="crowded-org-id"
            value={crowdedOrgId}
            onChange={(e) => setCrowdedOrgId(e.target.value)}
            autoComplete="off"
          />
        </Field>
        <Field htmlFor="crowded-chapter-id" label="Crowded chapter ID">
          <Input
            id="crowded-chapter-id"
            value={crowdedChapterId}
            onChange={(e) => setCrowdedChapterId(e.target.value)}
            autoComplete="off"
          />
        </Field>
        <Button variant="primary" size="sm" type="submit" disabled={busy || !crowdedOrgId || !crowdedChapterId}>
          Connect existing
        </Button>
      </form>

      <div className="divider text-xs">Or apply for a new banking account</div>

      <form onSubmit={handleApply} className="space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {BANKING_FIELDS.map((f) => (
            <Field key={f.key} htmlFor={`crowded-${f.key}`} label={f.label}>
              <Input
                id={`crowded-${f.key}`}
                value={banking[f.key] ?? ""}
                onChange={(e) => setField(f.key, e.target.value)}
                autoComplete="off"
                required={f.key !== OPTIONAL_BANKING_KEY}
              />
            </Field>
          ))}
        </div>
        <Button variant="outline" size="sm" type="submit" disabled={busy || !bankingComplete}>
          Submit banking application
        </Button>
      </form>
    </div>
  );
}
