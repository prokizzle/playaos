import type { PackBin } from "./pack-bin";

export interface BinWithCounts extends PackBin {
  itemCount: number;
}
