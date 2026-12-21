-- Feature pack §8 phase 1 (D-053): career consultation requests, handled by hand by the owner.
-- Private to the candidate and Vouch admins: no recruiter or company access, and nothing here is
-- read by matching (rule: consultation never affects matches, ranking or visibility).

create table public.consultation_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  candidate_id uuid references public.candidates(id) on delete set null,
  name text not null check (length(name) between 1 and 200),
  contact text not null check (length(contact) between 3 and 320),
  target_role text check (target_role is null or length(target_role) <= 200),
  help_with text[] not null default '{}'
    check (help_with <@ array['skills', 'courses', 'positioning', 'offer', 'direction', 'other']::text[]),
  details text check (details is null or length(details) <= 3000),
  share_resume boolean not null default false,
  preferred_time text check (preferred_time is null or length(preferred_time) <= 300),
  status text not null default 'new'
    check (status in ('new', 'contacted', 'paid', 'scheduled', 'done', 'cancelled')),
  admin_notes text check (admin_notes is null or length(admin_notes) <= 5000), -- internal only
  scheduled_for timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index consultation_requests_status_idx on public.consultation_requests(status, created_at desc);
create index consultation_requests_user_idx on public.consultation_requests(user_id);
alter table public.consultation_requests enable row level security;
create policy consultation_requests_own_read on public.consultation_requests
  for select to authenticated using (user_id = auth.uid());
create policy consultation_requests_admin_read on public.consultation_requests
  for select to authenticated using (public.is_platform_admin());
create policy consultation_requests_admin_update on public.consultation_requests
  for update to authenticated using (public.is_platform_admin()) with check (public.is_platform_admin());
revoke all on public.consultation_requests from anon, authenticated;
-- the candidate sees their request without the admin's notes; admins read notes through trusted server code
grant select (id, user_id, candidate_id, name, contact, target_role, help_with, details, share_resume,
              preferred_time, status, scheduled_for, created_at, updated_at)
  on public.consultation_requests to authenticated;
grant update (status, scheduled_for) on public.consultation_requests to authenticated;

create trigger consultation_requests_touch before update on public.consultation_requests
  for each row execute function public.set_updated_at();

-- Price list: shown on the consultation page, edited by admins. Not hard-coded (§8).
create table public.consultation_prices (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 120),
  description text check (description is null or length(description) <= 600),
  price_text text not null default 'Price on request' check (length(price_text) between 1 and 80),
  sort integer not null default 0,
  active boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table public.consultation_prices enable row level security;
create policy consultation_prices_public_read on public.consultation_prices
  for select to anon, authenticated using (active or public.is_platform_admin());
create policy consultation_prices_admin_write on public.consultation_prices
  for all to authenticated using (public.is_platform_admin()) with check (public.is_platform_admin());
revoke all on public.consultation_prices from anon, authenticated;
grant select on public.consultation_prices to anon, authenticated;
grant insert, update, delete on public.consultation_prices to authenticated;

insert into public.consultation_prices(name, description, sort) values
  ('Resume and skills review', 'A written review of your resume with the skills to add or highlight for your target role.', 1),
  ('One-to-one session', 'A video or phone call about your skills, which courses to take next, and how to position yourself.', 2),
  ('Job offer or career decision', 'Talk through a specific offer or a change of direction before you decide.', 3);
create trigger consultation_prices_touch before update on public.consultation_prices
  for each row execute function public.set_updated_at();
