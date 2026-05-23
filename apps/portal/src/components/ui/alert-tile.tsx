import Link from "next/link";

import { cn } from "@playa-os/portal-ui/lib/utils";
import type { LucideIcon } from "lucide-react";

interface AlertTileProps {
  icon: LucideIcon;
  iconColor: "warning" | "error" | "info" | "success";
  title: string;
  href: string;
}

const iconColorClasses: Record<string, string> = {
  warning: "bg-warning/10 text-warning",
  error: "bg-error/10 text-error",
  info: "bg-info/10 text-info",
  success: "bg-success/10 text-success",
};

export function AlertTile({ icon: Icon, iconColor, title, href }: AlertTileProps) {
  return (
    <Link href={href} className="card bg-base-100 shadow transition-shadow hover:shadow-md">
      <div className="card-body flex-row items-center gap-3 p-4">
        <div className={cn("rounded-lg p-2", iconColorClasses[iconColor])}>
          <Icon className="h-5 w-5" />
        </div>
        <div>
          <p className="font-semibold text-sm">{title}</p>
          <p className="text-base-content/60 text-xs">View →</p>
        </div>
      </div>
    </Link>
  );
}
