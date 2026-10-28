import type { Href } from 'expo-router';

export interface CampInfoLinkRow {
  title: string;
  icon: string;
  route: Href;
}

export const CAMP_INFO_LINK_ROWS: ReadonlyArray<CampInfoLinkRow> = [
  {
    title: 'Emergency Contact',
    icon: 'phone-alert',
    route: '/(member)/camp-info/emergency-contact',
  },
  { title: 'Attendance', icon: 'calendar-check', route: '/(member)/camp-info/attendance' },
  { title: 'Transport Logistics', icon: 'truck', route: '/(member)/camp-info/transport' },
  {
    title: 'Container Shipping',
    icon: 'package-variant',
    route: '/(member)/camp-info/container-shipping',
  },
  { title: 'Dietary Restrictions', icon: 'food-apple', route: '/(member)/camp-info/dietary' },
] as const;
