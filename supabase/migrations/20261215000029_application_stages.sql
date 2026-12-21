-- Feature pack §1 (D-048): new application stages. Kept in their own migration because a new
-- enum value can't be used in the transaction that adds it.
alter type public.application_stage add value if not exists 'viewed' after 'new';
alter type public.application_stage add value if not exists 'shortlisted' after 'reviewed';
