#!/bin/bash
set -euo pipefail

# play-store-service-account.json is written locally before running eas submit.
# Nothing to do here during the EAS build phase.
echo "ℹ️  eas-build-pre-install: nothing to do"
exit 0
