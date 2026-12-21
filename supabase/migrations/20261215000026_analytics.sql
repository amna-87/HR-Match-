-- Feature pack §4 and §10 (D-046): privacy-friendly analytics.
-- Only anonymous daily counts per event name: no user ids, IPs, cookies or page paths.
create table public.analytics_daily (
  day date not null default current_date,
  event text not null check (event ~ '^[a-z_]{2,40}$'),
  n integer not null default 0 check (n >= 0),
  primary key (day, event)
);
alter table public.analytics_daily enable row level security;
-- Admins read; nobody writes through the API (trusted server code counts via a direct connection).
create policy analytics_daily_admin_read on public.analytics_daily for select to authenticated
  using (public.is_platform_admin());
revoke insert, update, delete on public.analytics_daily from anon, authenticated;

create or replace function public.track_event(p_event text, p_n integer default 1) returns void
language sql security definer set search_path = public as $$
  insert into public.analytics_daily(day, event, n) values (current_date, p_event, greatest(p_n, 0))
  on conflict (day, event) do update set n = analytics_daily.n + excluded.n;
$$;
revoke execute on function public.track_event(text, integer) from public, anon, authenticated;
