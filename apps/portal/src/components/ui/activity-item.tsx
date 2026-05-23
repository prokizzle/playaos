import type { LucideIcon } from "lucide-react";

interface ActivityItemProps {
  icon: LucideIcon;
  title: string;
  meta?: string;
  time: string;
}

export function ActivityItem({ icon: Icon, title, meta, time }: ActivityItemProps) {
  return (
    <div className="flex gap-3 py-2">
      <div className="h-fit rounded-lg bg-base-200 p-2 text-base-content/60">
        <Icon className="h-4 w-4" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-sm">
          <span className="font-medium">{title}</span>
        </p>
        <p className="text-base-content/50 text-xs">
          {meta && <>{meta} · </>}
          {time}
        </p>
      </div>
    </div>
  );
}
