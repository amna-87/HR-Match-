-- Feature pack §9 (D-049): welcome emails, and a recruiter choice for new-application emails
-- (each one / one daily summary / off). Account-level email state lives in its own table so
-- the guarded users table is untouched.

create table public.account_email_prefs (
  user_id uuid primary key references public.users(id) on delete cascade,
  welcomed_at timestamptz,
  application_email_mode text not null default 'daily'
    check (application_email_mode in ('instant', 'daily', 'off')),
  updated_at timestamptz not null default now()
);
alter table public.account_email_prefs enable row level security;
create policy account_email_prefs_select_self on public.account_email_prefs
  for select to authenticated using (user_id = auth.uid());
revoke all on public.account_email_prefs from anon, authenticated;
grant select on public.account_email_prefs to authenticated;

-- existing accounts were already onboarded before welcome emails existed: don't email them now
insert into public.account_email_prefs(user_id, welcomed_at) select id, now() from public.users
on conflict (user_id) do nothing;

create or replace function public.set_application_email_mode(p_mode text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if p_mode not in ('instant', 'daily', 'off') then raise exception 'invalid mode'; end if;
  insert into public.account_email_prefs(user_id, application_email_mode, welcomed_at)
  values (auth.uid(), p_mode, null)
  on conflict (user_id) do update set application_email_mode = excluded.application_email_mode, updated_at = now();
end $$;
revoke execute on function public.set_application_email_mode(text) from public, anon;
grant execute on function public.set_application_email_mode(text) to authenticated;

-- Server-only: confirmed, onboarded, active accounts not yet welcomed (created in the last 14 days)
create or replace function public.welcome_due(p_limit integer default 100)
returns table (user_id uuid, email text, role text, full_name text)
language sql stable security definer set search_path = public as $$
  select u.id, u.email, u.role::text,
         coalesce(c.full_name, au.raw_user_meta_data->>'full_name')
    from public.users u
    join auth.users au on au.id = u.id and au.email_confirmed_at is not null
    left join public.candidates c on c.user_id = u.id
    left join public.account_email_prefs p on p.user_id = u.id
   where u.status = 'active' and u.onboarded and u.role in ('candidate', 'recruiter')
     and p.welcomed_at is null and u.created_at > now() - interval '14 days'
   order by u.created_at
   limit p_limit
$$;
revoke execute on function public.welcome_due(integer) from public, anon, authenticated;

create or replace function public.mark_welcomed(p_user uuid) returns void
language sql security definer set search_path = public as $$
  insert into public.account_email_prefs(user_id, welcomed_at) values (p_user, now())
  on conflict (user_id) do update set welcomed_at = coalesce(public.account_email_prefs.welcomed_at, now())
$$;
revoke execute on function public.mark_welcomed(uuid) from public, anon, authenticated;

-- New applications to tell posters about. Counts and job titles only: never candidate details.
alter table public.applications add column poster_notified_at timestamptz;
update public.applications set poster_notified_at = now() where poster_notified_at is null;

create or replace function public.new_applications_for_posters(p_mode text, p_limit integer default 500)
returns table (application_id uuid, poster_id uuid, email text, job_title text)
language sql stable security definer set search_path = public as $$
  select a.id, u.id, u.email, j.title
    from public.applications a
    join public.jobs j on j.id = a.job_id
    join public.users u on u.id = j.created_by and u.status = 'active'
    left join public.account_email_prefs p on p.user_id = u.id
   where a.poster_notified_at is null
     and coalesce(p.application_email_mode, 'daily') = p_mode
   order by a.applied_at
   limit p_limit
$$;
revoke execute on function public.new_applications_for_posters(text, integer) from public, anon, authenticated;
