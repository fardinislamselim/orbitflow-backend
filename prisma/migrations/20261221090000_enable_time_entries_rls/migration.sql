-- Row Level Security for time_entries: same tenant isolation policy as the other
-- organization-scoped tables in 20261220215500_enable_rls.
ALTER TABLE "time_entries" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "time_entries_tenant_isolation" ON "time_entries";
CREATE POLICY "time_entries_tenant_isolation" ON "time_entries"
  USING (
    current_setting('app.bypass_rls', true) = 'true'
    OR "organization_id"::text = NULLIF(current_setting('app.current_org_id', true), '')
  )
  WITH CHECK (
    current_setting('app.bypass_rls', true) = 'true'
    OR "organization_id"::text = NULLIF(current_setting('app.current_org_id', true), '')
  );
