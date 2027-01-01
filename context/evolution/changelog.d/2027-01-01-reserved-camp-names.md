## 2027-01-01 — Camp names can't read as "PlayaOS"

- The OAuth consent screen names the camp an app belongs to, so a camp called "PlayaOS" could have passed its own site off as the platform. Creating a camp, platform settings, `PATCH /api/v1/org` and the embed admin org route now reject names that contain "PlayaOS", including spaced and common lookalike spellings.
- One rule in `@playa-os/shared` (`isReservedOrgName`) serves all four. Names such as "Playa Oscar" stay allowed.
