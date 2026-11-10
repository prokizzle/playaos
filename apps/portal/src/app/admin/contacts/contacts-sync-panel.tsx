"use client";

import { useState, useTransition } from "react";

import { Button } from "@playaos/ui-kit";
import { AlertCircle, CheckCircle, Loader2, Mail, Phone, Trash2, Upload, Users } from "lucide-react";

import type { SyncPreviewMember, SyncResult } from "./actions";
import { deleteContactGroup, getSyncPreview, syncMembersToContacts } from "./actions";
/** `scopeToken` is the scope the page rendered (ADR-132); preview and sync re-authorize it. */
export function ContactsSyncPanel({ scopeToken, keepsContacts }: { scopeToken: string; keepsContacts: boolean }) {
  const [preview, setPreview] = useState<SyncPreviewMember[] | null>(null);
  const [syncResult, setSyncResult] = useState<SyncResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPreviewing, startPreview] = useTransition();
  const [isSyncing, startSync] = useTransition();
  const [isDeleting, startDelete] = useTransition();

  function handlePreview() {
    setError(null);
    startPreview(async () => {
      const result = await getSyncPreview(scopeToken);
      if (result.success) {
        setPreview(result.data);
      } else {
        setError(result.error);
      }
    });
  }

  function handleSync() {
    setError(null);
    startSync(async () => {
      const result = await syncMembersToContacts(scopeToken);
      if (result.success) {
        setSyncResult(result.data);
        setPreview(null);
      } else {
        setError(result.error);
      }
    });
  }

  function handleDelete() {
    const prompt = keepsContacts
      ? "Delete this event's synced contact group? Its contacts stay in your Google account."
      : "Delete the synced contact group and all contacts in it? This cannot be undone.";
    if (!confirm(prompt)) return;

    setError(null);
    startDelete(async () => {
      const result = await deleteContactGroup(scopeToken);
      if (result.success) {
        setSyncResult(null);
        setPreview(null);
      } else {
        setError(result.error);
      }
    });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-3">
        <Button variant="primary" loading={isPreviewing || isSyncing} onClick={handlePreview}>
          {isPreviewing ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading preview...
            </>
          ) : (
            <>
              <Users className="h-4 w-4" />
              Preview Members to Sync
            </>
          )}
        </Button>

        <Button variant="secondary" loading={isSyncing || isPreviewing} onClick={handleSync}>
          {isSyncing ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Syncing...
            </>
          ) : (
            <>
              <Upload className="h-4 w-4" />
              Sync Members to Google Contacts
            </>
          )}
        </Button>

        <Button
          variant="error"
          className="btn-outline"
          disabled={isSyncing}
          loading={isDeleting}
          onClick={handleDelete}
        >
          {isDeleting ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Deleting...
            </>
          ) : (
            <>
              <Trash2 className="h-4 w-4" />
              Delete Synced Group
            </>
          )}
        </Button>
      </div>

      {error && (
        <div className="alert alert-error">
          <AlertCircle className="h-5 w-5" />
          <span>{error}</span>
        </div>
      )}

      {syncResult && (
        <div className="alert alert-success">
          <CheckCircle className="h-5 w-5" />
          <div>
            <p className="font-semibold">Sync complete</p>
            <p className="text-sm">
              {syncResult.created} created, {syncResult.skipped} already existed, {syncResult.errors} errors — out of{" "}
              {syncResult.total} members
            </p>
          </div>
        </div>
      )}

      {preview && (
        <div className="space-y-3">
          <h3 className="font-semibold text-lg">Members to Sync ({preview.length})</h3>
          <p className="text-base-content/60 text-sm">
            These active members will be synced to the &quot;Camp Members&quot; contact group. Existing contacts
            (matched by email) will be skipped.
          </p>

          <div className="max-h-96 overflow-y-auto">
            <table className="table-sm table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Email</th>
                  <th>Phone</th>
                </tr>
              </thead>
              <tbody>
                {preview.map((member) => (
                  <tr key={member.id}>
                    <td className="font-medium">{member.name}</td>
                    <td>
                      <span className="flex items-center gap-1 text-sm">
                        <Mail className="h-3 w-3 text-base-content/40" />
                        {member.email ?? "No email on file"}
                      </span>
                    </td>
                    <td>
                      {member.phone ? (
                        <span className="flex items-center gap-1 text-sm">
                          <Phone className="h-3 w-3 text-base-content/40" />
                          {member.phone}
                        </span>
                      ) : (
                        <span className="text-base-content/30 text-sm">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
