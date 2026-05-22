"use client";

import { useEffect, useState, useTransition } from "react";

import { Search } from "lucide-react";

import type { DriveFile } from "@/lib/google/drive";

import { listDriveFiles } from "./actions";
import { FileCard } from "./file-card";

interface DriveBrowserProps {
  initialFiles: DriveFile[];
  folderId?: string;
}

export function DriveBrowser({ initialFiles, folderId }: DriveBrowserProps) {
  const [files, setFiles] = useState(initialFiles);
  const [searchQuery, setSearchQuery] = useState("");
  const [isPending, startTransition] = useTransition();
  const [isSearching, setIsSearching] = useState(false);

  // Sync local files state to props when the page navigates between folders.
  // `useState(initialFiles)` only seeds on first render; without this, a
  // folder switch leaves the previous folder's listing visible.
  useEffect(() => {
    setFiles(initialFiles);
    setIsSearching(false);
    setSearchQuery("");
  }, [initialFiles]);

  function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    if (!searchQuery.trim()) {
      // Clear search — reload folder
      setIsSearching(false);
      setFiles(initialFiles);
      return;
    }

    setIsSearching(true);
    startTransition(async () => {
      // Scope the search to the active folder (when set) so the user
      // doesn't get global results when searching from a subfolder.
      const result = await listDriveFiles(folderId, searchQuery.trim());
      if (result.success) {
        setFiles(result.data);
      }
    });
  }

  function handleClearSearch() {
    setSearchQuery("");
    setIsSearching(false);
    setFiles(initialFiles);
  }

  return (
    <div className="space-y-4">
      {/* Search */}
      <form onSubmit={handleSearch} className="flex gap-2">
        <div className="relative flex-1">
          <Search
            className="absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-base-content/40"
            aria-hidden="true"
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search files..."
            aria-label="Search Google Drive files"
            className="input input-bordered w-full bg-base-200 pl-9"
          />
        </div>
        <button type="submit" disabled={isPending} className="btn btn-primary">
          {isPending ? "Searching..." : "Search"}
        </button>
        {isSearching && (
          <button type="button" onClick={handleClearSearch} className="btn btn-ghost">
            Clear
          </button>
        )}
      </form>

      {/* File count */}
      <p className="text-base-content/60 text-sm">
        {files.length} items{isSearching ? " (search results)" : ""}
      </p>

      {/* File grid */}
      {files.length > 0 ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {files.map((file) => (
            <FileCard key={file.id} file={file} />
          ))}
        </div>
      ) : (
        <div className="rounded-lg border py-12 text-center text-base-content/60">
          <p>{isSearching ? "No files match your search." : "This folder is empty."}</p>
        </div>
      )}
    </div>
  );
}
