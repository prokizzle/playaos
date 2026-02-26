-- Create CMS schema for Payload CMS tables
-- This keeps CMS data separate from the main public schema

CREATE SCHEMA IF NOT EXISTS cms;

-- Grant necessary permissions
GRANT ALL ON SCHEMA cms TO postgres;
GRANT USAGE ON SCHEMA cms TO authenticated;
GRANT USAGE ON SCHEMA cms TO anon;

-- Allow postgres role to create tables in cms schema
ALTER DEFAULT PRIVILEGES IN SCHEMA cms
GRANT ALL ON TABLES TO postgres;

-- Allow authenticated users to read from cms tables (for frontend queries)
ALTER DEFAULT PRIVILEGES IN SCHEMA cms
GRANT SELECT ON TABLES TO authenticated;

-- Allow anonymous users to read public content
ALTER DEFAULT PRIVILEGES IN SCHEMA cms
GRANT SELECT ON TABLES TO anon;

COMMENT ON SCHEMA cms IS 'Schema for Payload CMS content management tables';
