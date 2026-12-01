import { Injectable } from '@nestjs/common';
import { AccessPolicyService } from '../access/access-policy.service';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class DocumentsService {
	constructor(
		private prisma: PrismaService,
		private readonly accessPolicyService: AccessPolicyService,
	) {}

	async list(projectId: string, userId: string) {
		const project = await this.accessPolicyService.requireProject(
			userId,
			projectId,
			'view',
			'document',
		);

		return this.prisma.document.findMany({
			where: {
				projectId: project.id,
			},
			include: {
				author: {
					select: {
						name: true,
					},
				},
			},
			orderBy: {
				updatedAt: 'desc',
			},
		});
	}

	async get(documentId: string, userId: string) {
		const document = await this.accessPolicyService.requireDocument(userId, documentId, 'view');

		return this.prisma.document.findUnique({
			where: {
				id: document.id,
			},
			include: {
				author: {
					select: {
						name: true,
					},
				},
				project: true,
			},
		});
	}

	async create(projectId: string, userId: string, data: any) {
		const project = await this.accessPolicyService.requireProject(
			userId,
			projectId,
			'create',
			'document',
		);

		return this.prisma.document.create({
			data: {
				...data,
				projectId: project.id,
				authorId: userId,
			},
		});
	}

	async update(documentId: string, userId: string, data: any) {
		const document = await this.accessPolicyService.requireDocument(userId, documentId, 'update');

		return this.prisma.document.update({
			where: {
				id: document.id,
			},
			data,
		});
	}

	async remove(documentId: string, userId: string) {
		const document = await this.accessPolicyService.requireDocument(userId, documentId, 'delete');

		return this.prisma.document.delete({
			where: {
				id: document.id,
			},
		});
	}
}
