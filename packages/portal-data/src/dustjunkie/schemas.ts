import { z } from "zod";

/**
 * A "Renter" record from the DustJunkie / PlayaCycle Ops bike-rental app
 * (Base44-hosted). The public entities API returns these for our camp. Most
 * fields are intentionally lenient — the upstream schema is outside our control,
 * so we accept null/missing values and pass through anything extra rather than
 * reject a whole batch on one unexpected field. Only `id` is required, since we
 * key off it for stable React lists and reservation matching.
 */
export const dustjunkieRenterSchema = z
  .object({
    id: z.string(),
    camp_id: z.string().nullish(),
    first_name: z.string().nullish(),
    last_name: z.string().nullish(),
    email: z.string().nullish(),
    phone: z.string().nullish(),
    reservation_type: z.string().nullish(),
    payment_amount: z.number().nullish(),
    payment_status: z.string().nullish(),
    rental_status: z.string().nullish(),
    waiver_status: z.string().nullish(),
    waiver_signed: z.boolean().nullish(),
    security_deposit_status: z.string().nullish(),
    delivery_type: z.string().nullish(),
    notes: z.string().nullish(),
    created_date: z.string().nullish(),
    updated_date: z.string().nullish(),
  })
  .passthrough();

export type DustjunkieRenter = z.infer<typeof dustjunkieRenterSchema>;

export const dustjunkieRentersResponseSchema = z.array(dustjunkieRenterSchema);
