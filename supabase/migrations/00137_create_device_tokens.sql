-- Create device_tokens table for push notification FCM token storage
-- (originally 00085, renumbered to resolve conflict)
create table if not exists device_tokens (
  id uuid default gen_random_uuid() primary key,
  user_id uuid references auth.users(id) on delete cascade not null,
  fcm_token text not null,
  platform text not null default 'ios',
  updated_at timestamptz default now() not null,
  unique(user_id, platform)
);

alter table device_tokens enable row level security;

do $$ begin
  create policy "Users can manage own tokens"
    on device_tokens for all
    using (auth.uid() = user_id)
    with check (auth.uid() = user_id);
exception when duplicate_object then null;
end $$;
