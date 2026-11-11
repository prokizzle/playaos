/**
 * The bookkeeping lifecycle pages read the whole camp year (playa-0i3qp.11.3.22): annual rows plus
 * every event of the year. One implementation lives in @playa-os/db.
 */
export {
  type CampYearFinanceSummary,
  getCampYearFinanceSummaries,
  getCampYearFinanceSummary,
  type UnplacedEvent,
} from "@playa-os/db/queries";
