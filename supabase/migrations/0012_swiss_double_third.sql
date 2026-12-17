-- Tracklex 0012: more ways to run a stage.
--  * swiss:        a fixed number of rounds; each round pairs players with similar results who have not met yet.
--                  A bye counts as a win. The table ranks players like a round robin.
--  * double_elim:  you are out after two defeats. Players with no defeat meet each other, players with one defeat meet each other;
--                  when one of each is left they play a grand final; if the one-defeat player wins, a decider follows.
--  * knockout can add a third-place match between the semi-final losers.
-- Contains drop/alter of a check constraint: paste it in the Supabase SQL editor. Safe to run more than once.

alter table public.stages drop constraint if exists stages_kind_check;
alter table public.stages add constraint stages_kind_check check (kind in ('knockout', 'round_robin', 'custom', 'swiss', 'double_elim'));
alter table public.stages add column if not exists rounds int;
alter table public.stages add column if not exists third_place boolean not null default false;
do $$ begin
  alter table public.stages add constraint stages_rounds_ok check (rounds is null or rounds between 1 and 20);
exception when duplicate_object then null; end $$;
alter table public.matches add column if not exists third_place boolean not null default false;

drop function if exists public.save_stage(uuid, uuid, text, text, int, int, int, int, int, text);
create or replace function public.save_stage(p_id uuid, p_category uuid, p_name text, p_kind text,
                                             p_groups int, p_legs int, p_advance int,
                                             p_best_of int default null, p_game_points int default 11, p_tie_format text default null,
                                             p_rounds int default null, p_third_place boolean default false)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; st public.stages; v_groups int; v_legs int; v_adv int; v_pts int; v_tie text := nullif(trim(coalesce(p_tie_format, '')), ''); v_team boolean; v_rounds int; v_third boolean;
begin
  if public.category_sport(p_category) is null then raise exception 'Category not found.'; end if;
  perform public.require_perm(public.category_sport(p_category), 'categories');
  if coalesce(trim(p_name), '') = '' then raise exception 'Enter a name for this stage.'; end if;
  if p_kind is null or p_kind not in ('knockout', 'round_robin', 'custom', 'swiss', 'double_elim') then raise exception 'Choose a stage format.'; end if;
  v_groups := case when p_kind = 'round_robin' then coalesce(p_groups, 1) else 1 end;
  v_legs := case when p_kind = 'round_robin' then coalesce(p_legs, 1) else 1 end;
  v_adv := case when p_kind in ('knockout', 'double_elim') then 0 else coalesce(p_advance, 0) end;
  v_rounds := case when p_kind = 'swiss' then coalesce(p_rounds, 3) else null end;
  v_third := p_kind = 'knockout' and coalesce(p_third_place, false);
  if v_rounds is not null and (v_rounds < 1 or v_rounds > 20) then raise exception 'Choose between 1 and 20 Swiss rounds.'; end if;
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
    insert into public.stages (category_id, seq, name, kind, groups, legs, advance, best_of, game_points, tie_format, rounds, third_place)
    values (p_category, coalesce((select max(seq) from public.stages where category_id = p_category), 0) + 1,
            trim(p_name), p_kind, v_groups, v_legs, v_adv, p_best_of, v_pts, v_tie, v_rounds, v_third)
    returning id into v_id;
  else
    select * into st from public.stages where id = p_id and category_id = p_category;
    if st.id is null then raise exception 'Stage not found.'; end if;
    if exists (select 1 from public.matches where stage_id = p_id)
       and (st.kind <> p_kind or st.groups <> v_groups or st.legs <> v_legs
            or st.best_of is distinct from p_best_of or st.game_points <> v_pts or st.tie_format is distinct from v_tie
            or st.rounds is distinct from v_rounds or st.third_place is distinct from v_third) then
      raise exception 'This stage already has matches. Clear them before changing its format.';
    end if;
    update public.stages set name = trim(p_name), kind = p_kind, groups = v_groups, legs = v_legs, advance = v_adv,
           best_of = p_best_of, game_points = v_pts, tie_format = v_tie, rounds = v_rounds, third_place = v_third
    where id = p_id returning id into v_id;
  end if;
  return v_id;
end $$;

