-- Tracklex 0010: publish and lock a draw, seeds, and a smarter first-round draw.
-- * A stage's matches are hidden from players until the organiser publishes them. Published draws are locked
--   (cannot be cleared or re-drawn) until unpublished. Results can still be entered, and later rounds appear automatically.
-- * Seeds (1 = strongest) are kept apart in a standard bracket; byes go to top seeds.
-- * In a knockout's first round, players from the same society (when it is filled in) are kept apart where possible.
-- Safe to run more than once.

alter table public.stages add column if not exists published boolean not null default false;
alter table public.registrations add column if not exists seed int;
do $$ begin
  alter table public.registrations add constraint registrations_seed_ok check (seed is null or seed between 1 and 999);
exception when duplicate_object then null; end $$;
-- Draws that already exist stay visible.
update public.stages set published = true where not published and exists (select 1 from public.matches where stage_id = stages.id);

create or replace function public.stage_visible(p_stage uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select s.published from public.stages s where s.id = p_stage), false)
      or public.can_manage(public.stage_sport(p_stage))
$$;

drop policy if exists matches_read on public.matches;
create policy matches_read on public.matches for select to anon, authenticated using (public.stage_visible(stage_id));

create or replace function public.publish_stage(p_stage uuid, p_published boolean)
returns void language plpgsql security definer set search_path = public as $$
declare st public.stages;
begin
  select * into st from public.stages where id = p_stage;
  if st.id is null then raise exception 'Stage not found.'; end if;
  perform public.require_perm(public.category_sport(st.category_id), 'draws');
  if p_published and not exists (select 1 from public.matches where stage_id = p_stage) then
    raise exception 'Make the matches before publishing.';
  end if;
  update public.stages set published = coalesce(p_published, false) where id = p_stage;
end $$;

create or replace function public.set_seed(p_reg uuid, p_seed int)
returns void language plpgsql security definer set search_path = public as $$
declare r public.registrations;
begin
  select * into r from public.registrations where id = p_reg;
  if r.id is null then raise exception 'Entry not found.'; end if;
  perform public.require_perm(public.category_sport(r.category_id), 'draws');
  if p_seed is not null and (p_seed < 1 or p_seed > 999) then raise exception 'A seed is a number from 1 to 999.'; end if;
  if exists (select 1 from public.matches where category_id = r.category_id) then
    raise exception 'The draw has started. Seeds can no longer change.';
  end if;
  if p_seed is not null and exists (select 1 from public.registrations where category_id = r.category_id and seed = p_seed and id <> p_reg) then
    raise exception 'Seed % is already given to another entry.', p_seed;
  end if;
  update public.registrations set seed = p_seed where id = p_reg;
end $$;

create or replace function public.reg_society(p_reg uuid) returns text
language sql stable security definer set search_path = public as $$
  select lower(trim(coalesce((select p.society from public.registrations r join public.players p on p.id = r.player_id where r.id = p_reg), '')))
$$;

-- Standard bracket order of seed numbers for a bracket of size b (a power of 2): 1,8,4,5,2,7,3,6 for 8.
create or replace function public.seed_slots(b int) returns int[]
language plpgsql immutable as $$
declare arr int[] := array[1]; nxt int[]; sz int := 1; s int;
begin
  while sz < b loop
    sz := sz * 2; nxt := '{}';
    foreach s in array arr loop nxt := nxt || s || (sz + 1 - s); end loop;
    arr := nxt;
  end loop;
  return arr;
end $$;

-- Swaps players between pairs so that two entries of the same (non-empty) society do not meet in round 1 where possible.
-- Slots are paired (1,2), (3,4), ... ; locked slots (seeds) never move.
create or replace function public.separate_societies(a uuid[], locked boolean[])
returns uuid[] language plpgsql stable security definer set search_path = public as $$
declare i int; j int; n int := coalesce(cardinality(a), 0); pass int; moved boolean; pj int; x uuid;
begin
  for pass in 1 .. 50 loop
    moved := false;
    i := 1;
    while i < n loop
      if a[i] is not null and a[i + 1] is not null and public.reg_society(a[i]) <> '' and public.reg_society(a[i]) = public.reg_society(a[i + 1]) then
        -- try to move slot i+1 (or i if that one is locked) elsewhere
        for j in 1 .. n loop
          if a[j] is null or locked[j] or (j + 1) / 2 = (i + 1) / 2 then continue; end if;
          if locked[i + 1] then exit; end if;
          pj := case when j % 2 = 1 then j + 1 else j - 1 end;
          -- after the swap: slot i+1 holds a[j]; slot j holds a[i+1]
          if public.reg_society(a[j]) <> '' and public.reg_society(a[j]) = public.reg_society(a[i]) then continue; end if;
          if pj between 1 and n and a[pj] is not null and public.reg_society(a[i + 1]) <> '' and public.reg_society(a[i + 1]) = public.reg_society(a[pj]) then continue; end if;
          x := a[i + 1]; a[i + 1] := a[j]; a[j] := x; moved := true; exit;
        end loop;
      end if;
      i := i + 2;
    end loop;
    exit when not moved;
  end loop;
  return a;
