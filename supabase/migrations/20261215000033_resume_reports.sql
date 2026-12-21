-- Feature pack §7 (D-052): free resume health reports. Private to the candidate: no recruiter,
-- company or admin policy. Reports are written by trusted server code (monthly limit checked there
-- and again here). The resume text itself is never stored, only the tips.

create table public.resume_reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  candidate_id uuid not null references public.candidates(id) on delete cascade,
  target_role text check (target_role is null or length(target_role) <= 200),
  target_job_id uuid references public.jobs(id) on delete set null,
  score integer not null check (score between 0 and 100),
  tips jsonb not null default '[]'::jsonb,
  ai_used boolean not null default false,
  created_at timestamptz not null default now()
);
create index resume_reports_user_idx on public.resume_reports(user_id, created_at desc);
alter table public.resume_reports enable row level security;
create policy resume_reports_own_read on public.resume_reports
  for select to authenticated using (user_id = auth.uid());
create policy resume_reports_own_delete on public.resume_reports
  for delete to authenticated using (user_id = auth.uid());
revoke all on public.resume_reports from anon, authenticated;
grant select, delete on public.resume_reports to authenticated;

-- Server-only insert that enforces the monthly limit atomically (per calendar month, UTC).
create or replace function public.save_resume_report(
  p_user uuid, p_candidate uuid, p_target_role text, p_target_job uuid, p_score integer, p_tips jsonb,
  p_ai boolean, p_limit integer
) returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  perform pg_advisory_xact_lock(hashtext('resume_report:' || p_user::text));
  if (select count(*) from public.resume_reports
       where user_id = p_user and created_at >= date_trunc('month', now() at time zone 'utc') at time zone 'utc')
     >= p_limit then
    raise exception 'monthly limit reached' using errcode = 'P0001';
  end if;
  insert into public.resume_reports(user_id, candidate_id, target_role, target_job_id, score, tips, ai_used)
  values (p_user, p_candidate, p_target_role, p_target_job, p_score, p_tips, p_ai)
  returning id into v_id;
  return v_id;
end $$;
revoke execute on function public.save_resume_report(uuid, uuid, text, uuid, integer, jsonb, boolean, integer)
  from public, anon, authenticated;

-- Common skills in open jobs with a similar title, for "check my resume for: <role>".
create or replace function public.common_skills_for_role(p_title text, p_limit integer default 8)
returns table (skill text, jobs integer) language sql stable security definer set search_path = public, extensions as $$
  select lower(s) as skill, count(distinct j.id)::int
    from public.jobs j, unnest(j.required_skills) s
   where j.status = 'published' and j.visibility = 'public' and j.hidden_at is null
     and extensions.similarity(lower(j.title), lower(p_title)) > 0.35
   group by lower(s)
   order by 2 desc, 1
   limit p_limit
$$;
revoke execute on function public.common_skills_for_role(text, integer) from public, anon, authenticated;
