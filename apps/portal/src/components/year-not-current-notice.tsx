import Link from "next/link";

import { Card } from "@playaos/ui-kit";

/**
 * Shown when a member link names a camp year that is not the camp's configured year
 * (playa-0i3qp.11.124). Nothing from either year renders; the link opens the current year.
 */
export function YearNotCurrentNotice({
  year,
  configuredYear,
  action,
}: {
  year: number;
  configuredYear: number;
  /** The page to reopen for the current year, e.g. "/member/bike-interest". */
  action: `/${string}`;
}) {
  return (
    <Card title="This link is for another year">
      <p>
        This link is for {year}. Your camp is on {configuredYear}.
      </p>
      <Link href={`${action}?year=${configuredYear}`} className="link link-primary">
        Open {configuredYear}
      </Link>
    </Card>
  );
}
