# Anti-pattern: Waiting on the database without a limit

## What not to do

- Assume a dead connection surfaces as an error. postgres.js has timeouts for connecting and
  for idle connections, but none for a server that stops answering during a query.
- Put `withTimeout` around the query and call it fixed. The caller gets an error, but the
  connection keeps its pool slot. After three stalls every query in that instance waits forever.
- Limit the total query time in the driver. That kills legitimate long queries.

## Fix

The postgres.js patch adds `stall_timeout`, set to 20 seconds on `dbAdmin` and `dbRls`. PostgreSQL
acknowledges a statement before executing it, so only a missing acknowledgement counts as a
stall. The driver then destroys the socket, which frees the slot, and rejects the query with
`CONNECTION_STALLED`. It also closes the pool's idle connections, so a retry connects again.

- postgres.js sends a query without parameters over the simple protocol, which answers only when the
  query is done. With `stall_timeout` set, the patch sends it over the extended protocol instead, so it
  is acknowledged too. Only `BEGIN` stays simple, and has the limit as well.
- Not covered: several statements in one string, which only the simple protocol accepts, and `.simple()`
  and `sql.file()`. A `;` followed by anything but white space counts as several statements. No app code
  sends these through `dbAdmin` or `dbRls` today. Send statements one at a time, in a transaction if needed.
- Not covered: an answer lost after the acknowledgement. It looks the same as a long query.
- PostgreSQL takes table locks before it acknowledges a query. One that waits more than 20 seconds for a
  table lock, for example during a migration, also fails with `CONNECTION_STALLED`. Check for locks
  before blaming the network. (`LOCK TABLE` itself waits after the acknowledgement, so it is not limited.)
- Retry only reads, with `withTransientDbRetry`. A stalled write may have executed.
- Drizzle wraps driver errors, so check the codes in the `cause` chain, not the outer message.
- To get the acknowledgement before the query runs, the driver sends an extra `Flush` between Bind and
  Execute, so the server answers in two small writes. The server or proxy that ends the TCP connection
  must set `TCP_NODELAY`. Without it, each such query takes about 40 ms longer. PostgreSQL sets it, and
  so does the Supavisor source we read. Compare the latency of a small parameterised query when you
  put another proxy or tunnel in front of the database.
- A timer that fires more than 100 ms late means the process was suspended or busy, so the driver waits
  one more period. A real stall is then reported up to one period later.
- Keep the limit above the 15 seconds the pooler waits for a free backend.

The patch also limits or ends the other waits that could hold a slot or a query forever:

- Closing a connection (`idle_timeout`, `max_lifetime`, `end()`) waits at most 5 seconds for the server.
- A lost connection rejects everything that was sent or queued on it, also after a TCP reset. Nothing
  may stay behind, because the next session's first answer would go to it. This was an existing
  postgres.js bug that could hand one caller another caller's row.
- A statement sent on a transaction after its rollback or commit is rejected with `TRANSACTION_ENDED`, and
  one sent on a reserved connection after its release with `CONNECTION_RELEASED`. postgres.js sent them, so
  they could run and commit inside another caller's transaction. This happens when one branch of a
  `Promise.all` in a transaction fails while another still has statements to send.
- A login that the server closes without an error is tried again up to four times, and then fails.

Three more existing postgres.js bugs are fixed in the same patch. The row counter was not reset after an
error part way through a result, which left holes at the start of the next one. A query that could not
be built failed another query on the same connection instead of itself. A query cancelled while it waited
behind another one on the same connection never settled, and its answer went to the next query. Cancelling
is still best effort: the request can arrive late and stop the next query on that connection.

Remove the patch hunks once postgres.js has an equivalent option and the tests pass with it.

## Related

- [Feature: Multi-tenancy](../../intent/feature-multi-tenancy.md)
- [Pattern: RLS dual client](../patterns/rls-dual-client.md)
- [Anti-pattern: Unhandled driver type discovery](unhandled-driver-type-discovery.md) — same patch file
- `patches/postgres@3.4.9.patch`
- `packages/db/src/postgres-stall.test.ts`
- `packages/portal-auth/src/transient-db-retry.ts`

## Status

- **Created**: 2027-01-02 (Phase: Learn)
- **Status**: Active
