-- Feature pack §9 (D-046): log of emails sent — template, hashed recipient and outcome only (no body).
create table public.email_log (
  id uuid primary key default gen_random_uuid(),
  template text not null check (template ~ '^[a-z_]{2,40}$'),
  to_hash text not null,
  status text not null check (status in ('sent', 'skipped', 'suppressed', 'failed')),
  error text check (error is null or length(error) <= 300),
  sent_at timestamptz not null default now()
);
create index email_log_sent_idx on public.email_log (sent_at desc);
create index email_log_template_to_idx on public.email_log (template, to_hash, sent_at desc);
alter table public.email_log enable row level security;
create policy email_log_admin_read on public.email_log for select to authenticated using (public.is_platform_admin());
revoke insert, update, delete on public.email_log from anon, authenticated;

-- One-click "stop these emails" for anyone (recruiters, submitters): adds the address to the
-- global suppression list. Server-only; the link carries a signed hash, never the address.
create or replace function public.suppress_contact_hash(p_hash text) returns void
language sql security definer set search_path = public as $$
  insert into public.suppression_list(contact_hash, reason) values (p_hash, 'opt_out')
  on conflict (contact_hash) do nothing;
$$;
revoke execute on function public.suppress_contact_hash(text) from public, anon, authenticated;
