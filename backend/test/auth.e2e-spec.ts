import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { createAppValidationPipe } from '../src/validation.pipe';

interface Account {
	id: string;
	email: string;
	token: string;
}

// This suite writes fixtures and runs seed. Use a dedicated database only.
describe('Auth and projects (e2e, dedicated test database)', () => {
	let app: INestApplication;
	let prisma: PrismaService;
	const password = ' TestPassword123 ';
	const userIds: string[] = [];
	const workspaceIds: string[] = [];
	const runId = randomUUID();
	let sequence = 0;
	const email = () => `e2e-${runId}-${sequence++}@example.com`;
	const server = () => app.getHttpServer();

	beforeAll(async () => {
		const databaseUrl = process.env.DATABASE_URL;
		if (!databaseUrl || !/(?:^|[_-])test(?:[_-]|$)/i.test(new URL(databaseUrl).pathname.slice(1))) {
			throw new Error(
				'E2E requires DATABASE_URL pointing to a dedicated database with test in its name',
			);
		}
		const moduleFixture = await Test.createTestingModule({ imports: [AppModule] }).compile();
		app = moduleFixture.createNestApplication({ logger: false });
		app.useGlobalPipes(createAppValidationPipe());
		await app.init();
		prisma = app.get(PrismaService);
	});

	afterAll(async () => {
		try {
			if (prisma) {
				await prisma.workspace.deleteMany({ where: { id: { in: workspaceIds } } });
				await prisma.user.deleteMany({ where: { id: { in: userIds } } });
			}
		} finally {
			if (app) await app.close();
		}
	});

	async function account(): Promise<Account> {
		const address = email();
		const registered = await request(server())
			.post('/auth/register')
			.send({
				email: address,
				name: 'Test User',
				password,
				passwordConfirmation: password,
			})
			.expect(201);
		userIds.push(registered.body.id);
		const loggedIn = await request(server())
			.post('/auth/login')
			.send({ email: address, password })
			.expect(200);
		return { id: registered.body.id, email: address, token: loggedIn.body.accessToken };
	}

	async function workspace(user: Account) {
		const created = await prisma.workspace.create({ data: { name: `E2E ${runId}` } });
		workspaceIds.push(created.id);
		await prisma.workspaceMember.create({
			data: { userId: user.id, workspaceId: created.id, role: 'OWNER' },
		});
		return created;
	}

	async function project(user: Account, workspaceId: string) {
		const res = await request(server())
			.post(`/workspaces/${workspaceId}/projects`)
			.auth(user.token, { type: 'bearer' })
			.send({ name: 'Project' })
			.expect(201);
		return res.body as { id: string };
	}

	it('registers, normalizes input, stores a bcrypt hash and logs in', async () => {
		const address = email();
		const res = await request(server())
			.post('/auth/register')
			.send({
				email: `  ${address.toUpperCase()}  `,
				name: '  Test User  ',
				password,
				passwordConfirmation: password,
				ignored: 'value',
			})
			.expect(201);
		userIds.push(res.body.id);
		expect(Object.keys(res.body).sort()).toEqual(['createdAt', 'email', 'id', 'name']);
		expect(res.body).toMatchObject({
			email: address,
			name: 'Test User',
			createdAt: expect.any(String),
		});
		const saved = await prisma.user.findUniqueOrThrow({ where: { id: res.body.id } });
		expect(saved.password === password).toBe(false);
		expect(await bcrypt.compare(password, saved.password)).toBe(true);
		const login = await request(server())
			.post('/auth/login')
			.send({ email: ` ${address.toUpperCase()} `, password, ignored: true })
			.expect(200);
		expect(typeof login.body.accessToken).toBe('string');
		expect(Object.keys(login.body).sort()).toEqual(['accessToken', 'user']);
		expect(Object.keys(login.body.user).sort()).toEqual(['email', 'id', 'name']);
		expect(login.body.user.email).toBe(address);
	});

	it('rejects confirmation mismatch and leaves no user record', async () => {
		const address = email();
		await request(server())
			.post('/auth/register')
			.send({
				email: address,
				name: 'Test User',
				password,
				passwordConfirmation: 'DifferentPassword',
			})
			.expect(400);
		expect(await prisma.user.count({ where: { email: address } })).toBe(0);
	});

	it('returns 409 for an occupied normalized email', async () => {
		const user = await account();
		await request(server())
			.post('/auth/register')
			.send({
				email: ` ${user.email.toUpperCase()} `,
				name: 'Another User',
				password,
				passwordConfirmation: password,
			})
			.expect(409);
		expect(await prisma.user.count({ where: { email: user.email } })).toBe(1);
	});

	it.each([
		{ email: 'invalid' },
		{ name: ' ' },
		{ name: 'x'.repeat(101) },
		{ password: 'short' },
		{ passwordConfirmation: 'x'.repeat(73) },
	])('rejects invalid registration input', async (invalid) => {
		await request(server())
			.post('/auth/register')
			.send({
				email: email(),
				name: 'Test User',
				password,
				passwordConfirmation: password,
				...invalid,
			})
			.expect(400);
	});

	it('returns identical 401 responses for a wrong password and unknown email', async () => {
		const user = await account();
		const wrong = await request(server())
			.post('/auth/login')
			.send({ email: user.email, password: 'WrongPassword' })
			.expect(401);
		const unknown = await request(server())
			.post('/auth/login')
			.send({ email: email(), password })
			.expect(401);
		expect(wrong.body).toEqual(unknown.body);
		expect(wrong.body.message).toBe('Invalid credentials');
	});

	it.each([undefined, { email: 'invalid', password }, { email: 'user@example.com', password: '' }])(
		'rejects invalid login input',
		async (body) => {
			await request(server()).post('/auth/login').send(body).expect(400);
		},
	);

	it('returns public profile fields with a JWT', async () => {
		const user = await account();
		const res = await request(server())
			.get('/auth/me')
			.auth(user.token, { type: 'bearer' })
			.expect(200);
		expect(Object.keys(res.body).sort()).toEqual(['createdAt', 'email', 'id', 'name']);
		expect(res.body).toMatchObject({ id: user.id, email: user.email });
	});

	it('rejects missing, invalid, expired and incorrectly signed JWTs', async () => {
		const user = await account();
		await request(server()).get('/auth/me').expect(401);
		const jwt = app.get(JwtService);
		for (const token of [
			'not-a-jwt',
			jwt.sign({ sub: user.id, email: user.email }, { expiresIn: -1 }),
			jwt.sign({ sub: user.id, email: user.email }, { secret: randomUUID() }),
		]) {
			await request(server()).get('/auth/me').auth(token, { type: 'bearer' }).expect(401);
		}
	});

	it('creates in the URL workspace and ignores injected service fields', async () => {
		const user = await account();
		const ws = await workspace(user);
		const injectedDate = '2000-01-01T00:00:00.000Z';
		const res = await request(server())
			.post(`/workspaces/${ws.id}/projects`)
			.auth(user.token, { type: 'bearer' })
			.send({
				name: '  Project  ',
				description: 'Description',
				workspaceId: 'other',
				createdById: 'other',
				status: 'ARCHIVED',
				createdAt: injectedDate,
				updatedAt: injectedDate,
			})
			.expect(201);
		expect(res.body).toMatchObject({
			name: 'Project',
			description: 'Description',
			workspaceId: ws.id,
			createdById: user.id,
			status: 'ACTIVE',
		});
		const saved = await prisma.project.findUniqueOrThrow({ where: { id: res.body.id } });
		expect(saved.createdAt.toISOString() === injectedDate).toBe(false);
		expect(saved.updatedAt.toISOString() === injectedDate).toBe(false);
		await request(server())
			.post('/projects')
			.auth(user.token, { type: 'bearer' })
			.send({ name: 'Old route' })
			.expect(404);
	});

	it('returns 404 for a workspace without membership, even with access elsewhere', async () => {
		const owner = await account();
		const outsider = await account();
		const ws = await workspace(owner);
		await workspace(outsider);
		await request(server())
			.post(`/workspaces/${ws.id}/projects`)
			.auth(outsider.token, { type: 'bearer' })
			.send({ name: 'Denied' })
			.expect(404);
		await request(server())
			.post(`/workspaces/${randomUUID()}/projects`)
			.auth(owner.token, { type: 'bearer' })
			.send({ name: 'Missing' })
			.expect(404);
		expect(await prisma.project.count({ where: { workspaceId: ws.id } })).toBe(0);
	});

	it('requires JWT on project routes', async () => {
		await request(server()).get('/projects').expect(401);
		await request(server())
			.post('/workspaces/missing/projects')
			.send({ name: 'Project' })
			.expect(401);
	});

	it('updates permitted fields and rejects an empty or stripped PATCH', async () => {
		const user = await account();
		const ws = await workspace(user);
		const p = await project(user, ws.id);
		for (const body of [{}, { status: 'ARCHIVED', workspaceId: 'other' }]) {
			const res = await request(server())
				.patch(`/projects/${p.id}`)
				.auth(user.token, { type: 'bearer' })
				.send(body)
				.expect(400);
			expect(res.body.message).toBe('At least one field is required');
		}
		const res = await request(server())
			.patch(`/projects/${p.id}`)
			.auth(user.token, { type: 'bearer' })
			.send({
				name: '  Renamed  ',
				description: '',
				createdById: 'other',
				workspaceId: 'other',
				status: 'ARCHIVED',
			})
			.expect(200);
		expect(res.body).toMatchObject({
			name: 'Renamed',
			description: '',
			createdById: user.id,
			workspaceId: ws.id,
			status: 'ACTIVE',
		});
		await request(server())
			.patch(`/projects/${p.id}`)
			.auth(user.token, { type: 'bearer' })
			.send({ name: ' ' })
			.expect(400);
	});

	it('preserves project/document operations and workspace isolation', async () => {
		const owner = await account();
		const outsider = await account();
		const ws = await workspace(owner);
		const p = await project(owner, ws.id);
		const auth = { type: 'bearer' as const };
		const doc = await request(server())
			.post(`/projects/${p.id}/documents`)
			.auth(owner.token, auth)
			.send({ title: 'Document', content: 'Text' })
			.expect(201);
		const docs = await request(server())
			.get(`/projects/${p.id}/documents`)
			.auth(owner.token, auth)
			.expect(200);
		expect(docs.body[0]).toMatchObject({ id: doc.body.id, author: { name: 'Test User' } });
		const detail = await request(server())
			.get(`/projects/${p.id}`)
			.auth(owner.token, auth)
			.expect(200);
		expect(detail.body.documents[0]).toMatchObject({
			id: doc.body.id,
			author: { name: 'Test User' },
		});
		const list = await request(server()).get('/projects').auth(owner.token, auth).expect(200);
		expect(list.body.find((item: { id: string }) => item.id === p.id)).toMatchObject({
			_count: { documents: 1 },
			createdBy: { name: 'Test User' },
		});
		const foreignList = await request(server())
			.get('/projects')
			.auth(outsider.token, auth)
			.expect(200);
		expect(foreignList.body.some((item: { id: string }) => item.id === p.id)).toBe(false);
		for (const path of [
			`/projects/${p.id}`,
			`/projects/${p.id}/documents`,
			`/documents/${doc.body.id}`,
		]) {
			await request(server()).get(path).auth(outsider.token, auth).expect(404);
		}
		await request(server())
			.patch(`/projects/${p.id}`)
			.auth(outsider.token, auth)
			.send({ name: 'Denied' })
			.expect(404);
		await request(server()).delete(`/projects/${p.id}`).auth(outsider.token, auth).expect(404);
		await request(server())
			.post(`/projects/${p.id}/documents`)
			.auth(outsider.token, auth)
			.send({ title: 'Denied', content: 'Denied' })
			.expect(404);
		await request(server())
			.patch(`/documents/${doc.body.id}`)
			.auth(outsider.token, auth)
			.send({ title: 'Denied' })
			.expect(404);
		await request(server())
			.delete(`/documents/${doc.body.id}`)
			.auth(outsider.token, auth)
			.expect(404);
		await request(server()).get(`/documents/${doc.body.id}`).auth(owner.token, auth).expect(200);
		const updated = await request(server())
			.patch(`/documents/${doc.body.id}`)
			.auth(owner.token, auth)
			.send({ title: 'Updated' })
			.expect(200);
		expect(updated.body.title).toBe('Updated');
		await request(server()).delete(`/documents/${doc.body.id}`).auth(owner.token, auth).expect(200);
		await request(server()).delete(`/projects/${p.id}`).auth(owner.token, auth).expect(200);
		await request(server()).get(`/projects/${p.id}`).auth(owner.token, auth).expect(404);
	});

	it.each(['project', 'document'])(
		'blocks account deletion with a created %s',
		async (resource) => {
			const owner = await account();
			const author = resource === 'project' ? owner : await account();
			const ws = await workspace(owner);
			const p = await project(owner, ws.id);
			if (resource === 'document') {
				await prisma.workspaceMember.create({
					data: { userId: author.id, workspaceId: ws.id, role: 'MEMBER' },
				});
				await request(server())
					.post(`/projects/${p.id}/documents`)
					.auth(author.token, { type: 'bearer' })
					.send({ title: 'Authored', content: 'Text' })
					.expect(201);
			}
			await request(server())
				.delete('/auth/me')
				.auth(author.token, { type: 'bearer' })
				.send({ currentPassword: password })
				.expect(409);
			expect(await prisma.user.count({ where: { id: author.id } })).toBe(1);
			expect(await prisma.workspaceMember.count({ where: { userId: author.id } })).toBe(1);
		},
	);

	it('requires JWT and a valid current password for deletion', async () => {
		const user = await account();
		await request(server()).delete('/auth/me').send({ currentPassword: password }).expect(401);
		await request(server())
			.delete('/auth/me')
			.auth(user.token, { type: 'bearer' })
			.send({ currentPassword: '' })
			.expect(400);
		await request(server())
			.delete('/auth/me')
			.auth(user.token, { type: 'bearer' })
			.send({ currentPassword: 'WrongPassword' })
			.expect(401);
		expect(await prisma.user.count({ where: { id: user.id } })).toBe(1);
	});

	it('deletes an account without resources together with memberships', async () => {
		const user = await account();
		await workspace(user);
		const res = await request(server())
			.delete('/auth/me')
			.auth(user.token, { type: 'bearer' })
			.send({ currentPassword: password, userId: 'ignored' })
			.expect(200);
		expect(res.body).toEqual({ message: 'Account deleted successfully' });
		expect(await prisma.user.count({ where: { id: user.id } })).toBe(0);
		expect(await prisma.workspaceMember.count({ where: { userId: user.id } })).toBe(0);
		await request(server()).post('/auth/login').send({ email: user.email, password }).expect(401);
	});

	it('upgrades a legacy demo password, preserves demo login and avoids duplicates on repeated seed', async () => {
		const demo = { email: 'admin@example.com', password: 'password123' };
		await prisma.user.upsert({
			where: { email: demo.email },
			update: { password: demo.password },
			create: { ...demo, name: 'Admin User' },
		});
		const seed = () => {
			try {
				execFileSync(process.execPath, [require.resolve('ts-node/dist/bin.js'), 'prisma/seed.ts'], {
					cwd: process.cwd(),
					env: process.env,
					stdio: 'pipe',
					timeout: 120000,
				});
			} catch {
				throw new Error('Seed failed on the dedicated test database');
			}
		};
		seed();
		const saved = await prisma.user.findUniqueOrThrow({ where: { email: demo.email } });
		expect(await bcrypt.compare(demo.password, saved.password)).toBe(true);
		const counts = async () =>
			Promise.all([
				prisma.user.count(),
				prisma.workspace.count(),
				prisma.workspaceMember.count(),
				prisma.project.count(),
				prisma.document.count(),
			]);
		const before = await counts();
		seed();
		expect(await counts()).toEqual(before);
		const demoEmails = [
			'admin@example.com',
			'member@example.com',
			'viewer@example.com',
			'other@example.com',
		];
		expect(await prisma.user.count({ where: { email: { in: demoEmails } } })).toBe(4);
		for (const address of demoEmails) {
			const user = await prisma.user.findUniqueOrThrow({ where: { email: address } });
			expect(await bcrypt.compare(demo.password, user.password)).toBe(true);
			await request(server())
				.post('/auth/login')
				.send({ email: address, password: demo.password })
				.expect(200);
		}
	}, 180000);
});
