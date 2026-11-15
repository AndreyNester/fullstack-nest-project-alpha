import { BadRequestException, ConflictException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { AuthService } from '../src/auth/auth.service';
import { PrismaService } from '../src/prisma/prisma.service';

describe('AuthService without a database', () => {
	const password = 'Example pass 123';
	const profile = {
		id: 'user-id',
		email: 'user@example.com',
		name: 'Example',
		createdAt: new Date('2026-01-01'),
	};
	let hash: string;
	let service: AuthService;
	const tx = {
		project: { count: jest.fn() },
		document: { count: jest.fn() },
		workspaceMember: { deleteMany: jest.fn() },
		user: { delete: jest.fn() },
	};
	const prisma = {
		user: { findUnique: jest.fn(), create: jest.fn() },
		$transaction: jest.fn(),
	};
	const jwt = { sign: jest.fn() };
	const registration = {
		email: profile.email,
		name: profile.name,
		password,
		passwordConfirmation: password,
	};

	beforeAll(async () => {
		hash = await bcrypt.hash(password, 4);
	});

	beforeEach(() => {
		jest.resetAllMocks();
		prisma.user.findUnique.mockResolvedValue({ ...profile, password: hash });
		prisma.user.create.mockResolvedValue(profile);
		prisma.$transaction.mockImplementation(async (callback) => callback(tx));
		tx.project.count.mockResolvedValue(0);
		tx.document.count.mockResolvedValue(0);
		jwt.sign.mockReturnValue('test-token');
		service = new AuthService(prisma as unknown as PrismaService, jwt as unknown as JwtService);
	});

	it('logs in using the stored bcrypt hash and returns public fields only', async () => {
		const result = await service.login({ email: profile.email, password });
		expect(result.user).toEqual({ id: profile.id, email: profile.email, name: profile.name });
		expect(typeof result.accessToken).toBe('string');
		expect(jwt.sign).toHaveBeenCalledWith({ sub: profile.id, email: profile.email });
	});

	it.each(['wrong password', 'unknown email'])('rejects %s with the same 401', async (scenario) => {
		if (scenario === 'unknown email') prisma.user.findUnique.mockResolvedValue(null);
		let failure: unknown;
		try {
			await service.login({ email: profile.email, password: 'wrong value' });
		} catch (error) {
			failure = error;
		}
		expect(failure instanceof UnauthorizedException).toBe(true);
		expect((failure as UnauthorizedException).message).toBe('Invalid credentials');
		expect(jwt.sign).not.toHaveBeenCalled();
	});

	it('registers with a bcrypt hash, explicitly allowed data and a public response', async () => {
		prisma.user.findUnique.mockResolvedValue(null);
		const result = await service.createUser({
			...registration,
			ignored: true,
		} as typeof registration);
		const query = prisma.user.create.mock.calls[0][0];
		expect(await bcrypt.compare(password, query.data.password)).toBe(true);
		expect(query.data.password === password).toBe(false);
		expect(Object.keys(query.data).sort()).toEqual(['email', 'name', 'password']);
		expect(query.select).toEqual({ id: true, email: true, name: true, createdAt: true });
		expect(result).toEqual(profile);
	});

	it('rejects mismatched confirmation before creating a user', async () => {
		await expect(
			service.createUser({ ...registration, passwordConfirmation: 'different value' }),
		).rejects.toBeInstanceOf(BadRequestException);
		expect(prisma.user.create).not.toHaveBeenCalled();
	});

	it('rejects an occupied email', async () => {
		await expect(service.createUser(registration)).rejects.toBeInstanceOf(ConflictException);
		expect(prisma.user.create).not.toHaveBeenCalled();
	});

	it('handles a concurrent registration for the same email', async () => {
		prisma.user.findUnique.mockResolvedValue(null);
		prisma.user.create.mockRejectedValue(
			Object.assign(new Error('Unique constraint'), { code: 'P2002' }),
		);
		await expect(service.createUser(registration)).rejects.toBeInstanceOf(ConflictException);
	});

	it('selects only public fields for the current user', async () => {
		prisma.user.findUnique.mockResolvedValue(profile);
		expect(await service.me(profile.id)).toEqual(profile);
		expect(prisma.user.findUnique).toHaveBeenCalledWith({
			where: { id: profile.id },
			select: { id: true, email: true, name: true, createdAt: true },
		});
	});

	it.each(['wrong password', 'missing user'])('refuses deletion with %s', async (scenario) => {
		if (scenario === 'missing user') prisma.user.findUnique.mockResolvedValue(null);
		await expect(
			service.deleteAccount(profile.id, { currentPassword: 'wrong value' }),
		).rejects.toBeInstanceOf(UnauthorizedException);
		expect(prisma.$transaction).not.toHaveBeenCalled();
	});

	it.each(['project', 'document'] as const)(
		'refuses deletion when the user created a %s',
		async (resource) => {
			tx[resource].count.mockResolvedValue(1);
			await expect(
				service.deleteAccount(profile.id, { currentPassword: password }),
			).rejects.toBeInstanceOf(ConflictException);
			expect(tx.workspaceMember.deleteMany).not.toHaveBeenCalled();
			expect(tx.user.delete).not.toHaveBeenCalled();
		},
	);

	it('deletes memberships and the account through the transaction client', async () => {
		expect(await service.deleteAccount(profile.id, { currentPassword: password })).toEqual({
			message: 'Account deleted successfully',
		});
		expect(prisma.$transaction).toHaveBeenCalledTimes(1);
		expect(tx.project.count).toHaveBeenCalledWith({ where: { createdById: profile.id } });
		expect(tx.document.count).toHaveBeenCalledWith({ where: { authorId: profile.id } });
		expect(tx.workspaceMember.deleteMany).toHaveBeenCalledWith({ where: { userId: profile.id } });
		expect(tx.user.delete).toHaveBeenCalledWith({ where: { id: profile.id } });
	});

	it('returns conflict when a new resource prevents deletion at the foreign key', async () => {
		tx.user.delete.mockRejectedValue(Object.assign(new Error('Foreign key'), { code: 'P2003' }));
		await expect(
			service.deleteAccount(profile.id, { currentPassword: password }),
		).rejects.toBeInstanceOf(ConflictException);
	});

	it('propagates transaction failure instead of returning success', async () => {
		tx.user.delete.mockRejectedValue(new Error('Database unavailable'));
		await expect(service.deleteAccount(profile.id, { currentPassword: password })).rejects.toThrow(
			'Database unavailable',
		);
	});
});
