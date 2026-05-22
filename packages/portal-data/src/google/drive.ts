// Google Drive API client (read-only)

export interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime: string;
  size?: string;
  // Optional — Drive can omit webViewLink for some MIME types or shortcut
  // entries. UI guards on this so callers get plain text instead of a
  // broken anchor.
  webViewLink?: string;
  iconLink?: string;
  thumbnailLink?: string;
}

const DRIVE_FILE_FIELDS = "files(id,name,mimeType,modifiedTime,size,webViewLink,iconLink,thumbnailLink)";

/** Escape backslashes + single quotes for Drive API query literal strings. */
function escapeDriveQueryValue(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

/**
 * List files in a folder (or root "My Drive").
 *
 * - No `searchQuery`, no `folderId`: lists `'root' in parents`.
 * - No `searchQuery`, with `folderId`: lists that folder's children.
 * - With `searchQuery` and `folderId`: searches by name within that folder.
 * - With `searchQuery` and no `folderId`: searches by name globally across
 *   the user's Drive (intentional — callers who want folder-scoped search
 *   must pass `folderId` explicitly).
 *
 * The root-only constraint is only applied when neither a search query
 * nor a folder id is provided, so global search remains accessible.
 */
export async function listFiles(accessToken: string, folderId?: string, searchQuery?: string): Promise<DriveFile[]> {
  const queryParts: string[] = ["trashed=false"];

  if (searchQuery) {
    queryParts.push(`name contains '${escapeDriveQueryValue(searchQuery)}'`);
  }
  if (folderId) {
    queryParts.push(`'${escapeDriveQueryValue(folderId)}' in parents`);
  } else if (!searchQuery) {
    // Default to root only when not searching — global search remains
    // possible by passing searchQuery without a folderId.
    queryParts.push("'root' in parents");
  }

  const params = new URLSearchParams({
    q: queryParts.join(" and "),
    fields: `nextPageToken,${DRIVE_FILE_FIELDS}`,
    orderBy: "folder,name",
    pageSize: "50",
  });

  const response = await fetch(`https://www.googleapis.com/drive/v3/files?${params}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!response.ok) {
    // Don't leak the raw API response into the thrown Error — Drive
    // responses can echo back tokens / internal identifiers in error text.
    throw new Error(`Failed to list Drive files (HTTP ${response.status})`);
  }

  const data = await response.json();
  return data.files ?? [];
}

/**
 * Get a single file's metadata.
 */
export async function getFile(accessToken: string, fileId: string): Promise<DriveFile> {
  const params = new URLSearchParams({
    fields: "id,name,mimeType,modifiedTime,size,webViewLink,iconLink,thumbnailLink",
  });

  const response = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?${params}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!response.ok) {
    // Sanitized error — see note in listFiles.
    throw new Error(`Failed to get Drive file (HTTP ${response.status})`);
  }

  return response.json();
}

/**
 * Get a file's parent folder names for breadcrumb navigation.
 *
 * Throws on the first fetch failure rather than silently returning a partial
 * path — a partial breadcrumb chain misleads callers into thinking the user
 * navigated to a location they didn't actually reach.
 */
export async function getFilePath(accessToken: string, fileId: string): Promise<Array<{ id: string; name: string }>> {
  const path: Array<{ id: string; name: string }> = [];
  let currentId = fileId;

  // Walk up the parent chain (max 10 levels)
  for (let i = 0; i < 10; i++) {
    const params = new URLSearchParams({ fields: "id,name,parents" });
    const response = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(currentId)}?${params}`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );

    if (!response.ok) {
      throw new Error(`Failed to resolve Drive breadcrumb (HTTP ${response.status})`);
    }

    const file = await response.json();
    path.unshift({ id: file.id, name: file.name });

    if (!file.parents || file.parents.length === 0) break;
    currentId = file.parents[0];
  }

  return path;
}

export function isFolder(mimeType: string): boolean {
  return mimeType === "application/vnd.google-apps.folder";
}
