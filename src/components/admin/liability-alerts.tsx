"use client";

import Link from "next/link";

import { AlertTriangle, Calendar, Clock, FileWarning } from "lucide-react";

interface LiabilityAlert {
  user_id: string;
  name: string;
  email: string;
  phone: string | null;
  arrival_date: string;
  days_until_arrival: number;
  urgency: "arriving_today" | "arriving_tomorrow" | "arriving_soon";
  unsigned_documents: string[];
}

interface LiabilityAlertsProps {
  alerts: LiabilityAlert[];
}

function getUrgencyBadge(urgency: string, days: number) {
  switch (urgency) {
    case "arriving_today":
      return (
        <span className="badge badge-error gap-1">
          <Clock className="h-3 w-3" />
          Today
        </span>
      );
    case "arriving_tomorrow":
      return (
        <span className="badge badge-warning gap-1">
          <Calendar className="h-3 w-3" />
          Tomorrow
        </span>
      );
    default:
      return (
        <span className="badge badge-info gap-1">
          <Calendar className="h-3 w-3" />
          {days} days
        </span>
      );
  }
}

export function LiabilityAlerts({ alerts }: LiabilityAlertsProps) {
  if (alerts.length === 0) {
    return (
      <div className="card bg-base-100 shadow-sm">
        <div className="card-body">
          <h2 className="card-title flex items-center gap-2 text-success">
            <AlertTriangle className="h-5 w-5" />
            No Liability Alerts
          </h2>
          <p className="text-base-content/60">All arriving members have signed required documents.</p>
        </div>
      </div>
    );
  }

  const todayCount = alerts.filter((a) => a.urgency === "arriving_today").length;
  const tomorrowCount = alerts.filter((a) => a.urgency === "arriving_tomorrow").length;

  return (
    <div className="card border-warning bg-base-100 shadow">
      <div className="card-body">
        <h2 className="card-title flex items-center gap-2 text-warning">
          <AlertTriangle className="h-5 w-5" />
          Liability Alerts ({alerts.length})
        </h2>
        <p className="text-base-content/60 text-sm">
          Members arriving within 48 hours without signed waivers
          {todayCount > 0 && <span className="ml-2 font-medium text-error">• {todayCount} arriving today!</span>}
          {tomorrowCount > 0 && (
            <span className="ml-2 font-medium text-warning">• {tomorrowCount} arriving tomorrow</span>
          )}
        </p>

        <div className="mt-4 overflow-x-auto">
          <table className="table-sm table">
            <thead>
              <tr>
                <th>Member</th>
                <th>Contact</th>
                <th>Arrival</th>
                <th>Unsigned Documents</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {alerts.map((alert) => (
                <tr key={alert.user_id} className={alert.urgency === "arriving_today" ? "bg-error/10" : ""}>
                  <td className="font-medium">{alert.name}</td>
                  <td>
                    <div className="text-sm">
                      <a href={`mailto:${alert.email}`} className="link link-primary">
                        {alert.email}
                      </a>
                      {alert.phone && <div className="text-base-content/60">{alert.phone}</div>}
                    </div>
                  </td>
                  <td>{getUrgencyBadge(alert.urgency, alert.days_until_arrival)}</td>
                  <td>
                    <div className="flex flex-wrap gap-1">
                      {alert.unsigned_documents.map((doc) => (
                        <span key={doc} className="badge badge-sm badge-ghost gap-1">
                          <FileWarning className="h-3 w-3" />
                          {doc}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td>
                    <Link
                      href={`/admin/members?search=${encodeURIComponent(alert.email)}`}
                      className="btn btn-xs btn-primary"
                    >
                      View
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
