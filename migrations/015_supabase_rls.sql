-- The application connects through its trusted Node.js backend. Supabase's
-- browser-facing Data API must not expose these custom-auth tables.
-- The backend database owner can continue to run its existing queries, while
-- anon/authenticated API roles have no access until explicit policies exist.
DO $$
DECLARE
  table_row RECORD;
BEGIN
  FOR table_row IN
    SELECT tablename
    FROM pg_tables
    WHERE schemaname = 'public'
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_row.tablename);
  END LOOP;
END
$$;
