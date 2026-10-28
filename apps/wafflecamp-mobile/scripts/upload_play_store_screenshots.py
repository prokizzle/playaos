#!/usr/bin/env python3
"""Upload Play Store phone screenshots directly via Android Publisher API.

Usage:
    python3 scripts/upload_play_store_screenshots.py

Expects screenshots at:
    fastlane/metadata/android/en-US/images/phoneScreenshots/*.png
"""

import os
import sys
from pathlib import Path

from googleapiclient.discovery import build
from googleapiclient.http import MediaFileUpload
from google.oauth2.service_account import Credentials

PACKAGE_NAME = "com.feelingmindful.wafflecamp"
LANGUAGE     = "en-US"
IMAGE_TYPE   = "phoneScreenshots"
KEY_PATH     = "fastlane/google-play-key.json"
SHOTS_DIR    = "fastlane/metadata/android/en-US/images/phoneScreenshots"
SCOPES       = ["https://www.googleapis.com/auth/androidpublisher"]

def main():
    root = Path(__file__).parent.parent
    key_path = root / KEY_PATH
    shots_dir = root / SHOTS_DIR

    if not key_path.exists():
        print(f"ERROR: key not found at {key_path}", file=sys.stderr)
        sys.exit(1)

    if not shots_dir.exists():
        print(f"ERROR: screenshots directory not found at {shots_dir}", file=sys.stderr)
        sys.exit(1)

    pngs = sorted(shots_dir.glob("*.png"))
    if not pngs:
        print(f"ERROR: no PNG files in {shots_dir}", file=sys.stderr)
        sys.exit(1)

    print(f"Found {len(pngs)} screenshots: {[p.name for p in pngs]}")

    credentials = Credentials.from_service_account_file(str(key_path), scopes=SCOPES)
    service = build("androidpublisher", "v3", credentials=credentials)
    edits = service.edits()

    # Create edit
    print("Creating edit...")
    edit = edits.insert(body={}, packageName=PACKAGE_NAME).execute()
    edit_id = edit["id"]
    print(f"Edit ID: {edit_id}")

    # Delete existing screenshots first (replace-all semantics)
    print(f"Clearing existing {IMAGE_TYPE} for {LANGUAGE}...")
    try:
        edits.images().deleteall(
            packageName=PACKAGE_NAME,
            editId=edit_id,
            language=LANGUAGE,
            imageType=IMAGE_TYPE,
        ).execute()
        print("  cleared.")
    except Exception as e:
        print(f"  (nothing to clear or error: {e})")

    # Upload each screenshot
    for i, png in enumerate(pngs, start=1):
        print(f"Uploading {png.name} ({i}/{len(pngs)})...")
        media = MediaFileUpload(str(png), mimetype="image/png", resumable=False)
        result = edits.images().upload(
            packageName=PACKAGE_NAME,
            editId=edit_id,
            language=LANGUAGE,
            imageType=IMAGE_TYPE,
            media_body=media,
        ).execute()
        print(f"  → id={result['image']['id']}")

    # Commit edit
    print("Committing edit...")
    commit = edits.commit(packageName=PACKAGE_NAME, editId=edit_id).execute()
    print(f"Done! Edit {commit['id']} committed.")
    print(f"Uploaded {len(pngs)} screenshots to Play Store ({LANGUAGE} / {IMAGE_TYPE}).")

if __name__ == "__main__":
    os.chdir(Path(__file__).parent.parent)
    main()
