-- Feature pack §5 (D-050): "Submit a job" for anyone, account optional. Submissions become
-- sourced jobs with origin 'community' (labelled "Submitted by community", never employer-posted,
-- never applied to through Vouch: rule 4). A submitter's first 3 jobs wait for an admin; after
-- that they publish at once, still subject to reports, the scam screen and takedowns.

alter table public.jobs drop constraint if exists jobs_origin_check;
alter table public.jobs add constraint jobs_origin_check check (
  origin in ('employer_posted', 'pasted', 'csv_import', 'api_feed', 'email_forwarded', 'manual', 'community')
);

create table public.job_submissions (
  id uuid primary key default gen_random_uuid(),
  job_id uuid references public.jobs(id) on delete set null,
  -- who submitted: a hash of the account id, else of the contact given, else of the device (never raw)
  submitter_hash text not null check (length(submitter_hash) between 16 and 128),
  submitter_user_id uuid references public.users(id) on delete set null,
  -- optional, given by the submitter so Vouch can confirm and they can edit/remove later; admins only
  submitter_contact text check (submitter_contact is null or length(submitter_contact) <= 320),
  relationship text not null check (relationship in ('employer', 'sharing')),
  right_to_share_at timestamptz not null,
  status text not null default 'pending' check (status in ('pending', 'published', 'rejected', 'removed')),
  possible_duplicate_of uuid references public.jobs(id) on delete set null,
  review_note text check (review_note is null or length(review_note) <= 500),
  ip_hash text not null check (length(ip_hash) between 16 and 128),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);
create index job_submissions_status_idx on public.job_submissions(status, created_at);
create index job_submissions_submitter_idx on public.job_submissions(submitter_hash, status);
alter table public.job_submissions enable row level security;
create policy job_submissions_admin_read on public.job_submissions
  for select to authenticated using (public.is_platform_admin());
create policy job_submissions_own_read on public.job_submissions
  for select to authenticated using (submitter_user_id = auth.uid());
revoke all on public.job_submissions from anon, authenticated;
-- the submitter's contact is read only by trusted server code (admin emails); every column but it is readable
grant select (id, job_id, submitter_user_id, relationship, right_to_share_at, status, possible_duplicate_of,
              review_note, created_at, reviewed_at) on public.job_submissions to authenticated;

-- How many of this submitter's jobs an admin has already approved (or that went live).
create or replace function public.submitter_published_count(p_hash text) returns integer
language sql stable security definer set search_path = public as $$
  select count(*)::int from public.job_submissions where submitter_hash = p_hash and status = 'published'
$$;
revoke execute on function public.submitter_published_count(text) from public, anon, authenticated;

-- Admin decision on a waiting submission.
create or replace function public.admin_review_submission(p_id uuid, p_approve boolean, p_note text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_job uuid;
begin
  if not public.is_platform_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  update public.job_submissions
     set status = case when p_approve then 'published' else 'rejected' end,
         review_note = nullif(left(coalesce(p_note, ''), 500), ''), reviewed_at = now()
   where id = p_id and status = 'pending'
  returning job_id into v_job;
  if not found then raise exception 'not waiting for review' using errcode = '22023'; end if;
  if v_job is not null then
    -- approving is a person's check of the text, so it also clears a scam-screen hold
    update public.jobs
       set status = case when p_approve then 'published'::public.job_status else 'removed'::public.job_status end,
           hidden_at = case when p_approve then null else hidden_at end,
           hidden_reason = case when p_approve then null else hidden_reason end,
           review_cleared_at = case when p_approve then now() else review_cleared_at end
     where id = v_job;
  end if;
  perform public.write_audit(case when p_approve then 'submission.approved' else 'submission.rejected' end,
                             'job_submissions', p_id, jsonb_build_object('note', left(coalesce(p_note, ''), 300)));
  return v_job;
end $$;
revoke execute on function public.admin_review_submission(uuid, boolean, text) from public, anon;
grant execute on function public.admin_review_submission(uuid, boolean, text) to authenticated;

-- The submitter removes their own job (via a signed link the server checks first). Server-only.
create or replace function public.withdraw_submission(p_id uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_job uuid;
begin
  update public.job_submissions set status = 'removed', reviewed_at = now()
   where id = p_id and status in ('pending', 'published')
  returning job_id into v_job;
  if v_job is not null then
    update public.jobs set status = 'removed' where id = v_job;
  end if;
  return v_job;
end $$;
revoke execute on function public.withdraw_submission(uuid) from public, anon, authenticated;
