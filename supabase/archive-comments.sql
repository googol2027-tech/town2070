-- Page-level public review comments for archive books.
-- Public reads/writes are performed only through the server API using the Supabase service role.
create table if not exists public.town2070_archive_comments (
  id uuid primary key default gen_random_uuid(),
  item_type text not null check (item_type in ('library', 'publication')),
  item_id text not null,
  page_number integer not null check (page_number between 1 and 100),
  visitor_id text not null,
  author_name text not null check (char_length(author_name) between 1 and 40),
  author_type text not null check (author_type in ('citizen', 'visitor')),
  comment text not null check (char_length(comment) between 3 and 1200),
  status text not null default 'visible' check (status in ('visible', 'hidden', 'resolved')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists town2070_archive_comments_item_page_idx
  on public.town2070_archive_comments (item_type, item_id, page_number, created_at);
create index if not exists town2070_archive_comments_visitor_time_idx
  on public.town2070_archive_comments (visitor_id, created_at desc);
alter table public.town2070_archive_comments enable row level security;
revoke all on public.town2070_archive_comments from anon, authenticated;

-- Admin API reads, moderates and permanently deletes archive comments using the service role.
grant select, insert, update, delete on public.town2070_archive_comments to service_role;
