-- Feature pack §1 (D-048): candidates follow each application; recruiters are nudged.

alter table public.applications
  add column closed_reason text check (closed_reason is null or closed_reason in ('position_filled', 'not_a_fit', 'no_response')),
  add column status_updated_at timestamptz not null default now(),
  add column nudged_at timestamptz;
-- recruiters may set the closing reason along with the stage
grant update (closed_reason) on public.applications to authenticated;

-- status_updated_at follows every stage change; closed_reason only makes sense when closed
create or replace function public.applications_status_touch() returns trigger
language plpgsql as $$
begin
  if new.stage is distinct from old.stage then
    new.status_updated_at := now();
    if new.stage not in ('rejected', 'redirected') then new.closed_reason := null; end if;
  end if;
  return new;
end $$;
create trigger applications_status_touch before update on public.applications
  for each row execute function public.applications_status_touch();

-- The recruiter opening an application marks it "viewed" (logged in the stage history).
create or replace function public.mark_application_viewed(p_application_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_company_member(public.application_company_id(p_application_id)) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.applications set stage = 'viewed' where id = p_application_id and stage = 'new';
end $$;
revoke execute on function public.mark_application_viewed(uuid) from public, anon;

-- The candidate's timeline: stages and times only (never who changed it, never notes or feedback).
create or replace function public.my_application_timeline()
returns table (application_id uuid, stage public.application_stage, changed_at timestamptz)
language sql stable security definer set search_path = public as $$
  select h.application_id, h.to_stage, h.changed_at
    from public.application_stage_history h
    join public.applications a on a.id = h.application_id
   where a.candidate_id = public.my_candidate_id()
   order by h.changed_at
$$;
revoke execute on function public.my_application_timeline() from public, anon;

-- The candidate's own private "mark as closed" (§1: after 21 days with no update). Recruiters never see it.
create table public.application_candidate_marks (
  application_id uuid primary key references public.applications(id) on delete cascade,
  candidate_id uuid not null references public.candidates(id) on delete cascade,
  closed_at timestamptz not null default now()
);
alter table public.application_candidate_marks enable row level security;
create policy application_candidate_marks_own on public.application_candidate_marks for all to authenticated
  using (candidate_id = public.my_candidate_id())
  with check (candidate_id = public.my_candidate_id()
              and exists (select 1 from public.applications a
                           where a.id = application_id and a.candidate_id = public.my_candidate_id()));

-- External applications (sourced jobs): Vouch can't know the outcome, so the candidate tracks it privately.
create table public.external_applications (
  id uuid primary key default gen_random_uuid(),
  candidate_id uuid not null references public.candidates(id) on delete cascade,
  job_id uuid not null references public.jobs(id) on delete cascade,
  status text not null default 'applied' check (status in ('applied', 'interview', 'offer', 'hired', 'closed', 'no_response')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (candidate_id, job_id)
);
alter table public.external_applications enable row level security;
create policy external_applications_own on public.external_applications for all to authenticated
  using (candidate_id = public.my_candidate_id()) with check (candidate_id = public.my_candidate_id());
create trigger external_applications_updated before update on public.external_applications
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Outbox of candidate emails about their applications (sent right away by the app, and
-- caught up by the daily cron). "viewed" is shown in the timeline but not emailed.
create table public.application_updates (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.applications(id) on delete cascade,
  kind text not null check (kind in ('received', 'status')),
  stage public.application_stage not null,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  outcome text
);
create index application_updates_pending_idx on public.application_updates (created_at) where sent_at is null;
alter table public.application_updates enable row level security;
-- no policies: trusted backend only

create or replace function public.queue_application_update() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    insert into public.application_updates(application_id, kind, stage) values (new.id, 'received', new.stage);
  elsif new.stage is distinct from old.stage and new.stage::text not in ('new', 'viewed', 'reviewed') then
    insert into public.application_updates(application_id, kind, stage) values (new.id, 'status', new.stage);
  end if;
  return new;
end $$;
create trigger queue_application_update after insert or update on public.applications
  for each row execute function public.queue_application_update();

-- ---------------------------------------------------------------------------
-- Nudges: applications still "received" after 7 days, once each, grouped per job poster.
create or replace function public.applications_needing_nudge(p_limit integer default 200)
returns table (application_id uuid, job_id uuid, job_title text, email text)
language sql stable security definer set search_path = public as $$
  select a.id, j.id, j.title, u.email
    from public.applications a
    join public.jobs j on j.id = a.job_id
    join public.users u on u.id = j.created_by and u.status = 'active'
   where a.stage = 'new' and a.nudged_at is null and a.applied_at < now() - interval '7 days'
   order by a.applied_at
   limit p_limit
$$;
revoke execute on function public.applications_needing_nudge(integer) from public, anon, authenticated;

-- Responsiveness (§1): share of applications moved past "received" within 14 days of applying,
-- counting only applications at least 14 days old or already answered.
create or replace function public.company_response_stats(p_company_id uuid)
returns table (applications integer, responded integer)
language sql stable security definer set search_path = public as $$
  with apps as (
    select a.id, a.applied_at,
           (select min(h.changed_at) from public.application_stage_history h
             where h.application_id = a.id and h.to_stage <> 'new') as first_response
      from public.applications a join public.jobs j on j.id = a.job_id
     where j.company_id = p_company_id
  )
  select count(*)::int,
         count(*) filter (where first_response is not null and first_response <= applied_at + interval '14 days')::int
    from apps
   where applied_at < now() - interval '14 days' or first_response is not null
$$;
grant execute on function public.company_response_stats(uuid) to anon, authenticated;
