import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { api } from '@/lib/api';
import { getMinimumTierForTransport } from '@/lib/content/camp-info';
import { queryKeys } from '@/lib/query-keys';
import { apiBaseUrl } from '@/lib/supabase';
import { useAuthStore } from '@/stores/auth-store';

export interface ScholarshipInfo {
  promoCode: string;
  discountAmount: number;
}

const schema = z.object({
  year: z.number().int(),
  backend: z.literal('legacy'),
  hasPaidBaseDues: z.boolean(),
  selectedDuesTier: z.enum(['base', 'standard', 'supporter', 'patron']).nullable(),
  transportMode: z.string().nullable(),
  widgets: z.array(
    z.object({
      id: z.string(),
      category: z.enum(['dues', 'rv_addon', 'donation']),
      tier_key: z.string(),
      widget_id: z.string(),
      label: z.string().nullable(),
      is_active: z.boolean(),
      year: z.number().int(),
    }),
  ),
  scholarship: z.object({ promoCode: z.string(), discountAmount: z.number() }).nullable(),
});

export async function fetchPayDuesData() {
  const response = schema.parse(await api.get<unknown>('/api/member/pay-dues'));
  return {
    ...response,
    initialTier: response.selectedDuesTier,
    minTier: getMinimumTierForTransport(response.transportMode),
  };
}

export function usePayDuesData() {
  const userId = useAuthStore((s) => s.session?.user?.id);
  return useQuery({
    queryKey: queryKeys.payDuesDataApi(userId, apiBaseUrl),
    queryFn: fetchPayDuesData,
    enabled: !!userId,
  });
}
