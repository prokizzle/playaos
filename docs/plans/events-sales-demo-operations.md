# Events sales demo operations

The demo seed writes only to a dedicated Supabase project. It refuses the production project, requires the API URL and database URL to identify the same project, requires `PLAYAOS_DEMO_PROJECT_REF` to match, and requires that project's `demo_environment_markers` row to name `sales-demo`.

## Provision the isolated target

1. Create a new Supabase project and dedicated portal and auth deployments. Do not point any of them at a customer project or at the production Supabase project. Configure both deployments with the new project's API URL and publishable key. Configure the portal's privileged database connection and service-role key from that same project.
2. Give the demo portal and auth app a dedicated demo domain, such as `demo.playaos.app`, with `app.demo.playaos.app`, `auth.demo.playaos.app` and `*.demo.playaos.app` routed to their respective deployments. Set `NEXT_PUBLIC_BASE_DOMAIN=demo.playaos.app` on both apps so the shared Supabase Auth cookie is scoped to `.demo.playaos.app`; set `AUTH_APP_URL=https://auth.demo.playaos.app` on the portal. The auth deployment must use the same demo Supabase project as the portal, not the production Auth deployment.
3. Apply the repository migrations to the new project, including `20261031010000_demo_fixture_environment_manifests.sql`.
4. In that project's SQL editor, insert its exact project ref into `demo_environment_markers` with `environment_name = 'sales-demo'`. Confirm the SQL editor is open on the new project before running the insert. The seed CLI independently refuses the production project ref.
5. Set the following server environment values on the dedicated portal, auth app, queue worker and seed runner:
   - `PLAYAOS_DEMO_MODE=1`
   - `PLAYAOS_DEMO_PROJECT_REF=<the new Supabase project ref>`
   - `PLAYAOS_DEMO_ORGANIZER_EMAIL`, `PLAYAOS_DEMO_ORGANIZER_PASSWORD`
   - `PLAYAOS_DEMO_VOLUNTEER_EMAIL`, `PLAYAOS_DEMO_VOLUNTEER_PASSWORD`
   - `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `DATABASE_URL` for that project
   - `PLAYAOS_DEMO_ANCHOR_DATE` optionally, as `YYYY-MM-DD`; choose a date that keeps the synthetic events in one calendar year
6. Use `@example.test` style sign-in identities, not personal or customer addresses. Configure Supabase Auth in the demo project to disable public sign-ups and email delivery/OTP; the fixture creates the two confirmed password identities with the service role. Keep the demo project's pgmq queues and credentials isolated from production email workers. Set the Supabase Edge Function secret `PLAYAOS_DEMO_MODE=1` on the demo project's `process-queue` function as well as on the portal and auth deployments. Demo mode suppresses new email enqueueing and delivery from the queue consumer (including already queued messages), platform email, application reply forwarding, Brevo events/contact sync, Auth invitations, retries, broadcasts, SMS verification and payment checkout widgets/URLs. The queue consumer acknowledges queued email without contacting a provider, so it cannot replay after demo mode is disabled.

## Seed and reset

Run a read-only fixture plan first:

```bash
pnpm demo:events:dry-run
```

Seed or repair the canonical fixture rows:

```bash
pnpm demo:events:seed
```

Restore the nonprofit baseline, camp participation, fee obligations and camp details while preserving the two tagged Supabase Auth identities:

```bash
pnpm demo:events:reset
```

The manifest records the exact deterministic organization, profile, event and child row IDs. Reset verifies that list against the fixture definition, removes rows scoped to those exact demo events in one transaction, and recreates the baseline. It never deletes Auth users, whole organizations, unrelated profiles or the database.

The organizer and volunteer passwords are supplied through secret storage and are never generated or printed by the tool. Existing Auth identities are reused only when their protected `app_metadata` carries this fixture key and persona; a pre-existing non-demo identity causes the seed to stop.

## Baseline

Harbor Community Collective has 24 synthetic profiles and two overlapping events: 10/10 confirmed/7 orientation complete/3 of 4 shift seats occupied for Community Arts Weekend, and 6/6 confirmed/4 orientation complete/2 of 3 seats occupied for Neighborhood Volunteer Day. Camp Ember has separate Burning Man, Love Burn and Burning Flipside event IDs, one shared camp profile, per-event participation and camp logistics, and per-event fee assignments. Dates are synthetic and do not describe real festival schedules.
