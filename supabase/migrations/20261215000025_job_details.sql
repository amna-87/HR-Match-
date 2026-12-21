-- Feature pack "Trust & Growth" §3 (D-046): optional job-detail fields.
-- All nullable: an empty field is shown as "Not stated", never guessed or estimated.
alter table public.jobs
  add column salary_period text check (salary_period is null or salary_period in ('hour', 'month', 'year')),
  add column experience_level text
    check (experience_level is null or experience_level in ('entry', 'mid', 'senior', 'lead')),
  add column education text check (education is null or length(education) between 1 and 200),
  add column openings integer check (openings is null or openings between 1 and 999),
  add column apply_deadline date;

create index jobs_experience_level_idx on public.jobs (experience_level) where status = 'published';

-- Anonymous visitors read jobs through a column allow-list (000012); these details are public.
grant select (salary_period, experience_level, education, openings, apply_deadline) on public.jobs to anon;
