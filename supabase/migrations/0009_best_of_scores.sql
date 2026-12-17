-- Tracklex 0009: game-by-game scores (best of 3 / 5 / 7), walkovers and retirements.
-- A stage can ask for each game's points. The match winner and games won are then worked out by the database,
-- using table tennis rules: a game goes to the first to the target (11 or 21) and must be won by 2 clear points.
-- Safe to run more than once.

alter table public.stages  add column if not exists best_of     int;                          -- null = enter only the final games won
alter table public.stages  add column if not exists game_points int not null default 11;
alter table public.matches add column if not exists games       jsonb;                         -- [[11,7],[9,11],...] points of player 1, player 2
alter table public.matches add column if not exists result_type text not null default 'played';

do $$ begin
  alter table public.stages add constraint stages_best_of_ok check (best_of is null or best_of in (1, 3, 5, 7));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.stages add constraint stages_game_points_ok check (game_points in (11, 15, 21));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.matches add constraint matches_result_type_ok check (result_type in ('played', 'walkover', 'retired'));
exception when duplicate_object then null; end $$;

-- ---------- stages carry the scoring setting ----------
drop function if exists public.save_stage(uuid, uuid, text, text, int, int, int);
create or replace function public.save_stage(p_id uuid, p_category uuid, p_name text, p_kind text,
                                             p_groups int, p_legs int, p_advance int,
                                             p_best_of int default null, p_game_points int default 11)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; st public.stages; v_groups int; v_legs int; v_adv int; v_pts int;
begin
  if public.category_sport(p_category) is null then raise exception 'Category not found.'; end if;
  perform public.require_perm(public.category_sport(p_category), 'categories');
  if coalesce(trim(p_name), '') = '' then raise exception 'Enter a name for this stage.'; end if;
  if p_kind is null or p_kind not in ('knockout', 'round_robin', 'custom') then raise exception 'Choose a stage format.'; end if;
  v_groups := case when p_kind = 'round_robin' then coalesce(p_groups, 1) else 1 end;
  v_legs := case when p_kind = 'round_robin' then coalesce(p_legs, 1) else 1 end;
  v_adv := case when p_kind = 'knockout' then 0 else coalesce(p_advance, 0) end;
  v_pts := coalesce(p_game_points, 11);
  if v_groups < 1 or v_groups > 16 then raise exception 'Choose between 1 and 16 groups.'; end if;
  if v_legs not in (1, 2) then raise exception 'Choose single or double round robin.'; end if;
  if v_adv < 0 or v_adv > 64 then raise exception 'Enter how many players advance (0 to 64).'; end if;
  if p_best_of is not null and p_best_of not in (1, 3, 5, 7) then raise exception 'Choose best of 1, 3, 5 or 7 games.'; end if;
  if v_pts not in (11, 15, 21) then raise exception 'Choose 11, 15 or 21 points per game.'; end if;
  if p_id is null then
    insert into public.stages (category_id, seq, name, kind, groups, legs, advance, best_of, game_points)
    values (p_category, coalesce((select max(seq) from public.stages where category_id = p_category), 0) + 1,
            trim(p_name), p_kind, v_groups, v_legs, v_adv, p_best_of, v_pts)
    returning id into v_id;
  else
    select * into st from public.stages where id = p_id and category_id = p_category;
    if st.id is null then raise exception 'Stage not found.'; end if;
    if exists (select 1 from public.matches where stage_id = p_id)
       and (st.kind <> p_kind or st.groups <> v_groups or st.legs <> v_legs
            or st.best_of is distinct from p_best_of or st.game_points <> v_pts) then
      raise exception 'This stage already has matches. Clear them before changing its format.';
    end if;
    update public.stages set name = trim(p_name), kind = p_kind, groups = v_groups, legs = v_legs, advance = v_adv,
           best_of = p_best_of, game_points = v_pts
    where id = p_id returning id into v_id;
  end if;
  return v_id;
end $$;

-- ---------- rules for one game and for a whole match ----------
-- A game is won by the first to p_target, by at least 2 clear points; once past the target the lead is exactly 2.
create or replace function public.game_ok(a int, b int, p_target int)
returns boolean language sql immutable as $$
  select a is not null and b is not null and a >= 0 and b >= 0 and a <> b
     and greatest(a, b) >= p_target
     and greatest(a, b) - least(a, b) >= 2
     and (greatest(a, b) = p_target or greatest(a, b) - least(a, b) = 2)
$$;

-- ---------- saving a result ----------
drop function if exists public.save_score(uuid, int, int, text);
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

  v_need := case when st.best_of is null then 1 else (st.best_of + 1) / 2 end;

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
  update public.matches set score1 = null, score2 = null, winner_reg_id = null, status = 'scheduled',
         games = null, result_type = 'played', note = '' where id = p_match_id;
end $$;

-- ---------- who may call what (new signatures) ----------
revoke all on function public.save_stage(uuid, uuid, text, text, int, int, int, int, int) from public, anon;
grant execute on function public.save_stage(uuid, uuid, text, text, int, int, int, int, int) to authenticated;
revoke all on function public.save_score(uuid, int, int, text, jsonb, text, int) from public, anon;
grant execute on function public.save_score(uuid, int, int, text, jsonb, text, int) to authenticated;
revoke all on function public.clear_score(uuid) from public, anon;
grant execute on function public.clear_score(uuid) to authenticated;
revoke all on function public.game_ok(int, int, int) from public, anon;
grant execute on function public.game_ok(int, int, int) to authenticated;
