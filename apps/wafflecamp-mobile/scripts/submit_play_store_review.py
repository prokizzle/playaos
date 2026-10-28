#!/usr/bin/env python3
"""Promote the latest build to production and submit for Google Play review."""

import os
from google.oauth2 import service_account
from googleapiclient.discovery import build

PACKAGE_NAME = "com.feelingmindful.wafflecamp"
KEY_PATH = os.path.join(os.path.dirname(__file__), "..", "fastlane", "google-play-key.json")
SCOPES = ["https://www.googleapis.com/auth/androidpublisher"]

VERSION_CODE = "46"
RELEASE_NAME = "1.0.0"
RELEASE_NOTES = "Initial release of Waffles & House — the official app for our Burning Man theme camp."


def main():
    credentials = service_account.Credentials.from_service_account_file(KEY_PATH, scopes=SCOPES)
    service = build("androidpublisher", "v3", credentials=credentials)
    edits = service.edits()

    print("Creating edit...")
    edit = edits.insert(packageName=PACKAGE_NAME, body={}).execute()
    edit_id = edit["id"]
    print(f"Edit ID: {edit_id}")

    print(f"Promoting version code {VERSION_CODE} to production track...")
    edits.tracks().update(
        packageName=PACKAGE_NAME,
        editId=edit_id,
        track="production",
        body={
            "track": "production",
            "releases": [
                {
                    "name": RELEASE_NAME,
                    "versionCodes": [VERSION_CODE],
                    "status": "inProgress",
                    "userFraction": 0.99,
                    "countryTargeting": {
                        "countries": [],
                        "includeRestOfWorld": True,
                    },
                    "releaseNotes": [
                        {
                            "language": "en-US",
                            "text": RELEASE_NOTES,
                        }
                    ],
                }
            ],
        },
    ).execute()

    print("Committing edit (submits for Google review)...")
    result = edits.commit(
        packageName=PACKAGE_NAME,
        editId=edit_id,
        changesNotSentForReview=False,
    ).execute()
    print(f"Submitted. Edit committed: {result['id']}")
    print("App is now in review on Google Play.")


if __name__ == "__main__":
    main()
