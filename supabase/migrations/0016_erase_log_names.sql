-- Tracklex 0016: account deletion also removes the person's names from the activity log.
-- It contains removal statements, so paste it in the Supabase SQL editor. Safe to run more than once.
create or replace function public.erase_account(p_account uuid)
returns void language plpgsql security definer set search_path = public as $$
declare pl record;
begin
  update public.activity_log set actor_name = 'Deleted player' where actor_id = p_account;
  for pl in select id from public.players where account_id = p_account loop
    update public.activity_log set summary = 'Deleted player' where subject = 'players' and subject_id = pl.id::text;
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
