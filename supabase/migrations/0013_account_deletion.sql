-- Tracklex 0013: account deletion (needed for Google Play) and deletion requests from people who cannot sign in.
-- Deleting an account removes the login, the profile and every player profile under it. Entries that already appear in matches
-- cannot be removed without breaking brackets, so those players are kept ANONYMISED ("Deleted player", no name, society, photo,
-- T-shirt size or real date of birth) and detached from any account. Everything else about the person is deleted.

-- A kept player no longer belongs to an account.
do $$
declare c text;
begin
  select conname into c from pg_constraint
   where conrelid = 'public.players'::regclass and contype = 'f' and confrelid = 'public.profiles'::regclass;
  if c is not null then execute format('alter table public.players drop constraint %I', c); end if;
end $$;
alter table public.players alter column account_id drop not null;
alter table public.players add constraint players_account_id_fkey
  foreign key (account_id) references public.profiles(id) on delete set null;

-- Runs from the sign-in function (service role) before the login is deleted. Safe to run twice.
create or replace function public.erase_account(p_account uuid)
returns void language plpgsql security definer set search_path = public as $$
declare pl record;
begin
  for pl in select id from public.players where account_id = p_account loop
    delete from public.registrations r
     where r.player_id = pl.id
       and not exists (select 1 from public.matches m where r.id in (m.p1_reg_id, m.p2_reg_id, m.winner_reg_id));
    if exists (select 1 from public.registrations where player_id = pl.id) then
      update public.registrations set partner_name = '' where player_id = pl.id;
      update public.players set name = 'Deleted player', dob = date '2000-01-01', society = '', tshirt = '', photo = '', account_id = null
       where id = pl.id;
    else
      delete from public.players where id = pl.id;
    end if;
  end loop;
end $$;
revoke all on function public.erase_account(uuid) from public, anon, authenticated;
grant execute on function public.erase_account(uuid) to service_role;

-- People who cannot sign in (forgot their PIN) ask for deletion here; the admin confirms with them and deletes the account.
create table if not exists public.deletion_requests (
  id uuid primary key default gen_random_uuid(),
  mobile text not null,
  name text not null default '',
  note text not null default '',
  created_at timestamptz not null default now(),
  handled_at timestamptz
);
alter table public.deletion_requests enable row level security;
drop policy if exists deletion_requests_admin_read on public.deletion_requests;
create policy deletion_requests_admin_read on public.deletion_requests for select to authenticated using (public.is_admin());
revoke all on public.deletion_requests from anon, authenticated;
grant select on public.deletion_requests to authenticated;

create or replace function public.dismiss_deletion_request(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Only the admin can do this.'; end if;
  update public.deletion_requests set handled_at = now() where id = p_id and handled_at is null;
end $$;
grant execute on function public.dismiss_deletion_request(uuid) to authenticated;
