import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class WorkspaceAccessPolicyService {
	constructor(private readonly prisma: PrismaService) {}

	async ensureDocumentAccess(id: string, userId: string) {
		const document = await this.prisma.document.findUnique({
			where: { id },
			include: { project: true },
		});
		if (!document) {
			throw new NotFoundException();
		}

		await this.ensureWorkspaceAccess(document.project.workspaceId, userId);

		return document;
	}

	async ensureProjectAccess(id: string, userId: string) {
		const project = await this.prisma.project.findUnique({ where: { id } });
		if (!project) {
			throw new NotFoundException();
		}

		await this.ensureWorkspaceAccess(project.workspaceId, userId);

		return project;
	}

	async ensureWorkspaceAccess(workspaceId: string, userId: string) {
		const membership = await this.prisma.workspaceMember.findUnique({
			where: { userId_workspaceId: { userId, workspaceId } },
		});
		if (!membership) {
			throw new NotFoundException();
		}
	}
}
