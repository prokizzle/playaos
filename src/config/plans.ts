export interface PlanDefinition {
  id: string;
  name: string;
  description: string;
  priceMonthly: number; // USD/month (0 = free)
  priceAnnual: number; // USD/year (0 = free)
  maxMembers: number;
  maxAdmins: number;
  maxCamps: number;
  maxBroadcasts: number;
  memberPortal: boolean; // applications, dues, member-facing features
  customDomain: boolean;
  support: string;
}

export const PLANS: Record<string, PlanDefinition> = {
  free: {
    id: "free",
    name: "Free",
    description: "Admin tools for small or new camps",
    priceMonthly: 0,
    priceAnnual: 0,
    maxMembers: 10,
    maxAdmins: 5,
    maxCamps: 1,
    maxBroadcasts: 0,
    memberPortal: false,
    customDomain: false,
    support: "Community",
  },
  camp: {
    id: "camp",
    name: "Camp",
    description: "Full member lifecycle for active camps",
    priceMonthly: 19,
    priceAnnual: 190,
    maxMembers: 200,
    maxAdmins: 10,
    maxCamps: 1,
    maxBroadcasts: 1000,
    memberPortal: true,
    customDomain: true,
    support: "Email",
  },
  network: {
    id: "network",
    name: "Network",
    description: "For collectives and multi-camp organizations",
    priceMonthly: 49,
    priceAnnual: 490,
    maxMembers: Infinity,
    maxAdmins: Infinity,
    maxCamps: 10,
    maxBroadcasts: Infinity,
    memberPortal: true,
    customDomain: true,
    support: "Priority",
  },
};
