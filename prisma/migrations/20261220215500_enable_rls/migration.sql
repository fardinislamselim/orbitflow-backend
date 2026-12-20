-- Enable PostgreSQL Row Level Security (RLS) across all multi-tenant tables.
-- Tenant-scoped transactions set `app.current_org_id` via `SELECT set_config('app.current_org_id', <orgId>, true)`.
-- System/auth/SUPER_ADMIN flows can explicitly bypass via `SELECT set_config('app.bypass_rls', 'true', true)`.

-- Organizations table (scoped by "id")
ALTER TABLE "organizations" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "organizations_tenant_isolation" ON "organizations";
CREATE POLICY "organizations_tenant_isolation" ON "organizations"
  USING (
    current_setting('app.bypass_rls', true) = 'true'
    OR "id"::text = NULLIF(current_setting('app.current_org_id', true), '')
  )
  WITH CHECK (
    current_setting('app.bypass_rls', true) = 'true'
    OR "id"::text = NULLIF(current_setting('app.current_org_id', true), '')
  );

-- Organization-scoped tables (scoped by "organization_id")
DO $$
DECLARE
  tbl TEXT;
  tenant_tables TEXT[] := ARRAY[
    'organization_members',
    'invitations',
    'workspaces',
    'workspace_members',
    'projects',
    'tasks',
    'labels',
    'task_labels',
    'deliverables',
    'comments',
    'comment_mentions',
    'attachments',
    'client_updates',
    'automation_rules',
    'automation_runs',
    'activity_logs',
    'notifications',
    'subscriptions'
  ];
BEGIN
  FOREACH tbl IN ARRAY tenant_tables LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I;', tbl || '_tenant_isolation', tbl);
    EXECUTE format(
      'CREATE POLICY %I ON %I USING (current_setting(''app.bypass_rls'', true) = ''true'' OR "organization_id"::text = NULLIF(current_setting(''app.current_org_id'', true), '''')) WITH CHECK (current_setting(''app.bypass_rls'', true) = ''true'' OR "organization_id"::text = NULLIF(current_setting(''app.current_org_id'', true), ''''));',
      tbl || '_tenant_isolation',
      tbl
    );
  END LOOP;
END $$;
