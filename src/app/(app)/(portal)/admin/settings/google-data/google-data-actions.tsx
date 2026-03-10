"use client";

import { useState, useTransition } from "react";

import { AlertCircle, Calendar, CheckCircle, Loader2, Trash2, Users } from "lucide-react";

import { deleteContactGroup } from "@/app/(app)/(portal)/admin/contacts/actions";
import { getCampBranding } from "@/config/camp";

import { deleteCalendarSyncedEvents, getCalendarIds } from "./actions";

interface GoogleDataActionsProps {
  calendarConnected: boolean;
  contactsConnected: boolean;
}

export function GoogleDataActions({ calendarConnected, contactsConnected }: GoogleDataActionsProps) {
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [isDeletingCalendar, startDeleteCalendar] = useTransition();
  const [isDeletingContacts, startDeleteContacts] = useTransition();

  function handleDeleteCalendarEvents() {
    if (!confirm("Delete all synced calendar events (birthdays and travel dates)? This cannot be undone.")) return;

    setMessage(null);
    startDeleteCalendar(async () => {
      // Get the primary calendar
      const calendarsResult = await getCalendarIds();
      if (!calendarsResult.success) {
        setMessage({ type: "error", text: calendarsResult.error });
        return;
      }

      const primary = calendarsResult.data.find((c) => c.primary);
      if (!primary) {
        setMessage({ type: "error", text: "No primary calendar found" });
        return;
      }

      const result = await deleteCalendarSyncedEvents(primary.id);
      if (result.success) {
        setMessage({
          type: "success",
          text: `Deleted ${result.data.deleted} synced events`,
        });
      } else {
        setMessage({ type: "error", text: result.error });
      }
    });
  }

  function handleDeleteContacts() {
    if (!confirm("Delete the synced contact group and all contacts in it? This cannot be undone.")) return;

    setMessage(null);
    startDeleteContacts(async () => {
      const result = await deleteContactGroup();
      if (result.success) {
        setMessage({ type: "success", text: result.data.message });
      } else {
        setMessage({ type: "error", text: result.error });
      }
    });
  }

  return (
    <div className="space-y-4">
      {message && (
        <div className={`alert ${message.type === "success" ? "alert-success" : "alert-error"}`}>
          {message.type === "success" ? <CheckCircle className="h-5 w-5" /> : <AlertCircle className="h-5 w-5" />}
          <span>{message.text}</span>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        {/* Delete Calendar Events */}
        <div className="rounded-lg border border-base-300 p-4">
          <div className="flex items-center gap-2 font-medium">
            <Calendar className="h-4 w-4 text-primary" />
            Synced Calendar Events
          </div>
          <p className="mt-1 text-base-content/60 text-sm">
            Removes all app-created events (birthdays, travel dates) from your primary calendar.
          </p>
          <button
            type="button"
            onClick={handleDeleteCalendarEvents}
            disabled={!calendarConnected || isDeletingCalendar}
            className="btn btn-outline btn-error btn-sm mt-3"
          >
            {isDeletingCalendar ? (
              <>
                <Loader2 className="h-3 w-3 animate-spin" />
                Deleting...
              </>
            ) : (
              <>
                <Trash2 className="h-3 w-3" />
                Delete Synced Events
              </>
            )}
          </button>
        </div>

        {/* Delete Contact Group */}
        <div className="rounded-lg border border-base-300 p-4">
          <div className="flex items-center gap-2 font-medium">
            <Users className="h-4 w-4 text-primary" />
            Synced Contact Group
          </div>
          <p className="mt-1 text-base-content/60 text-sm">
            Removes the &quot;{getCampBranding().name} Members&quot; contact group and all contacts in it.
          </p>
          <button
            type="button"
            onClick={handleDeleteContacts}
            disabled={!contactsConnected || isDeletingContacts}
            className="btn btn-outline btn-error btn-sm mt-3"
          >
            {isDeletingContacts ? (
              <>
                <Loader2 className="h-3 w-3 animate-spin" />
                Deleting...
              </>
            ) : (
              <>
                <Trash2 className="h-3 w-3" />
                Delete Contact Group
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
