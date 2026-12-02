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