export const DEMO_DEFAULT_WAIT_MS = 4500;

export interface DemoStep {
  title: string;
  route: string;
  narration: string;
  waitMs?: number;
}

export interface DemoFlow {
  id: string;
  title: string;
  description: string;
  storageState?: string;
  requiresAuth?: boolean;
  steps: DemoStep[];
}
