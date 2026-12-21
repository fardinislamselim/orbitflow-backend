ALTER TABLE "organization_members"
  DROP CONSTRAINT IF EXISTS "organization_members_organization_id_fkey";
ALTER TABLE "organization_members"
  DROP CONSTRAINT IF EXISTS "organization_members_user_id_fkey";

ALTER TABLE "organization_members"
  ALTER COLUMN "organization_id" TYPE UUID
  USING "organization_id"::UUID;
ALTER TABLE "organization_members"
  ALTER COLUMN "user_id" TYPE UUID
  USING "user_id"::UUID;

ALTER TABLE "organization_members"
  ADD CONSTRAINT "organization_members_organization_id_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "organization_members"
  ADD CONSTRAINT "organization_members_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
