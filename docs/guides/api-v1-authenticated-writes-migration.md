# Migrating authenticated writes to `/api/v1` (PLA-1203 / ADR-087)

Authenticated admin and member writes that lived under `/api/embed/v1` are now
also published on `/api/v1`. Embed paths remain as aliases with the old auth
model until a later removal ticket.

## Credentials on `/api/v1`

| Header | Role |
|--------|------|
| `Authorization: Bearer pk_live_*` | Org API key (camp) |
| `X-PlayaOS-Member-Token: <Supabase JWT>` | Acting member |

Admin routes additionally require the member's profile role to be `admin` or
`super_admin` (403 otherwise).

## Dual-path client

`@playaos/api-client` `admin.*` and member self/shift helpers call `/api/v1`
when the client was created with `memberToken` / `withMember()`. Without a
member token they keep calling embed-admin (Bearer JWT only).

## Retained on embed (do not migrate)

Widget `/directory`, `/dues/me`, public `/config`/`/commitments`, waiver sign,
anonymous application submit, `/schedule/{token}` — see ADR-087 retained table.
