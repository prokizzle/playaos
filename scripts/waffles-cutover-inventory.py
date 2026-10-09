#!/usr/bin/env python3
"""Read-only source inventory and evidence gate. Never arms jobs or sends notices."""
import argparse
import hashlib
import json
from pathlib import Path

FUNCTIONS = {
    "email-drain": "supabase/functions/process-queue/consumers/email.ts",
    "givebutter-queue-consumer": "supabase/functions/process-queue/index.ts",
    "photo-export-drain": "supabase/functions/process-queue/consumers/photo-export.ts",
    "sync-burn-data": "supabase/functions/process-queue/consumers/bm-sync.ts",
    "send-expo-notification": "supabase/functions/process-queue/consumers/push.ts",
    "apple-auth-webhook": "supabase/functions/apple-auth-webhook/index.ts",
    "delete-account": "packages/portal-data/src/members/delete-account.ts",
}
GATES = ["mobile-host", "oauth-rehearsal", "google-interviewers", "google-camp-refresh",
         "google-token-health-run", "sheetdb-seven-tabs", "provider-ownership", "member-notice",
         "rehearsal-1", "rehearsal-2", "storage-downloads", "auth-reconciliation",
         "second-session-polling", "legacy-schedules"]


def fingerprint(path):
    return hashlib.sha256(path.read_bytes()).hexdigest() if path.is_file() else None


def inventory(root, legacy, evidence):
    functions = []
    for name, target in FUNCTIONS.items():
        source = legacy / "supabase/functions" / name / "index.ts"
        schedule_files = [str(p.relative_to(legacy)) for p in sorted((legacy / "supabase/migrations").glob("*.sql"))
                          if name in p.read_text()]
        functions.append({"legacy": name, "sourceSha256": fingerprint(source), "target": target,
                          "targetSha256": fingerprint(root / target), "scheduleSources": schedule_files,
                          "mobileDisposition": "retain until installed-client routing and dependencies verified"})
    gates = []
    for name in GATES:
        item = evidence.get(name, {})
        artifact = Path(item.get("artifact", ""))
        digest = fingerprint(artifact)
        verified = (item.get("status") == "verified" and bool(item.get("verifiedAt"))
                    and bool(item.get("operator")) and digest is not None
                    and digest == item.get("sha256"))
        gates.append({"gate": name, "status": "verified" if verified else "pending",
                      "artifact": str(artifact) if digest else None, "sha256": digest})
    return {"functions": functions, "gates": gates,
            "readyForWebFlip": all(g["status"] == "verified" for g in gates)
            and all(f["sourceSha256"] and f["targetSha256"] for f in functions),
            "observation": "72-hour production watch starts after flip; decommission not authorized"}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--legacy-repo", type=Path, required=True)
    parser.add_argument("--evidence", type=Path)
    args = parser.parse_args()
    evidence = json.loads(args.evidence.read_text()) if args.evidence else {}
    report = inventory(Path(__file__).resolve().parents[1], args.legacy_repo, evidence)
    print(json.dumps(report, indent=2))
    raise SystemExit(0 if report["readyForWebFlip"] else 1)
