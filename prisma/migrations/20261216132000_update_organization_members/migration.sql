-- CreateEnum
CREATE TYPE "member_status" AS ENUM ('ACTIVE', 'INVITED', 'SUSPENDED');

-- RenameEnum
ALTER TYPE "OrganizationRole" RENAME TO "organization_role";

-- RenameTable
ALTER TABLE "OrganizationMember" RENAME TO "organization_members";

-- RenameColumns
ALTER TABLE "organization_members" RENAME COLUMN "organizationId" TO "organization_id";
ALTER TABLE "organization_members" RENAME COLUMN "userId" TO "user_id";
ALTER TABLE "organization_members" RENAME COLUMN "createdAt" TO "created_at";

-- Convert creation timestamp to timestamptz, preserving the stored UTC time.
ALTER TABLE "organization_members" ALTER COLUMN "created_at" DROP DEFAULT;
ALTER TABLE "organization_members"
  ALTER COLUMN "created_at" TYPE TIMESTAMPTZ(3)
  USING "created_at" AT TIME ZONE 'UTC';
ALTER TABLE "organization_members" ALTER COLUMN "created_at" SET DEFAULT CURRENT_TIMESTAMP;

-- Add membership identity and lifecycle fields.
ALTER TABLE "organization_members" ADD COLUMN "id" UUID;
UPDATE "organization_members" SET "id" = gen_random_uuid();
ALTER TABLE "organization_members" ALTER COLUMN "id" SET NOT NULL;

ALTER TABLE "organization_members"
  ADD COLUMN "status" "member_status" NOT NULL DEFAULT 'ACTIVE';

ALTER TABLE "organization_members" ADD COLUMN "joined_at" TIMESTAMPTZ(3);
UPDATE "organization_members" SET "joined_at" = "created_at";
ALTER TABLE "organization_members" ALTER COLUMN "joined_at" SET NOT NULL;
ALTER TABLE "organization_members" ALTER COLUMN "joined_at" SET DEFAULT CURRENT_TIMESTAMP;

ALTER TABLE "organization_members" ADD COLUMN "updated_at" TIMESTAMPTZ(3);
UPDATE "organization_members" SET "updated_at" = "created_at";
ALTER TABLE "organization_members" ALTER COLUMN "updated_at" SET NOT NULL;

-- Replace the composite primary key while preserving one membership per user/org.
ALTER TABLE "organization_members" DROP CONSTRAINT "OrganizationMember_pkey";
ALTER TABLE "organization_members"
  ADD CONSTRAINT "organization_members_pkey" PRIMARY KEY ("id");
ALTER TABLE "organization_members"
  ADD CONSTRAINT "organization_members_organization_id_user_id_key"
  UNIQUE ("organization_id", "user_id");

-- Rename existing indexes and foreign keys to match the mapped table/columns.
ALTER INDEX "OrganizationMember_userId_idx" RENAME TO "organization_members_user_id_idx";
ALTER TABLE "organization_members"
  RENAME CONSTRAINT "OrganizationMember_organizationId_fkey"
  TO "organization_members_organization_id_fkey";
ALTER TABLE "organization_members"
  RENAME CONSTRAINT "OrganizationMember_userId_fkey"
  TO "organization_members_user_id_fkey";
