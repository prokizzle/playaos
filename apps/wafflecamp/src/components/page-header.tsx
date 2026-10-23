// Swapped onto @playaos/ui-kit (PLA-1191). The kit header owns the layout
// contract; this re-export keeps the long-standing `@/components/page-header`
// import path stable for the 60+ call sites.
export { PageHeader, type PageHeaderProps } from "@playaos/ui-kit";
