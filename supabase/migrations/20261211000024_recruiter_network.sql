-- Recruiter Network (v1.1, docs/feature-recruiter-network.md, D-044).
-- Recruiters opt in, mark pool people "can refer"; when another opted-in workspace
-- publishes a job, matches are stored (capped, idempotent) and both sides are told.
-- The requester only ever sees an anonymous summary until the PERSON agrees through
-- a single-use link. Every step is audited.

-- Limits that must hold in the database. Mirrored in src/lib/matching/config.ts
-- (NETWORK_CONFIG); a test keeps them equal.
create or replace function public.network_limits() returns jsonb
language sql immutable as $$
  select jsonb_build_object(
    'terms_version', 'v1',
    'match_threshold', 70,
    'max_matches_per_job', 10,
    'max_matches_per_candidate_week', 3,
    'requests_per_day', 10,
    'decision_days', 7,
    'consent_days', 7,
    'pause_min_decided', 10,
    'pause_decline_ratio', 0.8
  )
$$;

-- Settings -------------------------------------------------------------------
create table public.network_settings (
  workspace_id uuid primary key references public.companies(id) on delete cascade,
  enabled boolean not null default false,
  terms_accepted_at timestamptz,
  terms_version text,
  email_mode text not null default 'instant' check (email_mode in ('instant', 'daily', 'off')),
  suspended_at timestamptz,
  suspended_reason text,
  requests_paused_at timestamptz,
  updated_at timestamptz not null default now()
);
create trigger set_updated_at before update on public.network_settings for each row execute function public.set_updated_at();
alter table public.network_settings enable row level security;
create policy network_settings_member_select on public.network_settings for select to authenticated
  using (public.is_company_member(workspace_id) or public.is_platform_admin());
grant select on public.network_settings to authenticated;
grant all on public.network_settings to service_role;

create or replace function public.network_active(p_ws uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.network_settings s join public.companies c on c.id = s.workspace_id
                 where s.workspace_id = p_ws and s.enabled and s.suspended_at is null and c.status = 'active')
$$;

-- Jobs remember when they were last matched against the network (re-run on edit).
alter table public.jobs add column network_matched_at timestamptz;

-- "Can refer" on pool people ---------------------------------------------------
alter table public.pool_candidates
  add column can_refer boolean not null default false,
  add column can_refer_updated_at timestamptz;
create index pool_candidates_can_refer_idx on public.pool_candidates(workspace_id) where can_refer and not do_not_contact;

-- Do-not-contact always wins; keep the timestamp.
create or replace function public.pool_can_refer_rules() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.do_not_contact then new.can_refer := false; end if;
  if tg_op = 'INSERT' or new.can_refer is distinct from old.can_refer then new.can_refer_updated_at := now(); end if;
  return new;
end $$;
create trigger pool_can_refer_rules before insert or update on public.pool_candidates
  for each row execute function public.pool_can_refer_rules();

-- Matches ----------------------------------------------------------------------
create type public.network_match_status as enum (
  'suggested', 'notified', 'requested', 'accepted', 'declined', 'candidate_pending',
  'candidate_agreed', 'candidate_declined', 'revealed', 'expired', 'cancelled');
create type public.network_outcome as enum ('interviewing', 'hired', 'not_hired');

create table public.network_matches (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.jobs(id) on delete cascade,
  requesting_workspace_id uuid not null references public.companies(id) on delete cascade,
  candidate_id uuid not null references public.pool_candidates(id) on delete cascade,
  sharing_workspace_id uuid not null references public.companies(id) on delete cascade,
  score numeric(5,2) not null check (score between 0 and 100),
  score_breakdown jsonb not null default '{}'::jsonb,
  anonymous_summary jsonb not null default '{}'::jsonb,
  status public.network_match_status not null default 'notified',
  outcome public.network_outcome,
  decision_due_at timestamptz,
  consent_token_hash text unique check (consent_token_hash is null or consent_token_hash ~ '^[0-9a-f]{64}$'),
  consent_expires_at timestamptz,
  consent_sent_at timestamptz,
  revealed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (job_id, candidate_id),
  check (requesting_workspace_id <> sharing_workspace_id)
);
create index network_matches_requester_idx on public.network_matches(requesting_workspace_id, created_at desc);
create index network_matches_sharing_idx on public.network_matches(sharing_workspace_id, created_at desc);
create index network_matches_candidate_idx on public.network_matches(candidate_id, created_at desc);
create trigger set_updated_at before update on public.network_matches for each row execute function public.set_updated_at();
alter table public.network_matches enable row level security;
-- The sharing workspace reads its own rows (it owns the person). The requester
-- reads only through network_matches_for_requester (no identifying columns).
create policy network_matches_sharing_select on public.network_matches for select to authenticated
  using (public.is_company_member(sharing_workspace_id) or public.is_platform_admin());
