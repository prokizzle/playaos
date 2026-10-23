-- Remove base dues tier rows from fee_tiers. These tiers (base, standard, supporter, patron)
-- are not consumed by the application; member-facing amounts and names come from Storyblok
-- and Givebutter. Only rv_30amp and rv_50amp are wired to calculateMemberFees().
DELETE FROM fee_tiers
WHERE name IN ('base', 'standard', 'supporter', 'patron');

-- Remove all pricing_windows rows. The Pricing Windows feature was never activated;
-- time-based pricing is managed entirely through Givebutter campaigns and promo codes.
DELETE FROM pricing_windows;
