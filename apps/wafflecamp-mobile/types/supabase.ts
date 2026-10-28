import type { Database } from './database';

/** Shorthand for accessing public schema tables */
type Tables = Database['public']['Tables'];
type Enums = Database['public']['Enums'];

/** Row types for common tables */
export type ProfileRow = Tables['profiles']['Row'];
export type ApplicationRow = Tables['applications']['Row'];
export type PaymentRow = Tables['payments']['Row'];
export type InventoryItemRow = Tables['inventory_items']['Row'];
export type TaskRow = Tables['tasks']['Row'];
export type ShiftRow = Tables['shifts']['Row'];

/** Enum types for filters */
export type InventoryCategory = Enums['inventory_category'];
export type InventoryLocation = Enums['inventory_location'];
export type InventoryCondition = Enums['inventory_condition'];
export type TaskStatus = Enums['task_status'];
export type PaymentStatus = Enums['payment_status'];
export type AppRole = Enums['app_role'];
