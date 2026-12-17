create table if not exists ai_usage (
  id uuid primary key default gen_random_uuid(),
  owner text not null,
  ip text not null default '',
  task text not null,
  units int not null default 1,
  status text not null check (status in ('reserved','done','refunded')),
  created_at timestamptz not null default now(),
  settled_at timestamptz
);
create index if not exists ai_usage_owner_time on ai_usage(owner, created_at desc);
create index if not exists ai_usage_ip_time on ai_usage(ip, created_at desc);
