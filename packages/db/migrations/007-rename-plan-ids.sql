-- Rename legacy plan IDs to match new tier naming (pro→camp, scale→network)
UPDATE organizations SET plan = 'camp'    WHERE plan = 'pro';
UPDATE organizations SET plan = 'network' WHERE plan = 'scale';
