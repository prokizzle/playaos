#!/usr/bin/env python3
"""Upload Android Play Store store listing metadata (title, short_description, full_description)."""

import sys
from pathlib import Path

from google.oauth2 import service_account
from googleapiclient.discovery import build

PACKAGE_NAME = "com.feelingmindful.wafflecamp"
LANGUAGE = "en-US"
KEY_PATH = Path(__file__).parent.parent / "fastlane" / "google-play-key.json"
METADATA_DIR = Path(__file__).parent.parent / "fastlane" / "metadata" / "android" / LANGUAGE

SCOPES = ["https://www.googleapis.com/auth/androidpublisher"]

REQUIRED_METADATA = ["title.txt", "short_description.txt", "full_description.txt"]


def read_file(name: str) -> str:
    path = METADATA_DIR / name
    with open(path, "r", encoding="utf-8") as f:
        return f.read().strip()


def main() -> None:
    if not KEY_PATH.exists():
        print(f"ERROR: key not found at {KEY_PATH}", file=sys.stderr)
        sys.exit(1)

    for name in REQUIRED_METADATA:
        if not (METADATA_DIR / name).exists():
            print(f"ERROR: metadata file not found: {METADATA_DIR / name}", file=sys.stderr)
            sys.exit(1)

    credentials = service_account.Credentials.from_service_account_file(str(KEY_PATH), scopes=SCOPES)
    service = build("androidpublisher", "v3", credentials=credentials)
    edits = service.edits()

    print("Creating edit...")
    edit = edits.insert(packageName=PACKAGE_NAME, body={}).execute()
    edit_id = edit["id"]
    print(f"Edit ID: {edit_id}")

    title = read_file("title.txt")
    short_description = read_file("short_description.txt")
    full_description = read_file("full_description.txt")

    print(f"Uploading listing for {LANGUAGE}...")
    print(f"  title: {title}")
    print(f"  short_description: {short_description[:60]}...")

    edits.listings().update(
        packageName=PACKAGE_NAME,
        editId=edit_id,
        language=LANGUAGE,
        body={
            "language": LANGUAGE,
            "title": title,
            "shortDescription": short_description,
            "fullDescription": full_description,
        },
    ).execute()

    print("Committing edit...")
    result = edits.commit(packageName=PACKAGE_NAME, editId=edit_id).execute()
    print(f"Done. Committed edit: {result['id']}")


if __name__ == "__main__":
    main()
