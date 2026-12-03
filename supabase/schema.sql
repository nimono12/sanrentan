create table public.admins (
  user_id uuid primary key references auth.users (id) on delete cascade
);

create table public.odai (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  options text[] not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint odai_title_not_blank check (length(btrim(title)) > 0),
  constraint odai_options_exactly_seven check (
    array_ndims(options) = 1 and cardinality(options) = 7
  )
);

create table public.rooms (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[0-9]{4}$'),
  host_user_id uuid not null references auth.users (id),
  status text not null default 'lobby' check (status in ('lobby', 'playing', 'finished')),
  created_at timestamptz not null default now()
);

create table public.players (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (length(btrim(name)) > 0),
  seat integer not null check (seat > 0),
  is_active boolean not null default true,
  unique (room_id, user_id),
  unique (room_id, seat)
);

create table public.rounds (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms (id) on delete cascade,
  number integer not null check (number > 0),
  setter_player_id uuid not null references public.players (id),
  odai_id uuid references public.odai (id) on delete set null,
  title text not null,
  options text[] not null,
  status text not null default 'picking' check (status in ('picking', 'revealed', 'done')),
  created_at timestamptz not null default now(),
  constraint rounds_options_exactly_seven check (
    array_ndims(options) = 1 and cardinality(options) = 7
  ),
  unique (room_id, number)
);

create table public.picks (
  round_id uuid not null references public.rounds (id) on delete cascade,
  player_id uuid not null references public.players (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  ranking integer[] not null,
  primary key (round_id, player_id),
  constraint picks_ranking_valid check (
    array_ndims(ranking) = 1
    and cardinality(ranking) = 3
    and array_position(ranking, null) is null
    and 0 <= all (ranking)
    and 6 >= all (ranking)
    and ranking[1] <> ranking[2]
    and ranking[1] <> ranking[3]
    and ranking[2] <> ranking[3]
  )
);

create table public.pick_flags (
  round_id uuid not null references public.rounds (id) on delete cascade,
  player_id uuid not null references public.players (id) on delete cascade,
  room_id uuid not null references public.rooms (id) on delete cascade,
  submitted boolean not null default true,
  primary key (round_id, player_id)
);

create function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.admins
    where user_id = auth.uid()
  );
$$;

create function public.is_room_player(target_room_id uuid)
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

create function public.assign_player_seat()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform 1
  from public.rooms
  where id = new.room_id
  for update;

  select coalesce(max(seat), 0) + 1
  into new.seat
  from public.players
  where room_id = new.room_id;

  return new;
end;
$$;

create trigger players_assign_seat
before insert on public.players
for each row execute function public.assign_player_seat();

create function public.create_pick_flag()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.pick_flags (round_id, player_id, room_id)
  select new.round_id, new.player_id, r.room_id
  from public.rounds r
  where r.id = new.round_id
  on conflict (round_id, player_id)
  do update set submitted = true;

  return new;
end;
$$;

create trigger picks_create_flag
after insert on public.picks
for each row execute function public.create_pick_flag();

create function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger odai_set_updated_at
before update on public.odai
for each row execute function public.set_updated_at();

alter table public.admins enable row level security;
alter table public.odai enable row level security;
alter table public.rooms enable row level security;
alter table public.players enable row level security;
alter table public.rounds enable row level security;
alter table public.picks enable row level security;
alter table public.pick_flags enable row level security;

revoke all on function public.is_admin() from public;
revoke all on function public.is_room_player(uuid) from public;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.is_room_player(uuid) to authenticated;

create policy admins_read_self
on public.admins for select to authenticated
using (user_id = auth.uid());

create policy odai_read_authenticated
on public.odai for select to authenticated
using (auth.uid() is not null);

create policy odai_admin_insert
on public.odai for insert to authenticated
with check (public.is_admin());

create policy odai_admin_update
on public.odai for update to authenticated
using (public.is_admin())
with check (public.is_admin());

create policy odai_admin_delete
on public.odai for delete to authenticated
using (public.is_admin());

create policy rooms_read_authenticated
on public.rooms for select to authenticated
using (auth.uid() is not null);

create policy rooms_insert_as_host
on public.rooms for insert to authenticated
with check (host_user_id = auth.uid());

create policy rooms_update_by_host
on public.rooms for update to authenticated
using (host_user_id = auth.uid())
with check (host_user_id = auth.uid());

create policy players_read_authenticated
on public.players for select to authenticated
using (auth.uid() is not null);

create policy players_insert_self
on public.players for insert to authenticated
with check (user_id = auth.uid());

create policy players_update_self
on public.players for update to authenticated
using (user_id = auth.uid())
with check (user_id = auth.uid());

create policy rounds_read_authenticated
on public.rounds for select to authenticated
using (auth.uid() is not null);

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

create policy rounds_update_by_participant
on public.rounds for update to authenticated
using (public.is_room_player(room_id))
with check (public.is_room_player(room_id));

create policy picks_read_own_or_revealed
on public.picks for select to authenticated
using (
  user_id = auth.uid()
  or exists (
    select 1 from public.rounds r
    where r.id = picks.round_id
      and r.status <> 'picking'
  )
);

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

create policy pick_flags_read_authenticated
on public.pick_flags for select to authenticated
using (auth.uid() is not null);

grant select on public.admins to authenticated;
grant select, insert, update, delete on public.odai to authenticated;
grant select, insert, update on public.rooms, public.players, public.rounds to authenticated;
grant select, insert, update on public.picks to authenticated;
grant select on public.pick_flags to authenticated;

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

create or replace function public.admin_delete_room_history(target_room_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_admin() then
    raise exception 'Administrator permission required';
  end if;

  if not exists (select 1 from public.rooms where id = target_room_id) then
    raise exception 'Room history not found';
  end if;

  delete from public.rounds where room_id = target_room_id;
  delete from public.players where room_id = target_room_id;
  delete from public.rooms where id = target_room_id;
end;
$$;

revoke all on function public.admin_delete_room_history(uuid) from public, anon;
grant execute on function public.admin_delete_room_history(uuid) to authenticated;

do $$
declare
  table_name text;
begin
  foreach table_name in array array['rooms', 'players', 'rounds', 'pick_flags'] loop
    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = table_name
    ) then
      execute format('alter publication supabase_realtime add table public.%I', table_name);
    end if;
  end loop;
end;
$$;

create extension if not exists pg_cron with schema pg_catalog;

create or replace function public.cleanup_expired_lobbies()
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  delete from public.rounds r
  using public.rooms room
  where r.room_id = room.id
    and room.status = 'lobby'
    and room.created_at <= now() - interval '30 minutes';

  delete from public.players p
  using public.rooms room
  where p.room_id = room.id
    and room.status = 'lobby'
    and room.created_at <= now() - interval '30 minutes';

  delete from public.rooms
  where status = 'lobby'
    and created_at <= now() - interval '30 minutes';
end;
$$;

revoke all on function public.cleanup_expired_lobbies() from public, anon, authenticated;

do $$
declare
  existing_job record;
begin
  for existing_job in
    select jobid
    from cron.job
    where jobname = 'sanrentan-expire-waiting-rooms'
  loop
    perform cron.unschedule(existing_job.jobid);
  end loop;

  perform cron.schedule(
    'sanrentan-expire-waiting-rooms',
    '* * * * *',
    'select public.cleanup_expired_lobbies();'
  );
end;
$$;