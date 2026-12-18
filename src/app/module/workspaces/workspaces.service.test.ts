import { beforeEach, describe, expect, it, vi } from "vitest";
import {
	MemberStatus,
	OrganizationRole,
	WorkspaceType,
} from "../../../generated/prisma/client";
import { listWorkspaces } from "./workspaces.service";

const prismaMock = vi.hoisted(() => ({
	organization: { findUnique: vi.fn() },
	organizationMember: { findUnique: vi.fn() },
	workspace: { findMany: vi.fn() },
}));

vi.mock("../../lib/prisma", () => ({
	default: prismaMock,
}));

describe("listWorkspaces", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		prismaMock.organization.findUnique.mockResolvedValue({ id: "org_1" });
		prismaMock.workspace.findMany.mockResolvedValue([]);
	});

	it("returns all organization workspaces for an organization admin", async () => {
		prismaMock.organizationMember.findUnique.mockResolvedValue({
			role: OrganizationRole.ORG_ADMIN,
			status: MemberStatus.ACTIVE,
		});

		await listWorkspaces({ organizationId: "org_1" }, "user_1");

		expect(prismaMock.workspace.findMany).toHaveBeenCalledWith(
			expect.objectContaining({
				where: { organizationId: "org_1" },
			}),
		);
	});

	it("limits non-admins to assigned internal and client workspaces", async () => {
		prismaMock.organizationMember.findUnique.mockResolvedValue({
			role: OrganizationRole.ORG_MEMBER,
			status: MemberStatus.ACTIVE,
		});

		await listWorkspaces({ organizationId: "org_1" }, "user_1");

		expect(prismaMock.workspace.findMany).toHaveBeenCalledWith(
			expect.objectContaining({
				where: {
					organizationId: "org_1",
					OR: [
						{
							type: WorkspaceType.INTERNAL,
							members: { some: { userId: "user_1" } },
						},
						{
							type: WorkspaceType.CLIENT,
							clients: { some: { userId: "user_1" } },
						},
					],
				},
			}),
		);
	});

	it("does not grant organization workspaces to inactive members", async () => {
		prismaMock.organizationMember.findUnique.mockResolvedValue({
			role: OrganizationRole.ORG_ADMIN,
			status: MemberStatus.SUSPENDED,
		});

		await listWorkspaces({ organizationId: "org_1" }, "user_1");

		expect(prismaMock.workspace.findMany).toHaveBeenCalledWith(
			expect.objectContaining({
				where: {
					organizationId: "org_1",
					OR: [
						{
							type: WorkspaceType.CLIENT,
							clients: { some: { userId: "user_1" } },
						},
					],
				},
			}),
		);
	});
});
