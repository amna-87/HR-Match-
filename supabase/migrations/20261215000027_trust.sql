-- Feature pack §2 (D-046, D-047): job trust — verified employers, reports with auto-hide,
-- scam holds, last-checked dates and the 21-day "still hiring?" check.

-- ---------------------------------------------------------------------------
-- Employer verification: an admin verifies, or the poster's confirmed work email
-- is on the company's own website domain. Nothing else can set it.
alter table public.companies
  add column verified_at timestamptz,
  add column verified_via text check (verified_via is null or verified_via in ('admin', 'domain'));

create or replace function public.guard_companies_verified() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (tg_op = 'INSERT' and (new.verified_at is not null or new.verified_via is not null))
     or (tg_op = 'UPDATE' and (new.verified_at, new.verified_via) is distinct from (old.verified_at, old.verified_via)) then
    if not public.is_platform_admin() and auth.uid() is not null
       and coalesce(current_setting('vouch.verifying', true), '') <> 'on' then
      raise exception 'only Vouch can verify a company' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
create trigger guard_companies_verified before insert or update on public.companies
  for each row execute function public.guard_companies_verified();

-- Free email providers never prove a company domain.
create or replace function public.is_free_mail_domain(p_domain text) returns boolean
language sql immutable as $$
  select lower(coalesce(p_domain, '')) in (
    'gmail.com', 'googlemail.com', 'yahoo.com', 'yahoo.co.uk', 'hotmail.com', 'outlook.com', 'live.com', 'msn.com',
    'icloud.com', 'me.com', 'aol.com', 'proton.me', 'protonmail.com', 'gmx.com', 'gmx.de', 'mail.com', 'yandex.com',
    'zoho.com', 'web.de', 't-online.de', 'hey.com', 'fastmail.com', 'rediffmail.com', 'qq.com', '163.com'
  )
$$;

-- "example.co.uk" from "https://www.example.co.uk/careers"
create or replace function public.website_domain(p_url text) returns text
language sql immutable as $$
  select nullif(regexp_replace(regexp_replace(lower(coalesce(p_url, '')), '^[a-z]+://', ''), '^www\.|[/:?#].*$', '', 'g'), '')
$$;

