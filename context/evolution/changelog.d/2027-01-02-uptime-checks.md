## 2027-01-02 — Scheduled uptime checks

- `.github/workflows/uptime.yml` checks the website, admin console, sign-in, a camp portal, and the API with its database about every 10 minutes. An outage opens one GitHub issue assigned to the repository owner, which closes when every site responds again.
- Sites that this public repository should not name go in the `UPTIME_EXTRA_URLS` secret and are reported by position.
- GitHub can start scheduled runs late, so an alert can be delayed.
