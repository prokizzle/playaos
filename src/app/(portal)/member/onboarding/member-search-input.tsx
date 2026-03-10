"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";

import { X } from "lucide-react";

export interface MemberSearchResult {
  id: string;
  name: string;
}

interface Props {
  label: string;
  placeholder?: string;
  excludeIds?: string[];
  onSelect: (member: MemberSearchResult) => void;
  disabled?: boolean;
}

export function MemberSearchInput({
  label,
  placeholder = "Search by name…",
  excludeIds = [],
  onSelect,
  disabled,
}: Props) {
  const inputId = useId();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<MemberSearchResult[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [showDropdown, setShowDropdown] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);

  const search = useCallback(
    async (q: string) => {
      // Abort any in-flight request to prevent stale results
      abortRef.current?.abort();

      if (!q.trim()) {
        setResults([]);
        return;
      }

      const controller = new AbortController();
      abortRef.current = controller;

      setIsLoading(true);
      try {
        const res = await fetch(`/api/member/directory?q=${encodeURIComponent(q)}&limit=10`, {
          signal: controller.signal,
        });
        if (!res.ok) throw new Error("Search failed");
        const data = (await res.json()) as { members: MemberSearchResult[] };
        setResults(data.members.filter((m) => !excludeIds.includes(m.id)));
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setResults([]);
      } finally {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      }
    },
    [excludeIds],
  );

  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => search(query), 300);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      abortRef.current?.abort();
    };
  }, [query, search]);

  // Close dropdown on outside click
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setShowDropdown(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  function handleSelect(member: MemberSearchResult) {
    onSelect(member);
    setQuery("");
    setResults([]);
    setShowDropdown(false);
  }

  return (
    <div ref={wrapperRef} className="relative">
      <label className="fieldset-legend" htmlFor={inputId}>
        {label}
      </label>
      <input
        id={inputId}
        type="text"
        className="input input-bordered w-full"
        placeholder={placeholder}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setShowDropdown(true);
        }}
        onFocus={() => setShowDropdown(true)}
        disabled={disabled}
        autoComplete="off"
      />
      {showDropdown && (query.trim() || isLoading) && (
        <ul className="absolute z-50 mt-1 w-full rounded-box border border-base-300 bg-base-100 shadow-lg">
          {isLoading && (
            <li className="p-3 text-center text-base-content/60 text-sm">
              <span className="loading loading-spinner loading-xs" />
            </li>
          )}
          {!isLoading && results.length === 0 && query.trim() && (
            <li className="p-3 text-center text-base-content/60 text-sm">No members found</li>
          )}
          {results.map((member) => (
            <li key={member.id}>
              <button
                type="button"
                className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-base-200"
                onMouseDown={(e) => {
                  e.preventDefault();
                  handleSelect(member);
                }}
              >
                {member.name}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

interface SelectedMemberTagProps {
  member: MemberSearchResult;
  onRemove: () => void;
  disabled?: boolean;
}

export function SelectedMemberTag({ member, onRemove, disabled }: SelectedMemberTagProps) {
  return (
    <span className="badge badge-outline gap-1">
      {member.name}
      {!disabled && (
        <button type="button" aria-label={`Remove ${member.name}`} onClick={onRemove} className="cursor-pointer">
          <X className="h-3 w-3" />
        </button>
      )}
    </span>
  );
}
