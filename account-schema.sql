-- Review only. Apply only after approval. New empty tables; no legacy data copy.
-- Idempotency guards added. owner_id indexes kept (no composite unique/primary key
-- starts with owner_id on either table). Do not add doc_id FK -- type mismatch:
-- docuai_vectors.doc_id is text, docuai_docs.id is uuid.
-- Do not apply without owner approval.
begin;
create table if not exists public.docuai_docs_firebase_accounts (like public.docuai_docs including defaults including constraints including indexes);
alter table public.docuai_docs_firebase_accounts add column if not exists owner_id text not null default (auth.jwt()->>'sub');
alter table public.docuai_docs_firebase_accounts enable row level security;
alter table public.docuai_docs_firebase_accounts force row level security;
revoke all on public.docuai_docs_firebase_accounts from public, anon, authenticated;
grant select,insert,update,delete on public.docuai_docs_firebase_accounts to anon,authenticated;
create index on public.docuai_docs_firebase_accounts(owner_id);
create table if not exists public.docuai_vectors_firebase_accounts (like public.docuai_vectors including defaults including constraints including indexes);
alter table public.docuai_vectors_firebase_accounts add column if not exists owner_id text not null default (auth.jwt()->>'sub');
alter table public.docuai_vectors_firebase_accounts enable row level security;
alter table public.docuai_vectors_firebase_accounts force row level security;
revoke all on public.docuai_vectors_firebase_accounts from public, anon, authenticated;
grant select,insert,update,delete on public.docuai_vectors_firebase_accounts to anon,authenticated;
create index on public.docuai_vectors_firebase_accounts(owner_id);
commit;
