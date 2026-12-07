begin;
-- Fixed number of rows. No user IDs, queries, tokens, or event history.
create table public.place_search_quota (
  bucket integer primary key check (bucket between -2 and 65535),
  window_no bigint not null,
  requests integer not null check (requests > 0)
);
alter table public.place_search_quota enable row level security;
revoke all on public.place_search_quota from public, anon, authenticated, service_role;

create function public.take_place_search_request(p_user uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare
  minute_no bigint := floor(extract(epoch from clock_timestamp()) / 60)::bigint;
  entry record;
begin
  if p_user is null then return false; end if;
  -- Same lock order for every request. ON CONFLICT serializes increments
  -- even when separate edge isolates serve the same user concurrently.
  for entry in
    select * from (values
      ((hashtextextended(p_user::text, minute_no) & 65535)::integer, minute_no, 30),
      (-1, minute_no, 300),
      (-2, minute_no / 1440, 5000)
    ) as budget(bucket, period, cap)
  loop
    insert into public.place_search_quota as q (bucket,window_no,requests)
      values (entry.bucket,entry.period,1)
    on conflict (bucket) do update
      set requests = case when q.window_no < excluded.window_no then 1 else q.requests + 1 end,
          window_no = excluded.window_no
      where q.window_no < excluded.window_no
         or (q.window_no = excluded.window_no and q.requests < entry.cap);
    if not found then return false; end if;
  end loop;
  return true;
end;
$$;
revoke all on function public.take_place_search_request(uuid) from public, anon, authenticated;
grant execute on function public.take_place_search_request(uuid) to service_role;
commit;