end $$;

-- The order in which a stage's first draw is made: seeds first (kept apart), then everyone else at random.
create or replace function public.draw_order(p_cat uuid, p_kind text)
returns uuid[] language plpgsql security definer set search_path = public as $$
declare seeds uuid[]; rest uuid[]; v_ns int; v_n int; b int := 1; slots int[]; res uuid[]; lk boolean[]; i int; v_free int := 1;
begin
  select coalesce(array_agg(id order by seed), '{}') into seeds from public.registrations where category_id = p_cat and seed is not null;
  select coalesce(array_agg(id order by random()), '{}') into rest from public.registrations where category_id = p_cat and seed is null;
  v_ns := cardinality(seeds); v_n := v_ns + cardinality(rest);
  if p_kind <> 'knockout' then return seeds || rest; end if;
  if v_ns = 0 then
    lk := array_fill(false, array[greatest(v_n, 1)]);
    return public.separate_societies(rest, lk);
  end if;
  while b < v_n loop b := b * 2; end loop;
  slots := public.seed_slots(b);
  res := array_fill(null::uuid, array[b]); lk := array_fill(false, array[b]);
  for i in 1 .. b loop
    if slots[i] <= v_ns then res[i] := seeds[slots[i]]; lk[i] := true;
    elsif slots[i] <= v_n then res[i] := rest[v_free]; v_free := v_free + 1;
    end if;
  end loop;
  return public.separate_societies(res, lk);
end $$;

