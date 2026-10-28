import { createStateMachine } from '@/lib/state-machine';

export type PackingStatus = 'review' | 'camp_has' | 'have' | 'need' | 'packed';

export const packingStatusMachine = createStateMachine<PackingStatus>('PackingStatus', {
  review: ['camp_has', 'have', 'need'],
  need: ['have', 'camp_has'],
  have: ['packed', 'need'],
  camp_has: [],
  packed: [],
});

const PACKING_STATUS_LABELS: Record<PackingStatus, string> = {
  review: 'Review',
  camp_has: 'Camp Has',
  have: 'Have',
  need: 'Need',
  packed: 'Packed',
};

export function packingStatusLabel(status: PackingStatus): string {
  return PACKING_STATUS_LABELS[status] ?? status;
}
