"use client";

import { useEffect, useRef, useState } from "react";

import { Loader2 } from "lucide-react";

import { logError } from "@/lib/errors/logger";

interface GoogleContactData {
  name: string;
  email: string;
  phone: string | null;
  birthday: string | null;
}

type SyncStatus = "synced" | "failed" | "deleted" | null;

interface ContactDetailPanelProps {
  firstName: string;
  lastName: string;
  email: string;
  phone: string | null;
  birthday: string | null;
  googleResourceName: string | null;
  syncStatus: SyncStatus;
  getDetail: (
    resourceName: string,
  ) => Promise<{ success: true; data: GoogleContactData } | { success: false; error: string }>;
}

export function ContactDetailPanel({
  firstName,
  lastName,
  email,
  phone,
  birthday,
  googleResourceName,
  syncStatus,
  getDetail,
}: ContactDetailPanelProps) {
  const [googleData, setGoogleData] = useState<GoogleContactData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const getDetailRef = useRef(getDetail);
  getDetailRef.current = getDetail;

  useEffect(() => {
    if (!googleResourceName || !syncStatus) return;

    let cancelled = false;
    setLoading(true);
    setError(null);

    getDetailRef
      .current(googleResourceName)
      .then((result) => {
        if (cancelled) return;
        if (result.success) {
          setGoogleData(result.data);
        } else {
          setError(result.error);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        logError(err, { action: "ContactDetailPanel.getDetail" });
        setError("Could not fetch Google contact data.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [googleResourceName, syncStatus]);

  if (!syncStatus) {
    return (
      <div className="bg-base-200 px-6 py-4 text-base-content/70 text-sm">
        This contact has not been synced to Google yet.
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center bg-base-200 px-6 py-4">
        <Loader2 className="size-5 animate-spin" />
      </div>
    );
  }

  if (error || !googleData) {
    return <div className="bg-base-200 px-6 py-4 text-error text-sm">Could not fetch Google contact data.</div>;
  }

  const dbName = `${firstName} ${lastName}`.trim();

  const rows = [
    { field: "Name", db: dbName, google: googleData.name },
    { field: "Email", db: email, google: googleData.email },
    { field: "Phone", db: phone ?? "", google: googleData.phone ?? "" },
    { field: "Birthday", db: birthday ?? "", google: googleData.birthday ?? "" },
  ];

  return (
    <div className="bg-base-200 px-6 py-4">
      <div className="overflow-x-auto rounded-lg border border-base-300">
        <table className="table-sm table">
          <thead>
            <tr>
              <th>Field</th>
              <th>Database</th>
              <th>Google Contacts</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.field}>
                <td className="font-medium">{row.field}</td>
                <td>{row.db}</td>
                <td className={row.db !== row.google ? "text-warning" : ""}>{row.google}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
