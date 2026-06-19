import type { DuesEngagementFunnelData } from "@playa-os/portal-data/queries/dues-attendance-segments";
import { Card } from "@playaos/ui-kit";

interface DuesEngagementFunnelProps {
  funnel: DuesEngagementFunnelData;
}

interface FunnelStage {
  label: string;
  count: number;
  /** Percentage of the previous stage (0–100); null for the first stage. */
  rate: number | null;
}

/**
 * Engagement funnel from all members → confirmed attending → attending and
 * paid base dues (PLA-792 Slice 1). Each stage bar is sized relative to the
 * total-members baseline so the drop-off is visible at a glance.
 */
export function DuesEngagementFunnel({ funnel }: DuesEngagementFunnelProps) {
  const stages: FunnelStage[] = [
    { label: "Total members", count: funnel.totalMembers, rate: null },
    { label: "Confirmed attending", count: funnel.attending, rate: funnel.attendingRate },
    { label: "Attending & paid base dues", count: funnel.attendingPaidBase, rate: funnel.attendingPaidRate },
  ];

  const baseline = funnel.totalMembers;

  return (
    <Card title="Engagement Funnel">
      <div className="space-y-3">
        {stages.map((stage) => {
          const widthPct = baseline > 0 ? Math.round((stage.count / baseline) * 100) : 0;
          return (
            <div key={stage.label} className="space-y-1">
              <div className="flex items-baseline justify-between text-sm">
                <span className="font-medium">{stage.label}</span>
                <span className="text-base-content/70">
                  {stage.count}
                  {stage.rate !== null ? (
                    <span className="ml-2 text-base-content/50 text-xs">{stage.rate}% of previous</span>
                  ) : null}
                </span>
              </div>
              <progress className="progress progress-primary w-full" value={widthPct} max={100} />
            </div>
          );
        })}
        {baseline === 0 ? <p className="text-base-content/60 text-sm">No members for the active year yet.</p> : null}
      </div>
    </Card>
  );
}
