-- Already applied to the project. Kept for reference.
-- Table ledger_docs (RLS: each user sees only their own rows), function ct_patch(doc, patch), realtime enabled.

-- Table drive_tokens (Google Drive long-lasting permission per account).
-- RLS on with no policies and no grants: only the drive-token Edge Function (service role) can read it.
create table if not exists public.drive_tokens (
  user_id uuid primary key references auth.users (id) on delete cascade,
  refresh_token text not null,
  updated_at timestamptz not null default now()
);
alter table public.drive_tokens enable row level security;
revoke all on public.drive_tokens from anon, authenticated;
