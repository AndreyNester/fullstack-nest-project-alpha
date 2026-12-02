import { BadRequestException, Injectable } from '@nestjs/common';
import { AccessPolicyService } from '../access/access-policy.service';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class WorkspacesService {
	constructor(
		private readonly prisma: PrismaService,
		private readonly accessPolicyService: AccessPolicyService,
	) {}
	async createWorkspace(name: string, userId: string) {
		return await this.prisma.workspace.create({
			data: {
				name,
				members: {
					create: { userId, role: 'OWNER' },
				},
			},
		});
	}

	async updateWorkspace(userId: string, workspaceId: string, name?: string) {
		await this.accessPolicyService.requireWorkspace(userId, workspaceId, 'update', 'workspace');
		if (name === undefined) {
			throw new BadRequestException('At least one field is required');
		}

		return await this.prisma.workspace.update({
			where: {
				id: workspaceId,
			},
			data: {
				name,
			},
		});
	}

	async getList(userId: string) {
		return this.prisma.workspace.findMany({
			where: { members: { some: { userId } } },
		});
	}

	async getWorkspaceById(userId: string, workspaceId: string) {
		const workspace = await this.accessPolicyService.requireWorkspace(
			userId,
			workspaceId,
			'view',
			'workspace',
		);

		return workspace;
	}

	async archiveWorkspace(userId: string, workspaceId: string) {
		await this.accessPolicyService.requireWorkspace(userId, workspaceId, 'archive', 'workspace');
		return this.prisma.workspace.update({
			where: {
				id: workspaceId,
			},
			data: {
				status: 'ARCHIVED',
			},
		});
	}

	async deleteWorkspace(userId: string, workspaceId: string) {
		await this.accessPolicyService.requireWorkspace(userId, workspaceId, 'delete', 'workspace');
		return this.prisma.workspace.delete({
			where: {
				id: workspaceId,
			},
		});
	}
}
