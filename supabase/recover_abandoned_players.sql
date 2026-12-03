alter table public.players
add column if not exists is_active boolean not null default true;

alter table public.pick_flags
add column if not exists submitted boolean not null default true;

create or replace function public.create_pick_flag()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.pick_flags (round_id, player_id, room_id, submitted)
  select new.round_id, new.player_id, r.room_id, true
  from public.rounds r
  where r.id = new.round_id
  on conflict (round_id, player_id)
  do update set submitted = true;

  return new;
end;
$$;

create or replace function public.is_room_player(target_room_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.players
    where room_id = target_room_id
      and user_id = auth.uid()
      and is_active
  );
$$;

drop policy if exists rounds_insert_by_participant on public.rounds;
create policy rounds_insert_by_participant
on public.rounds for insert to authenticated
with check (
  public.is_room_player(room_id)
  and exists (
    select 1 from public.players p
    where p.id = setter_player_id
      and p.room_id = rounds.room_id
      and p.user_id = auth.uid()
      and p.is_active
  )
);

drop policy if exists picks_insert_own_while_picking on public.picks;
create policy picks_insert_own_while_picking
on public.picks for insert to authenticated
with check (
  user_id = auth.uid()
  and exists (
    select 1
    from public.players p
    join public.rounds r on r.room_id = p.room_id
    where p.id = picks.player_id
      and p.user_id = auth.uid()
      and p.is_active
      and r.id = picks.round_id
      and r.status = 'picking'
  )
);

drop policy if exists picks_update_own_while_picking on public.picks;
create policy picks_update_own_while_picking
on public.picks for update to authenticated
using (
  user_id = auth.uid()
  and exists (
    select 1 from public.rounds r
    where r.id = picks.round_id and r.status = 'picking'
  )
)
with check (
  user_id = auth.uid()
  and exists (
    select 1
    from public.players p
    join public.rounds r on r.room_id = p.room_id
    where p.id = picks.player_id
      and p.user_id = auth.uid()
      and p.is_active
      and r.id = picks.round_id
      and r.status = 'picking'
  )
);

create or replace function public.deactivate_room_player(target_player_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  target_room_id uuid;
  target_user_id uuid;
  host_player_id uuid;
  active_round_id uuid;
begin
  select p.room_id, p.user_id
  into target_room_id, target_user_id
  from public.players p
  where p.id = target_player_id
    and p.is_active;

  if target_room_id is null then
    raise exception 'Active player not found';
  end if;

  if target_user_id = auth.uid() or not exists (
    select 1 from public.rooms r
    where r.id = target_room_id
      and r.host_user_id = auth.uid()
      and r.status = 'playing'
  ) then
    raise exception 'Only the room host can deactivate another player';
  end if;

  select p.id
  into host_player_id
  from public.players p
  where p.room_id = target_room_id
    and p.user_id = auth.uid()
    and p.is_active;

  if host_player_id is null then
    raise exception 'Active host player not found';
  end if;

  select r.id
  into active_round_id
  from public.rounds r
  where r.room_id = target_room_id
    and r.setter_player_id = target_player_id
    and r.status = 'picking'
  order by r.number desc
  limit 1
  for update;

  update public.players
  set is_active = false
  where id = target_player_id;

  if active_round_id is not null then
    update public.rounds
    set setter_player_id = host_player_id
    where id = active_round_id;

    delete from public.picks
    where round_id = active_round_id
      and player_id in (target_player_id, host_player_id);

    update public.pick_flags
    set submitted = false
    where round_id = active_round_id
      and player_id in (target_player_id, host_player_id);
  elsif exists (
    select 1 from public.rounds r
    where r.room_id = target_room_id and r.status = 'picking'
  ) then
    delete from public.picks p
    using public.rounds r
    where r.id = p.round_id
      and r.room_id = target_room_id
      and r.status = 'picking'
      and p.player_id = target_player_id;

    update public.pick_flags pf
    set submitted = false
    where pf.player_id = target_player_id
      and pf.room_id = target_room_id
      and pf.round_id in (
        select r.id from public.rounds r
        where r.room_id = target_room_id and r.status = 'picking'
      );
  end if;
end;
$$;

revoke all on function public.deactivate_room_player(uuid) from public, anon;
grant execute on function public.deactivate_room_player(uuid) to authenticated;

create or replace function public.reactivate_room_player()
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.players p
  set is_active = true
  from public.rooms r
  where p.room_id = r.id
    and p.user_id = auth.uid()
    and not p.is_active
    and r.status = 'playing';

  if not found then
    raise exception 'No inactive player found in a playing room';
  end if;
end;
$$;

revoke all on function public.reactivate_room_player() from public, anon;
grant execute on function public.reactivate_room_player() to authenticated;

create or replace function public.reset_own_pick(target_round_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  target_player_id uuid;
begin
  select p.id
  into target_player_id
  from public.players p
  join public.rounds r on r.room_id = p.room_id
  where r.id = target_round_id
    and r.status = 'picking'
    and p.user_id = auth.uid()
    and p.is_active;

  if target_player_id is null then
    raise exception 'Active pick in a picking round not found';
  end if;

  delete from public.picks
  where round_id = target_round_id
    and player_id = target_player_id
    and user_id = auth.uid();

  update public.pick_flags
  set submitted = false
  where round_id = target_round_id
    and player_id = target_player_id;
end;
$$;

revoke all on function public.reset_own_pick(uuid) from public, anon;
grant execute on function public.reset_own_pick(uuid) to authenticated;