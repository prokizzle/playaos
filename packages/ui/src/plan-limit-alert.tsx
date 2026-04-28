export interface PlanLimitAlertProps {
  noun: string;
  maxAllowed: number;
  planName: string;
  isSuperAdmin: boolean;
  billingHref?: string;
  className?: string;
}

export function PlanLimitAlert({
  noun,
  maxAllowed,
  planName,
  isSuperAdmin,
  billingHref = "/billing",
  className,
}: PlanLimitAlertProps) {
  return (
    <div role="alert" className={className}>
      <p>
        Your {planName} plan allows {maxAllowed} {noun}.{" "}
        {isSuperAdmin ? (
          <a href={billingHref} target="_blank" rel="noopener noreferrer">
            Upgrade your plan
          </a>
        ) : (
          <span>Ask your organization owner to upgrade.</span>
        )}
      </p>
    </div>
  );
}
