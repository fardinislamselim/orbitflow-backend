-- CreateTable
CREATE TABLE "time_entries" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "task_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "description" VARCHAR(500),
    "started_at" TIMESTAMPTZ(6) NOT NULL,
    "ended_at" TIMESTAMPTZ(6),
    "duration_seconds" INTEGER,
    "is_manual" BOOLEAN NOT NULL DEFAULT false,
    "is_billable" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "time_entries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "time_entries_org_user_started_idx" ON "time_entries"("organization_id", "user_id", "started_at");

-- CreateIndex
CREATE INDEX "time_entries_org_project_started_idx" ON "time_entries"("organization_id", "project_id", "started_at");

-- CreateIndex
CREATE INDEX "time_entries_task_id_idx" ON "time_entries"("task_id");


-- Row Level Security: same tenant isolation policy as the other organization-scoped tables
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
