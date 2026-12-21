-- Review only. Do NOT apply to production without explicit owner approval.
-- New empty owner-isolated tables for Firebase Auth Wave 2; no legacy data copy.
-- Note: live Supabase project vztzeadjnjjqwmvghvpd already contains these 2 tables
-- and 8 RLS policies from migration 20261220145910. This proposal is kept idempotent
-- and syntactically valid for fresh environments and independent review.
--
-- Do NOT add a foreign key from docuai_vectors_firebase_accounts.doc_id to
-- docuai_docs_firebase_accounts.id: live types do not match (doc_id is text with
-- values like 'DOC_<ts>' / 'MANUAL_<ts>'; docuai_docs.id is uuid).
--
-- Identity mapping (matches live Firebase Auth project `void-reformer-auth`):
--   iss  = 'https://securetoken.google.com/void-reformer-auth'
--   aud  = 'void-reformer-auth'
--   firebase.sign_in_provider = 'google.com'
--   email_verified = 'true'
--   sub  = owner_id
-- Roles: policies apply TO anon, authenticated because Firebase third-party JWTs
-- do not carry a Postgres `role` claim (PostgREST maps them through anon/authenticated).
-- All auth.jwt() calls are wrapped in (SELECT ...) to avoid auth_rls_initplan overhead.

begin;

-- 1. docuai_docs_firebase_accounts (id is uuid in live schema)
create table if not exists public.docuai_docs_firebase_accounts (
  like public.docuai_docs including defaults including constraints including indexes
);
alter table public.docuai_docs_firebase_accounts
  add column if not exists owner_id text not null default (auth.jwt()->>'sub');
alter table public.docuai_docs_firebase_accounts enable row level security;
alter table public.docuai_docs_firebase_accounts force row level security;
revoke all on public.docuai_docs_firebase_accounts from public, anon, authenticated;
grant select, insert, update, delete on public.docuai_docs_firebase_accounts to anon, authenticated;

-- 2. docuai_vectors_firebase_accounts (id is uuid, doc_id is text in live schema)
create table if not exists public.docuai_vectors_firebase_accounts (
  like public.docuai_vectors including defaults including constraints including indexes
);
alter table public.docuai_vectors_firebase_accounts
  add column if not exists owner_id text not null default (auth.jwt()->>'sub');
alter table public.docuai_vectors_firebase_accounts enable row level security;
alter table public.docuai_vectors_firebase_accounts force row level security;
revoke all on public.docuai_vectors_firebase_accounts from public, anon, authenticated;
grant select, insert, update, delete on public.docuai_vectors_firebase_accounts to anon, authenticated;

-- Ownership length CHECK constraints (no subqueries; matches wave-1 tables)
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.docuai_docs_firebase_accounts'::regclass
      and conname = 'docuai_docs_firebase_accounts_owner_id_len_chk'
  ) then
    alter table public.docuai_docs_firebase_accounts
      add constraint docuai_docs_firebase_accounts_owner_id_len_chk
      check (length(owner_id) between 1 and 128);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.docuai_vectors_firebase_accounts'::regclass
      and conname = 'docuai_vectors_firebase_accounts_owner_id_len_chk'
  ) then
    alter table public.docuai_vectors_firebase_accounts
      add constraint docuai_vectors_firebase_accounts_owner_id_len_chk
      check (length(owner_id) between 1 and 128);
  end if;
end $$;

-- Named idempotent owner_id indexes (no composite unique/PK starts with owner_id on either table).
-- Note: live docuai_vectors_firebase_accounts currently has a pre-existing duplicate_index
-- advisor warning inherited from LIKE ... INCLUDING INDEXES; review before cleanup separately.
create index if not exists idx_docuai_docs_fa_owner
  on public.docuai_docs_firebase_accounts (owner_id);
create index if not exists idx_docuai_vectors_fa_owner
  on public.docuai_vectors_firebase_accounts (owner_id);

-- Idempotent owner-isolation RLS policies for both tables (SELECT, INSERT, UPDATE, DELETE)
do $$
declare
  tbl text;
  pred text :=
    '(((select (auth.jwt() ->> ''iss''::text)) = ''https://securetoken.google.com/void-reformer-auth''::text) '
    || 'and ((select (auth.jwt() ->> ''aud''::text)) = ''void-reformer-auth''::text) '
    || 'and ((select ((auth.jwt() -> ''firebase''::text) ->> ''sign_in_provider''::text)) = ''google.com''::text) '
    || 'and ((select (auth.jwt() ->> ''email_verified''::text)) = ''true''::text) '
    || 'and ((select (auth.jwt() ->> ''sub''::text)) = owner_id))';
begin
  foreach tbl in array array[
    'docuai_docs_firebase_accounts',
    'docuai_vectors_firebase_accounts'
  ] loop
    if not exists (
      select 1 from pg_policies
      where schemaname = 'public' and tablename = tbl and policyname = 'owner_select'
    ) then
      execute format('create policy owner_select on public.%I for select to anon, authenticated using (%s)', tbl, pred);
    end if;

    if not exists (
      select 1 from pg_policies
      where schemaname = 'public' and tablename = tbl and policyname = 'owner_insert'
    ) then
      execute format('create policy owner_insert on public.%I for insert to anon, authenticated with check (%s)', tbl, pred);
    end if;

    if not exists (
      select 1 from pg_policies
      where schemaname = 'public' and tablename = tbl and policyname = 'owner_update'
    ) then
      execute format('create policy owner_update on public.%I for update to anon, authenticated using (%s) with check (%s)', tbl, pred, pred);
    end if;

    if not exists (
      select 1 from pg_policies
      where schemaname = 'public' and tablename = tbl and policyname = 'owner_delete'
    ) then
      execute format('create policy owner_delete on public.%I for delete to anon, authenticated using (%s)', tbl, pred);
    end if;
  end loop;
end $$;

commit;
