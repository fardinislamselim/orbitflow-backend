-- CreateEnum
CREATE TYPE "ai_feature_type" AS ENUM ('BRIEF_TO_TASKS', 'WEEKLY_REPORT');

-- CreateEnum
CREATE TYPE "weekly_report_status" AS ENUM ('DRAFT', 'APPROVED', 'SENT');

-- CreateTable
CREATE TABLE "ai_usage_logs" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "project_id" UUID,
    "feature" "ai_feature_type" NOT NULL,
    "model" VARCHAR(120) NOT NULL,
    "prompt_tokens" INTEGER NOT NULL DEFAULT 0,
    "completion_tokens" INTEGER NOT NULL DEFAULT 0,
    "total_tokens" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_usage_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "weekly_progress_reports" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "period_start" TIMESTAMPTZ(6) NOT NULL,
    "period_end" TIMESTAMPTZ(6) NOT NULL,
    "title" VARCHAR(255) NOT NULL,
    "summary" TEXT NOT NULL,
    "completed_highlights" JSONB NOT NULL DEFAULT '[]',
    "in_progress_items" JSONB NOT NULL DEFAULT '[]',
    "next_steps" JSONB NOT NULL DEFAULT '[]',
    "blockers_for_client" JSONB NOT NULL DEFAULT '[]',
    "status" "weekly_report_status" NOT NULL DEFAULT 'DRAFT',
    "generated_by_id" UUID NOT NULL,
    "approved_by_id" UUID,
    "approved_at" TIMESTAMPTZ(6),
    "sent_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "weekly_progress_reports_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ai_usage_logs_org_created_idx" ON "ai_usage_logs"("organization_id", "created_at");

-- CreateIndex
CREATE INDEX "ai_usage_logs_org_feature_created_idx" ON "ai_usage_logs"("organization_id", "feature", "created_at");

-- CreateIndex
CREATE INDEX "weekly_reports_org_project_created_idx" ON "weekly_progress_reports"("organization_id", "project_id", "created_at" DESC);

-- AddForeignKey
ALTER TABLE "ai_usage_logs" ADD CONSTRAINT "ai_usage_logs_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_usage_logs" ADD CONSTRAINT "ai_usage_logs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_usage_logs" ADD CONSTRAINT "ai_usage_logs_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "weekly_progress_reports" ADD CONSTRAINT "weekly_progress_reports_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "weekly_progress_reports" ADD CONSTRAINT "weekly_progress_reports_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "weekly_progress_reports" ADD CONSTRAINT "weekly_progress_reports_generated_by_id_fkey" FOREIGN KEY ("generated_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "weekly_progress_reports" ADD CONSTRAINT "weekly_progress_reports_approved_by_id_fkey" FOREIGN KEY ("approved_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Enable Row Level Security (RLS) for tenant isolation on AI tables
ALTER TABLE "ai_usage_logs" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "ai_usage_logs_tenant_isolation" ON "ai_usage_logs";
CREATE POLICY "ai_usage_logs_tenant_isolation" ON "ai_usage_logs"
  USING (
    current_setting('app.bypass_rls', true) = 'true'
    OR "organization_id"::text = NULLIF(current_setting('app.current_org_id', true), '')
  )
  WITH CHECK (
    current_setting('app.bypass_rls', true) = 'true'
    OR "organization_id"::text = NULLIF(current_setting('app.current_org_id', true), '')
  );

ALTER TABLE "weekly_progress_reports" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "weekly_progress_reports_tenant_isolation" ON "weekly_progress_reports";
CREATE POLICY "weekly_progress_reports_tenant_isolation" ON "weekly_progress_reports"
  USING (
    current_setting('app.bypass_rls', true) = 'true'
    OR "organization_id"::text = NULLIF(current_setting('app.current_org_id', true), '')
  )
  WITH CHECK (
    current_setting('app.bypass_rls', true) = 'true'
    OR "organization_id"::text = NULLIF(current_setting('app.current_org_id', true), '')
  );
