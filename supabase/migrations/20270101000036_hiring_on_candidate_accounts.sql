-- D-056: a job-seeker account can also hire, without a second account (tester feedback).
-- The account keeps its original role ('candidate'); hiring_enabled_at records that the person
-- turned hiring on. Only enable_hiring() sets it. Every check that used to require
-- role = 'recruiter' now asks can_hire(). Guards so the two sides never meet:
--   * nobody is matched to, or can apply to, a job at a company they hire for;
--   * nobody can join a company's hiring team while they have an application there;
--   * nobody can read interview feedback written about themselves (rule 3).

alter table public.users add column if not exists hiring_enabled_at timestamptz;

-- Users still cannot change protected fields themselves; hiring_enabled_at joins the list.
create or replace function public.guard_users_update() returns trigger
language plpgsql as $$
begin
  if not public.is_trusted_backend() then
    if new.role is distinct from old.role or new.status is distinct from old.status
       or new.email is distinct from old.email or new.onboarded is distinct from old.onboarded
       or new.hiring_enabled_at is distinct from old.hiring_enabled_at
       or new.id is distinct from old.id then
      raise exception 'not allowed to change protected user fields' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;

-- Active recruiters and admins, or active job seekers who turned hiring on.
create or replace function public.can_hire(p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.users u
    where u.id = p_user and u.status = 'active' and u.onboarded
      and (u.role in ('recruiter', 'admin') or (u.role = 'candidate' and u.hiring_enabled_at is not null))
  )
$$;

-- The signed-in job seeker turns hiring on for their own account. Idempotent.
create or replace function public.enable_hiring() returns void
language plpgsql security definer set search_path = public as $$
declare v_user public.users;
begin
  select * into v_user from public.users where id = auth.uid() for update;
  if v_user.id is null or v_user.status <> 'active' then raise exception 'not signed in' using errcode = '42501'; end if;
  if not v_user.onboarded then raise exception 'finish setting up your account first' using errcode = '42501'; end if;
  if v_user.role <> 'candidate' then raise exception 'this account can already hire' using errcode = 'P0001'; end if;
  if v_user.hiring_enabled_at is not null then return; end if;
  update public.users set hiring_enabled_at = now() where id = v_user.id;
  perform public.write_audit('user.hiring_enabled', 'users', v_user.id, '{}'::jsonb);
end $$;

-- Raises if the person has an application at the company (used before joining its hiring team).
create or replace function public.assert_no_candidacy_with(p_company uuid, p_user uuid) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if exists (
    select 1 from public.applications a
    join public.jobs j on j.id = a.job_id
    join public.candidates c on c.id = a.candidate_id
    where j.company_id = p_company and c.user_id = p_user
  ) then
    raise exception 'you have an application with this company, so you can''t join its hiring team from this account'
      using errcode = '42501';
  end if;
end $$;

-- No applications to a company you hire for, whatever path creates them.
create or replace function public.guard_application_not_own_company() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (
    select 1 from public.jobs j
    join public.candidates c on c.id = new.candidate_id
    join public.company_members m on m.company_id = j.company_id and m.user_id = c.user_id
    where j.id = new.job_id
  ) then
    raise exception 'you can''t apply to a job at a company you hire for' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists applications_not_own_company on public.applications;
create trigger applications_not_own_company before insert on public.applications
  for each row execute function public.guard_application_not_own_company();

-- Defense in depth for rule 3: feedback about yourself is never readable by you,
-- even through a company you belong to. (Restrictive: ANDed with the existing policies.)
drop policy if exists interview_feedback_not_about_me on public.interview_feedback;
create policy interview_feedback_not_about_me on public.interview_feedback as restrictive for select to authenticated
  using (not exists (
    select 1 from public.applications a join public.candidates c on c.id = a.candidate_id
    where a.id = interview_feedback.application_id and c.user_id = auth.uid()
  ));

