interface EngagementFunnelProps {
  total: number;
  loggedIn: number;
  attending: number;
  paidDues: number;
}

const stages = [
  { key: "total", label: "Total Members", color: "progress-primary" },
  { key: "loggedIn", label: "Logged In", color: "progress-info" },
  { key: "attending", label: "Confirmed Attending", color: "progress-secondary" },
  { key: "paidDues", label: "Paid Dues", color: "progress-success" },
] as const;

export function EngagementFunnel({ total, loggedIn, attending, paidDues }: EngagementFunnelProps) {
  const counts: Record<string, number> = { total, loggedIn, attending, paidDues };

  return (
    <div className="card bg-base-100 shadow">
      <div className="card-body border-base-300 border-b">
        <h2 className="font-semibold text-lg">Engagement Funnel</h2>
      </div>
      <div className="card-body space-y-4">
        {stages.map((stage) => {
          const count = counts[stage.key];
          const pct = total > 0 ? Math.round((count / total) * 100) : 0;
          return (
            <div key={stage.key}>
              <div className="mb-1 flex items-baseline justify-between">
                <span className="font-medium text-sm">{stage.label}</span>
                <span className="text-base-content/60 text-sm">
                  {count} <span className="text-xs">({pct}%)</span>
                </span>
              </div>
              <progress className={`progress ${stage.color} w-full`} value={count} max={total} />
            </div>
          );
        })}
      </div>
    </div>
  );
}