grant select on public.network_matches to authenticated;
grant all on public.network_matches to service_role;

create table public.network_requests (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null unique references public.network_matches(id) on delete cascade,
  requested_by uuid references public.users(id) on delete set null,
  note text check (note is null or length(note) <= 1000),
  requested_at timestamptz not null default now(),
  decided_by uuid references public.users(id) on delete set null,
  decided_at timestamptz,
  decision_note text check (decision_note is null or length(decision_note) <= 1000)
);
alter table public.network_requests enable row level security;
-- read through functions only
grant all on public.network_requests to service_role;

-- Append-only record of what the person answered.
create table public.network_consents (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.network_matches(id) on delete cascade,
  candidate_id uuid not null references public.pool_candidates(id) on delete cascade,
  decision text not null check (decision in ('agreed', 'declined')),
  token_hash text not null,
  responded_at timestamptz not null default now(),
  ip_hash text,
  ua_hash text
);
create index network_consents_match_idx on public.network_consents(match_id);
alter table public.network_consents enable row level security;
create policy network_consents_sharing_select on public.network_consents for select to authenticated
  using (exists (select 1 from public.network_matches m where m.id = match_id
                 and (public.is_company_member(m.sharing_workspace_id) or public.is_platform_admin())));
grant select on public.network_consents to authenticated;
grant all on public.network_consents to service_role;
create or replace function public.network_consents_append_only() returns trigger
language plpgsql as $$
begin
  raise exception 'consent records cannot be changed' using errcode = '42501';
end $$;
create trigger network_consents_append_only before update or delete on public.network_consents
  for each row execute function public.network_consents_append_only();

