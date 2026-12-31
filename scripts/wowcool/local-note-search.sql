-- SPDX-License-Identifier: AGPL-3.0-only
-- Optional for sqlLike. Run with psql -X -f outside a transaction, after the note migration.
-- The database owner can provision pg_trgm separately. Never uninstall a shared extension on rollback.
\set ON_ERROR_STOP on
SET lock_timeout = '3s';
SET statement_timeout = '10min';
CREATE EXTENSION IF NOT EXISTS pg_trgm;
-- Retry interrupted concurrent builds only for this table and index.
SELECT 'DROP INDEX CONCURRENTLY "IDX_note_local_text_trgm"'
FROM pg_index
WHERE indexrelid = to_regclass('"IDX_note_local_text_trgm"')
  AND indrelid = 'note'::regclass AND NOT indisvalid
\gexec
CREATE INDEX CONCURRENTLY IF NOT EXISTS "IDX_note_local_text_trgm"
  ON note USING gin (lower(text) gin_trgm_ops) WHERE "userHost" IS NULL;
SELECT pg_get_indexdef(indexrelid), indisvalid, pg_relation_size(indexrelid)
FROM pg_index WHERE indrelid = 'note'::regclass AND indexrelid = '"IDX_note_local_text_trgm"'::regclass;
-- Rollback outside a transaction:
-- DROP INDEX CONCURRENTLY IF EXISTS "IDX_note_local_text_trgm";
