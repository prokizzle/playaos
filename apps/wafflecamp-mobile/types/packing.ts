export interface PackingCategory {
  id: string;
  name: string;
  sortOrder: number;
}

export interface PackingItem {
  id: string;
  categoryId: string;
  name: string;
  priority: string;
  notes?: string;
  sortOrder: number;
}

export interface MemberPackingStatus {
  itemId: string;
  status: string;
  memberNotes?: string;
}

export interface CustomPackingItem {
  id: string;
  name: string;
  status: string;
  year: number;
}

export interface PackingListResponse {
  year?: number;
  apiBaseUrl?: string;
  writeContext?: PackingWriteContext;
  categories: PackingCategory[];
  items: PackingItem[];
  memberStatuses: Map<string, MemberPackingStatus>;
  customItems: CustomPackingItem[];
}

export interface PackingWriteContext {
  profileId: string;
  backend: 'legacy' | 'playaos';
  year: number;
  /** The event the list was read for (ADR-132, playa-0i3qp.11.4.7); absent on older entries. */
  eventId?: string;
  writeVersion: 1;
}

export interface PackingSnapshot extends Omit<PackingListResponse, 'memberStatuses'> {
  memberStatuses: Record<string, MemberPackingStatus>;
}
