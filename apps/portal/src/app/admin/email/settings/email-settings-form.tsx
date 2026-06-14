"use client";

import { useState } from "react";

import { logError } from "@playa-os/portal-infra/errors/logger";
import { Button } from "@playaos/ui-kit";

import type { saveCampaignsIntegration, saveTransactionalProvider } from "./actions";

type TransactionalProvider = "default" | "resend" | "smtp";

interface EmailSettingsFormProps {
  currentTransactionalProvider: TransactionalProvider;
  campaignsEnabled: boolean;
  actions: {
    saveTransactionalProvider: typeof saveTransactionalProvider;
    saveCampaignsIntegration: typeof saveCampaignsIntegration;
  };
}

export function EmailSettingsForm({ currentTransactionalProvider, campaignsEnabled, actions }: EmailSettingsFormProps) {
  const [provider, setProvider] = useState<TransactionalProvider>(currentTransactionalProvider);
  const [txSaving, setTxSaving] = useState(false);
  const [txError, setTxError] = useState<string | null>(null);
  const [txSuccess, setTxSuccess] = useState(false);

  const [campaigns, setCampaigns] = useState(campaignsEnabled);
  const [campSaving, setCampSaving] = useState(false);
  const [campError, setCampError] = useState<string | null>(null);
  const [campSuccess, setCampSuccess] = useState(false);

  async function handleSaveTransactional(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setTxError(null);
    setTxSuccess(false);
    setTxSaving(true);
    try {
      const result = await actions.saveTransactionalProvider(new FormData(e.currentTarget));
      if (result.success) {
        setTxSuccess(true);
      } else {
        setTxError(result.error);
      }
    } catch (err) {
      logError(err, { action: "EmailSettingsForm.saveTransactional" });
      setTxError("Failed to save");
    } finally {
      setTxSaving(false);
    }
  }

  async function handleSaveCampaigns(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setCampError(null);
    setCampSuccess(false);
    setCampSaving(true);
    try {
      const result = await actions.saveCampaignsIntegration(new FormData(e.currentTarget));
      if (result.success) {
        setCampSuccess(true);
      } else {
        setCampError(result.error);
      }
    } catch (err) {
      logError(err, { action: "EmailSettingsForm.saveCampaigns" });
      setCampError("Failed to save");
    } finally {
      setCampSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Transactional provider */}
      <div className="card bg-base-100 shadow-sm">
        <div className="card-body space-y-4">
          <div>
            <h2 className="font-semibold text-lg">Transactional Email Provider</h2>
            <p className="mt-1 text-base-content/60 text-sm">
              Used for application confirmations, status updates, payment receipts, and booking notifications.
            </p>
          </div>

          <form onSubmit={handleSaveTransactional} className="space-y-4">
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="tx-provider">
                Provider
              </label>
              <select
                id="tx-provider"
                name="provider"
                className="select select-bordered w-full max-w-xs"
                value={provider}
                onChange={(e) => setProvider(e.target.value as TransactionalProvider)}
              >
                <option value="default">PlayaOS Default (managed)</option>
                <option value="resend">Custom Resend</option>
                <option value="smtp">Custom SMTP</option>
              </select>
            </fieldset>

            {provider === "resend" && (
              <fieldset className="fieldset">
                <label className="fieldset-legend" htmlFor="tx-api-key">
                  Resend API Key
                </label>
                <input
                  id="tx-api-key"
                  name="apiKey"
                  type="password"
                  className="input input-bordered w-full max-w-sm"
                  placeholder="re_••••••••"
                  autoComplete="off"
                />
              </fieldset>
            )}

            {provider === "smtp" && (
              <div className="grid gap-3 sm:grid-cols-2">
                <fieldset className="fieldset">
                  <label className="fieldset-legend" htmlFor="smtp-host">
                    SMTP Host
                  </label>
                  <input
                    id="smtp-host"
                    name="smtpHost"
                    type="text"
                    className="input input-bordered w-full"
                    placeholder="smtp.example.com"
                  />
                </fieldset>
                <fieldset className="fieldset">
                  <label className="fieldset-legend" htmlFor="smtp-port">
                    Port
                  </label>
                  <input
                    id="smtp-port"
                    name="smtpPort"
                    type="number"
                    className="input input-bordered w-full"
                    placeholder="587"
                    defaultValue={587}
                  />
                </fieldset>
                <fieldset className="fieldset">
                  <label className="fieldset-legend" htmlFor="smtp-user">
                    Username
                  </label>
                  <input
                    id="smtp-user"
                    name="smtpUser"
                    type="text"
                    className="input input-bordered w-full"
                    autoComplete="off"
                  />
                </fieldset>
                <fieldset className="fieldset">
                  <label className="fieldset-legend" htmlFor="smtp-pass">
                    Password
                  </label>
                  <input
                    id="smtp-pass"
                    name="smtpPass"
                    type="password"
                    className="input input-bordered w-full"
                    autoComplete="new-password"
                  />
                </fieldset>
              </div>
            )}

            {txError && (
              <div className="alert alert-error">
                <span>{txError}</span>
              </div>
            )}
            {txSuccess && (
              <div className="alert alert-success">
                <span>Provider saved.</span>
              </div>
            )}

            <Button type="submit" variant="primary" disabled={txSaving}>
              {txSaving ? "Saving…" : "Save"}
            </Button>
          </form>
        </div>
      </div>

      {/* Campaigns integration */}
      <div className="card bg-base-100 shadow-sm">
        <div className="card-body space-y-4">
          <div>
            <h2 className="font-semibold text-lg">Campaign Email (Brevo)</h2>
            <p className="mt-1 text-base-content/60 text-sm">
              Enables onboarding drip sequences triggered when members are approved. Requires a Brevo account.
            </p>
          </div>

          <form onSubmit={handleSaveCampaigns} className="space-y-4">
            <input type="hidden" name="enabled" value={campaigns ? "true" : "false"} />

            <label className="flex cursor-pointer items-center gap-3">
              <input
                type="checkbox"
                className="toggle toggle-primary"
                checked={campaigns}
                onChange={(e) => setCampaigns(e.target.checked)}
              />
              <span className="text-sm">Enable Brevo campaigns integration</span>
            </label>

            {campaigns && (
              <fieldset className="fieldset">
                <label className="fieldset-legend" htmlFor="camp-api-key">
                  Brevo API Key
                </label>
                <input
                  id="camp-api-key"
                  name="apiKey"
                  type="password"
                  className="input input-bordered w-full max-w-sm"
                  placeholder="xkeysib-••••••••"
                  autoComplete="off"
                />
                <p className="mt-1 text-base-content/50 text-xs">Leave blank to keep the existing key.</p>
              </fieldset>
            )}

            {campError && (
              <div className="alert alert-error">
                <span>{campError}</span>
              </div>
            )}
            {campSuccess && (
              <div className="alert alert-success">
                <span>Campaigns integration saved.</span>
              </div>
            )}

            <Button type="submit" variant="primary" disabled={campSaving}>
              {campSaving ? "Saving…" : "Save"}
            </Button>
          </form>
        </div>
      </div>
    </div>
  );
}
