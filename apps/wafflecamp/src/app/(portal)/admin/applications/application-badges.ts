import type { ApplicationStatus } from "@/lib/contracts/application-status";

export const applicationStatusColors: Record<ApplicationStatus, string> = {
  draft: "bg-gray-100 text-gray-800",
  pending: "bg-yellow-100 text-yellow-800",
  invite_sent: "bg-blue-100 text-blue-800",
  interview_scheduled: "bg-purple-100 text-purple-800",
  interviewed: "bg-indigo-100 text-indigo-800",
  approved: "bg-green-100 text-green-800",
  waitlisted: "bg-orange-100 text-orange-800",
  rejected: "bg-red-100 text-red-800",
};