create or replace function public.generate_stage(p_stage uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  st public.stages; ps public.stages; v_cat uuid; v_ids uuid[]; v_n int; v_round int := 1; v_label text; k int;
  v_a uuid; v_b uuid; v_grp uuid[]; v_assign int[]; gi int; leg int; r int; i int; sz int; v_seq int; v_base int;
begin
  select * into st from public.stages where id = p_stage;
  if st.id is null then raise exception 'Stage not found.'; end if;
  v_cat := st.category_id;
  perform public.require_perm(public.category_sport(v_cat), 'draws');
  perform 1 from public.categories where id = v_cat for update;   -- one change at a time per category

  if st.kind = 'custom' then raise exception 'Add match slots to this stage by hand.'; end if;

  -- knockout stage that is already started: make the next round
  if st.kind = 'knockout' and exists (select 1 from public.matches where stage_id = p_stage) then
    select max(round) into v_round from public.matches where stage_id = p_stage;
    if exists (select 1 from public.matches where stage_id = p_stage and round = v_round and status <> 'done' and not bye) then
      raise exception 'Finish every match in this round first.';
    end if;
    select array_agg(winner_reg_id order by group_no nulls first, seq) into v_ids
    from public.matches where stage_id = p_stage and round = v_round and winner_reg_id is not null;
    if coalesce(array_length(v_ids, 1), 0) < 2 then raise exception 'This stage already has a champion.'; end if;
    v_round := v_round + 1;
  else
    if exists (select 1 from public.matches where stage_id = p_stage) then
      raise exception 'This stage already has its matches.';
    end if;
    select * into ps from public.stages where category_id = v_cat and seq < st.seq order by seq desc limit 1;
    if ps.id is null then
      v_ids := public.draw_order(v_cat, st.kind);
    else
      if not exists (select 1 from public.matches where stage_id = ps.id) then
        raise exception 'Make the matches of "%" first.', ps.name;
      end if;
      if exists (select 1 from public.matches where stage_id = ps.id and status <> 'done' and not bye) then
        raise exception 'Finish every match in "%" first.', ps.name;
      end if;
      if ps.kind = 'knockout' or ps.advance < 1 then
        raise exception '"%" does not send players to the next stage. Set how many advance in its settings.', ps.name;
      end if;
      select array_agg(reg_id order by random()) into v_ids from public.stage_standings(ps.id) where rank <= ps.advance;
    end if;
    if cardinality(array_remove(v_ids, null)) < 2 then raise exception 'At least 2 entries are needed to make this stage.'; end if;
  end if;
  v_n := cardinality(array_remove(v_ids, null));

  if st.kind = 'knockout' then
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

create or replace function public.clear_stage(p_stage uuid)
returns void language plpgsql security definer set search_path = public as $$
declare st public.stages;
begin
  select * into st from public.stages where id = p_stage;
  if st.id is null then raise exception 'Stage not found.'; end if;
  perform public.require_perm(public.category_sport(st.category_id), 'draws');
  if exists (select 1 from public.stages where category_id = st.category_id and seq >= st.seq and published
             and exists (select 1 from public.matches where stage_id = stages.id)) then
    raise exception 'This draw is published and locked. Unpublish it before clearing.';
  end if;
  delete from public.matches
  where stage_id in (select id from public.stages where category_id = st.category_id and seq >= st.seq);
end $$;

create or replace function public.save_match(p_id uuid, p_stage uuid, p_p1 uuid, p_p2 uuid, p_label text,
                                             p_round int, p_when timestamptz)
returns uuid language plpgsql security definer set search_path = public as $$
declare m public.matches; st public.stages; v_id uuid; v_cat uuid; v_round int := coalesce(p_round, 1);
begin
  if p_id is not null then
    select * into m from public.matches where id = p_id;
    if m.id is null then raise exception 'Match not found.'; end if;
    p_stage := m.stage_id;
  end if;
  select * into st from public.stages where id = p_stage;
  if st.id is null then raise exception 'Stage not found.'; end if;
  v_cat := st.category_id;
  perform public.require_perm(public.category_sport(v_cat), 'draws');
  if v_round < 1 then raise exception 'The round number must be 1 or more.'; end if;
  if p_p1 is not null and p_p1 = p_p2 then raise exception 'Choose two different players.'; end if;
  if p_p1 is not null and not exists (select 1 from public.registrations where id = p_p1 and category_id = v_cat) then
    raise exception 'Player 1 is not entered in this category.';
  end if;
  if p_p2 is not null and not exists (select 1 from public.registrations where id = p_p2 and category_id = v_cat) then
    raise exception 'Player 2 is not entered in this category.';
  end if;
  if exists (select 1 from public.stages s join public.matches x on x.stage_id = s.id
             where s.category_id = v_cat and s.seq > st.seq) then
    raise exception 'A later stage already has matches. Clear it first.';
  end if;
  if p_id is null then
    insert into public.matches (category_id, stage_id, round, round_label, seq, p1_reg_id, p2_reg_id, status, scheduled_at)
    values (v_cat, p_stage, v_round, coalesce(nullif(trim(p_label), ''), 'Round ' || v_round),
            (select coalesce(max(seq), -1) + 1 from public.matches where stage_id = p_stage and round = v_round),
            p_p1, p_p2, 'scheduled', p_when)
    returning id into v_id;
  else
    if st.published and (m.p1_reg_id is distinct from p_p1 or m.p2_reg_id is distinct from p_p2) then
      raise exception 'This draw is published and locked. Unpublish it before changing the players.';
    end if;
    if m.status = 'done' and (m.p1_reg_id is distinct from p_p1 or m.p2_reg_id is distinct from p_p2) then
      raise exception 'This match already has a result. Clear the result before changing the players.';
    end if;
    if m.bye and (m.p1_reg_id is distinct from p_p1 or m.p2_reg_id is distinct from p_p2) then
      raise exception 'A bye cannot be changed. Delete it instead.';
    end if;
    update public.matches set p1_reg_id = p_p1, p2_reg_id = p_p2, scheduled_at = p_when,
           round_label = coalesce(nullif(trim(p_label), ''), round_label), round = v_round
    where id = p_id returning id into v_id;
  end if;
  return v_id;
end $$;

create or replace function public.delete_match(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare m public.matches; st public.stages;
begin
  select * into m from public.matches where id = p_id;
  if m.id is null then raise exception 'Match not found.'; end if;
  select * into st from public.stages where id = m.stage_id;
  perform public.require_perm(public.category_sport(m.category_id), 'draws');
  if exists (select 1 from public.stages s join public.matches x on x.stage_id = s.id
             where s.category_id = m.category_id and s.seq > st.seq) then
    raise exception 'A later stage already has matches. Clear it first.';
  end if;
  if st.published then raise exception 'This draw is published and locked. Unpublish it before deleting a match.'; end if;
  delete from public.matches where id = p_id;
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

-- ---------- who may call what ----------
revoke all on function public.publish_stage(uuid, boolean), public.set_seed(uuid, int), public.draw_order(uuid, text),
  public.separate_societies(uuid[], boolean[]), public.reg_society(uuid), public.seed_slots(int) from public, anon;
grant execute on function public.publish_stage(uuid, boolean), public.set_seed(uuid, int) to authenticated;
revoke all on function public.generate_stage(uuid), public.clear_stage(uuid), public.delete_match(uuid) from public, anon;
grant execute on function public.generate_stage(uuid), public.clear_stage(uuid), public.delete_match(uuid) to authenticated;
revoke all on function public.save_match(uuid, uuid, uuid, uuid, text, int, timestamptz) from public, anon;
grant execute on function public.save_match(uuid, uuid, uuid, uuid, text, int, timestamptz) to authenticated;
grant execute on function public.stage_visible(uuid) to anon, authenticated;
grant execute on function public.stage_standings(uuid) to anon, authenticated;
