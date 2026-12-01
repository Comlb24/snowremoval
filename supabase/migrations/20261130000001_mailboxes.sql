-- Canada Post mailboxes.
-- Mailboxes are properties of kind 'mailbox', owned by one internal client ("Canada Post").
-- Internal clients never get messages and are hidden from the client lists.
-- Routes have a kind (homes or mailboxes). Routes split between several drivers share a group_id.

alter table public.clients
  add column internal boolean not null default false;

alter table public.properties
  add column kind text not null default 'home' check (kind in ('home', 'mailbox')),
  -- Canada Post site ID, e.g. E1C3108. Unique among mailboxes; used to match rows on re-import.
  add column site_id text,
  -- Extra columns from the import sheet (city, FSA, boulevard, parking). Office information only.
  add column extra jsonb not null default '{}'::jsonb,
  add constraint properties_mailbox_site_check check (kind <> 'mailbox' or site_id is not null);

create unique index properties_mailbox_site_uidx on public.properties (upper(site_id)) where kind = 'mailbox';
create index properties_kind_idx on public.properties (kind, active);

alter table public.routes
  add column kind text not null default 'homes' check (kind in ('homes', 'mailboxes')),
  add column group_id uuid;

create index routes_group_idx on public.routes (group_id) where group_id is not null;