create table public.network_thanks (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null unique references public.network_matches(id) on delete cascade,
  from_user uuid references public.users(id) on delete set null,
  to_user uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.network_thanks enable row level security;
grant all on public.network_thanks to service_role;

create table public.network_reports (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.network_matches(id) on delete cascade,
  reporter_user uuid references public.users(id) on delete set null,
  reporter_workspace_id uuid references public.companies(id) on delete set null,
  reported_workspace_id uuid references public.companies(id) on delete set null,
  reason text not null check (length(reason) between 3 and 1000),
  status text not null default 'open' check (status in ('open', 'resolved')),
  created_at timestamptz not null default now()
);
alter table public.network_reports enable row level security;
create policy network_reports_admin_select on public.network_reports for select to authenticated
  using (public.is_platform_admin());
grant select on public.network_reports to authenticated;
grant all on public.network_reports to service_role;

-- What the requesting workspace may see: anonymous summary, score and its own
-- view of the status. No person id, name, contact, file or sharing workspace.
create or replace function public.network_requester_status(s public.network_match_status) returns text
language sql immutable as $$
  select case s
    when 'notified' then 'available' when 'suggested' then 'available'
    when 'requested' then 'requested'
    when 'accepted' then 'waiting_for_candidate' when 'candidate_pending' then 'waiting_for_candidate'
    when 'candidate_agreed' then 'waiting_for_candidate'
    when 'revealed' then 'revealed'
    else 'not_available' end
$$;

create view public.network_matches_for_requester with (security_barrier = true) as
  select m.id, m.job_id, j.title as job_title, m.score, m.anonymous_summary,
         public.network_requester_status(m.status) as status, m.outcome,
         r.requested_at, r.note as request_note, m.revealed_at, m.created_at, m.updated_at,
         (select count(*) from public.network_thanks t where t.match_id = m.id) > 0 as thanked
  from public.network_matches m
  join public.jobs j on j.id = m.job_id
  left join public.network_requests r on r.match_id = m.id
  where public.is_company_member(m.requesting_workspace_id);
grant select on public.network_matches_for_requester to authenticated;

-- Notifications ---------------------------------------------------------------
-- In-app for every member; email per the workspace's choice (instant / daily / off).
create or replace function public.network_notify(p_ws uuid, p_type text, p_payload jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare v_mode text;
begin
  select coalesce(email_mode, 'instant') into v_mode from public.network_settings where workspace_id = p_ws;
  insert into public.notifications(user_id, type, payload, channel)
  select m.user_id, p_type, p_payload || jsonb_build_object('workspace_id', p_ws), 'in_app'
  from public.company_members m join public.users u on u.id = m.user_id and u.status = 'active'
  where m.company_id = p_ws;
  if coalesce(v_mode, 'instant') <> 'off' then
    insert into public.notifications(user_id, type, payload, channel)
    select m.user_id, p_type,
           p_payload || jsonb_build_object('workspace_id', p_ws, 'digest', v_mode = 'daily'), 'email'
    from public.company_members m join public.users u on u.id = m.user_id and u.status = 'active'
    where m.company_id = p_ws;
  end if;
end $$;
revoke execute on function public.network_notify(uuid, text, jsonb) from public, anon, authenticated;

create or replace function public.network_cancel_open(p_where text, p_id uuid) returns integer
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  execute format(
    'update public.network_matches set status = ''cancelled''
     where %I = $1 and status in (''suggested'', ''notified'', ''requested'', ''accepted'', ''candidate_pending'')', p_where)
  using p_id;
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public.network_cancel_open(text, uuid) from public, anon, authenticated;

-- Unmarking "can refer" or do-not-contact cancels the person's open matches.
create or replace function public.pool_network_after_update() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.can_refer is distinct from old.can_refer then
    perform public.write_audit(case when new.can_refer then 'network.can_refer_on' else 'network.can_refer_off' end,
      'pool_candidates', new.id, jsonb_build_object('workspace_id', new.workspace_id));
  end if;
  if (old.can_refer and not new.can_refer) or (new.do_not_contact and not old.do_not_contact) then
    perform public.network_cancel_open('candidate_id', new.id);
  end if;
  return null;
end $$;
create trigger pool_network_after_update after update on public.pool_candidates
  for each row execute function public.pool_network_after_update();

-- Settings RPC -------------------------------------------------------------------
create or replace function public.network_set_settings(
  p_ws uuid, p_enabled boolean, p_terms_version text default null, p_email_mode text default null
) returns void
language plpgsql security definer set search_path = public as $$
declare cur public.network_settings; v_terms text := public.network_limits() ->> 'terms_version';
begin
  if not public.is_company_member(p_ws) then raise exception 'not a workspace member' using errcode = '42501'; end if;
  select * into cur from public.network_settings where workspace_id = p_ws;
  if p_enabled and coalesce(p_terms_version, cur.terms_version, '') <> v_terms then
    raise exception 'accept the Recruiter Network terms to turn it on' using errcode = '22023';
  end if;
  if p_enabled and cur.suspended_at is not null then
    raise exception 'network access for this workspace is suspended' using errcode = '42501';
  end if;
  if p_email_mode is not null and p_email_mode not in ('instant', 'daily', 'off') then
    raise exception 'invalid email setting' using errcode = '22023';
  end if;
  insert into public.network_settings(workspace_id, enabled, terms_accepted_at, terms_version, email_mode)
  values (p_ws, p_enabled, case when p_terms_version = v_terms then now() end,
          case when p_terms_version = v_terms then v_terms end, coalesce(p_email_mode, 'instant'))
  on conflict (workspace_id) do update set
    enabled = excluded.enabled,
    terms_accepted_at = case when p_terms_version = v_terms then now() else network_settings.terms_accepted_at end,
    terms_version = case when p_terms_version = v_terms then v_terms else network_settings.terms_version end,
    email_mode = coalesce(p_email_mode, network_settings.email_mode);
  if not p_enabled then
    perform public.network_cancel_open('sharing_workspace_id', p_ws);
    perform public.network_cancel_open('requesting_workspace_id', p_ws);
  end if;
  perform public.write_audit(case when p_enabled then 'network.enabled' else 'network.disabled' end,
    'companies', p_ws, jsonb_build_object('terms_version', coalesce(p_terms_version, cur.terms_version),
                                          'email_mode', coalesce(p_email_mode, cur.email_mode)));
end $$;

create or replace function public.network_set_can_refer(p_ids uuid[], p_value boolean) returns integer
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  update public.pool_candidates set can_refer = p_value
  where id = any(p_ids) and public.is_company_member(workspace_id)
    and (not p_value or not do_not_contact) and can_refer is distinct from p_value;
  get diagnostics n = row_count;
  return n;
end $$;

-- Request / decide -------------------------------------------------------------
create or replace function public.network_request(p_match_id uuid, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare m public.network_matches; lim jsonb := public.network_limits(); v_today integer; v_decided integer; v_bad integer;
        v_paused timestamptz;
begin
  select * into m from public.network_matches where id = p_match_id for update;
  if m.id is null or not public.is_company_member(m.requesting_workspace_id) then
    raise exception 'match not found' using errcode = 'P0002';
  end if;
  if m.status <> 'notified' then raise exception 'this candidate is no longer available' using errcode = 'P0001'; end if;
  if not public.network_active(m.requesting_workspace_id) or not public.network_active(m.sharing_workspace_id) then
    raise exception 'this candidate is no longer available' using errcode = 'P0001';
  end if;
  select requests_paused_at into v_paused from public.network_settings where workspace_id = m.requesting_workspace_id;
  if v_paused is not null then
    raise exception 'introduction requests are paused for your workspace; contact support' using errcode = '42501';
  end if;
  select count(*) into v_today from public.network_requests where requested_by = auth.uid() and requested_at > now() - interval '1 day';
  if v_today >= (lim ->> 'requests_per_day')::int then
    raise exception 'you can send % introduction requests a day', lim ->> 'requests_per_day' using errcode = '54000';
  end if;
  -- automatic pause when most recent requests were declined or reported
  select count(*), count(*) filter (where x.status = 'declined' or exists
           (select 1 from public.network_reports rp where rp.match_id = x.id))
    into v_decided, v_bad
  from public.network_requests r join public.network_matches x on x.id = r.match_id
  where r.requested_by = auth.uid() and r.requested_at > now() - interval '30 days'
    and x.status in ('declined', 'expired', 'candidate_pending', 'candidate_declined', 'revealed', 'accepted');
  if v_decided >= (lim ->> 'pause_min_decided')::int and v_bad::numeric / v_decided > (lim ->> 'pause_decline_ratio')::numeric then
    update public.network_settings set requests_paused_at = now() where workspace_id = m.requesting_workspace_id;
    perform public.write_audit('network.requests_auto_paused', 'companies', m.requesting_workspace_id,
      jsonb_build_object('decided', v_decided, 'declined_or_reported', v_bad));
    raise exception 'introduction requests are paused for your workspace; contact support' using errcode = '42501';
  end if;
  insert into public.network_requests(match_id, requested_by, note)
  values (m.id, auth.uid(), nullif(btrim(coalesce(p_note, '')), ''));
  update public.network_matches set status = 'requested',
         decision_due_at = now() + make_interval(days => (lim ->> 'decision_days')::int) where id = m.id;
  perform public.network_notify(m.sharing_workspace_id, 'network_request',
    jsonb_build_object('match_id', m.id, 'job_title', (select title from public.jobs where id = m.job_id)));
  perform public.write_audit('network.requested', 'network_matches', m.id, '{}'::jsonb);
end $$;

create or replace function public.network_withdraw(p_match_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.network_matches set status = 'cancelled'
  where id = p_match_id and status in ('requested', 'accepted', 'candidate_pending')
    and public.is_company_member(requesting_workspace_id);
  if not found then raise exception 'request not found' using errcode = 'P0002'; end if;
  perform public.write_audit('network.withdrawn', 'network_matches', p_match_id, '{}'::jsonb);
end $$;

-- The sharing workspace accepts (creating the consent link) or declines.
create or replace function public.network_decide(
  p_match_id uuid, p_accept boolean, p_note text default null, p_token_hash text default null
) returns void
language plpgsql security definer set search_path = public as $$
declare m public.network_matches; lim jsonb := public.network_limits();
begin
  select * into m from public.network_matches where id = p_match_id for update;
  if m.id is null or not public.is_company_member(m.sharing_workspace_id) then
    raise exception 'request not found' using errcode = 'P0002';
  end if;
  if m.status <> 'requested' or (m.decision_due_at is not null and m.decision_due_at < now()) then
    raise exception 'this request is no longer open' using errcode = 'P0001';
  end if;
  if p_accept and (p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$') then
    raise exception 'consent link missing' using errcode = '22023';
  end if;
  if p_accept and exists (select 1 from public.pool_candidates where id = m.candidate_id and (do_not_contact or not can_refer)) then
    raise exception 'this person is no longer shareable' using errcode = 'P0001';
  end if;
  update public.network_requests set decided_by = auth.uid(), decided_at = now(),
         decision_note = nullif(btrim(coalesce(p_note, '')), '') where match_id = m.id;
  if p_accept then
    update public.network_matches set status = 'candidate_pending', consent_token_hash = p_token_hash,
           consent_expires_at = now() + make_interval(days => (lim ->> 'consent_days')::int) where id = m.id;
    perform public.network_notify(m.requesting_workspace_id, 'network_accepted',
      jsonb_build_object('match_id', m.id, 'job_title', (select title from public.jobs where id = m.job_id)));
  else
    update public.network_matches set status = 'declined' where id = m.id;
    perform public.network_notify(m.requesting_workspace_id, 'network_not_available',
      jsonb_build_object('match_id', m.id, 'job_title', (select title from public.jobs where id = m.job_id)));
  end if;
  perform public.write_audit(case when p_accept then 'network.accepted' else 'network.declined' end,
    'network_matches', m.id, '{}'::jsonb);
end $$;

-- A fresh link (the old one stops working), e.g. when the first was lost.
create or replace function public.network_new_consent_link(p_match_id uuid, p_token_hash text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_token_hash !~ '^[0-9a-f]{64}$' then raise exception 'consent link missing' using errcode = '22023'; end if;
  update public.network_matches set consent_token_hash = p_token_hash,
         consent_expires_at = now() + make_interval(days => (public.network_limits() ->> 'consent_days')::int)
  where id = p_match_id and status = 'candidate_pending' and public.is_company_member(sharing_workspace_id);
  if not found then raise exception 'request not found' using errcode = 'P0002'; end if;
  perform public.write_audit('network.consent_link_renewed', 'network_matches', p_match_id, '{}'::jsonb);
end $$;

create or replace function public.network_mark_consent_sent(p_match_id uuid, p_channel text) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.network_matches set consent_sent_at = now()
  where id = p_match_id and status = 'candidate_pending' and public.is_company_member(sharing_workspace_id);
  if not found then raise exception 'request not found' using errcode = 'P0002'; end if;
  perform public.write_audit('network.consent_sent', 'network_matches', p_match_id,
    jsonb_build_object('channel', left(coalesce(p_channel, 'copy'), 20)));
end $$;

-- The person's answer (no login; the link's hash is the key) ----------------------
create or replace function public.network_consent_details(p_token_hash text)
returns table (state text, job_title text, company text, city text, work_mode text, asking text, expires_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
declare m public.network_matches; j public.jobs;
begin
  select * into m from public.network_matches where consent_token_hash = p_token_hash;
  if m.id is null then return query select 'invalid'::text, null::text, null::text, null::text, null::text, null::text, null::timestamptz; return; end if;
  select * into j from public.jobs where id = m.job_id;
  return query select
    case when m.status in ('revealed', 'candidate_agreed') then 'agreed'
         when m.status = 'candidate_declined' then 'declined'
         when m.status <> 'candidate_pending' then 'closed'
         when m.consent_expires_at < now() then 'expired'
         else 'pending' end,
    j.title,
    coalesce(j.source_company_name, (select name from public.companies where id = j.company_id)),
    nullif(btrim(split_part(coalesce(j.location, ''), ',', 1)), ''),
    j.work_mode::text,
    (select name from public.companies where id = m.requesting_workspace_id),
    m.consent_expires_at;
end $$;

create or replace function public.network_consent_answer(
  p_token_hash text, p_agree boolean, p_remove_me boolean default false, p_ip_hash text default null, p_ua_hash text default null
) returns text
language plpgsql security definer set search_path = public as $$
declare m public.network_matches; p public.pool_candidates;
begin
  select * into m from public.network_matches where consent_token_hash = p_token_hash for update;
  if m.id is null then raise exception 'this link is not valid' using errcode = 'P0002'; end if;
  if m.status <> 'candidate_pending' then raise exception 'this link has already been used' using errcode = 'P0001'; end if;
  if m.consent_expires_at < now() then raise exception 'this link has expired' using errcode = 'P0001'; end if;
  insert into public.network_consents(match_id, candidate_id, decision, token_hash, ip_hash, ua_hash)
  values (m.id, m.candidate_id, case when p_agree then 'agreed' else 'declined' end, p_token_hash,
          left(p_ip_hash, 64), left(p_ua_hash, 64));
  if p_agree then
    update public.network_matches set status = 'revealed', revealed_at = now(), consent_token_hash = null where id = m.id;
    perform public.network_notify(m.requesting_workspace_id, 'network_revealed',
      jsonb_build_object('match_id', m.id, 'job_title', (select title from public.jobs where id = m.job_id)));
    perform public.network_notify(m.sharing_workspace_id, 'network_candidate_agreed',
      jsonb_build_object('match_id', m.id, 'job_title', (select title from public.jobs where id = m.job_id)));
  else
    update public.network_matches set status = 'candidate_declined', consent_token_hash = null where id = m.id;
    perform public.network_notify(m.requesting_workspace_id, 'network_not_available',
      jsonb_build_object('match_id', m.id, 'job_title', (select title from public.jobs where id = m.job_id)));
    perform public.network_notify(m.sharing_workspace_id, 'network_candidate_declined',
      jsonb_build_object('match_id', m.id, 'job_title', (select title from public.jobs where id = m.job_id)));
  end if;
  if p_remove_me and not p_agree then
    select * into p from public.pool_candidates where id = m.candidate_id;
    -- remove the person from the network everywhere and stop all outreach to them
    update public.pool_candidates set do_not_contact = true, can_refer = false
    where id = p.id or (p.email_norm is not null and email_norm = p.email_norm)
       or (p.phone_norm is not null and phone_norm = p.phone_norm);
    insert into public.suppression_list(contact_hash, reason)
    select h, 'opt_out' from unnest(array[public.contact_hash(p.contact_email), public.contact_hash(p.contact_phone)]) h
    where h is not null on conflict do nothing;
  end if;
  perform public.write_audit(case when p_agree then 'network.candidate_agreed' else 'network.candidate_declined' end,
    'network_matches', m.id, jsonb_build_object('removed_from_network', coalesce(p_remove_me, false) and not p_agree));
  return case when p_agree then 'agreed' else 'declined' end;
end $$;

-- After consent --------------------------------------------------------------------
create or replace function public.network_revealed_profile(p_match_id uuid)
returns table (full_name text, contact_email text, contact_phone text, headline text, location text,
               experience_years numeric, skills text[], languages text[], has_resume boolean, revealed_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  return query
  select p.full_name, p.contact_email, p.contact_phone, p.headline, p.location, p.experience_years, p.skills,
         p.languages, p.storage_path is not null, m.revealed_at
  from public.network_matches m join public.pool_candidates p on p.id = m.candidate_id
  where m.id = p_match_id and m.status = 'revealed' and public.is_company_member(m.requesting_workspace_id);
end $$;

create or replace function public.network_revealed_resume_path(p_match_id uuid) returns text
language sql stable security definer set search_path = public as $$
  select p.storage_path from public.network_matches m join public.pool_candidates p on p.id = m.candidate_id
  where m.id = p_match_id and m.status = 'revealed' and public.is_company_member(m.requesting_workspace_id)
$$;

create or replace function public.network_thank(p_match_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m public.network_matches; v_to uuid;
begin
  select * into m from public.network_matches where id = p_match_id;
  if m.id is null or m.status <> 'revealed' or not public.is_company_member(m.requesting_workspace_id) then
    raise exception 'match not found' using errcode = 'P0002';
  end if;
  select decided_by into v_to from public.network_requests where match_id = m.id;
  insert into public.network_thanks(match_id, from_user, to_user) values (m.id, auth.uid(), v_to)
  on conflict (match_id) do nothing;
  if found then
    perform public.network_notify(m.sharing_workspace_id, 'network_thanks',
      jsonb_build_object('match_id', m.id, 'job_title', (select title from public.jobs where id = m.job_id)));
    perform public.write_audit('network.thanked', 'network_matches', m.id, '{}'::jsonb);
  end if;
end $$;

create or replace function public.network_set_outcome(p_match_id uuid, p_outcome public.network_outcome) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.network_matches set outcome = p_outcome
  where id = p_match_id and status = 'revealed' and public.is_company_member(requesting_workspace_id);
  if not found then raise exception 'match not found' using errcode = 'P0002'; end if;
  perform public.write_audit('network.outcome', 'network_matches', p_match_id, jsonb_build_object('outcome', p_outcome));
end $$;

create or replace function public.network_report(p_match_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare m public.network_matches; v_mine uuid; v_other uuid;
begin
  select * into m from public.network_matches where id = p_match_id;
  if m.id is null then raise exception 'match not found' using errcode = 'P0002'; end if;
  if public.is_company_member(m.requesting_workspace_id) then v_mine := m.requesting_workspace_id; v_other := m.sharing_workspace_id;
  elsif public.is_company_member(m.sharing_workspace_id) then v_mine := m.sharing_workspace_id; v_other := m.requesting_workspace_id;
  else raise exception 'match not found' using errcode = 'P0002'; end if;
  insert into public.network_reports(match_id, reporter_user, reporter_workspace_id, reported_workspace_id, reason)
  values (m.id, auth.uid(), v_mine, v_other, btrim(p_reason));
  perform public.write_audit('network.reported', 'network_matches', m.id, jsonb_build_object('reported_workspace_id', v_other));
end $$;

-- What the sharing workspace sees about its people (it owns them).
create or replace function public.network_matches_for_my_pool(p_ws uuid)
returns table (match_id uuid, status public.network_match_status, score numeric, created_at timestamptz,
               candidate_id uuid, candidate_name text, job_title text, job_location text, job_work_mode text,
               job_summary text, hiring_company text, requester text, request_note text, requested_at timestamptz,
               decision_due_at timestamptz, decision_note text, consent_expires_at timestamptz,
               consent_sent_at timestamptz, thanked boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_company_member(p_ws) then raise exception 'not a workspace member' using errcode = '42501'; end if;
  return query
  select m.id, m.status, m.score, m.created_at, p.id, p.full_name, j.title, j.location, j.work_mode::text,
         j.description_summary,
         coalesce(j.source_company_name, (select name from public.companies where id = j.company_id)),
         -- who is asking is shown once they asked
         case when r.id is not null then (select name from public.companies where id = m.requesting_workspace_id) end,
         r.note, r.requested_at, m.decision_due_at, r.decision_note, m.consent_expires_at, m.consent_sent_at,
         exists (select 1 from public.network_thanks t where t.match_id = m.id)
  from public.network_matches m
  join public.pool_candidates p on p.id = m.candidate_id
  join public.jobs j on j.id = m.job_id
  left join public.network_requests r on r.match_id = m.id
  where m.sharing_workspace_id = p_ws
  order by coalesce(r.requested_at, m.created_at) desc;
end $$;

-- Admin ------------------------------------------------------------------------------
create or replace function public.admin_network_suspend(p_ws uuid, p_suspend boolean, p_reason text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  insert into public.network_settings(workspace_id, suspended_at, suspended_reason)
  values (p_ws, case when p_suspend then now() end, case when p_suspend then p_reason end)
  on conflict (workspace_id) do update set
    suspended_at = case when p_suspend then now() end,
    suspended_reason = case when p_suspend then p_reason end,
    enabled = case when p_suspend then false else network_settings.enabled end,
    requests_paused_at = case when p_suspend then network_settings.requests_paused_at else null end;
  if p_suspend then
    perform public.network_cancel_open('sharing_workspace_id', p_ws);
    perform public.network_cancel_open('requesting_workspace_id', p_ws);
  end if;
  perform public.write_audit(case when p_suspend then 'network.suspended' else 'network.unsuspended' end,
    'companies', p_ws, jsonb_build_object('reason', p_reason));
end $$;

create or replace function public.admin_network_resolve_report(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  update public.network_reports set status = 'resolved' where id = p_id;
  perform public.write_audit('network.report_resolved', 'network_reports', p_id, '{}'::jsonb);
end $$;

-- Expiry (trusted backend / cron) ------------------------------------------------------
create or replace function public.network_expire() returns integer
language plpgsql security definer set search_path = public as $$
declare n1 integer; n2 integer;
begin
  update public.network_matches set status = 'expired'
  where status = 'requested' and decision_due_at < now();
  get diagnostics n1 = row_count;
  update public.network_matches set status = 'expired', consent_token_hash = null
  where status = 'candidate_pending' and consent_expires_at < now();
  get diagnostics n2 = row_count;
  return n1 + n2;
end $$;
revoke execute on function public.network_expire() from public, anon, authenticated;

-- Grants -----------------------------------------------------------------------------
-- Defense in depth: no direct writes from app roles (default privileges grant them);
-- everything goes through the functions above. Anonymous visitors read nothing.
revoke all on public.network_settings, public.network_matches, public.network_requests, public.network_consents,
  public.network_thanks, public.network_reports, public.network_matches_for_requester from anon;
revoke insert, update, delete, truncate on public.network_settings, public.network_matches, public.network_requests,
  public.network_consents, public.network_thanks, public.network_reports, public.network_matches_for_requester
  from authenticated;
revoke select on public.network_requests, public.network_thanks from authenticated;
revoke execute on function
  public.network_set_settings(uuid, boolean, text, text), public.network_set_can_refer(uuid[], boolean),
  public.network_request(uuid, text), public.network_withdraw(uuid), public.network_decide(uuid, boolean, text, text),
  public.network_new_consent_link(uuid, text), public.network_mark_consent_sent(uuid, text),
  public.network_revealed_profile(uuid), public.network_revealed_resume_path(uuid), public.network_thank(uuid),
  public.network_set_outcome(uuid, public.network_outcome), public.network_report(uuid, text),
  public.network_matches_for_my_pool(uuid), public.admin_network_suspend(uuid, boolean, text),
  public.admin_network_resolve_report(uuid), public.network_active(uuid)
from public, anon;
grant execute on function
  public.network_set_settings(uuid, boolean, text, text), public.network_set_can_refer(uuid[], boolean),
  public.network_request(uuid, text), public.network_withdraw(uuid), public.network_decide(uuid, boolean, text, text),
  public.network_new_consent_link(uuid, text), public.network_mark_consent_sent(uuid, text),
  public.network_revealed_profile(uuid), public.network_revealed_resume_path(uuid), public.network_thank(uuid),
  public.network_set_outcome(uuid, public.network_outcome), public.network_report(uuid, text),
  public.network_matches_for_my_pool(uuid), public.admin_network_suspend(uuid, boolean, text),
  public.admin_network_resolve_report(uuid), public.network_active(uuid)
to authenticated;
-- the person answers without an account
revoke execute on function public.network_consent_details(text), public.network_consent_answer(text, boolean, boolean, text, text) from public;
grant execute on function public.network_consent_details(text), public.network_consent_answer(text, boolean, boolean, text, text) to anon, authenticated;

-- Retire the old pool-wide sharing (D-044) ------------------------------------------
-- Other workspaces' people are no longer listed on a job page (no browsing).
create or replace function public.talent_pool_for_job(p_job_id uuid, p_limit integer default 50)
returns table (
  candidate_id uuid, is_own boolean, similarity double precision,
  full_name text, contact_email text, contact_phone text,
  headline text, location text, experience_years double precision, skills text[], uploaded_at timestamptz,
  status public.pool_status, do_not_contact boolean
)
language plpgsql stable security definer set search_path = public, extensions as $$
declare v_ws uuid := public.job_workspace_id(p_job_id); v_emb extensions.vector;
begin
  if v_ws is null or not public.is_company_member(v_ws) then
    raise exception 'job not found' using errcode = 'P0002';
  end if;
  select embedding into v_emb from public.jobs where id = p_job_id;
  if v_emb is null then return; end if;
  return query
  select p.id, true, (1 - (p.embedding <=> v_emb))::double precision,
         p.full_name, p.contact_email, p.contact_phone,
         p.headline, p.location, p.experience_years::double precision, p.skills, p.created_at, p.status, p.do_not_contact
  from public.pool_candidates p
  where p.embedding is not null and p.workspace_id = v_ws
  order by p.embedding <=> v_emb
  limit least(greatest(coalesce(p_limit, 50), 1), 200);
end $$;

create or replace function public.request_introduction(p_job_id uuid, p_pool_candidate_id uuid, p_message text default null)
returns uuid
language plpgsql security definer set search_path = public as $$
begin
  raise exception 'introductions now go through the Recruiter Network' using errcode = '0A000';
end $$;

-- The pool owner may no longer record consent on the person's behalf (spec 4.7).
create or replace function public.answer_introduction_as_owner(p_id uuid, p_person_agreed boolean, p_lawful_basis boolean)
returns void
language plpgsql security definer set search_path = public as $$
begin
  raise exception 'introductions now go through the Recruiter Network' using errcode = '0A000';
end $$;
-- Close old requests still waiting; accepted ones stay readable for history.
update public.intro_requests set status = 'withdrawn', decided_at = now()
where status in ('waiting_owner', 'waiting_person');
