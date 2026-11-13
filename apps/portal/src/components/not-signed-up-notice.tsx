import Link from "next/link";

/**
 * A non-blocking note for a member with no event this camp year (playa-0i3qp.11.124): the year has
 * an event they could join, but they take part in none. The portal still renders, as for an annual
 * year; pages that need an event show their own notice.
 */
export function NotSignedUpNotice() {
  return (
    <div role="status" className="alert alert-info">
      <span>
        You are not signed up for an event this year yet.{" "}
        <Link href="/member/events" className="link link-primary">
          See this year's events
        </Link>{" "}
        to join one.
      </span>
    </div>
  );
}
