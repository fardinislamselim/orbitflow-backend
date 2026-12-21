import type { Prisma } from "@/generated/prisma/client";
import prisma from "./prisma";

/**
 * AUDIT NOTE (Bug 33):
 * `withTenantContext` and `withBypassRls` are currently unused across application services.
 * Multi-tenant isolation is enforced at the application layer via `tenantGuard`, `rbacGuard`,
 * and explicit `organizationId` scoping in Prisma queries.
 * Because the app connects using the database table owner role (which bypasses non-forced RLS),
 * the `20261220215500_enable_rls` policies are not currently relied upon for isolation.
 * If a non-owner DB role is adopted in the future, wrap all tenant-scoped queries in
 * `withTenantContext` (and system/auth/SUPER_ADMIN queries in `withBypassRls`).
 */
export async function withTenantContext<T>(
  organizationId: string,
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.current_org_id', ${organizationId}, true)`;
    return fn(tx);
  });
}

/**
 * Runs a Prisma transaction with `SET LOCAL app.bypass_rls = 'true'`
 * for platform-level SUPER_ADMIN queries or pre-tenant auth/invitation flows.
 */
export async function withBypassRls<T>(
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.bypass_rls', 'true', true)`;
    return fn(tx);
  });
}
