interface PlanCardProps {
  plan: string | null;
  planExpiresAt: string | null;
}

export function PlanCard({ plan, planExpiresAt }: PlanCardProps) {
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <span className="text-base-content/60 text-sm">Current plan:</span>
        <span className="badge badge-primary badge-lg capitalize">{plan ?? "free"}</span>
      </div>
      {planExpiresAt && (
        <p className="text-base-content/60 text-sm">Renews / expires {new Date(planExpiresAt).toLocaleDateString()}</p>
      )}
      <p className="text-base-content/60 text-xs">All PlayaOS features are included at no cost.</p>
    </div>
  );
}
