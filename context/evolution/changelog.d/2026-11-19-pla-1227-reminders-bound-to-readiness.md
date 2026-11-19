## 2026-11-19 — Weekly reminders chase the readiness set (PLA-1227)

- The weekly member-reminders job loads the event readiness set (`fetchEventMemberReadiness`) once per event and shares it across reminder types.
- `packages/portal-data/src/email/reminder-readiness-binding.ts` names which reminder types are readiness-bound, and by which gate requirement ids: onboarding (any outstanding item), payment (`dues`, `rv_fees`), documents (`waiver`), logistics (`arrival`, `departure`, `transport`).
- Sends readiness does not cover are named exempt nudges, each with a reason in `EXEMPT_REMINDER_TYPES`: `payment_balance`, `documents_other_required`, `logistics_bike_rental`, `logistics_cook_clean`, `photo_avatar`, `photo_fullsize`, `attendance_nudge`. A test fails if a reminder type is neither bound nor exempt.
- Job stats gain `nudges`, a count of sends per nudge name.
- Not changed: which emails send, their content, the readiness report, and the cron schedule (still unarmed).
