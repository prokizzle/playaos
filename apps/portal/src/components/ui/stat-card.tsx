import { cn } from "@playa-os/portal-ui/lib/utils";
import type { LucideIcon } from "lucide-react";

interface StatCardProps {
  icon: LucideIcon;
  label: string;
  value: string;
  sub?: string;
  variant?: "default" | "success" | "warning" | "error" | "info";
}

const variantClasses: Record<string, string> = {
  default: "bg-base-100 shadow",
  success: "border border-success/30 bg-success/10",
  warning: "border border-warning/30 bg-warning/10",
  error: "border border-error/30 bg-error/10",
  info: "border border-info/30 bg-info/10",
};

export function StatCard({ icon: Icon, label, value, sub, variant = "default" }: StatCardProps) {
  return (
    <div className={cn("card", variantClasses[variant])}>
      <div className="card-body py-4">
        <div className="flex items-center gap-2">
          <Icon className="h-4 w-4 text-base-content/60" />
          <span className="text-base-content/60 text-sm">{label}</span>
        </div>
        <p className="font-bold text-2xl">{value}</p>
        {sub && <p className="-mt-1 text-base-content/50 text-xs">{sub}</p>}
      </div>
    </div>
  );
}
