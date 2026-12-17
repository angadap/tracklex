-- Tracklex 0011: team events. A category can be a team category: entries are teams (name, society, members) added by the
-- organiser. A team match ("tie") is made of rubbers (singles / doubles); the first team to win most rubbers wins the tie.
-- Everything else (draws, seeds, standings, publish) works on teams exactly as on players, because a team entry is a registration.
-- Contains drop/alter of a check constraint: paste it in the Supabase SQL editor. Safe to run more than once.

alter table public.categories drop constraint if exists categories_format_check;
alter table public.categories add constraint categories_format_check check (format in ('singles', 'doubles', 'team'));

create table if not exists public.teams (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null references public.categories (id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  society text not null default '',
  created_at timestamptz not null default now()
);
create unique index if not exists teams_cat_name_idx on public.teams (category_id, lower(trim(name)));
create table if not exists public.team_members (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams (id) on delete cascade,
  name text not null check (length(trim(name)) > 0)
);
create index if not exists team_members_team_idx on public.team_members (team_id);

alter table public.registrations alter column player_id drop not null;
alter table public.registrations add column if not exists team_id uuid references public.teams (id) on delete restrict;
do $$ begin
  alter table public.registrations add constraint registrations_player_or_team check ((player_id is null) <> (team_id is null));
exception when duplicate_object then null; end $$;
create unique index if not exists registrations_team_cat_idx on public.registrations (team_id, category_id) where team_id is not null;

alter table public.stages add column if not exists tie_format text;
do $$ begin
  alter table public.stages add constraint stages_tie_format_ok check (tie_format is null or tie_format in ('bo3', 'bo5', 'bo3s', 'bo5s'));
exception when duplicate_object then null; end $$;

create table if not exists public.rubbers (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.matches (id) on delete cascade,
  seq int not null check (seq >= 1),
  kind text not null check (kind in ('singles', 'doubles')),
  p1_name text not null default '',
  p2_name text not null default '',
  score1 int not null check (score1 >= 0),
  score2 int not null check (score2 >= 0),
  winner int not null check (winner in (1, 2)),
  unique (match_id, seq)
);
create index if not exists rubbers_match_idx on public.rubbers (match_id);

alter table public.teams enable row level security;
alter table public.team_members enable row level security;
alter table public.rubbers enable row level security;
drop policy if exists teams_read on public.teams;
create policy teams_read on public.teams for select to anon, authenticated using (true);
drop policy if exists team_members_read on public.team_members;
create policy team_members_read on public.team_members for select to anon, authenticated using (true);
drop policy if exists rubbers_read on public.rubbers;
create policy rubbers_read on public.rubbers for select to anon, authenticated
  using (public.stage_visible((select m.stage_id from public.matches m where m.id = match_id)));
grant select on public.teams, public.team_members, public.rubbers to anon, authenticated;

-- The rubbers of a team match, in playing order.
create or replace function public.tie_rubbers(p_fmt text) returns text[]
language sql immutable as $$
  select case p_fmt
    when 'bo3'  then array['singles','singles','doubles']
    when 'bo5'  then array['singles','singles','doubles','singles','singles']
    when 'bo3s' then array['singles','singles','singles']
    when 'bo5s' then array['singles','singles','singles','singles','singles']
  end
$$;

-- Bracket names: a team shows its name.
create or replace function public.list_entries()
returns table (id uuid, category_id uuid, name text)
language sql stable security definer set search_path = public as $$
  select r.id, r.category_id,
         case when r.team_id is not null then (select t.name from public.teams t where t.id = r.team_id)
              when r.partner_name <> '' then p.name || ' & ' || r.partner_name else p.name end
  from public.registrations r left join public.players p on p.id = r.player_id
$$;

create or replace function public.reg_society(p_reg uuid) returns text
language sql stable security definer set search_path = public as $$
  select lower(trim(coalesce(
    (select t.society from public.registrations r join public.teams t on t.id = r.team_id where r.id = p_reg),
    (select p.society from public.registrations r join public.players p on p.id = r.player_id where r.id = p_reg), '')))
$$;

-- ---------- teams ----------
create or replace function public.save_team(p_id uuid, p_category uuid, p_name text, p_society text, p_members text[])
returns uuid language plpgsql security definer set search_path = public as $$
declare c public.categories; v_id uuid; m text;
begin
  select * into c from public.categories where id = p_category;
  if c.id is null then raise exception 'Category not found.'; end if;
  perform public.require_perm(c.sport, 'entries');
  if c.format <> 'team' then raise exception 'This category is not a team category.'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'Enter the team name.'; end if;
  if exists (select 1 from public.teams where category_id = p_category and lower(trim(name)) = lower(trim(p_name)) and id is distinct from p_id) then
    raise exception 'Another team in this category already has this name.';
  end if;
  if p_id is null then
    if exists (select 1 from public.matches where category_id = p_category) then
      raise exception 'The draw for this category has started. Entries are closed.';
    end if;
    insert into public.teams (category_id, name, society) values (p_category, trim(p_name), trim(coalesce(p_society, ''))) returning id into v_id;
    insert into public.registrations (team_id, category_id) values (v_id, p_category);
  else
    update public.teams set name = trim(p_name), society = trim(coalesce(p_society, '')) where id = p_id and category_id = p_category returning id into v_id;
    if v_id is null then raise exception 'Team not found.'; end if;
    delete from public.team_members where team_id = v_id;
  end if;
  foreach m in array coalesce(p_members, '{}') loop
    if trim(coalesce(m, '')) <> '' then insert into public.team_members (team_id, name) values (v_id, trim(m)); end if;
  end loop;
  return v_id;
end $$;

create or replace function public.delete_team(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare t public.teams; v_sport text;
begin
  select * into t from public.teams where id = p_id;
  if t.id is null then raise exception 'Team not found.'; end if;
  v_sport := public.category_sport(t.category_id);
  perform public.require_perm(v_sport, 'entries');
  if exists (select 1 from public.matches m join public.registrations r on r.id in (m.p1_reg_id, m.p2_reg_id) where r.team_id = p_id) then
    raise exception 'This team is already in a match. Clear the draw first.';
  end if;
  delete from public.registrations where team_id = p_id;
  delete from public.teams where id = p_id;
end $$;

-- ---------- one rubber of a team match ----------
create or replace function public.save_rubber(p_match_id uuid, p_seq int, p_p1 text, p_p2 text, p_score1 int, p_score2 int)
returns void language plpgsql security definer set search_path = public as $$
declare m public.matches; st public.stages; fmt text[]; v_need int; v_gneed int; w1 int; w2 int; v_win int; v_kind text;
begin
  select * into m from public.matches where id = p_match_id;
  if m.id is null then raise exception 'Match not found.'; end if;
  perform public.require_perm(public.category_sport(m.category_id), 'scores');
  select * into st from public.stages where id = m.stage_id;
  if st.tie_format is null then raise exception 'This is not a team match.'; end if;
  if m.bye then raise exception 'A bye has no score.'; end if;
  if m.p1_reg_id is null or m.p2_reg_id is null then raise exception 'Both teams must be set before entering a score.'; end if;
  if exists (select 1 from public.stages s join public.matches x on x.stage_id = s.id
             where s.category_id = m.category_id and s.seq > st.seq) then
    raise exception 'A later stage is already made. Clear it to change earlier results.';
  end if;
  if st.kind = 'knockout' and exists (select 1 from public.matches where stage_id = m.stage_id and round > m.round) then
    raise exception 'The next round is already made. Clear this stage to change earlier results.';
  end if;
  fmt := public.tie_rubbers(st.tie_format);
  if p_seq is null or p_seq < 1 or p_seq > cardinality(fmt) then raise exception 'This team match has % rubbers.', cardinality(fmt); end if;
  v_kind := fmt[p_seq];
  v_need := (cardinality(fmt) + 1) / 2;
  if p_score1 is null or p_score2 is null or p_score1 < 0 or p_score2 < 0 then raise exception 'Enter games won as whole numbers.'; end if;
  if p_score1 = p_score2 then raise exception 'A rubber cannot end level.'; end if;
  if st.best_of is not null then
    v_gneed := (st.best_of + 1) / 2;
    if greatest(p_score1, p_score2) <> v_gneed or least(p_score1, p_score2) >= v_gneed then
      raise exception 'This is a best of % rubber: the winner has % games and the other fewer.', st.best_of, v_gneed;
    end if;
  end if;
  select count(*) filter (where winner = 1), count(*) filter (where winner = 2) into w1, w2
  from public.rubbers where match_id = p_match_id and seq <> p_seq;
  if w1 >= v_need or w2 >= v_need then raise exception 'This team match is already decided.'; end if;
  v_win := case when p_score1 > p_score2 then 1 else 2 end;
  insert into public.rubbers (match_id, seq, kind, p1_name, p2_name, score1, score2, winner)
  values (p_match_id, p_seq, v_kind, trim(coalesce(p_p1, '')), trim(coalesce(p_p2, '')), p_score1, p_score2, v_win)
  on conflict (match_id, seq) do update set p1_name = excluded.p1_name, p2_name = excluded.p2_name,
    score1 = excluded.score1, score2 = excluded.score2, winner = excluded.winner, kind = excluded.kind;
  select count(*) filter (where winner = 1), count(*) filter (where winner = 2) into w1, w2 from public.rubbers where match_id = p_match_id;
  if w1 >= v_need or w2 >= v_need then
    update public.matches set score1 = w1, score2 = w2, status = 'done', result_type = 'played', games = null,
           winner_reg_id = case when w1 > w2 then m.p1_reg_id else m.p2_reg_id end where id = p_match_id;
  else
    update public.matches set score1 = null, score2 = null, status = 'scheduled', winner_reg_id = null where id = p_match_id;
  end if;
end $$;

drop function if exists public.save_stage(uuid, uuid, text, text, int, int, int, int, int);
create or replace function public.register_entry(p_player_id uuid, p_category_id uuid, p_partner text default '')
returns uuid language plpgsql security definer set search_path = public as $$
declare pl public.players; c public.categories; t public.tournaments; v_age int; v_id uuid;
begin
  if public.my_role() is distinct from 'player' then raise exception 'Sign in with a player account first.'; end if;
  select * into pl from public.players where id = p_player_id;
  select * into c from public.categories where id = p_category_id;
  if pl.id is null or c.id is null then raise exception 'Player or category not found.'; end if;
  if pl.account_id <> auth.uid() then raise exception 'You can only enter your own players.'; end if;
  if c.format = 'team' then raise exception 'Teams are entered by the organiser.'; end if;
  select * into t from public.tournaments where id = c.tournament_id;
  if not t.reg_open then raise exception 'Entries for this tournament are closed.'; end if;
  v_age := extract(year from age(((now() at time zone 'Asia/Kolkata')::date)::timestamp, pl.dob::timestamp))::int;
  if not (v_age between c.min_age and c.max_age and (c.gender = 'X' or c.gender = pl.gender)) then
    raise exception '% is not eligible for %.', pl.name, c.name;
  end if;
  if exists (select 1 from public.registrations where player_id = p_player_id and category_id = p_category_id) then
    raise exception 'Already entered in this category.';
  end if;
  if exists (select 1 from public.matches where category_id = p_category_id) then
    raise exception 'The draw for this category has started. Entries are closed.';
  end if;
  if c.format = 'doubles' and coalesce(trim(p_partner), '') = '' then
    raise exception 'Enter your doubles partner''s name.';
  end if;
  insert into public.registrations (player_id, category_id, partner_name)
  values (p_player_id, p_category_id, case when c.format = 'doubles' then trim(p_partner) else '' end)
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.save_category(p_id uuid, p_tournament uuid, p_name text, p_gender text, p_format text,
                                                p_min_age int, p_max_age int, p_fee int)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_sport text := public.tournament_sport(p_tournament); v_fee int := coalesce(p_fee, 0);
begin
  if v_sport is null then raise exception 'Tournament not found.'; end if;
  perform public.require_perm(v_sport, 'categories');
  if p_id is not null and not exists (select 1 from public.categories where id = p_id and tournament_id = p_tournament) then
    raise exception 'Category not found.';
  end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'Enter a category name.'; end if;
  if p_gender is null or p_gender not in ('M', 'F', 'X') then raise exception 'Choose men, women or mixed.'; end if;
  if p_format is null or p_format not in ('singles', 'doubles', 'team') then raise exception 'Choose singles, doubles or team.'; end if;
  if p_min_age is null or p_max_age is null or p_min_age < 0 or p_max_age < p_min_age then
    raise exception 'Enter a valid age range (minimum cannot be above maximum).';
  end if;
  if v_fee < 0 then raise exception 'Fee cannot be negative.'; end if;
  if p_id is null then
    insert into public.categories (tournament_id, sport, name, gender, format, min_age, max_age, fee)
    values (p_tournament, v_sport, trim(p_name), p_gender, p_format, p_min_age, p_max_age, v_fee) returning id into v_id;
    -- every category starts with one knockout stage; change it, or add more stages, in the category's rounds setup
    insert into public.stages (category_id, seq, name, kind, tie_format) values (v_id, 1, 'Knockout', 'knockout', case when p_format = 'team' then 'bo3' end);
  else
    update public.categories set name = trim(p_name), gender = p_gender, format = p_format,
           min_age = p_min_age, max_age = p_max_age, fee = v_fee
    where id = p_id returning id into v_id;
  end if;
  return v_id;
end $$;

create or replace function public.save_stage(p_id uuid, p_category uuid, p_name text, p_kind text,
                                             p_groups int, p_legs int, p_advance int,
                                             p_best_of int default null, p_game_points int default 11, p_tie_format text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; st public.stages; v_groups int; v_legs int; v_adv int; v_pts int; v_tie text := nullif(trim(coalesce(p_tie_format, '')), ''); v_team boolean;
begin
  if public.category_sport(p_category) is null then raise exception 'Category not found.'; end if;
  perform public.require_perm(public.category_sport(p_category), 'categories');
  if coalesce(trim(p_name), '') = '' then raise exception 'Enter a name for this stage.'; end if;
  if p_kind is null or p_kind not in ('knockout', 'round_robin', 'custom') then raise exception 'Choose a stage format.'; end if;
  v_groups := case when p_kind = 'round_robin' then coalesce(p_groups, 1) else 1 end;
  v_legs := case when p_kind = 'round_robin' then coalesce(p_legs, 1) else 1 end;
  v_adv := case when p_kind = 'knockout' then 0 else coalesce(p_advance, 0) end;
  v_pts := coalesce(p_game_points, 11);
  v_team := exists (select 1 from public.categories where id = p_category and format = 'team');
  if v_team and v_tie is null then v_tie := 'bo3'; end if;
  if not v_team then v_tie := null; end if;
  if v_tie is not null and v_tie not in ('bo3', 'bo5', 'bo3s', 'bo5s') then raise exception 'Choose a team match format.'; end if;
  if v_groups < 1 or v_groups > 16 then raise exception 'Choose between 1 and 16 groups.'; end if;
  if v_legs not in (1, 2) then raise exception 'Choose single or double round robin.'; end if;
  if v_adv < 0 or v_adv > 64 then raise exception 'Enter how many players advance (0 to 64).'; end if;
  if p_best_of is not null and p_best_of not in (1, 3, 5, 7) then raise exception 'Choose best of 1, 3, 5 or 7 games.'; end if;
  if v_pts not in (11, 15, 21) then raise exception 'Choose 11, 15 or 21 points per game.'; end if;
  if p_id is null then
    insert into public.stages (category_id, seq, name, kind, groups, legs, advance, best_of, game_points, tie_format)
    values (p_category, coalesce((select max(seq) from public.stages where category_id = p_category), 0) + 1,
            trim(p_name), p_kind, v_groups, v_legs, v_adv, p_best_of, v_pts, v_tie)
    returning id into v_id;
  else
    select * into st from public.stages where id = p_id and category_id = p_category;
    if st.id is null then raise exception 'Stage not found.'; end if;
    if exists (select 1 from public.matches where stage_id = p_id)
       and (st.kind <> p_kind or st.groups <> v_groups or st.legs <> v_legs
            or st.best_of is distinct from p_best_of or st.game_points <> v_pts or st.tie_format is distinct from v_tie) then
      raise exception 'This stage already has matches. Clear them before changing its format.';
    end if;
    update public.stages set name = trim(p_name), kind = p_kind, groups = v_groups, legs = v_legs, advance = v_adv,
           best_of = p_best_of, game_points = v_pts, tie_format = v_tie
    where id = p_id returning id into v_id;
  end if;
  return v_id;
end $$;

create or replace function public.save_score(p_match_id uuid, p_score1 int, p_score2 int, p_note text default '',
                                             p_games jsonb default null, p_result text default 'played', p_winner int default null)
returns void language plpgsql security definer set search_path = public as $$
declare m public.matches; st public.stages;
        v_result text := coalesce(p_result, 'played');
        v_need int; v_a int := 0; v_b int := 0; v_s1 int; v_s2 int; v_win uuid; v_games jsonb := null;
        g jsonb; i int := 0; n int;
begin
  select * into m from public.matches where id = p_match_id;
  if m.id is null then raise exception 'Match not found.'; end if;
  perform public.require_perm(public.category_sport(m.category_id), 'scores');
  select * into st from public.stages where id = m.stage_id;
  if m.bye then raise exception 'A bye has no score.'; end if;
  if m.p1_reg_id is null or m.p2_reg_id is null then raise exception 'Both players must be set before entering a score.'; end if;
  if v_result not in ('played', 'walkover', 'retired') then raise exception 'Unknown result type.'; end if;
  if exists (select 1 from public.stages s join public.matches x on x.stage_id = s.id
             where s.category_id = m.category_id and s.seq > st.seq) then
    raise exception 'A later stage is already made. Clear it to change earlier results.';
  end if;
  if st.kind = 'knockout' and exists (select 1 from public.matches where stage_id = m.stage_id and round > m.round) then
    raise exception 'The next round is already made. Clear this stage to change earlier results.';
  end if;

  if st.tie_format is not null and v_result <> 'walkover' then
    raise exception 'Enter the result of each rubber of this team match.';
  end if;
  v_need := case when st.tie_format is not null then (cardinality(public.tie_rubbers(st.tie_format)) + 1) / 2
                 when st.best_of is null then 1 else (st.best_of + 1) / 2 end;

  if v_result = 'walkover' then
    -- one player did not turn up: the other is given the win, 0 games played
    if p_winner is null or p_winner not in (1, 2) then raise exception 'Choose who wins the walkover.'; end if;
    v_s1 := case when p_winner = 1 then v_need else 0 end;
    v_s2 := case when p_winner = 2 then v_need else 0 end;
    v_win := case when p_winner = 1 then m.p1_reg_id else m.p2_reg_id end;

  elsif st.best_of is not null then
    -- game by game
    if p_games is null or jsonb_typeof(p_games) <> 'array' or jsonb_array_length(p_games) = 0 then
      raise exception 'Enter the points of each game.';
    end if;
    n := jsonb_array_length(p_games);
    if n > st.best_of then raise exception 'This is a best of % match. Enter at most % games.', st.best_of, st.best_of; end if;
    for g in select * from jsonb_array_elements(p_games) loop
      i := i + 1;
      if jsonb_typeof(g) <> 'array' or jsonb_array_length(g) <> 2
         or jsonb_typeof(g -> 0) <> 'number' or jsonb_typeof(g -> 1) <> 'number'
         or (g ->> 0) !~ '^[0-9]+$' or (g ->> 1) !~ '^[0-9]+$' then
        raise exception 'Game %: enter whole-number points for both players.', i;
      end if;
      if v_result = 'played' then
        if not public.game_ok((g ->> 0)::int, (g ->> 1)::int, st.game_points) then
          raise exception 'Game %: a game goes to % points and must be won by 2 clear points.', i, st.game_points;
        end if;
        if v_a >= v_need or v_b >= v_need then
          raise exception 'The match was already decided before game %.', i;
        end if;
      end if;
      -- a finished game counts for its winner; an unfinished game of a retired match counts for nobody
      if v_result = 'played' or public.game_ok((g ->> 0)::int, (g ->> 1)::int, st.game_points) then
        if (g ->> 0)::int > (g ->> 1)::int then v_a := v_a + 1; elsif (g ->> 0)::int < (g ->> 1)::int then v_b := v_b + 1; end if;
      end if;
    end loop;
    v_games := p_games;
    v_s1 := v_a; v_s2 := v_b;
    if v_result = 'played' then
      if v_a < v_need and v_b < v_need then raise exception 'Nobody has won % games yet. Enter the remaining games.', v_need; end if;
      v_win := case when v_a > v_b then m.p1_reg_id else m.p2_reg_id end;
    else
      -- retired: the winner is the player who did not retire
      if p_winner is null or p_winner not in (1, 2) then raise exception 'Choose who wins because the other player retired.'; end if;
      v_win := case when p_winner = 1 then m.p1_reg_id else m.p2_reg_id end;
    end if;

  else
    -- final games won only
    if p_score1 is null or p_score2 is null or p_score1 < 0 or p_score2 < 0 then raise exception 'Enter games won as whole numbers.'; end if;
    v_s1 := p_score1; v_s2 := p_score2;
    if v_result = 'retired' then
      if p_winner is null or p_winner not in (1, 2) then raise exception 'Choose who wins because the other player retired.'; end if;
      v_win := case when p_winner = 1 then m.p1_reg_id else m.p2_reg_id end;
    else
      if p_score1 = p_score2 then raise exception 'A match cannot end level. Enter the final games won.'; end if;
      v_win := case when p_score1 > p_score2 then m.p1_reg_id else m.p2_reg_id end;
    end if;
  end if;

  update public.matches set score1 = v_s1, score2 = v_s2, winner_reg_id = v_win, status = 'done',
         games = v_games, result_type = v_result, note = trim(coalesce(p_note, ''))
  where id = p_match_id;
end $$;

create or replace function public.clear_score(p_match_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare m public.matches; st public.stages;
begin
  select * into m from public.matches where id = p_match_id;
  if m.id is null then raise exception 'Match not found.'; end if;
  perform public.require_perm(public.category_sport(m.category_id), 'scores');
  select * into st from public.stages where id = m.stage_id;
  if m.bye then raise exception 'A bye has no score.'; end if;
  if exists (select 1 from public.stages s join public.matches x on x.stage_id = s.id
             where s.category_id = m.category_id and s.seq > st.seq) then
    raise exception 'A later stage is already made. Clear it to change earlier results.';
  end if;
  if st.kind = 'knockout' and exists (select 1 from public.matches where stage_id = m.stage_id and round > m.round) then
    raise exception 'The next round is already made. Clear this stage to change earlier results.';
  end if;
  delete from public.rubbers where match_id = p_match_id;
  update public.matches set score1 = null, score2 = null, winner_reg_id = null, status = 'scheduled',
         games = null, result_type = 'played', note = '' where id = p_match_id;
end $$;

revoke all on function public.save_team(uuid, uuid, text, text, text[]), public.delete_team(uuid),
  public.save_rubber(uuid, int, text, text, int, int), public.tie_rubbers(text) from public, anon;
grant execute on function public.save_team(uuid, uuid, text, text, text[]), public.delete_team(uuid),
  public.save_rubber(uuid, int, text, text, int, int) to authenticated;
revoke all on function public.save_stage(uuid, uuid, text, text, int, int, int, int, int, text) from public, anon;
grant execute on function public.save_stage(uuid, uuid, text, text, int, int, int, int, int, text) to authenticated;
revoke all on function public.register_entry(uuid, uuid, text), public.save_category(uuid, uuid, text, text, text, int, int, int),
  public.save_score(uuid, int, int, text, jsonb, text, int), public.clear_score(uuid) from public, anon;
grant execute on function public.register_entry(uuid, uuid, text), public.save_category(uuid, uuid, text, text, text, int, int, int),
  public.save_score(uuid, int, int, text, jsonb, text, int), public.clear_score(uuid) to authenticated;
grant execute on function public.list_entries() to anon, authenticated;
