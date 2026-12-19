-- Tracklex 0014: tournament info, app settings, announcements, sponsors, doubles partner requests,
-- payment receipts and refunds, walk-in entries and Excel/CSV import.
-- Safe to run more than once. It holds no removal statements, so it can be applied straight from the Supabase tool.
-- (The activity log, which needs triggers on removals, is 0015 and is pasted in the SQL editor.)

-- ---------- helpers ----------
-- Does a person with this date of birth and gender fit the category today (India time)?
create or replace function public.fits_category(p_dob date, p_gender text, p_cat uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((
    select extract(year from age(((now() at time zone 'Asia/Kolkata')::date)::timestamp, p_dob::timestamp))::int between c.min_age and c.max_age
       and (c.gender = 'X' or c.gender = p_gender)
    from public.categories c where c.id = p_cat), false)
$$;

create sequence if not exists public.receipt_seq;
create or replace function public.next_receipt_no() returns text
language sql volatile security definer set search_path = public as $$
  select 'TLX-' || to_char(now() at time zone 'Asia/Kolkata', 'YY') || '-' || lpad(nextval('public.receipt_seq')::text, 5, '0')
$$;

-- ---------- tournament info (venue, rules, contact) ----------
alter table public.tournaments add column if not exists venue text not null default '';
alter table public.tournaments add column if not exists about text not null default '';
alter table public.tournaments add column if not exists rules text not null default '';
alter table public.tournaments add column if not exists contact_name text not null default '';
alter table public.tournaments add column if not exists contact_phone text not null default '';

create or replace function public.set_tournament_info(p_id uuid, p_venue text, p_about text, p_rules text, p_contact_name text, p_contact_phone text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if public.tournament_sport(p_id) is null then raise exception 'Tournament not found.'; end if;
  perform public.require_perm(public.tournament_sport(p_id), 'categories');
  if length(coalesce(p_about, '')) > 2000 or length(coalesce(p_rules, '')) > 4000 then raise exception 'That text is too long. Shorten it.'; end if;
  update public.tournaments set venue = left(trim(coalesce(p_venue, '')), 200), about = trim(coalesce(p_about, '')), rules = trim(coalesce(p_rules, '')),
         contact_name = left(trim(coalesce(p_contact_name, '')), 80), contact_phone = left(trim(coalesce(p_contact_phone, '')), 20)
  where id = p_id;
end $$;

-- ---------- app settings (organisation name, contact, societies, payment note) ----------
create table if not exists public.app_config (
  key text primary key,
  value jsonb not null default 'null'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.app_config enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'app_config' and policyname = 'app_config_read') then
    create policy app_config_read on public.app_config for select to anon, authenticated using (true);
  end if;
end $$;

create or replace function public.save_config(p_key text, p_value jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Only the admin can do this.'; end if;
  if p_key not in ('org_name', 'contact_email', 'contact_phone', 'societies', 'payment_note') then raise exception 'Unknown setting.'; end if;
  if p_key = 'societies' and jsonb_typeof(p_value) <> 'array' then raise exception 'The society list must be a list.'; end if;
  if p_key <> 'societies' and jsonb_typeof(p_value) <> 'string' then raise exception 'Enter text.'; end if;
  if length(p_value::text) > 6000 then raise exception 'That is too long.'; end if;
  insert into public.app_config (key, value, updated_at) values (p_key, p_value, now())
  on conflict (key) do update set value = excluded.value, updated_at = now();
end $$;

-- ---------- announcements ----------
create table if not exists public.announcements (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid,
  title text not null check (length(trim(title)) > 0),
  body text not null default '',
  author text not null default '',
  archived boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.announcements enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'announcements' and policyname = 'announcements_read') then
    create policy announcements_read on public.announcements for select to anon using (not archived);
    create policy announcements_read_auth on public.announcements for select to authenticated using (not archived or public.is_admin());
  end if;
end $$;

create or replace function public.post_announcement(p_tournament uuid, p_title text, p_body text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_name text;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if p_tournament is null then
    if not public.is_admin() then raise exception 'Only the admin can post to everyone.'; end if;
  else
    if public.tournament_sport(p_tournament) is null then raise exception 'Tournament not found.'; end if;
    if not public.can_manage(public.tournament_sport(p_tournament)) then raise exception 'You can only manage the tournament you are assigned to.'; end if;
  end if;
  if coalesce(trim(p_title), '') = '' then raise exception 'Enter a title.'; end if;
  if length(coalesce(p_body, '')) > 1500 then raise exception 'The message is too long. Shorten it.'; end if;
  select name into v_name from public.profiles where id = auth.uid();
  insert into public.announcements (tournament_id, title, body, author) values (p_tournament, left(trim(p_title), 120), trim(coalesce(p_body, '')), coalesce(v_name, ''))
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.archive_announcement(p_id uuid, p_archived boolean default true) returns void
language plpgsql security definer set search_path = public as $$
declare a public.announcements;
begin
  select * into a from public.announcements where id = p_id;
  if a.id is null then raise exception 'Announcement not found.'; end if;
  if a.tournament_id is null then
    if not public.is_admin() then raise exception 'Only the admin can do this.'; end if;
  elsif not public.can_manage(public.tournament_sport(a.tournament_id)) then raise exception 'You can only manage the tournament you are assigned to.';
  end if;
  update public.announcements set archived = coalesce(p_archived, true) where id = p_id;
end $$;

-- ---------- sponsors ----------
create table if not exists public.sponsors (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid,
  name text not null check (length(trim(name)) > 0),
  link text not null default '',
  image text not null default '',
  active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.sponsors enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'sponsors' and policyname = 'sponsors_read') then
    create policy sponsors_read on public.sponsors for select to anon using (active);
    create policy sponsors_read_auth on public.sponsors for select to authenticated using (active or public.is_admin());
  end if;
end $$;

create or replace function public.save_sponsor(p_id uuid, p_tournament uuid, p_name text, p_link text, p_image text, p_active boolean) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not public.is_admin() then raise exception 'Only the admin can do this.'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'Enter the sponsor''s name.'; end if;
  if coalesce(p_link, '') <> '' and p_link !~ '^https?://' then raise exception 'The link must start with http:// or https://.'; end if;
  if coalesce(p_image, '') <> '' and (p_image not like 'data:image/%' or length(p_image) > 200000) then raise exception 'That image is not usable. Choose a smaller one.'; end if;
  if p_id is null then
    insert into public.sponsors (tournament_id, name, link, image, active) values (p_tournament, left(trim(p_name), 80), coalesce(trim(p_link), ''), coalesce(p_image, ''), coalesce(p_active, true))
    returning id into v_id;
  else
    update public.sponsors set tournament_id = p_tournament, name = left(trim(p_name), 80), link = coalesce(trim(p_link), ''), image = coalesce(p_image, ''), active = coalesce(p_active, true)
    where id = p_id returning id into v_id;
    if v_id is null then raise exception 'Sponsor not found.'; end if;
  end if;
  return v_id;
end $$;

-- ---------- payments: receipts and refunds ----------
alter table public.registrations add column if not exists paid_mode text not null default '';
alter table public.registrations add column if not exists paid_ref text not null default '';
alter table public.registrations add column if not exists receipt_no text;
alter table public.registrations add column if not exists refunded_amount int not null default 0;
alter table public.registrations add column if not exists refunded_at timestamptz;
alter table public.registrations add column if not exists refund_note text not null default '';
alter table public.registrations add column if not exists partner_player_id uuid;

-- Marks an entry paid (with how it was paid and an optional reference) or unpaid. A receipt number is given once and kept.
create or replace function public.record_payment(p_reg_id uuid, p_paid boolean, p_mode text default '', p_ref text default '') returns void
language plpgsql security definer set search_path = public as $$
declare r public.registrations; v_mode text := lower(coalesce(trim(p_mode), ''));
begin
  select * into r from public.registrations where id = p_reg_id;
  if r.id is null then raise exception 'Entry not found.'; end if;
  perform public.require_perm(public.category_sport(r.category_id), 'entries');
  if v_mode not in ('', 'cash', 'upi', 'bank', 'other') then raise exception 'Choose how it was paid.'; end if;
  if coalesce(p_paid, false) then
    update public.registrations set paid = true, paid_at = coalesce(r.paid_at, now()), paid_mode = v_mode,
           paid_ref = left(trim(coalesce(p_ref, '')), 60), receipt_no = coalesce(r.receipt_no, public.next_receipt_no())
    where id = p_reg_id;
  else
    update public.registrations set paid = false, paid_at = null, paid_mode = '', paid_ref = '' where id = p_reg_id;
  end if;
end $$;

-- Records a refund on a paid entry (amount 0 clears it). Refund first, then withdraw the entry if needed.
create or replace function public.refund_entry(p_reg_id uuid, p_amount int, p_note text default '') returns void
language plpgsql security definer set search_path = public as $$
declare r public.registrations; v_fee int;
begin
  select * into r from public.registrations where id = p_reg_id;
  if r.id is null then raise exception 'Entry not found.'; end if;
  perform public.require_perm(public.category_sport(r.category_id), 'entries');
  select fee into v_fee from public.categories where id = r.category_id;
  if not r.paid then raise exception 'Only a paid entry can be refunded.'; end if;
  if p_amount is null or p_amount < 0 or p_amount > v_fee then raise exception 'Enter a refund from 0 up to the fee (%).', v_fee; end if;
  if p_amount = 0 then
    update public.registrations set refunded_amount = 0, refunded_at = null, refund_note = '' where id = p_reg_id;
  else
    update public.registrations set refunded_amount = p_amount, refunded_at = now(), refund_note = left(trim(coalesce(p_note, '')), 200) where id = p_reg_id;
  end if;
end $$;

-- ---------- doubles: the partner must approve ----------
create table if not exists public.partner_requests (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null,
  requester_player_id uuid not null,
  partner_player_id uuid not null,
  requester_name text not null default '',
  partner_name text not null default '',
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined', 'cancelled')),
  reg_id uuid,
  created_at timestamptz not null default now(),
  responded_at timestamptz
);
alter table public.partner_requests enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'partner_requests' and policyname = 'partner_requests_read') then
    create policy partner_requests_read on public.partner_requests for select to authenticated
      using (public.owns_player(requester_player_id) or public.owns_player(partner_player_id) or public.has_perm(public.category_sport(category_id), 'entries'));
  end if;
end $$;

-- A partner can see the entry they were added to.
alter policy registrations_read on public.registrations
  using (public.owns_player(player_id) or public.owns_player(partner_player_id) or public.has_perm(public.category_sport(category_id), 'entries'));

-- Players who could be a partner in this category: registered accounts, right age and gender, not already in a pair here.
create or replace function public.partner_candidates(p_category uuid, p_player uuid)
returns table (id uuid, name text, society text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.owns_player(p_player) then raise exception 'You can only choose a partner for your own players.'; end if;
  return query
    select p.id, p.name, p.society from public.players p
    where p.account_id is not null and p.id <> p_player
      and public.fits_category(p.dob, p.gender, p_category)
      and not exists (select 1 from public.registrations r where r.category_id = p_category and (r.player_id = p.id or r.partner_player_id = p.id))
    order by p.name;
end $$;

create or replace function public.request_partner(p_player uuid, p_category uuid, p_partner uuid) returns text
language plpgsql security definer set search_path = public as $$
declare a public.players; b public.players; c public.categories; t public.tournaments; v_reg uuid; v_req uuid;
begin
  if public.my_role() is distinct from 'player' then raise exception 'Sign in with a player account first.'; end if;
  select * into a from public.players where id = p_player;
  select * into b from public.players where id = p_partner;
  select * into c from public.categories where id = p_category;
  if a.id is null or b.id is null or c.id is null then raise exception 'Player or category not found.'; end if;
  if a.account_id is distinct from auth.uid() then raise exception 'You can only enter your own players.'; end if;
  if c.format <> 'doubles' then raise exception 'This category is not doubles.'; end if;
  if a.id = b.id then raise exception 'Choose a different partner.'; end if;
  if b.account_id is null then raise exception 'That player has no account, so they cannot approve. Ask the organiser to enter the pair.'; end if;
  select * into t from public.tournaments where id = c.tournament_id;
  if not t.reg_open then raise exception 'Entries for this tournament are closed.'; end if;
  if exists (select 1 from public.matches where category_id = p_category) then raise exception 'The draw for this category has started. Entries are closed.'; end if;
  if not public.fits_category(a.dob, a.gender, p_category) then raise exception '% is not eligible for %.', a.name, c.name; end if;
  if not public.fits_category(b.dob, b.gender, p_category) then raise exception '% is not eligible for %.', b.name, c.name; end if;
  if exists (select 1 from public.registrations r where r.category_id = p_category and (r.player_id in (a.id, b.id) or r.partner_player_id in (a.id, b.id))) then
    raise exception 'One of these players is already entered in this category.';
  end if;
  if exists (select 1 from public.partner_requests q where q.category_id = p_category and q.status = 'pending' and q.requester_player_id = a.id) then
    raise exception 'You already asked a partner for this category. Cancel that request first.';
  end if;
  if b.account_id = a.account_id then
    -- both players are in the same account (for example a parent and a child): no one else needs to approve
    insert into public.registrations (player_id, category_id, partner_name, partner_player_id) values (a.id, p_category, b.name, b.id) returning id into v_reg;
    insert into public.partner_requests (category_id, requester_player_id, partner_player_id, requester_name, partner_name, status, reg_id, responded_at)
    values (p_category, a.id, b.id, a.name, b.name, 'approved', v_reg, now());
    return 'entered';
  end if;
  insert into public.partner_requests (category_id, requester_player_id, partner_player_id, requester_name, partner_name)
  values (p_category, a.id, b.id, a.name, b.name) returning id into v_req;
  return 'pending';
end $$;

create or replace function public.respond_partner(p_request uuid, p_approve boolean) returns text
language plpgsql security definer set search_path = public as $$
declare q public.partner_requests; c public.categories; t public.tournaments; v_reg uuid;
begin
  select * into q from public.partner_requests where id = p_request;
  if q.id is null then raise exception 'Request not found.'; end if;
  if not public.owns_player(q.partner_player_id) then raise exception 'Only the invited partner can answer this.'; end if;
  if q.status <> 'pending' then raise exception 'This request was already answered or cancelled.'; end if;
  if not coalesce(p_approve, false) then
    update public.partner_requests set status = 'declined', responded_at = now() where id = p_request;
    return 'declined';
  end if;
  select * into c from public.categories where id = q.category_id;
  select * into t from public.tournaments where id = c.tournament_id;
  if not t.reg_open then raise exception 'Entries for this tournament are closed.'; end if;
  if exists (select 1 from public.matches where category_id = q.category_id) then raise exception 'The draw for this category has started. Entries are closed.'; end if;
  if exists (select 1 from public.registrations r where r.category_id = q.category_id
             and (r.player_id in (q.requester_player_id, q.partner_player_id) or r.partner_player_id in (q.requester_player_id, q.partner_player_id))) then
    raise exception 'One of you is already entered in this category.';
  end if;
  insert into public.registrations (player_id, category_id, partner_name, partner_player_id)
  values (q.requester_player_id, q.category_id, q.partner_name, q.partner_player_id) returning id into v_reg;
  update public.partner_requests set status = 'approved', reg_id = v_reg, responded_at = now() where id = p_request;
  return 'approved';
end $$;

create or replace function public.cancel_partner_request(p_request uuid) returns void
language plpgsql security definer set search_path = public as $$
declare q public.partner_requests;
begin
  select * into q from public.partner_requests where id = p_request;
  if q.id is null then raise exception 'Request not found.'; end if;
  if not public.owns_player(q.requester_player_id) then raise exception 'Only the person who asked can cancel this.'; end if;
  if q.status <> 'pending' then raise exception 'This request was already answered.'; end if;
  update public.partner_requests set status = 'cancelled', responded_at = now() where id = p_request;
end $$;

-- Players now enter doubles through a partner request; the old typed-name route stays for the organiser (staff_add_entry).
create or replace function public.register_entry(p_player_id uuid, p_category_id uuid, p_partner text default '')
returns uuid language plpgsql security definer set search_path = public as $$
declare pl public.players; c public.categories; t public.tournaments; v_id uuid;
begin
  if public.my_role() is distinct from 'player' then raise exception 'Sign in with a player account first.'; end if;
  select * into pl from public.players where id = p_player_id;
  select * into c from public.categories where id = p_category_id;
  if pl.id is null or c.id is null then raise exception 'Player or category not found.'; end if;
  if pl.account_id <> auth.uid() then raise exception 'You can only enter your own players.'; end if;
  select * into t from public.tournaments where id = c.tournament_id;
  if not t.reg_open then raise exception 'Entries for this tournament are closed.'; end if;
  if not public.fits_category(pl.dob, pl.gender, p_category_id) then
    raise exception '% is not eligible for %.', pl.name, c.name;
  end if;
  if exists (select 1 from public.registrations where player_id = p_player_id and category_id = p_category_id) then
    raise exception 'Already entered in this category.';
  end if;
  if exists (select 1 from public.matches where category_id = p_category_id) then
    raise exception 'The draw for this category has started. Entries are closed.';
  end if;
  if c.format = 'doubles' then raise exception 'Doubles entries need your partner''s approval. Choose a partner.'; end if;
  if c.format = 'team' then raise exception 'Teams are entered by the organiser.'; end if;
  insert into public.registrations (player_id, category_id, partner_name) values (p_player_id, p_category_id, '') returning id into v_id;
  return v_id;
end $$;

-- ---------- organiser: enter someone at the desk, or import a list ----------
alter table public.players add column if not exists phone text not null default '';

create or replace function public.staff_add_entry(
  p_category uuid, p_player uuid, p_name text, p_dob date, p_gender text, p_society text, p_phone text,
  p_partner text default '', p_paid boolean default false, p_mode text default '') returns uuid
language plpgsql security definer set search_path = public as $$
declare c public.categories; t public.tournaments; v_pid uuid := p_player; pl public.players; v_reg uuid;
begin
  select * into c from public.categories where id = p_category;
  if c.id is null then raise exception 'Category not found.'; end if;
  perform public.require_perm(c.sport, 'entries');
  if c.format = 'team' then raise exception 'Teams are added on the category page.'; end if;
  select * into t from public.tournaments where id = c.tournament_id;
  if exists (select 1 from public.matches where category_id = p_category) then raise exception 'The draw for this category has started. Entries are closed.'; end if;
  if v_pid is null then
    if coalesce(trim(p_name), '') = '' then raise exception 'Enter the player''s name.'; end if;
    if p_dob is null or p_dob > current_date then raise exception 'Enter a valid date of birth.'; end if;
    if p_gender is null or p_gender not in ('M', 'F') then raise exception 'Choose male or female.'; end if;
    insert into public.players (account_id, name, dob, gender, society, relation, phone)
    values (null, left(trim(p_name), 80), p_dob, p_gender, left(trim(coalesce(p_society, '')), 80), 'self', left(trim(coalesce(p_phone, '')), 20)) returning id into v_pid;
  end if;
  select * into pl from public.players where id = v_pid;
  if pl.id is null then raise exception 'Player not found.'; end if;
  if not public.fits_category(pl.dob, pl.gender, p_category) then raise exception '% is not eligible for %.', pl.name, c.name; end if;
  if exists (select 1 from public.registrations where player_id = v_pid and category_id = p_category) then raise exception 'Already entered in this category.'; end if;
  if c.format = 'doubles' and coalesce(trim(p_partner), '') = '' then raise exception 'Enter the doubles partner''s name.'; end if;
  insert into public.registrations (player_id, category_id, partner_name)
  values (v_pid, p_category, case when c.format = 'doubles' then left(trim(p_partner), 80) else '' end) returning id into v_reg;
  if coalesce(p_paid, false) then perform public.record_payment(v_reg, true, p_mode, ''); end if;
  return v_reg;
end $$;

-- Rows: [{name, dob, gender, society, phone, category, partner, paid}]. Players already known (same name, date of birth and gender) are reused.
create or replace function public.staff_import(p_tournament uuid, p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare x jsonb; n int := 0; v_sport text; v_name text; v_dob date; v_g text; v_pid uuid; v_cat public.categories; v_cname text;
        v_made int := 0; v_entered int := 0; v_skipped jsonb := '[]'::jsonb; v_reg uuid; v_new boolean;
begin
  v_sport := public.tournament_sport(p_tournament);
  if v_sport is null then raise exception 'Tournament not found.'; end if;
  perform public.require_perm(v_sport, 'entries');
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then raise exception 'Nothing to import.'; end if;
  if jsonb_array_length(p_rows) > 500 then raise exception 'Import at most 500 rows at a time.'; end if;
  for x in select * from jsonb_array_elements(p_rows) loop
    n := n + 1;
    begin
      v_name := left(trim(coalesce(x->>'name', '')), 80);
      if v_name = '' then raise exception 'Name is empty'; end if;
      begin v_dob := (x->>'dob')::date; exception when others then raise exception 'Date of birth is not valid'; end;
      if v_dob is null or v_dob > current_date then raise exception 'Date of birth is not valid'; end if;
      v_g := upper(left(trim(coalesce(x->>'gender', '')), 1));
      if v_g not in ('M', 'F') then raise exception 'Gender must be M or F'; end if;
      v_cname := lower(trim(coalesce(x->>'category', '')));
      v_cat := null;
      if v_cname <> '' then
        select * into v_cat from public.categories where tournament_id = p_tournament and lower(trim(name)) = v_cname;
        if v_cat.id is null then raise exception 'Category "%" not found in this tournament', x->>'category'; end if;
        if v_cat.format = 'team' then raise exception 'Team categories cannot be imported'; end if;
        if exists (select 1 from public.matches where category_id = v_cat.id) then raise exception 'The draw for % has started', v_cat.name; end if;
      end if;
      select id into v_pid from public.players where lower(trim(name)) = lower(v_name) and dob = v_dob and gender = v_g order by (account_id is null) desc limit 1;
      v_new := v_pid is null;
      if v_new then
        insert into public.players (account_id, name, dob, gender, society, relation, phone)
        values (null, v_name, v_dob, v_g, left(trim(coalesce(x->>'society', '')), 80), 'self', left(trim(coalesce(x->>'phone', '')), 20)) returning id into v_pid;
      end if;
      if v_cat.id is not null then
        if not public.fits_category(v_dob, v_g, v_cat.id) then raise exception 'Not eligible for %', v_cat.name; end if;
        if exists (select 1 from public.registrations where player_id = v_pid and category_id = v_cat.id) then raise exception 'Already entered in %', v_cat.name; end if;
        if v_cat.format = 'doubles' and coalesce(trim(x->>'partner'), '') = '' then raise exception 'Doubles needs a partner name'; end if;
        insert into public.registrations (player_id, category_id, partner_name)
        values (v_pid, v_cat.id, case when v_cat.format = 'doubles' then left(trim(x->>'partner'), 80) else '' end) returning id into v_reg;
        if lower(coalesce(x->>'paid', '')) in ('y', 'yes', 'true', '1', 'paid') then perform public.record_payment(v_reg, true, 'cash', ''); end if;
        v_entered := v_entered + 1;
      end if;
      if v_new then v_made := v_made + 1; end if;
    exception when others then
      v_skipped := v_skipped || jsonb_build_array(jsonb_build_object('row', n, 'name', coalesce(x->>'name', ''), 'reason', sqlerrm));
    end;
  end loop;
  return jsonb_build_object('players_created', v_made, 'entries_created', v_entered, 'skipped', v_skipped);
end $$;

-- ---------- who may call what ----------
revoke all on function public.set_tournament_info(uuid, text, text, text, text, text) from public, anon;
revoke all on function public.save_config(text, jsonb) from public, anon;
revoke all on function public.post_announcement(uuid, text, text) from public, anon;
revoke all on function public.archive_announcement(uuid, boolean) from public, anon;
revoke all on function public.save_sponsor(uuid, uuid, text, text, text, boolean) from public, anon;
revoke all on function public.record_payment(uuid, boolean, text, text) from public, anon;
revoke all on function public.refund_entry(uuid, int, text) from public, anon;
revoke all on function public.partner_candidates(uuid, uuid) from public, anon;
revoke all on function public.request_partner(uuid, uuid, uuid) from public, anon;
revoke all on function public.respond_partner(uuid, boolean) from public, anon;
revoke all on function public.cancel_partner_request(uuid) from public, anon;
revoke all on function public.staff_add_entry(uuid, uuid, text, date, text, text, text, text, boolean, text) from public, anon;
revoke all on function public.staff_import(uuid, jsonb) from public, anon;
revoke all on function public.fits_category(date, text, uuid) from public, anon;
revoke all on function public.next_receipt_no() from public, anon;
grant execute on function public.set_tournament_info(uuid, text, text, text, text, text) to authenticated;
grant execute on function public.save_config(text, jsonb) to authenticated;
grant execute on function public.post_announcement(uuid, text, text) to authenticated;
grant execute on function public.archive_announcement(uuid, boolean) to authenticated;
grant execute on function public.save_sponsor(uuid, uuid, text, text, text, boolean) to authenticated;
grant execute on function public.record_payment(uuid, boolean, text, text) to authenticated;
grant execute on function public.refund_entry(uuid, int, text) to authenticated;
grant execute on function public.partner_candidates(uuid, uuid) to authenticated;
grant execute on function public.request_partner(uuid, uuid, uuid) to authenticated;
grant execute on function public.respond_partner(uuid, boolean) to authenticated;
grant execute on function public.cancel_partner_request(uuid) to authenticated;
grant execute on function public.staff_add_entry(uuid, uuid, text, date, text, text, text, text, boolean, text) to authenticated;
grant execute on function public.staff_import(uuid, jsonb) to authenticated;

-- ---------- table access (rows are still limited by the policies above) ----------
grant select on public.app_config, public.announcements, public.sponsors to anon, authenticated;
grant select on public.partner_requests to authenticated;
