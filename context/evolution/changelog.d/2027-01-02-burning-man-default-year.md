## 2027-01-02 — Burning Man tools default to the latest published year

- The official event, art, camp, mutant vehicle and statistics MCP tools, and `search`, failed without a year from 1 January, because Burning Man answers 404 until it publishes the new year. They now use the previous year in that case, and report the year used. ADR-118 is amended.
- Only a 404 moves an omitted year, by at most one year. An explicit year, including the year in an event `day` filter, is never changed, and outages, rate limits and a missing key are still errors. A current year that is published but empty stays empty.
- Statistics use one year, chosen by events; a resource not yet published for it is marked `not_published`, not `unavailable`. `search` resolves each official source separately and adds `year` to its `dataStatus` entry.
- `fetch` accepts `bm-camp` and `mv` ids without a year for records of any year.
- A 404 for a resource and year is remembered for 10 minutes, so calls do not repeat it.
- Packing lists and containers still use the calendar year.
