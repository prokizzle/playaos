import type { DataTableColumnHeaderProps } from "@playaos/ui";
import { DataTableColumnHeader as HeadlessDataTableColumnHeader } from "@playaos/ui";
import type { RowData } from "@tanstack/table-core";

import { cn } from "../lib/cn.js";

export type { DataTableColumnHeaderProps };

export function DataTableColumnHeader<TData extends RowData, TValue>({
  className,
  ...props
}: DataTableColumnHeaderProps<TData, TValue>) {
  return (
    <HeadlessDataTableColumnHeader
      className={cn(
        "flex items-center gap-1",
        "[&_button:hover]:bg-gray-100 [&_button:hover]:text-gray-900 [&_button]:flex [&_button]:cursor-pointer [&_button]:items-center [&_button]:gap-1 [&_button]:rounded [&_button]:px-1 [&_button]:py-0.5 [&_button]:font-medium [&_button]:text-gray-600 [&_button]:text-xs",
        "[&_svg]:h-3.5 [&_svg]:w-3.5 [&_svg]:shrink-0 [&_svg]:text-gray-400",
        "[&_ul]:absolute [&_ul]:z-10 [&_ul]:mt-1 [&_ul]:min-w-[8rem] [&_ul]:overflow-hidden [&_ul]:rounded-md [&_ul]:border [&_ul]:border-gray-200 [&_ul]:bg-white [&_ul]:shadow-md",
        "[&_li_button:hover]:bg-gray-50 [&_li_button]:flex [&_li_button]:w-full [&_li_button]:items-center [&_li_button]:gap-2 [&_li_button]:px-3 [&_li_button]:py-1.5 [&_li_button]:text-sm",
        "[&_[data-open=true]]:relative",
        className,
      )}
      {...props}
    />
  );
}