-- ---------------------------------------------------------------------------
-- Role checks now ask can_hire(). Bodies are otherwise unchanged from their latest versions.
-- ---------------------------------------------------------------------------
create or replace function public.create_company(
  p_name text, p_website text default null, p_description text default null,
  p_size text default null, p_location text default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not public.can_hire(auth.uid()) then
    raise exception 'only recruiters can create companies' using errcode = '42501';
  end if;
  insert into public.companies(name, website, description, size, location, created_by)
  values (btrim(p_name), p_website, p_description, p_size, p_location, auth.uid()) returning id into v_id;
  insert into public.company_members(company_id, user_id, role) values (v_id, auth.uid(), 'admin');
  perform public.write_audit('company.created', 'companies', v_id, '{}'::jsonb);
  return v_id;
end $$;


create or replace function public.create_workspace(
  p_kind text, p_name text, p_website text default null, p_description text default null,
  p_size text default null, p_location text default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if p_kind not in ('company', 'personal') then raise exception 'invalid workspace kind' using errcode = '22023'; end if;
  if not public.can_hire(auth.uid()) then
    raise exception 'only recruiters can create workspaces' using errcode = '42501';
  end if;
  if exists (select 1 from public.company_members where user_id = auth.uid()) then
    raise exception 'you already belong to a workspace' using errcode = '23505';
  end if;
  if coalesce(btrim(p_name), '') = '' then raise exception 'name is required' using errcode = '22023'; end if;
  insert into public.companies(kind, name, website, description, size, location, created_by)
  values (p_kind, btrim(p_name), p_website, p_description, p_size, p_location, auth.uid()) returning id into v_id;
  insert into public.company_members(company_id, user_id, role) values (v_id, auth.uid(), 'admin');
  perform public.write_audit('company.created', 'companies', v_id, jsonb_build_object('kind', p_kind));
  return v_id;
end $$;


create or replace function public.accept_invitation(p_invitation_id uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_inv public.company_invitations; v_user public.users;
begin
  select * into v_user from public.users where id = auth.uid();
  if v_user.id is null or v_user.status <> 'active' then raise exception 'not signed in' using errcode = '42501'; end if;
  if not public.can_hire(v_user.id) then raise exception 'turn on hiring for your account first' using errcode = '42501'; end if;
  if public.my_verified_email() is null then raise exception 'verify your email address first' using errcode = '42501'; end if;
  select * into v_inv from public.company_invitations where id = p_invitation_id for update;
  if v_inv.id is null or v_inv.status <> 'pending' or lower(v_inv.email) <> lower(v_user.email) then
    raise exception 'invitation not found' using errcode = 'P0002';
  end if;
  if v_inv.expires_at <= now() then raise exception 'this invitation has expired' using errcode = 'P0001'; end if;
  perform public.assert_no_candidacy_with(v_inv.company_id, v_user.id);
  insert into public.company_members(company_id, user_id, role) values (v_inv.company_id, v_user.id, v_inv.role)
  on conflict (company_id, user_id) do update set role = excluded.role;
  update public.company_invitations set status = 'accepted', accepted_by = v_user.id, accepted_at = now() where id = v_inv.id;
  perform public.write_audit('company.invitation_accepted', 'company_invitations', v_inv.id,
    jsonb_build_object('company_id', v_inv.company_id));
  return v_inv.company_id;
end $$;


create or replace function public.add_company_member(p_company_id uuid, p_email text, p_role text default 'recruiter') returns uuid
language plpgsql security definer set search_path = public as $$
declare v_user uuid; v_id uuid;
begin
  if not public.is_company_admin(p_company_id) then raise exception 'not a company admin' using errcode = '42501'; end if;
  select id into v_user from public.users where lower(email) = lower(btrim(p_email)) and status = 'active' and public.can_hire(id);
  if v_user is null then raise exception 'no active recruiter account with that email' using errcode = 'P0002'; end if;
  perform public.assert_no_candidacy_with(p_company_id, v_user);
  insert into public.company_members(company_id, user_id, role) values (p_company_id, v_user, p_role::public.company_member_role)
  on conflict (company_id, user_id) do update set role = excluded.role returning id into v_id;
  perform public.write_audit('company.member_added', 'companies', p_company_id, jsonb_build_object('user_id', v_user, 'role', p_role));
  return v_id;
end $$;


create or replace function public.save_uploaded_profile(p_company_id uuid, p_candidate_id uuid, p jsonb, p_resume jsonb default null)
returns uuid
language plpgsql security definer set search_path = public as $$
declare v_cid uuid := p_candidate_id;
begin
  if not public.is_company_member(p_company_id) then raise exception 'not a company member' using errcode = '42501'; end if;
  if not public.can_hire(auth.uid()) or (select role from public.users where id = auth.uid()) = 'admin' then
    raise exception 'only recruiters can upload resumes' using errcode = '42501';
  end if;
  if v_cid is null then
    insert into public.candidates(user_id, claim_status, uploaded_by_company_id, open_to_work)
    values (null, 'unclaimed', p_company_id, true) returning id into v_cid;
  elsif not exists (select 1 from public.candidates where id = v_cid and claim_status = 'unclaimed'
                    and uploaded_by_company_id = p_company_id) then
    raise exception 'profile not found' using errcode = 'P0002';
  end if;
  if p_resume is not null then
    update public.resumes set is_current = false where candidate_id = v_cid;
    insert into public.resumes(candidate_id, storage_path, original_filename, mime_type, size_bytes, parsed_json, parse_status, parse_error)
    values (v_cid, p_resume ->> 'storage_path', p_resume ->> 'original_filename', p_resume ->> 'mime_type',
            (p_resume ->> 'size_bytes')::integer, p_resume -> 'parsed_json',
            coalesce(p_resume ->> 'parse_status', 'succeeded')::public.parse_status, p_resume ->> 'parse_error');
  end if;
  perform public.apply_candidate_profile(v_cid, p);
  -- embedding refresh is picked up by the server right after this call
  perform public.write_audit(case when p_candidate_id is null then 'talent_pool.uploaded' else 'talent_pool.updated' end,
    'candidates', v_cid, jsonb_build_object('company_id', p_company_id));
  return v_cid;
end $$;

create or replace function public.candidate_passes_hard_filters(p_job public.jobs, p_cand public.candidates) returns boolean
language sql stable security definer set search_path = public, extensions as $$
  select
    p_cand.claim_status = 'claimed'
    and p_cand.open_to_work and not p_cand.visibility_paused
    and exists (select 1 from public.users u where u.id = p_cand.user_id and u.status = 'active' and u.role = 'candidate')
    -- never match someone to a job at a company they hire for (D-056)
    and (p_job.company_id is null or not exists (
          select 1 from public.company_members m where m.user_id = p_cand.user_id and m.company_id = p_job.company_id))
    and (p_job.company_id is null or not exists (
          select 1 from public.blocked_companies b where b.candidate_id = p_cand.id and b.company_id = p_job.company_id))
    -- work mode: candidate has no preference or accepts the job's mode
    and (cardinality(p_cand.work_mode_pref) = 0 or p_job.work_mode = any (p_cand.work_mode_pref))
    -- location: remote jobs are location-agnostic; otherwise city must be compatible
    and (
      p_job.work_mode = 'remote' or p_job.location is null or btrim(p_job.location) = ''
      or (p_cand.location is not null and (
            lower(p_cand.location) like '%' || lower(btrim(split_part(p_job.location, ',', 1))) || '%'
            or lower(p_job.location) like '%' || lower(btrim(split_part(p_cand.location, ',', 1))) || '%'))
      or exists (select 1 from unnest(p_cand.preferred_locations) pl
                 where lower(p_job.location) like '%' || lower(btrim(split_part(pl, ',', 1))) || '%')
    )
    and p_cand.experience_years >= coalesce(p_job.min_exp, 0)
    and not exists (
      select 1 from unnest(p_job.required_certifications) rc
      where not exists (select 1 from public.certifications c
                        where c.candidate_id = p_cand.id and lower(c.name) like '%' || lower(btrim(rc)) || '%'))
$$;


revoke all on function public.can_hire(uuid) from public, anon, authenticated;

revoke all on function public.enable_hiring() from public, anon;
grant execute on function public.enable_hiring() to authenticated;
revoke all on function public.assert_no_candidacy_with(uuid, uuid) from public, anon, authenticated;
