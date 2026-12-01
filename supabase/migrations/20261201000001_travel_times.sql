-- Driving minutes between two points, looked up from the road-time provider (Google).
-- Kept for at most 30 days, then looked up again (the app ignores older rows and deletes them).
-- Points are keyed by their coordinates, so moving a pin automatically needs a new lookup.
create table public.travel_times (
  from_key text not null,
  to_key text not null,
  minutes real not null check (minutes >= 0),
  provider text not null,
  fetched_at timestamptz not null default now(),
  primary key (from_key, to_key)
);
create index travel_times_fetched_idx on public.travel_times (fetched_at);

-- Server-only: no user role can read or change it.
revoke all on public.travel_times from anon, authenticated;
alter table public.travel_times enable row level security;
