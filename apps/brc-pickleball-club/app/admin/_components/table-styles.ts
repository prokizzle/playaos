// app/admin/_components/table-styles.ts
// Shared Tailwind descendant-selector class strings for DataTable components.
// These styles are currently copy-pasted in application-table.tsx and
// member-table.tsx. New tables (audit-table) import from here. Older tables
// should migrate to these constants as they are touched.

export const columnHeaderClass = [
  "[&_button]:inline-flex [&_button]:items-center [&_button]:gap-1 [&_button]:text-court [&_button:hover]:text-court-dark",
  "[&_svg]:h-3.5 [&_svg]:w-3.5 [&_svg]:opacity-60",
  "[&>div]:relative",
  "[&_ul]:absolute [&_ul]:left-0 [&_ul]:top-full [&_ul]:z-20 [&_ul]:mt-1 [&_ul]:min-w-[9rem] [&_ul]:list-none [&_ul]:rounded-md [&_ul]:border [&_ul]:border-court/15 [&_ul]:bg-white [&_ul]:py-1 [&_ul]:shadow-lg",
  "[&_ul_button]:flex [&_ul_button]:w-full [&_ul_button]:items-center [&_ul_button]:gap-2 [&_ul_button]:px-3 [&_ul_button]:py-1.5 [&_ul_button]:text-left [&_ul_button]:font-normal [&_ul_button]:text-court [&_ul_button:hover]:bg-court/5",
].join(" ");

export const tableClass = [
  "w-full rounded-lg border border-court/15 bg-white",
  "[&_table]:w-full [&_table]:text-left [&_table]:text-sm",
  "[&_thead]:border-b [&_thead]:border-court/15 [&_thead]:bg-court/5",
  "[&_th]:px-4 [&_th]:py-3 [&_th]:font-medium [&_th]:align-bottom [&_th]:whitespace-nowrap",
  "[&_tbody_tr]:border-b [&_tbody_tr]:border-court/10 [&_tbody_tr:last-child]:border-0",
  "[&_tbody_tr:hover]:bg-court/5",
  "[&_td]:px-4 [&_td]:py-3 [&_td]:align-top",
].join(" ");

export const viewOptionsClass = [
  "relative",
  "[&>button]:inline-flex [&>button]:items-center [&>button]:gap-2 [&>button]:rounded-md [&>button]:border [&>button]:border-court/20 [&>button]:bg-white [&>button]:px-3 [&>button]:py-2 [&>button]:text-sm [&>button]:text-court [&>button:hover]:bg-court/5",
  "[&_svg]:h-4 [&_svg]:w-4",
  "[&>div]:absolute [&>div]:right-0 [&>div]:top-full [&>div]:z-20 [&>div]:mt-1 [&>div]:min-w-[12rem] [&>div]:rounded-md [&>div]:border [&>div]:border-court/15 [&>div]:bg-white [&>div]:p-2 [&>div]:shadow-lg",
  "[&>div_p]:px-1 [&>div_p]:pb-1 [&>div_p]:text-xs [&>div_p]:font-medium [&>div_p]:text-court/50",
  "[&_label]:flex [&_label]:items-center [&_label]:gap-2 [&_label]:rounded [&_label]:px-1 [&_label]:py-1 [&_label]:text-sm [&_label]:capitalize [&_label:hover]:bg-court/5",
].join(" ");

export const paginationClass = [
  "mt-4 flex flex-wrap items-center justify-between gap-4 text-court/70 text-sm",
  "[&>div:last-child]:flex [&>div:last-child]:flex-wrap [&>div:last-child]:items-center [&>div:last-child]:gap-4",
  "[&>div:last-child>div:first-child]:flex [&>div:last-child>div:first-child]:items-center [&>div:last-child>div:first-child]:gap-2",
  "[&>div:last-child>div:last-child]:flex [&>div:last-child>div:last-child]:items-center [&>div:last-child>div:last-child]:gap-1",
  "[&_select]:rounded-md [&_select]:border [&_select]:border-court/20 [&_select]:bg-white [&_select]:px-2 [&_select]:py-1 [&_select]:text-court",
  "[&_button]:inline-flex [&_button]:items-center [&_button]:justify-center [&_button]:rounded-md [&_button]:border [&_button]:border-court/20 [&_button]:bg-white [&_button]:p-1.5 [&_button]:text-court [&_button:hover]:bg-court/5 [&_button:disabled]:pointer-events-none [&_button:disabled]:opacity-40",
  "[&_button_svg]:h-4 [&_button_svg]:w-4",
].join(" ");
