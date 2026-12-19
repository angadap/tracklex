-- Tracklex 0015: activity log (who changed what). The admin reads it under Admin, Activity.
-- This file contains the words for removals (triggers record deletions), so it is pasted in the SQL editor, not applied by the tool.
-- Safe to run more than once.
create table if not exists public.activity_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor_id uuid,
  actor_name text not null default '',
  actor_role text not null default '',
  action text not null,
  subject text not null,
  subject_id text not null default '',
  summary text not null default ''
);
create index if not exists activity_log_at_idx on public.activity_log (at desc);
alter table public.activity_log enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='activity_log' and policyname='activity_log_read') then
    create policy activity_log_read on public.activity_log for select to authenticated using (public.is_admin());
  end if;
end $$;
revoke all on public.activity_log from anon, authenticated;
grant select on public.activity_log to authenticated;

create or replace function public.audit_row() returns trigger language plpgsql security definer set search_path = public as $$
declare v_old jsonb; v_new jsonb; v_row jsonb; v_who record; v_sum text; v_id text;
begin
  if auth.uid() is null then return coalesce(new, old); end if;
  v_old := case when tg_op in ('UPDATE','DELETE') then to_jsonb(old) end;
  v_new := case when tg_op in ('INSERT','UPDATE') then to_jsonb(new) end;
  v_row := coalesce(v_new, v_old);
  v_id := coalesce(v_row->>'id', '');
  select name, role into v_who from public.profiles where id = auth.uid();
  v_sum := coalesce(v_row->>'name', v_row->>'title', v_row->>'key', '');
  if tg_table_name = 'registrations' then
    v_sum := 'entry in category ' || coalesce(v_row->>'category_id', '');
    if tg_op = 'UPDATE' then
      if (v_old->>'paid') is distinct from (v_new->>'paid') then v_sum := v_sum || case when (v_new->>'paid')='true' then ' marked paid' else ' marked unpaid' end;
      elsif (v_old->>'refunded_amount') is distinct from (v_new->>'refunded_amount') then v_sum := v_sum || ' refund ' || coalesce(v_new->>'refunded_amount','0');
      else return new; end if;
    end if;
  elsif tg_table_name = 'matches' then
    if tg_op <> 'UPDATE' then return coalesce(new, old); end if;
    if v_old is not distinct from v_new then return new; end if;
    if (v_old->>'games') is not distinct from (v_new->>'games') and (v_old->>'winner_reg_id') is not distinct from (v_new->>'winner_reg_id') and (v_old->>'result_type') is not distinct from (v_new->>'result_type') then return new; end if;
    v_sum := 'match result in ' || coalesce(v_row->>'round_label','');
  elsif tg_table_name = 'profiles' then
    if v_row->>'role' = 'player' then return coalesce(new, old); end if;
    v_sum := coalesce(v_row->>'username','') || ' (' || coalesce(v_row->>'role','') || ')';
  end if;
  insert into public.activity_log (actor_id, actor_name, actor_role, action, subject, subject_id, summary)
  values (auth.uid(), coalesce(v_who.name,''), coalesce(v_who.role,''), lower(tg_op), tg_table_name, v_id, left(v_sum, 200));
  return coalesce(new, old);
end $$;

do $$
declare t text;
begin
  foreach t in array array['registrations','players','categories','tournaments','stages','matches','app_config','announcements','sponsors','profiles','teams'] loop
    if to_regclass('public.' || t) is not null then
      execute format('create or replace trigger audit_%I after insert or update or delete on public.%I for each row execute function public.audit_row()', t, t);
    end if;
  end loop;
end $$;

create or replace function public.log_event(p_actor uuid, p_action text, p_subject text, p_summary text) returns void
language plpgsql security definer set search_path = public as $$
declare v_who record;
begin
  select name, role into v_who from public.profiles where id = p_actor;
  insert into public.activity_log (actor_id, actor_name, actor_role, action, subject, summary)
  values (p_actor, coalesce(v_who.name,''), coalesce(v_who.role,''), left(p_action,40), left(p_subject,40), left(coalesce(p_summary,''),200));
end $$;
revoke all on function public.log_event(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.log_event(uuid, text, text, text) to service_role;

-- Account deletion also clears doubles partner requests and the deleted person's name from partners' entries (replaces the 0013 version).
create or replace function public.erase_account(p_account uuid)
returns void language plpgsql security definer set search_path = public as $$
declare pl record;
begin
  for pl in select id from public.players where account_id = p_account loop
    delete from public.partner_requests where requester_player_id = pl.id or partner_player_id = pl.id;
    update public.registrations set partner_name = 'Deleted player', partner_player_id = null where partner_player_id = pl.id;
    delete from public.registrations r
     where r.player_id = pl.id
       and not exists (select 1 from public.matches m where r.id in (m.p1_reg_id, m.p2_reg_id, m.winner_reg_id));
    if exists (select 1 from public.registrations where player_id = pl.id) then
      update public.registrations set partner_name = '', partner_player_id = null where player_id = pl.id;
      update public.players set name = 'Deleted player', dob = date '2000-01-01', society = '', tshirt = '', photo = '', phone = '', account_id = null
       where id = pl.id;
    else
      delete from public.players where id = pl.id;
    end if;
  end loop;
end $$;
revoke all on function public.erase_account(uuid) from public, anon, authenticated;
grant execute on function public.erase_account(uuid) to service_role;
