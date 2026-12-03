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