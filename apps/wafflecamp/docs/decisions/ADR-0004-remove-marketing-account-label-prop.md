# ADR 0004: Remove accountLabel From Marketing Chrome

## Status

Accepted

## Context

PR #258 removed signed-in account labeling from the public marketing site shell.
Before that change, `MarketingNav` and `MarketingFooter` accepted an
`accountLabel` prop so the marketing chrome could display the current user's
account label.

The marketing site now treats the public chrome as unauthenticated presentation.
Portal-specific account state belongs in authenticated portal layouts, not in the
public marketing nav or footer.

## Decision

Remove `accountLabel` from the `MarketingNav` and `MarketingFooter` component
contracts. `src/app/(marketing)/components/marketing-site-shell.tsx` should not
fetch, derive, or pass an account label into marketing chrome.

## Consequences

Marketing pages have a simpler prop contract and no longer mix public-page
navigation with signed-in account state. Future account-aware navigation should
live in portal components or a dedicated authenticated shell instead of
reintroducing account labels to marketing chrome.