-- Pairs everyone in rank order with someone they have not met, backtracking when needed; null when impossible.
create or replace function public.swiss_pair(p_stage uuid, rk uuid[])
returns uuid[] language plpgsql stable security definer set search_path = public as $$
declare a uuid; j int; sub uuid[]; rest uuid[];
begin
  if cardinality(rk) = 0 then return '{}'; end if;
  a := rk[1];
  for j in 2 .. cardinality(rk) loop
    if not exists (select 1 from public.matches where stage_id = p_stage and not matches.bye
                   and ((p1_reg_id = a and p2_reg_id = rk[j]) or (p1_reg_id = rk[j] and p2_reg_id = a))) then
      rest := coalesce(rk[2 : j - 1], '{}') || coalesce(rk[j + 1 : cardinality(rk)], '{}');
      sub := public.swiss_pair(p_stage, rest);
      if sub is not null then return array[a, rk[j]] || sub; end if;
    end if;
  end loop;
  return null;
end $$;

-- The pairs of one Swiss round as a flat array [a1, b1, a2, b2, ...]; b is null for a bye.
-- Round 1: seeds first, top half against bottom half, same society apart. Later rounds: by wins, then game difference;
-- nobody meets twice if it can be avoided; the bye goes to the lowest-ranked player who has not had one.
create or replace function public.swiss_round(p_stage uuid, p_round int, p_first uuid[])
returns uuid[] language plpgsql security definer set search_path = public as $$
declare base uuid[]; n int; h int; i int; arr uuid[] := '{}'; rk uuid[]; v_bye uuid; res uuid[] := '{}'; a uuid; b uuid; j int; picked int;
begin
  if p_round = 1 then
    base := p_first; n := cardinality(base);
    if n % 2 = 1 then v_bye := base[n]; base := base[1 : n - 1]; n := n - 1; end if;
    h := n / 2;
    for i in 1 .. h loop arr := arr || base[i] || base[h + i]; end loop;
    if n > 0 then arr := public.separate_societies(arr, array_fill(false, array[n])); end if;
    res := arr;
    if v_bye is not null then res := res || v_bye || null::uuid; end if;
    return res;
  end if;
  select array_agg(reg_id order by won desc, (gf - ga) desc, gf desc, random()) into rk from public.stage_standings(p_stage);
  n := cardinality(rk);
  if n % 2 = 1 then
    for i in reverse n .. 1 loop
      if not exists (select 1 from public.matches where stage_id = p_stage and matches.bye and p1_reg_id = rk[i]) then v_bye := rk[i]; picked := i; exit; end if;
    end loop;
    if v_bye is null then v_bye := rk[n]; picked := n; end if;
    rk := rk[1 : picked - 1] || coalesce(rk[picked + 1 : n], '{}');
  end if;
  if cardinality(rk) <= 24 then
    res := public.swiss_pair(p_stage, rk);
    if res is not null then
      if v_bye is not null then res := res || v_bye || null::uuid; end if;
      return res;
    end if;
    res := '{}';
  end if;
  while cardinality(rk) > 0 loop
    a := rk[1]; picked := null;
    for j in 2 .. cardinality(rk) loop
      if not exists (select 1 from public.matches where stage_id = p_stage and not matches.bye
                     and ((p1_reg_id = a and p2_reg_id = rk[j]) or (p1_reg_id = rk[j] and p2_reg_id = a))) then picked := j; exit; end if;
    end loop;
    if picked is null then picked := 2; end if;   -- everyone left has met: a rematch is unavoidable
    b := rk[picked];
    res := res || a || b;
    rk := coalesce(rk[2 : picked - 1], '{}') || coalesce(rk[picked + 1 : cardinality(rk)], '{}');
  end loop;
  if v_bye is not null then res := res || v_bye || null::uuid; end if;
  return res;
end $$;

