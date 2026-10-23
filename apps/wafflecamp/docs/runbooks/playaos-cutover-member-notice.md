# PlayaOS cutover member notice — draft

**Status: draft; send only after cutover readiness is confirmed. Not sent.**

Before sending, confirm the deployed camp slug and replace `{camp-slug}` below. Confirm production sign-in, Google reconnections, import reconciliation, storage access, and mobile maintenance/write-freeze acceptance using the [backend flip runbook](./playaos-backend-flip.md). This draft does not announce a launch date or claim that the production switch has happened. Do not claim all installed apps have received an OTA or that the replacement is available before release.

## Member message

Subject: What to expect when Waffles moves to PlayaOS

We're preparing to connect the Waffles website to PlayaOS. You'll keep using the Waffles website at `https://wafflecamp.com`, including its admin and member areas. We'll confirm when it's ready. Here's what will change:

- **Sign-in:** Start from the usual Waffles sign-in page. The new flow takes you to `https://auth.playaos.app` and returns you to Waffles. The camp's PlayaOS portal is `https://{camp-slug}.playaos.app`; its camp-specific sign-in page is `https://auth.playaos.app/c/{camp-slug}/login`. Use your existing account's email or connected sign-in provider.
- **Google connections:** Existing Waffles Google authorizations do not carry over. People using Google Calendar, Contacts, or other Google integrations need to reconnect in PlayaOS. Interviewers and camp-calendar administrators also need their relevant connections checked before relying on scheduling or exports.
- **Packing:** Packing bins remain available across camp years, including empty bins. Item placements belong to the selected camp year. Imported bins use the generic “other” type. Legacy transport details, custom ordering, and year-specific bin visibility do not carry over. Placements that cannot be matched to an item slug are skipped and recorded in the import report. Packing priorities and the legacy “Review” status also do not carry over.
- **Some pages open the camp portal:** Calendar, Contacts, integrations, payments, account settings, and some administrative or member reports open the corresponding PlayaOS camp page. These are part of the supported workflow; you may be asked to sign in there. Other supported Waffles pages continue to work through PlayaOS.
- **Account deletion affects every camp:** Account settings in the camp portal link to `https://auth.playaos.app/account/delete`. This deletes your shared account across all camp memberships, not just Waffles. The flow protects camps from losing their sole owner or sole administrator. Personal storage and packing containers are cleaned up, sign-in access and shared sessions are removed, and operational history that must remain is anonymized. If cleanup is interrupted, follow the retry or support instructions shown; do not create another account to retry.
- **Updates may take up to 15 seconds:** Relevant website views refresh every 15 seconds while visible, and refresh when you return, focus the page, or reconnect. Your own successful changes still refresh immediately.
- **The mobile app is temporarily paused:** Compatible updates show an off-season maintenance screen with a button to open the camp website. Your saved offline edits stay on your device; do not uninstall the app or clear its storage to resolve maintenance. We will announce when a replacement is available in the App Store and provide update instructions. Until then, use the Waffles website. Some older installations may need to reopen/relaunch before receiving the maintenance update.

We'll share the readiness confirmation and any steps you need to take before the switch.
