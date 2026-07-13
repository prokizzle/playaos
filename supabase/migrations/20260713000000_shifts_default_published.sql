-- PLA-952: shifts are usable immediately — there is no separate "publish" step. Default is_published
-- to true and flip existing unpublished shifts so already-created shifts become visible to members.
-- The column and the v1 API /publish and /unpublish endpoints stay (non-breaking) for explicit control.
set lock_timeout = '2s';
set statement_timeout = '60s';

ALTER TABLE public.shifts ALTER COLUMN is_published SET DEFAULT true;

UPDATE public.shifts SET is_published = true WHERE is_published = false;
