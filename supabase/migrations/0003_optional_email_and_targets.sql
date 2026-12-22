-- Daily targets are optional (blank = no target). Email is optional: a private login ID is made instead.
alter table public.users
  alter column daily_call_target drop not null, alter column daily_call_target drop default,
  alter column daily_connect_target drop not null, alter column daily_connect_target drop default,
  alter column daily_demo_target drop not null, alter column daily_demo_target drop default,
  alter column daily_task_target drop not null, alter column daily_task_target drop default;
alter table public.users add column has_real_email boolean not null default true;

-- Keep the flag right whenever the email changes.
create or replace function app.real_email_flag() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.has_real_email := new.email not like '%@login.naukrisala-crm.in';
  return new;
end $$;
create trigger real_email_flag before insert or update of email on public.users for each row execute function app.real_email_flag();
