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
  writeVersion: 1;
}

export interface PackingSnapshot extends Omit<PackingListResponse, 'memberStatuses'> {
  memberStatuses: Record<string, MemberPackingStatus>;
}
