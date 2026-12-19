-- Run once in the Supabase SQL editor. Each account can access only its own row.
create table if not exists public.cinegram_data (
  user_id uuid primary key references auth.users(id) on delete cascade,
  revision bigint not null default 0,
  history jsonb not null default '{}'::jsonb,
  watchlist jsonb not null default '[]'::jsonb
);
alter table public.cinegram_data enable row level security;
revoke all on public.cinegram_data from anon, authenticated;

create or replace function public.cinegram_read()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare row_data public.cinegram_data;
begin
  if auth.uid() is null then raise exception 'authentication required'; end if;
  insert into public.cinegram_data(user_id) values (auth.uid()) on conflict do nothing;
  select * into row_data from public.cinegram_data where user_id = auth.uid();
  return jsonb_build_object('revision', row_data.revision, 'history', row_data.history, 'watchlist', row_data.watchlist);
end $$;

create or replace function public.cinegram_write(expected_revision bigint, new_history jsonb, new_watchlist jsonb)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'authentication required'; end if;
  if jsonb_typeof(new_history) <> 'object' or jsonb_typeof(new_watchlist) <> 'array'
     or pg_column_size(new_history) + pg_column_size(new_watchlist) > 1048576 then
    raise exception 'invalid or oversized data';
  end if;
  update public.cinegram_data set history = new_history, watchlist = new_watchlist, revision = revision + 1
  where user_id = auth.uid() and revision = expected_revision;
  return found;
end $$;
revoke all on function public.cinegram_read() from public, anon, authenticated;
revoke all on function public.cinegram_write(bigint,jsonb,jsonb) from public, anon, authenticated;
grant execute on function public.cinegram_read() to authenticated;
grant execute on function public.cinegram_write(bigint,jsonb,jsonb) to authenticated;
