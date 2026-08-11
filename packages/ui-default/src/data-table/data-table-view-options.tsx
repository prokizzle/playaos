import type { DataTableViewOptionsProps } from "@playaos/ui";
import { DataTableViewOptions as HeadlessDataTableViewOptions } from "@playaos/ui";
import type { RowData } from "@tanstack/table-core";

import { cn } from "../lib/cn.js";

export type { DataTableViewOptionsProps };

export function DataTableViewOptions<TData extends RowData>({ className, ...props }: DataTableViewOptionsProps<TData>) {
  return (
    <HeadlessDataTableViewOptions
      className={cn(
        "relative",
        "[&>button:hover]:bg-gray-50 [&>button]:inline-flex [&>button]:min-h-11 [&>button]:items-center [&>button]:gap-1.5 [&>button]:rounded-md [&>button]:border [&>button]:border-gray-200 [&>button]:bg-white [&>button]:px-3 [&>button]:py-1.5 [&>button]:font-medium [&>button]:text-gray-700 [&>button]:text-sm [&>button]:shadow-sm [&>button]:transition-colors",
        "[&>button_svg]:h-4 [&>button_svg]:w-4 [&>button_svg]:text-gray-500",
        "[&_[data-open=true]>div]:absolute [&_[data-open=true]>div]:right-0 [&_[data-open=true]>div]:z-10 [&_[data-open=true]>div]:mt-1 [&_[data-open=true]>div]:min-w-[12rem] [&_[data-open=true]>div]:rounded-md [&_[data-open=true]>div]:border [&_[data-open=true]>div]:border-gray-200 [&_[data-open=true]>div]:bg-white [&_[data-open=true]>div]:p-2 [&_[data-open=true]>div]:shadow-lg",
        "[&_p]:px-2 [&_p]:pb-1 [&_p]:font-semibold [&_p]:text-gray-500 [&_p]:text-xs [&_p]:uppercase [&_p]:tracking-wide",
        "[&_label:hover]:bg-gray-50 [&_label]:flex [&_label]:cursor-pointer [&_label]:items-center [&_label]:gap-2 [&_label]:rounded [&_label]:px-2 [&_label]:py-1.5 [&_label]:text-gray-700 [&_label]:text-sm",
        "[&_input[type=checkbox]]:h-4 [&_input[type=checkbox]]:w-4 [&_input[type=checkbox]]:rounded [&_input[type=checkbox]]:border-gray-300",
        className,
      )}
      {...props}
    />
  );
}
