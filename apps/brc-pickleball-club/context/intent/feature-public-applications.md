# Feature: BRC applications and reconciliation

## What

Prospective club members submit the answers the club actually asks for and receive
an honest saved-submission result. Organizers can compare historical records with
current applications without merging people or losing original answers.

## Why

A success message must mean the application is saved, and consent must describe
what the applicant explicitly agreed to. Historical ambiguity requires review
before replacing the spreadsheet organizers rely on.

## Acceptance criteria

- Every collected answer remains readable as submitted, including a single-word
  name, optional contact details, explicit bike interest and contribution notes.
- New submissions keep uncollected birthday, acknowledgements and other answers
  unknown. Historical provenance is reviewed before any correction.
- Applicants explicitly acknowledge the principles required by the existing
  approval process. Historical missing consent is never assumed affirmative.
- A failed or uncertain save cannot claim acceptance or start delivery.
- A failed save retains the entered answers and selections for an exact retry.
- Matching retries recover the saved result without repeating mail or spreadsheet
  writes; changing an already accepted request cannot overwrite its answers.
- A recovered confirmation shows its original camp year rather than implying
  acceptance for a later season.
- Delivery failures do not erase an accepted application or claim mail was sent.
- Failure reporting does not expose submitted answers, contact details or private
  retry references.
- Organizers can review duplicate, ambiguous, unmatched and differing historical
  rows. Repeating the same comparison produces the same report without writes.
- Unknown historical season stays unknown. Current-year comparison does not claim
  complete historical parity.
- Spreadsheet continuity remains until reviewed evidence supports retirement;
  reconciliation never sends historical application notifications.

## Related
- [Attached form data](../../../../context/knowledge/anti-patterns/bounded-message-with-attached-form-data.md)
- [Action reset and retry answers](../../../../context/knowledge/anti-patterns/action-reset-discards-retry-answers.md)
- [Consumer isolation](../../../../context/knowledge/patterns/camp-consumer-isolation.md)
- [Fabricated answers](../../../../context/knowledge/anti-patterns/fabricated-application-answers.md)
- [Receipt decision](../../../../context/decisions/059-public-application-receipts.md)
- [Membership lifecycle](../../../../context/intent/feature-membership-lifecycle.md)
- [Camp websites](../../../../context/intent/feature-camp-websites.md)
- [Public API](../../../../context/intent/feature-public-api-and-embeds.md)
- [Communications](../../../../context/intent/feature-communications.md)

## Status
- **Created**: 2026-10-25
- **Status**: Build — historical apply and retirement require reviewed evidence.
