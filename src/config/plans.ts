export interface PlanDefinition {
  id: string;
  name: string;
  description: string;
  maxMembers: number;
  maxAdmins: number;
  maxCamps: number;
  maxBroadcasts: number;
  customDomain: boolean;
  support: string;
}

export const PLANS: Record<string, PlanDefinition> = {
  free: {
    id: "free",
    name: "Free",
    description: "Get started with the basics",
    maxMembers: 25,
    maxAdmins: 1,
    maxCamps: 1,
    maxBroadcasts: 100,
    customDomain: false,
    support: "Community",
  },
  pro: {
    id: "pro",
    name: "Pro",
    description: "For growing camps",
    maxMembers: 150,
    maxAdmins: 5,
    maxCamps: 3,
    maxBroadcasts: 1000,
    customDomain: true,
    support: "Email",
  },
  scale: {
    id: "scale",
    name: "Scale",
    description: "For large organizations",
    maxMembers: Infinity,
    maxAdmins: Infinity,
    maxCamps: 10,
    maxBroadcasts: Infinity,
    customDomain: true,
    support: "Priority",
  },
};
