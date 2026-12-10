-- A property can have up to 10 residents. Every one of them gets the service updates.
-- Before this, property_id was the primary key, so a property had at most one resident row.

alter table public.property_residents drop constraint property_residents_pkey;
alter table public.property_residents add column id uuid not null default gen_random_uuid();
alter table public.property_residents add primary key (id);
alter table public.property_residents add column position int not null default 0;
alter table public.property_residents add column created_at timestamptz not null default now();
create index property_residents_property_idx on public.property_residents (property_id, position, created_at);

create or replace function app.limit_residents() returns trigger
language plpgsql as $$
begin
  if (select count(*) from public.property_residents where property_id = new.property_id) >= 10 then
    raise exception 'A property can have at most 10 residents';
  end if;
  return new;
end $$;
create trigger property_residents_limit before insert on public.property_residents
  for each row execute function app.limit_residents();

-- The driver's call button reaches the first resident who has a phone, otherwise the owner.
create or replace function app.reveal_client_phone(p_stop_id uuid) returns text
language plpgsql security definer set search_path = public as $$
declare s public.route_stops; ph text;
begin
  s := app.assert_driver_stop(p_stop_id);
  select coalesce(
           (select pr.phone from public.property_residents pr where pr.property_id = p.id and pr.phone is not null order by pr.position, pr.created_at limit 1),
           cc.phone) into ph
    from public.properties p
    left join public.client_contacts cc on cc.client_id = p.client_id
   where p.id = s.property_id;
  insert into public.phone_reveals (route_stop_id, driver_id) values (p_stop_id, auth.uid());
  return ph;
end $$;

-- The private status page greets the first resident when the property has any, otherwise the owner.
create or replace function app.status_by_token(p_token text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare prop public.properties; first_name text; stop record;
begin
  if p_token is null or length(p_token) < 20 then return null; end if;
  select p.* into prop from public.status_links l join public.properties p on p.id = l.property_id
   where l.token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex') and l.revoked_at is null;
  if not found then return null; end if;
  select split_part(coalesce(nullif(pr.name, ''), case when pr.id is null then c.name end, ''), ' ', 1) into first_name
    from public.clients c
    left join lateral (select r.id, r.name from public.property_residents r where r.property_id = prop.id order by r.position, r.created_at limit 1) pr on true
   where c.id = prop.client_id;
  select s.status, s.window_start, s.window_end, s.finished_at, r.service_date, r.status as route_status,
         coalesce(v.photo_count, 0) as photo_count
    into stop
    from public.route_stops s join public.routes r on r.id = s.route_id
    left join public.visits v on v.route_stop_id = s.id
   where s.property_id = prop.id and s.status <> 'removed'
     and r.status not in ('draft', 'cancelled')
     and r.service_date >= ((now() at time zone 'America/Moncton')::date - 1)
   order by r.service_date asc, r.planned_start asc
   limit 1;
  return jsonb_build_object(
    'firstName', first_name,
    'address', prop.address,
    'active', prop.active,
    'stop', case when stop is null or stop.status is null then null else jsonb_build_object(
      'status', stop.status,
      'routeStatus', stop.route_status,
      'serviceDate', stop.service_date,
      'windowStart', stop.window_start,
      'windowEnd', stop.window_end,
      'finishedAt', stop.finished_at,
      'hasPhoto', stop.photo_count > 0) end
  );
end $$;
