import { BadRequestException, Injectable } from '@nestjs/common';
import { AccessPolicyService } from '../access/access-policy.service';
import { PrismaService } from '../prisma/prisma.service';
import { CreateDocumentDto } from './dto/create-document.dto';
import { UpdateDocumentDto } from './dto/update-document.dto';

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

	async create(projectId: string, userId: string, data: CreateDocumentDto) {
		const { title, content } = data;
		const project = await this.accessPolicyService.requireProject(
			userId,
			projectId,
			'create',
			'document',
		);

		return this.prisma.document.create({
			data: {
				title,
				content,
				projectId: project.id,
				authorId: userId,
			},
		});
	}

	async update(documentId: string, userId: string, data: UpdateDocumentDto) {
		const document = await this.accessPolicyService.requireDocument(userId, documentId, 'update');

		const { title, content } = data;
		if (title === undefined && content === undefined) {
			throw new BadRequestException('At least one field is required');
		}
		return this.prisma.document.update({
			where: {
				id: document.id,
			},
			data: {
				title,
				content,
			},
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

	async archiveDocument(userId: string, documentId: string) {
		await this.accessPolicyService.requireDocument(userId, documentId, 'archive');
		return this.prisma.document.update({
			where: {
				id: documentId,
			},
			data: {
				status: 'ARCHIVED',
			},
		});
	}
}
