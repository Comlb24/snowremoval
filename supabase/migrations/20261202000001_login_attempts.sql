-- Failed sign-in attempts, used to slow down password guessing.
-- One row per wrong password. Rows older than one day are deleted by the app.
create table public.login_attempts (
  id bigint generated always as identity primary key,
  email text not null,
  ip text,
  created_at timestamptz not null default now()
);
create index login_attempts_email_idx on public.login_attempts (email, created_at);
create index login_attempts_ip_idx on public.login_attempts (ip, created_at);
create index login_attempts_created_idx on public.login_attempts (created_at);

-- Server-only: no user role can read or change it.
revoke all on public.login_attempts from anon, authenticated;
alter table public.login_attempts enable row level security;
