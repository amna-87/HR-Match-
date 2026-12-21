-- Feature pack §10 (D-054): "How can we improve Vouch?" feedback from any page. Separate from the
-- interview feedback in public.feedback. Admins read it; writes come from trusted server code.
create table public.site_feedback (
  id uuid primary key default gen_random_uuid(),
  message text not null check (length(message) between 2 and 1000),
  email text check (email is null or length(email) <= 320),
  page text check (page is null or length(page) <= 200),
  status text not null default 'new' check (status in ('new', 'read')),
  created_at timestamptz not null default now()
);
create index site_feedback_created_idx on public.site_feedback(created_at desc);
alter table public.site_feedback enable row level security;
create policy site_feedback_admin_read on public.site_feedback
  for select to authenticated using (public.is_platform_admin());
create policy site_feedback_admin_update on public.site_feedback
  for update to authenticated using (public.is_platform_admin()) with check (public.is_platform_admin());
revoke all on public.site_feedback from anon, authenticated;
grant select on public.site_feedback to authenticated;
grant update (status) on public.site_feedback to authenticated;
