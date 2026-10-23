# External Video/URL Support in Documents

**Date:** 2026-03-14
**Linear:** WAFW-71 (LEO info documents page)

## Problem

Members need to watch video content (LEO info, Burning Man guidance) hosted on Google Drive. The documents system only supports uploaded files via Supabase Storage. Admins need a way to add external video links that display in the same document viewer modal.

## Design

### Database

Add `external_url text` column to `documents` table. Mutually exclusive with `filePath` — a document has one or the other.

### Admin UI

Add an "External Link" tab to the upload document dialog alongside the existing file upload. The tab has a URL text input. When an external URL is provided, no file upload is needed.

### Member UI — Document Viewer Modal

When a document has `external_url` set:
- Render an `<iframe>` embed in the modal instead of `<video>` or DocViewer
- For Google Drive links, convert share URLs to embeddable format (`https://drive.google.com/file/d/{ID}/preview`)
- For YouTube links (future), convert to embed format (`https://www.youtube.com/embed/{ID}`)
- Fallback: render the URL in an iframe directly

### Document List

Show a globe/link icon for external documents (vs file/video icons for uploaded content).

### URL Conversion Helpers

Utility function to detect provider and convert URLs:
- Google Drive: `https://drive.google.com/file/d/{ID}/view` → `https://drive.google.com/file/d/{ID}/preview`
- YouTube (future): `https://youtube.com/watch?v={ID}` → `https://www.youtube.com/embed/{ID}`
- Other: use as-is in iframe

## Rejected Alternatives

- **Download + re-host in Supabase Storage**: Adds storage costs, manual burden, breaks if source updated
- **Open in new tab**: Simplest but inconsistent UX vs other documents in modal
