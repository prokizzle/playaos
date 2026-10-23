import { Badge, type BadgeTone } from "@playaos/ui";

type StatusConfig = { label: string; tone: BadgeTone; className: string };

const STATUS_CONFIG: Record<string, StatusConfig> = {
  pending:              { label: "Pending",     tone: "warning",   className: "bg-yellow-100 text-yellow-800" },
  invite_sent:          { label: "Invited",     tone: "info",      className: "bg-blue-100 text-blue-800" },
  interview_scheduled:  { label: "Scheduled",   tone: "info",      className: "bg-indigo-100 text-indigo-800" },
  interviewed:          { label: "Interviewed", tone: "secondary", className: "bg-purple-100 text-purple-800" },
  approved:             { label: "Approved",    tone: "success",   className: "bg-green-100 text-green-800" },
  waitlisted:           { label: "Waitlisted",  tone: "warning",   className: "bg-orange-100 text-orange-800" },
  rejected:             { label: "Declined",    tone: "error",     className: "bg-red-100 text-red-800" },
};

const DEFAULT: StatusConfig = { label: "Unknown", tone: "neutral", className: "bg-gray-100 text-gray-800" };

export function StatusBadge({ status }: { status: string | null }) {
  const { label, tone, className } = (status ? (STATUS_CONFIG[status] ?? DEFAULT) : DEFAULT);
  return (
    <Badge tone={tone} size="sm" className={`rounded-full px-2 py-0.5 font-medium ${className}`}>
      {label}
    </Badge>
  );
}
