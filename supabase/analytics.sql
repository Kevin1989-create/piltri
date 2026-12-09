-- Visit analytics for the back office (2026-12-09, owner: "a way for me to
-- track analytics ... Something like a Back-Office Console").
-- Run once in the Supabase dashboard: SQL Editor > New query > paste > Run.
--
-- Anonymous by design: no cookies, nothing stored on the visitor's device,
-- no IP address and no account id. `visitor` is a hash of the day, the IP
-- and the browser that changes every day (as Plausible does), so a person
-- can be counted once a day but never followed from one day to the next.
-- Written only by the site's server (functions/api/track.ts, with the
-- secret key); row-level security with no policies keeps everyone else out.

create table if not exists public.events (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  name text not null,          -- page_view, search, swipe, save, sign_in
  path text,                   -- "/city", "/swipe" (no query string)
  place text,                  -- the city page's id, "madrid-es"
  detail text,                 -- like / nope / save for a swipe
  referrer text,               -- the other site's host, "google.com"
  country text,                -- two letters, from Cloudflare
  device text,                 -- phone / tablet / desktop
  visitor text not null
);

create index if not exists events_at on public.events (at);
alter table public.events enable row level security;

-- Keep a year (run by the summary below, so no scheduler is needed).
create or replace function public.prune_events() returns void language sql security definer set search_path = public as $$
  delete from public.events where at < now() - interval '400 days';
$$;

-- Everything the back office shows, in one call: /api/admin/analytics.
create or replace function public.analytics_summary(days int default 30) returns json
language plpgsql security definer set search_path = public as $$
declare
  since timestamptz := date_trunc('day', now()) - make_interval(days => days - 1);
  prev timestamptz := since - make_interval(days => days);
  result json;
begin
  perform public.prune_events();
  with e as (select * from public.events where at >= since),
       p as (select * from public.events where at >= prev and at < since)
  select json_build_object(
    'days', days,
    'totals', (select json_build_object(
        'visitors', count(distinct visitor) filter (where name = 'page_view'),
        'views', count(*) filter (where name = 'page_view'),
        'cities', count(*) filter (where name = 'page_view' and path = '/city'),
        'searches', count(*) filter (where name = 'search'),
        'swipes', count(*) filter (where name = 'swipe'),
        'saves', count(*) filter (where name = 'save'),
        'signIns', count(*) filter (where name = 'sign_in')) from e),
    'previous', (select json_build_object(
        'visitors', count(distinct visitor) filter (where name = 'page_view'),
        'views', count(*) filter (where name = 'page_view'),
        'saves', count(*) filter (where name = 'save')) from p),
    'daily', (select coalesce(json_agg(d order by d.day), '[]') from (
        select to_char(g.day, 'YYYY-MM-DD') as day,
               count(distinct e.visitor) filter (where e.name = 'page_view') as visitors,
               count(e.id) filter (where e.name = 'page_view') as views
        from generate_series(since, date_trunc('day', now()), interval '1 day') g(day)
        left join e on date_trunc('day', e.at) = g.day group by g.day) d),
    'pages', (select coalesce(json_agg(x), '[]') from (select path as key, count(*) as n, count(distinct visitor) as visitors from e where name = 'page_view' group by path order by n desc limit 12) x),
    'places', (select coalesce(json_agg(x), '[]') from (select place as key, count(*) as n from e where name = 'page_view' and place is not null group by place order by n desc limit 15) x),
    'saved', (select coalesce(json_agg(x), '[]') from (select place as key, count(*) as n from e where name = 'save' and place is not null group by place order by n desc limit 10) x),
    'countries', (select coalesce(json_agg(x), '[]') from (select coalesce(country, '??') as key, count(distinct visitor) as n from e where name = 'page_view' group by 1 order by n desc limit 12) x),
    'devices', (select coalesce(json_agg(x), '[]') from (select coalesce(device, 'unknown') as key, count(distinct visitor) as n from e where name = 'page_view' group by 1 order by n desc) x),
    'referrers', (select coalesce(json_agg(x), '[]') from (select referrer as key, count(distinct visitor) as n from e where name = 'page_view' and referrer is not null group by referrer order by n desc limit 10) x),
    'swipes', (select coalesce(json_agg(x), '[]') from (select detail as key, count(*) as n from e where name = 'swipe' group by detail order by n desc) x),
    -- The path most visits take: of the visitors who saw the home page, how
    -- many opened a place, and of those how many saved one.
    'funnel', (select json_build_object(
        'visited', count(distinct visitor),
        'searched', count(distinct visitor) filter (where name = 'search'),
        'openedPlace', count(distinct visitor) filter (where name = 'page_view' and path = '/city'),
        'swiped', count(distinct visitor) filter (where name = 'swipe'),
        'saved', count(distinct visitor) filter (where name = 'save'),
        'signedIn', count(distinct visitor) filter (where name = 'sign_in')) from e),
    'accounts', json_build_object(
        'total', (select count(*) from auth.users),
        'new', (select count(*) from auth.users where created_at >= since),
        'savedItems', (select count(*) from public.saved_items))
  ) into result;
  return result;
end $$;

revoke all on function public.analytics_summary(int) from public, anon, authenticated;
revoke all on function public.prune_events() from public, anon, authenticated;
