"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";

interface VendorFiltersProps {
  years: number[];
  currentYear: number;
  currentType: string;
}

export function VendorFilters({ years, currentYear, currentType }: VendorFiltersProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  function updateParam(key: string, value: string) {
    const params = new URLSearchParams(searchParams.toString());
    params.set(key, value);
    router.push(`${pathname}?${params.toString()}`);
  }

  return (
    <div className="flex flex-wrap gap-3">
      <fieldset className="fieldset">
        <label className="fieldset-legend text-sm" htmlFor="vendor-year-filter">
          Year
        </label>
        <select
          id="vendor-year-filter"
          className="select select-bordered select-sm bg-base-200"
          value={currentYear}
          onChange={(e) => updateParam("year", e.target.value)}
        >
          {years.map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </select>
      </fieldset>

      <fieldset className="fieldset">
        <label className="fieldset-legend text-sm" htmlFor="vendor-type-filter">
          Vendor Type
        </label>
        <select
          id="vendor-type-filter"
          className="select select-bordered select-sm bg-base-200"
          value={currentType}
          onChange={(e) => updateParam("type", e.target.value)}
        >
          <option value="all">All Types</option>
          <option value="contractor">Contractor</option>
          <option value="on_playa">On-Playa</option>
        </select>
      </fieldset>
    </div>
  );
}
