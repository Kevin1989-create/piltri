-- Visitor suggestions (2026-12-09, owner): a better photo for a place, or a
-- correction to one of its figures. Anyone may suggest (no account); each
-- waits in the back office until approved or rejected. An approved one
-- becomes an override, applied on the place page from then on - whatever
-- later data refreshes bring.
-- Run once in the Supabase dashboard: SQL Editor > New query > paste > Run.
-- Written and read only by the site's server (functions/api, with the
-- secret key); row-level security with no policies keeps everyone else out.

create table if not exists public.suggestions (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  kind text not null check (kind in ('photo', 'data')),
  place text not null,          -- the city page's id, "madrid-es"
  place_name text,
  field text,                   -- data: the row's label, "Hospital"
  current_value text,           -- data: what the page showed
  proposed text,                -- data: the right value, in the visitor's words
  photo jsonb,                  -- photo: ["4/4b", "File_name.jpg", width, height, "author", "licence"]
  note text,                    -- why
  source text,                  -- a link backing it up
  name text,                    -- to credit, if given
  email text,                   -- to tell them the decision, if given (only that)
  visitor text not null,        -- the day's anonymous visitor code (as events)
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  decided_at timestamptz
);
create index if not exists suggestions_status on public.suggestions (status, at desc);
create index if not exists suggestions_visitor on public.suggestions (visitor, at);
alter table public.suggestions enable row level security;

create table if not exists public.overrides (
  place text not null,
  field text not null,          -- "photo", or a row's label
  value jsonb not null,         -- photo: its tuple; data: the text shown
  credit text,                  -- the name it's credited to
  suggestion_id bigint references public.suggestions (id) on delete set null,
  at timestamptz not null default now(),
  primary key (place, field)
);
alter table public.overrides enable row level security;
