import type { Prisma } from "@/generated/prisma/client";
import prisma from "./prisma";

/**
 * Runs a Prisma transaction with PostgreSQL `SET LOCAL app.current_org_id`
 * so Row Level Security (RLS) policies scope every query to `organizationId`.
 *
 * Use for tenant-scoped service operations after `tenantGuard` resolves `req.organizationId`.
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
