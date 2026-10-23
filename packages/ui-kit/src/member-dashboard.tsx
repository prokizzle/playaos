import { MemberDashboard as DefaultMemberDashboard, type MemberDashboardProps } from "@playaos/ui-default";

import { cn } from "./lib/cn.js";

export type {
  MemberDashboardCopy,
  MemberDashboardProps,
  MemberDashboardView,
  MemberProfileSummaryProps,
} from "@playaos/ui-default";
export function MemberDashboard({ className, ...props }: MemberDashboardProps) {
  return <DefaultMemberDashboard {...props} className={cn("text-base-content", className)} />;
}

export { MemberProfileSummary } from "@playaos/ui-default";
