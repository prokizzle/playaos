# Anti-Pattern: Personal OAuth via Org API Key

## Description

Proxying a per-person OAuth integration (Google Drive, interviewer calendar, contacts)
through the public REST API, which authenticates as a **camp** (`orgId` + scopes + `keyId`)
and has no user identity.

## Why It Breaks

The portal Drive browser uses the signed-in admin's Google token. That token's Drive scopes
are `drive.file` + `drive.readonly` on **that person's** Drive, not a camp shared drive.

An API key cannot answer "whose Drive?" Picking any admin's stored token leaks their
personal files to whoever holds the key. Using the org Google connection is also wrong:
that connection is camp-calendar only and is granted calendar scopes, not Drive.

## Wrong

```ts
// invents a user: first admin with a Drive token in this org
const token = await getValidGoogleAccessToken(someAdminId);
return listFiles(token);
```

## Right

Do not expose Drive on `/api/v1`. Camp-owned files go through Documents. A future
org-level Drive connection (mirroring the camp calendar) is a product decision, not
something an API-key adapter can invent.

## Related

- [Feature: Public API and Embeds](../../intent/feature-public-api-and-embeds.md)
- [Decision: API Paradigm](../../decisions/010-api-paradigm.md)
- ADR-027 (org Google connection is camp-calendar, not Drive)
