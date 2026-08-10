-- PLA-348: affirm pgvector for AI-powered search.
-- The extension was first enabled for BM hybrid search
-- (20260805004022_pla1018_bm_hybrid_search.sql → extensions.vector).
-- This migration is idempotent and documents the Stack Integration AC.

SET lock_timeout = '2s';
SET statement_timeout = '20s';

CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA extensions;

COMMENT ON EXTENSION vector IS
  'PLA-348 / PLA-1018: pgvector for embeddings (bm_embeddings + future member/document search).';
