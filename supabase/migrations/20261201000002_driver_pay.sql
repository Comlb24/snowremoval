-- Driver hours and pay.
-- A shift (one per route) can now hold several work blocks. Each tap on "Start shift" opens a block and
-- each tap on "End shift" closes it, so time between "End" and a later "Start" is not counted as work.
-- The shifts row stays as a summary (first start, last end) so existing screens keep working.
-- Hourly rates are kept with the date each rate starts. All of this is admin-only.

create table public.shift_blocks (
  id uuid primary key default gen_random_uuid(),
  shift_id uuid not null references public.shifts (id) on delete cascade,
  driver_id uuid not null references public.profiles (id),
  started_at timestamptz not null,
  ended_at timestamptz,
  edited_by uuid references public.profiles (id) on delete set null,
  edited_at timestamptz,
  created_at timestamptz not null default now(),
  constraint shift_blocks_order_check check (ended_at is null or ended_at >= started_at)
);
-- At most one open block per shift.
create unique index shift_blocks_one_open_uidx on public.shift_blocks (shift_id) where ended_at is null;
create index shift_blocks_driver_idx on public.shift_blocks (driver_id, started_at);

-- Every change an admin makes to a block's times, for payroll records.
create table public.shift_block_edits (
  id uuid primary key default gen_random_uuid(),
  block_id uuid references public.shift_blocks (id) on delete set null,
  driver_id uuid not null references public.profiles (id),
  action text not null check (action in ('edit', 'delete')),
  old_started_at timestamptz,
  old_ended_at timestamptz,
  new_started_at timestamptz,
  new_ended_at timestamptz,
  changed_by uuid references public.profiles (id) on delete set null,
  changed_at timestamptz not null default now()
);
create index shift_block_edits_driver_idx on public.shift_block_edits (driver_id, changed_at desc);

create table public.driver_pay_rates (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid not null references public.profiles (id) on delete cascade,
  hourly_rate numeric(8, 2) not null check (hourly_rate >= 0),
  effective_from date not null,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (driver_id, effective_from)
);

-- Existing shifts become one block each. A shift restarted in the past keeps its gap: the real break is unknown.
insert into public.shift_blocks (shift_id, driver_id, started_at, ended_at)
select id, driver_id, started_at, case when ended_at is null then null else greatest(ended_at, started_at) end
  from public.shifts;

-- Keep blocks in step with the shifts row. This covers every path that starts or ends a shift
-- (Start shift, End shift, and the automatic start on the first stop update).
create or replace function app.shift_blocks_sync() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    insert into public.shift_blocks (shift_id, driver_id, started_at, ended_at)
    values (new.id, new.driver_id, new.started_at, new.ended_at);
  elsif old.ended_at is not null and new.ended_at is null then
    -- Shift restarted after it ended: open a new block now.
    insert into public.shift_blocks (shift_id, driver_id, started_at)
    values (new.id, new.driver_id, now()) on conflict do nothing;
  elsif old.ended_at is null and new.ended_at is not null then
    update public.shift_blocks set ended_at = greatest(new.ended_at, started_at)
     where shift_id = new.id and ended_at is null;
  end if;
  return new;
end $$;

create trigger shifts_blocks_sync after insert or update of ended_at on public.shifts
  for each row execute function app.shift_blocks_sync();

-- Ending a shift twice no longer moves the end time later.
create or replace function app.driver_end_shift(p_route_id uuid) returns public.shifts
language plpgsql security definer set search_path = public as $$
declare sh public.shifts;
begin
  update public.shifts set ended_at = coalesce(ended_at, now()) where route_id = p_route_id and driver_id = auth.uid() and app.current_role() = 'driver'
    returning * into sh;
  if not found then raise exception 'No shift for this route' using errcode = '42501'; end if;
  -- Finishing the shift completes the route when no stop is still open; otherwise pause it so no misleading messages go out.
  update public.routes set
    status = case when exists (select 1 from public.route_stops where route_id = p_route_id and status in ('pending', 'in_progress')) then 'paused' else 'completed' end,
    completed_at = case when exists (select 1 from public.route_stops where route_id = p_route_id and status in ('pending', 'in_progress')) then null else now() end,
    updated_at = now()
  where id = p_route_id;
  return sh;
end $$;

revoke all on public.shift_blocks, public.shift_block_edits, public.driver_pay_rates from anon;
grant select, insert, update, delete on public.shift_blocks, public.shift_block_edits, public.driver_pay_rates to authenticated;
alter table public.shift_blocks enable row level security;
alter table public.shift_block_edits enable row level security;
alter table public.driver_pay_rates enable row level security;
create policy admin_all on public.shift_blocks for all to authenticated using (app.is_admin()) with check (app.is_admin());
create policy admin_all on public.shift_block_edits for all to authenticated using (app.is_admin()) with check (app.is_admin());
create policy admin_all on public.driver_pay_rates for all to authenticated using (app.is_admin()) with check (app.is_admin());
