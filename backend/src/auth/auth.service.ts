import {
	BadRequestException,
	ConflictException,
	Injectable,
	UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { Prisma } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../prisma/prisma.service';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { DeleteAccountDto } from './dto/delete-account.dto';
import { getBcryptRounds } from './bcrypt-rounds';

@Injectable()
export class AuthService {
	private readonly bcryptRounds = getBcryptRounds();

	constructor(
		private readonly prisma: PrismaService,
		private readonly jwt: JwtService,
	) {}

	async login(dto: LoginDto) {
		const user = await this.prisma.user.findUnique({
			where: {
				email: dto.email,
			},
		});

		if (!user || !(await bcrypt.compare(dto.password, user.password))) {
			throw new UnauthorizedException('Invalid credentials');
		}

		return {
			accessToken: this.jwt.sign({
				sub: user.id,
				email: user.email,
			}),
			user: {
				id: user.id,
				email: user.email,
				name: user.name,
			},
		};
	}

	async me(id: string) {
		return this.prisma.user.findUnique({
			where: {
				id,
			},
			select: {
				id: true,
				email: true,
				name: true,
				createdAt: true,
			},
		});
	}

	async createUser(userData: RegisterDto) {
		const { email, password, passwordConfirmation, name } = userData;
		if (password !== passwordConfirmation) {
			throw new BadRequestException('Пароли не совпадают');
		}
		const existingUser = await this.prisma.user.findUnique({ where: { email } });

		if (existingUser) {
			throw new ConflictException('Email is already in use');
		}

		const hashedPassword = await bcrypt.hash(password, this.bcryptRounds);
		try {
			return await this.prisma.user.create({
				data: { email, name, password: hashedPassword },
				select: { id: true, email: true, name: true, createdAt: true },
			});
		} catch (error) {
			if (error instanceof Error && 'code' in error && error.code === 'P2002') {
				throw new ConflictException('Email is already in use');
			}
			throw error;
		}
	}

	async deleteAccount(userId: string, dto: DeleteAccountDto) {
		const user = await this.prisma.user.findUnique({ where: { id: userId } });
		if (!user || !(await bcrypt.compare(dto.currentPassword, user.password))) {
			throw new UnauthorizedException('Invalid credentials');
		}

		try {
			await this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
				const projects = await tx.project.count({ where: { createdById: userId } });
				const documents = await tx.document.count({ where: { authorId: userId } });
				if (projects > 0 || documents > 0) {
					throw new ConflictException('Account has created projects or documents');
				}

				await tx.workspaceMember.deleteMany({ where: { userId } });
				await tx.user.delete({ where: { id: userId } });
			});
		} catch (error) {
			if (error instanceof Error && 'code' in error && error.code === 'P2003') {
				throw new ConflictException('Account has created projects or documents');
			}
			throw error;
		}

		return { message: 'Account deleted successfully' };
	}
}
