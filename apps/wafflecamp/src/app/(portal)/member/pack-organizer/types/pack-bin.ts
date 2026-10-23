import type { PackTransportType } from "../actions";

export interface PackBin {
  id: string;
  name: string;
  transport_type: PackTransportType | string;
  sort_order?: number | null;
  year?: number;
}

export type PackBinRow = PackBin;
