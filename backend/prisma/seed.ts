import { DocumentStatus, PrismaClient, ProjectStatus, WorkspaceRole } from '@prisma/client';
import * as bcrypt from 'bcrypt';

const seedPassword = 'password123';
const seedUsers = [
	{ email: 'admin@example.com', name: 'Admin User', role: WorkspaceRole.OWNER },
	{ email: 'member@example.com', name: 'Member User', role: WorkspaceRole.MEMBER },
	{ email: 'viewer@example.com', name: 'Viewer User', role: WorkspaceRole.VIEWER },
	{ email: 'other@example.com', name: 'Other User', role: null },
] as const;

export async function seedDatabase(prisma: PrismaClient) {
	const existingUsers = await prisma.user.count();
	const bcryptRounds = Number(process.env.BCRYPT_ROUNDS ?? 12);
	if (!Number.isInteger(bcryptRounds) || bcryptRounds < 4 || bcryptRounds > 31) {
		throw new Error('BCRYPT_ROUNDS must be an integer between 4 and 31');
	}

	const existingSeedUsers = await prisma.user.findMany({
		where: { email: { in: seedUsers.map(({ email }) => email) } },
		select: { id: true, password: true },
	});
	const usersWithInvalidPasswords = (
		await Promise.all(
			existingSeedUsers.map(async (user) => ({
				id: user.id,
				passwordMatches: await bcrypt.compare(seedPassword, user.password).catch(() => false),
			})),
		)
	).filter((user) => !user.passwordMatches);

	if (usersWithInvalidPasswords.length > 0) {
		const passwordHash = await bcrypt.hash(seedPassword, bcryptRounds);
		await prisma.user.updateMany({
			where: { id: { in: usersWithInvalidPasswords.map(({ id }) => id) } },
			data: { password: passwordHash },
		});
		console.log(`Seed repaired ${usersWithInvalidPasswords.length} demo user password(s)`);
	}

	if (existingUsers > 0) {
		console.log(`Seed skipped: database already contains ${existingUsers} user(s)`);
		return;
	}

	const passwordHash = await bcrypt.hash(seedPassword, bcryptRounds);
	const members = [];

	for (const { email, name, role } of seedUsers) {
		const user = await prisma.user.upsert({
			where: { email },
			update: { password: passwordHash },
			create: { email, name, password: passwordHash },
		});
		if (role !== null) {
			members.push({ userId: user.id, role });
		}
	}

	const contributors = members.filter(({ role }) => role !== WorkspaceRole.VIEWER);

	for (let workspaceIndex = 0; workspaceIndex < 3; workspaceIndex++) {
		const workspace = await prisma.workspace.upsert({
			where: {
				id: `seed-workspace-${workspaceIndex + 1}`,
			},
			update: {},
			create: {
				id: `seed-workspace-${workspaceIndex + 1}`,
				name: `Workspace ${String.fromCharCode(65 + workspaceIndex)}`,
			},
		});

		for (const { userId, role } of members) {
			await prisma.workspaceMember.upsert({
				where: {
					userId_workspaceId: {
						userId,
						workspaceId: workspace.id,
					},
				},
				update: { role },
				create: {
					userId,
					workspaceId: workspace.id,
					role,
				},
			});
		}

		for (let projectIndex = 0; projectIndex < 40; projectIndex++) {
			const project = await prisma.project.upsert({
				where: {
					id: `seed-project-${workspaceIndex}-${projectIndex}`,
				},
				update: {},
				create: {
					id: `seed-project-${workspaceIndex}-${projectIndex}`,
					workspaceId: workspace.id,
					name: `${['Backend Platform', 'Product Knowledge', 'Internal Documentation'][projectIndex % 3]} ${projectIndex + 1}`,
					description: 'Учебный production-like проект',
					status: projectIndex % 9 === 0 ? ProjectStatus.ARCHIVED : ProjectStatus.ACTIVE,
					createdById: contributors[(projectIndex + workspaceIndex) % contributors.length].userId,
				},
			});

			for (let documentIndex = 0; documentIndex < 30; documentIndex++) {
				await prisma.document.upsert({
					where: {
						id: `seed-document-${workspaceIndex}-${projectIndex}-${documentIndex}`,
					},
					update: {},
					create: {
						id: `seed-document-${workspaceIndex}-${projectIndex}-${documentIndex}`,
						projectId: project.id,
						authorId: contributors[(documentIndex + projectIndex) % contributors.length].userId,
						title: `Document ${documentIndex + 1}: API and architecture`,
						content:
							`Учебный документ ${documentIndex + 1}. Архитектура, API, database migrations and deployment notes. `.repeat(
								(documentIndex % 4) + 1,
							),
						status: [DocumentStatus.DRAFT, DocumentStatus.ACTIVE, DocumentStatus.ARCHIVED][
							documentIndex % 3
						],
					},
				});
			}
		}
	}

	console.log('Seed completed');
}

async function main() {
	const prisma = new PrismaClient();
	try {
		await seedDatabase(prisma);
	} finally {
		await prisma.$disconnect();
	}
}

if (require.main === module) {
	void main();
}