-- A company admin asks: "my confirmed email is on our website's domain — verify us".
create or replace function public.verify_company_by_domain(p_company_id uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare v_email text; v_confirmed timestamptz; v_site text; v_dom text;
begin
  if not public.is_company_admin(p_company_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select email, email_confirmed_at into v_email, v_confirmed from auth.users where id = auth.uid();
  select public.website_domain(website) into v_site from public.companies where id = p_company_id;
  v_dom := lower(split_part(coalesce(v_email, ''), '@', 2));
  if v_confirmed is null or v_site is null or v_dom = '' or public.is_free_mail_domain(v_dom)
     or not (v_dom = v_site or v_dom like '%.' || v_site) then
    return false;
  end if;
  perform set_config('vouch.verifying', 'on', true);
  update public.companies set verified_at = now(), verified_via = 'domain' where id = p_company_id and verified_at is null;
  perform set_config('vouch.verifying', '', true);
  perform public.write_audit('company.verified', 'companies', p_company_id, jsonb_build_object('via', 'domain'));
  return true;
end $$;
revoke execute on function public.verify_company_by_domain(uuid) from public, anon;

create or replace function public.admin_set_company_verified(p_company_id uuid, p_verified boolean, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'give a reason' using errcode = '22023'; end if;
  update public.companies
     set verified_at = case when p_verified then coalesce(verified_at, now()) end,
         verified_via = case when p_verified then coalesce(verified_via, 'admin') end
   where id = p_company_id;
  perform public.write_audit(case when p_verified then 'company.verified' else 'company.unverified' end,
    'companies', p_company_id, jsonb_build_object('via', 'admin', 'reason', left(p_reason, 300)));
end $$;
revoke execute on function public.admin_set_company_verified(uuid, boolean, text) from public, anon;

-- ---------------------------------------------------------------------------
-- Jobs: hidden pending review (reports or the scam check), and the still-hiring check.
alter table public.jobs
  add column hidden_at timestamptz,
  add column hidden_reason text check (hidden_reason is null or hidden_reason in ('reports', 'scam_check')),
  add column review_cleared_at timestamptz,
  add column still_hiring_asked_at timestamptz;
create index jobs_hidden_idx on public.jobs (hidden_at) where hidden_at is not null;

-- Hidden jobs leave the public board (their own workspace and admins still see them).
drop policy if exists jobs_select_published on public.jobs;
create policy jobs_select_published on public.jobs for select to anon, authenticated
  using (status = 'published' and visibility = 'public' and hidden_at is null
         and (expires_at is null or expires_at > now()));

-- "Last checked" is public; hidden state is not.
grant select (last_confirmed_at) on public.jobs to anon;

-- Scam screening (§2): posts asking applicants to pay are held for an admin. A hold is safe:
-- wording like "no registration fee" is held too and an admin restores it.
create or replace function public.job_text_asks_for_payment(p_text text) returns boolean
language sql immutable as $$
  select lower(coalesce(p_text, '')) ~ any (array[
    '(registration|processing|application|security|training|joining|visa|medical|interview|admission|form)\s+(fee|fees|charges?|deposit)',
    'pay\s+(a\s+|the\s+|an\s+)?(fee|deposit|amount|charges?|rs\.?\s*\d|pkr\s*\d|\$\s*\d)',
    '(refundable|security|advance)\s+(deposit|payment)',
    'send\s+(us\s+)?money',
    'buy\s+(a\s+|the\s+|our\s+)?(starter\s+)?(kit|package|course|training)',
    '(fee|deposit)\s+(is\s+)?(required|must be paid|payable)\s+(to|before)\s+(apply|join|interview|start)'
  ])
$$;

create or replace function public.jobs_scam_check() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'UPDATE' and (new.title, new.description_summary, new.apply_instructions)
       is not distinct from (old.title, old.description_summary, old.apply_instructions) then
    return new;
  end if;
  if new.hidden_at is null and public.job_text_asks_for_payment(
       concat_ws(' ', new.title, new.description_summary, new.apply_instructions)) then
    new.hidden_at := now();
    new.hidden_reason := 'scam_check';
  end if;
  return new;
end $$;
create trigger jobs_scam_check before insert or update on public.jobs
  for each row execute function public.jobs_scam_check();

-- Employer-posted jobs follow the same 30-day expiry as other jobs unless confirmed (§2).
create or replace function public.jobs_default_expiry() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.source_type = 'verified' and new.status = 'published' and new.expires_at is null then
    new.expires_at := now() + interval '30 days';
  end if;
  return new;
end $$;
create trigger jobs_default_expiry before insert or update of status, expires_at on public.jobs
  for each row execute function public.jobs_default_expiry();
-- existing open employer jobs get a full 30 days from today (none expire at once)
update public.jobs set expires_at = now() + interval '30 days'
 where source_type = 'verified' and status = 'published' and expires_at is null;

-- ---------------------------------------------------------------------------
-- Reports: one tap, no login. Only hashes of the reporter's device and network are kept.
create table public.job_reports (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.jobs(id) on delete cascade,
  reason text not null check (reason in ('fake', 'filled', 'scam', 'wrong_info')),
  note text check (note is null or length(note) <= 500),
  reporter_hash text not null check (length(reporter_hash) between 16 and 128),
  ip_hash text not null check (length(ip_hash) between 16 and 128),
  status text not null default 'open' check (status in ('open', 'dismissed', 'actioned')),
  created_at timestamptz not null default now(),
  unique (job_id, reporter_hash)
);
create index job_reports_job_idx on public.job_reports (job_id, created_at desc);
alter table public.job_reports enable row level security;
create policy job_reports_admin_read on public.job_reports for select to authenticated
  using (public.is_platform_admin());
revoke insert, update, delete on public.job_reports from anon, authenticated;

-- Server-side only (rate limited in the app). Hides the job when 3 different devices on
-- 3 different networks report it within 7 days; one person can never hide a job alone.
create or replace function public.report_job(
  p_job_id uuid, p_reason text, p_note text, p_reporter_hash text, p_ip_hash text
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare j public.jobs; v_new boolean; v_devices integer; v_networks integer; v_hidden boolean := false;
begin
  select * into j from public.jobs where id = p_job_id for update;
  if j.id is null or j.status <> 'published' or j.visibility <> 'public' then
    raise exception 'job not found' using errcode = 'P0002';
  end if;
  insert into public.job_reports(job_id, reason, note, reporter_hash, ip_hash)
  values (p_job_id, p_reason, nullif(left(trim(coalesce(p_note, '')), 500), ''), p_reporter_hash, p_ip_hash)
  on conflict (job_id, reporter_hash) do nothing;
  v_new := found;
  select count(distinct reporter_hash), count(distinct ip_hash) into v_devices, v_networks
    from public.job_reports
   where job_id = p_job_id and status = 'open' and created_at > now() - interval '7 days';
  if j.hidden_at is null and v_devices >= 3 and v_networks >= 3 then
    update public.jobs set hidden_at = now(), hidden_reason = 'reports' where id = p_job_id;
    perform public.write_audit('job.hidden_by_reports', 'jobs', p_job_id,
      jsonb_build_object('reports', v_devices));
    v_hidden := true;
  end if;
  return jsonb_build_object('recorded', v_new, 'hidden', v_hidden or j.hidden_at is not null);
end $$;
revoke execute on function public.report_job(uuid, text, text, text, text) from public, anon, authenticated;

-- Admin review: restore (clears the hold, dismisses open reports) or remove.
create or replace function public.admin_review_job(p_job_id uuid, p_action text, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_action not in ('restore', 'remove') then raise exception 'bad action' using errcode = '22023'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'give a reason' using errcode = '22023'; end if;
  if p_action = 'restore' then
    -- bypass the scam trigger for this reviewed text: it only re-checks when the text changes
    update public.jobs set hidden_at = null, hidden_reason = null, review_cleared_at = now() where id = p_job_id;
    update public.job_reports set status = 'dismissed' where job_id = p_job_id and status = 'open';
  else
    update public.jobs set status = 'removed' where id = p_job_id;
    update public.job_reports set status = 'actioned' where job_id = p_job_id and status = 'open';
  end if;
  perform public.write_audit('job.review_' || p_action, 'jobs', p_job_id, jsonb_build_object('reason', left(p_reason, 300)));
end $$;
revoke execute on function public.admin_review_job(uuid, text, text) from public, anon;

-- ---------------------------------------------------------------------------
-- Still hiring? (§2): 21 days after posting or the last confirmation, ask the poster once.
create or replace function public.still_hiring_due(p_limit integer default 50)
returns table (job_id uuid, title text, email text, user_id uuid, public_number bigint)
language sql stable security definer set search_path = public as $$
  select j.id, j.title, u.email, u.id, j.public_number
    from public.jobs j
    join public.users u on u.id = j.created_by and u.status = 'active'
   where j.status = 'published' and j.hidden_at is null
     and coalesce(j.last_confirmed_at, j.published_at) < now() - interval '21 days'
     and (j.still_hiring_asked_at is null
          or j.still_hiring_asked_at < coalesce(j.last_confirmed_at, j.published_at))
   order by coalesce(j.last_confirmed_at, j.published_at)
   limit p_limit
$$;
revoke execute on function public.still_hiring_due(integer) from public, anon, authenticated;

-- Answer from the signed email link (server only): open extends 30 days; closed closes it.
create or replace function public.answer_still_hiring(p_job_id uuid, p_user_id uuid, p_open boolean)
returns text language plpgsql security definer set search_path = public as $$
declare j public.jobs;
begin
  select * into j from public.jobs where id = p_job_id for update;
  if j.id is null or j.created_by is distinct from p_user_id then
    raise exception 'job not found' using errcode = 'P0002';
  end if;
  if j.status not in ('published', 'expired', 'paused') then return j.status::text; end if;
  if p_open then
    update public.jobs set expires_at = now() + interval '30 days', last_confirmed_at = now(),
           status = case when status = 'expired' then 'published'::public.job_status else status end
     where id = j.id;
  else
    update public.jobs set status = 'closed' where id = j.id;
  end if;
  perform public.write_audit(case when p_open then 'job.confirmed_open' else 'job.closed_by_poster' end,
    'jobs', j.id, jsonb_build_object('via', 'still_hiring_email'));
  return case when p_open then 'open' else 'closed' end;
end $$;
revoke execute on function public.answer_still_hiring(uuid, uuid, boolean) from public, anon, authenticated;
