// Google Drive API client (read-only)

export interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime: string;
  size?: string;
  webViewLink: string;
  iconLink?: string;
  thumbnailLink?: string;
}

const DRIVE_FILE_FIELDS = "files(id,name,mimeType,modifiedTime,size,webViewLink,iconLink,thumbnailLink)";

/**
 * List files in a folder (or root "My Drive").
 */
export async function listFiles(accessToken: string, folderId?: string, searchQuery?: string): Promise<DriveFile[]> {
  const queryParts: string[] = ["trashed=false"];

  if (searchQuery) {
    queryParts.push(`name contains '${searchQuery.replace(/'/g, "\\'")}'`);
  }

  if (folderId) {
    queryParts.push(`'${folderId}' in parents`);
  } else if (!searchQuery) {
    queryParts.push("('root' in parents or sharedWithMe = true)");
  }

  const baseParams = {
    q: queryParts.join(" and "),
    fields: `nextPageToken,${DRIVE_FILE_FIELDS}`,
    orderBy: "folder,name",
    pageSize: "50",
    includeItemsFromAllDrives: "true",
    supportsAllDrives: "true",
  } as const;

  const collectedFiles: DriveFile[] = [];
  let nextPageToken: string | undefined;

  do {
    const params = new URLSearchParams({
      ...baseParams,
      ...(nextPageToken ? { pageToken: nextPageToken } : {}),
    });

    const response = await fetch(`https://www.googleapis.com/drive/v3/files?${params}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`Failed to list Drive files: ${error}`);
    }

    const data = await response.json();
    collectedFiles.push(...((data.files ?? []) as DriveFile[]));
    nextPageToken = data.nextPageToken as string | undefined;
  } while (nextPageToken && collectedFiles.length < 250);

  return collectedFiles;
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
    const error = await response.text();
    throw new Error(`Failed to get Drive file: ${error}`);
  }

  return response.json();
}

/**
 * Get a file's parent folder names for breadcrumb navigation.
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

    if (!response.ok) break;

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