create or replace function public.generate_stage(p_stage uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  st public.stages; ps public.stages; v_cat uuid; v_ids uuid[]; v_n int; v_round int := 1; v_label text; k int;
  v_a uuid; v_b uuid; v_grp uuid[]; v_assign int[]; gi int; leg int; r int; i int; sz int; v_seq int; v_base int;
  v_started boolean; v_flat uuid[]; w uuid[]; l uuid[]; v_prev int; v_lab text; v_m1 public.matches; v_m2 public.matches; v_wk int;
begin
  select * into st from public.stages where id = p_stage;
  if st.id is null then raise exception 'Stage not found.'; end if;
  v_cat := st.category_id;
  perform public.require_perm(public.category_sport(v_cat), 'draws');
  perform 1 from public.categories where id = v_cat for update;   -- one change at a time per category

  if st.kind = 'custom' then raise exception 'Add match slots to this stage by hand.'; end if;

  v_started := exists (select 1 from public.matches where stage_id = p_stage);
  -- a stage that is already started: make the next round
  if st.kind in ('knockout', 'swiss', 'double_elim') and v_started then
    select max(round) into v_round from public.matches where stage_id = p_stage;
    if exists (select 1 from public.matches where stage_id = p_stage and round = v_round and status <> 'done' and not bye) then
      raise exception 'Finish every match in this round first.';
    end if;
    if st.kind = 'knockout' then
      select array_agg(winner_reg_id order by group_no nulls first, seq) into v_ids
      from public.matches where stage_id = p_stage and round = v_round and winner_reg_id is not null and not third_place;
      if coalesce(array_length(v_ids, 1), 0) < 2 then raise exception 'This stage already has a champion.'; end if;
    elsif st.kind = 'swiss' then
      if v_round >= st.rounds then raise exception 'All % Swiss rounds are made.', st.rounds; end if;
    end if;
    v_round := v_round + 1;
  else
    if exists (select 1 from public.matches where stage_id = p_stage) then
      raise exception 'This stage already has its matches.';
    end if;
    select * into ps from public.stages where category_id = v_cat and seq < st.seq order by seq desc limit 1;
    if ps.id is null then
      v_ids := public.draw_order(v_cat, case when st.kind = 'double_elim' then 'knockout' else st.kind end);
    else
      if not exists (select 1 from public.matches where stage_id = ps.id) then
        raise exception 'Make the matches of "%" first.', ps.name;
      end if;
      if exists (select 1 from public.matches where stage_id = ps.id and status <> 'done' and not bye) then
        raise exception 'Finish every match in "%" first.', ps.name;
      end if;
      if ps.kind = 'swiss' and (select max(round) from public.matches where stage_id = ps.id) < ps.rounds then
        raise exception 'Make all % rounds of "%" first.', ps.rounds, ps.name;
      end if;
      if ps.kind in ('knockout', 'double_elim') or ps.advance < 1 then
        raise exception '"%" does not send players to the next stage. Set how many advance in its settings.', ps.name;
      end if;
      select array_agg(reg_id order by random()) into v_ids from public.stage_standings(ps.id) where rank <= ps.advance;
    end if;
    if cardinality(array_remove(v_ids, null)) < 2 then raise exception 'At least 2 entries are needed to make this stage.'; end if;
  end if;
  v_n := cardinality(array_remove(v_ids, null));

  if st.kind = 'swiss' then
    v_flat := public.swiss_round(p_stage, v_round, v_ids);
    for k in 0 .. (cardinality(v_flat) / 2) - 1 loop
      v_a := v_flat[2 * k + 1]; v_b := v_flat[2 * k + 2];
      insert into public.matches (category_id, stage_id, round, round_label, seq, p1_reg_id, p2_reg_id, winner_reg_id, status, bye)
      values (v_cat, p_stage, v_round, 'Round ' || v_round, k, v_a, v_b, case when v_b is null then v_a end,
              case when v_b is null then 'done' else 'scheduled' end, v_b is null);
    end loop;
    return;
  end if;

  if st.kind = 'double_elim' and v_started then
    -- players still in: no defeat (w) or one defeat (l); two defeats = out
    with seen as (
      select p1_reg_id as reg from public.matches where stage_id = p_stage and p1_reg_id is not null
      union select p2_reg_id from public.matches where stage_id = p_stage and p2_reg_id is not null
    ), stat as (
      select s.reg, (select count(*) from public.matches m where m.stage_id = p_stage and not m.bye and m.winner_reg_id is not null
                     and s.reg in (m.p1_reg_id, m.p2_reg_id) and m.winner_reg_id <> s.reg) as losses
      from seen s
    )
    select coalesce(array_agg(reg order by random()) filter (where losses = 0), '{}'),
           coalesce(array_agg(reg order by random()) filter (where losses = 1), '{}') into w, l from stat;
    if cardinality(w) + cardinality(l) <= 1 then raise exception 'This stage already has a champion.'; end if;
    if cardinality(w) = 1 and cardinality(l) = 1 then
      insert into public.matches (category_id, stage_id, round, round_label, seq, p1_reg_id, p2_reg_id, status)
      values (v_cat, p_stage, v_round, 'Grand final', 0, w[1], l[1], 'scheduled');
    else
      if cardinality(w) >= 2 or cardinality(l) = 0 then
        for k in 0 .. ((cardinality(w) + 1) / 2) - 1 loop
          v_a := w[2 * k + 1]; v_b := w[2 * k + 2];
          insert into public.matches (category_id, stage_id, round, round_label, seq, p1_reg_id, p2_reg_id, winner_reg_id, status, bye)
          values (v_cat, p_stage, v_round, 'Winners, round ' || v_round, k, v_a, v_b, case when v_b is null then v_a end,
                  case when v_b is null then 'done' else 'scheduled' end, v_b is null);
        end loop;
      end if;
      if cardinality(l) >= 2 then
        v_lab := case when cardinality(w) = 0 and cardinality(l) = 2 then 'Decider' else 'Losers, round ' || v_round end;
        for k in 0 .. ((cardinality(l) + 1) / 2) - 1 loop
          v_a := l[2 * k + 1]; v_b := l[2 * k + 2];
          insert into public.matches (category_id, stage_id, round, round_label, seq, p1_reg_id, p2_reg_id, winner_reg_id, status, bye)
          values (v_cat, p_stage, v_round, v_lab, 100 + k, v_a, v_b, case when v_b is null then v_a end,
                  case when v_b is null then 'done' else 'scheduled' end, v_b is null);
        end loop;
      end if;
    end if;
    return;
  end if;

  if st.kind = 'double_elim' then
    for k in 0 .. ((cardinality(v_ids) + 1) / 2) - 1 loop
      v_a := v_ids[2 * k + 1]; v_b := v_ids[2 * k + 2];
      if v_a is null then continue; end if;
      insert into public.matches (category_id, stage_id, round, round_label, seq, p1_reg_id, p2_reg_id, winner_reg_id, status, bye)
      values (v_cat, p_stage, 1, 'Winners, round 1', k, v_a, v_b, case when v_b is null then v_a end,
              case when v_b is null then 'done' else 'scheduled' end, v_b is null);
    end loop;
    return;
  end if;

  if st.kind = 'knockout' then
    -- third-place match between the semi-final losers, played alongside the final
    if st.third_place and v_started and v_n = 2 and (select count(*) from public.matches where stage_id = p_stage and round = v_round - 1 and not third_place) = 2
       and not exists (select 1 from public.matches where stage_id = p_stage and round = v_round - 1 and bye) then
      select * into v_m1 from public.matches where stage_id = p_stage and round = v_round - 1 order by seq limit 1;
      select * into v_m2 from public.matches where stage_id = p_stage and round = v_round - 1 order by seq offset 1 limit 1;
      insert into public.matches (category_id, stage_id, round, round_label, seq, p1_reg_id, p2_reg_id, status, third_place)
      values (v_cat, p_stage, v_round, 'Third place', 50,
              case when v_m1.winner_reg_id = v_m1.p1_reg_id then v_m1.p2_reg_id else v_m1.p1_reg_id end,
              case when v_m2.winner_reg_id = v_m2.p1_reg_id then v_m2.p2_reg_id else v_m2.p1_reg_id end, 'scheduled', true);
    end if;
    v_label := case when v_n <= 2 then 'Final' when v_n <= 4 then 'Semi-finals' when v_n <= 8 then 'Quarter-finals'
                    else 'Round ' || v_round end;
    for k in 0 .. ((cardinality(v_ids) + 1) / 2) - 1 loop
      v_a := v_ids[2 * k + 1];
      v_b := v_ids[2 * k + 2];   -- null when the count is odd or the slot is empty: a bye
      if v_a is null then continue; end if;
      insert into public.matches (category_id, stage_id, round, round_label, seq, p1_reg_id, p2_reg_id, winner_reg_id, status, bye)
      values (v_cat, p_stage, v_round, v_label, k, v_a, v_b,
              case when v_b is null then v_a end,
              case when v_b is null then 'done' else 'scheduled' end,
              v_b is null);
    end loop;
    return;
  end if;

  -- round robin
  if v_n < 2 * st.groups then raise exception 'Too many groups for % entries. Each group needs at least 2.', v_n; end if;
  for gi in 1 .. st.groups loop
    v_grp := '{}';
    for i in 1 .. v_n loop
      if ((i - 1) % st.groups) + 1 = gi then v_grp := v_grp || v_ids[i]; end if;
    end loop;
    sz := array_length(v_grp, 1);
    if sz % 2 = 1 then v_grp := v_grp || null::uuid; sz := sz + 1; end if;
    for leg in 1 .. st.legs loop
      for r in 1 .. sz - 1 loop
        v_base := (leg - 1) * (sz - 1) + r;
        for i in 0 .. sz / 2 - 1 loop
          v_a := v_grp[i + 1];
          v_b := v_grp[sz - i];
          if v_a is not null and v_b is not null then
            select coalesce(max(seq), -1) + 1 into v_seq from public.matches where stage_id = p_stage and round = v_base;
            insert into public.matches (category_id, stage_id, round, round_label, seq, p1_reg_id, p2_reg_id, status, group_no)
            values (v_cat, p_stage, v_base, 'Round ' || v_base, v_seq,
                    case when leg = 2 then v_b else v_a end, case when leg = 2 then v_a else v_b end, 'scheduled', gi);
          end if;
        end loop;
        v_grp := array[v_grp[1]] || array[v_grp[sz]] || v_grp[2 : sz - 1];   -- rotate everyone but the first
      end loop;
      -- start the second leg from the original order
      if leg = 1 and st.legs = 2 then
        v_grp := '{}';
        for i in 1 .. v_n loop
          if ((i - 1) % st.groups) + 1 = gi then v_grp := v_grp || v_ids[i]; end if;
        end loop;
        if array_length(v_grp, 1) % 2 = 1 then v_grp := v_grp || null::uuid; end if;
      end if;
    end loop;
  end loop;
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
  if st.kind in ('knockout', 'swiss', 'double_elim') and exists (select 1 from public.matches where stage_id = m.stage_id and round > m.round) then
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
  if st.kind in ('knockout', 'swiss', 'double_elim') and exists (select 1 from public.matches where stage_id = m.stage_id and round > m.round) then
    raise exception 'The next round is already made. Clear this stage to change earlier results.';
  end if;
  delete from public.rubbers where match_id = p_match_id;
  update public.matches set score1 = null, score2 = null, winner_reg_id = null, status = 'scheduled',
         games = null, result_type = 'played', note = '' where id = p_match_id;
end $$;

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
  if st.kind in ('knockout', 'swiss', 'double_elim') and exists (select 1 from public.matches where stage_id = m.stage_id and round > m.round) then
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

create or replace function public.stage_standings(p_stage uuid)
returns table (group_no int, reg_id uuid, played int, won int, lost int, gf int, ga int, rank int)
language sql stable security definer set search_path = public as $$
  with played as (
    select m.group_no, m.p1_reg_id as reg_id, m.score1 as f, m.score2 as a, (m.winner_reg_id = m.p1_reg_id) as win
    from public.matches m
    where m.stage_id = p_stage and public.stage_visible(p_stage) and m.status = 'done' and not m.bye and m.p1_reg_id is not null and m.p2_reg_id is not null
    union all
    select m.group_no, m.p2_reg_id, m.score2, m.score1, (m.winner_reg_id = m.p2_reg_id)
    from public.matches m
    where m.stage_id = p_stage and public.stage_visible(p_stage) and m.status = 'done' and not m.bye and m.p1_reg_id is not null and m.p2_reg_id is not null
    union all
    -- in a Swiss stage a bye counts as a win (no games)
    select m.group_no, m.p1_reg_id, 0, 0, true
    from public.matches m join public.stages sg on sg.id = m.stage_id
    where m.stage_id = p_stage and public.stage_visible(p_stage) and m.bye and sg.kind = 'swiss' and m.p1_reg_id is not null
  ), members as (
    select m.group_no, m.p1_reg_id as reg_id from public.matches m where m.stage_id = p_stage and public.stage_visible(p_stage) and m.p1_reg_id is not null
    union
    select m.group_no, m.p2_reg_id from public.matches m where m.stage_id = p_stage and public.stage_visible(p_stage) and m.p2_reg_id is not null
  ), agg as (
    select mem.group_no, mem.reg_id,
           count(p.reg_id)::int as played,
           (count(*) filter (where p.win))::int as won,
           (count(*) filter (where p.reg_id is not null and not p.win))::int as lost,
           coalesce(sum(p.f), 0)::int as gf,
           coalesce(sum(p.a), 0)::int as ga
    from members mem
    left join played p on p.reg_id = mem.reg_id and p.group_no is not distinct from mem.group_no
    group by mem.group_no, mem.reg_id
  )
  select a.group_no, a.reg_id, a.played, a.won, a.lost, a.gf, a.ga,
         (row_number() over (partition by a.group_no order by a.won desc, (a.gf - a.ga) desc, a.gf desc, a.reg_id::text asc))::int
  from agg a
$$;

revoke all on function public.swiss_round(uuid, int, uuid[]), public.swiss_pair(uuid, uuid[]) from public, anon;
revoke all on function public.save_stage(uuid, uuid, text, text, int, int, int, int, int, text, int, boolean) from public, anon;
grant execute on function public.save_stage(uuid, uuid, text, text, int, int, int, int, int, text, int, boolean) to authenticated;
revoke all on function public.generate_stage(uuid), public.save_score(uuid, int, int, text, jsonb, text, int), public.clear_score(uuid),
  public.save_rubber(uuid, int, text, text, int, int) from public, anon;
grant execute on function public.generate_stage(uuid), public.save_score(uuid, int, int, text, jsonb, text, int), public.clear_score(uuid),
  public.save_rubber(uuid, int, text, text, int, int) to authenticated;
grant execute on function public.stage_standings(uuid) to anon, authenticated;
