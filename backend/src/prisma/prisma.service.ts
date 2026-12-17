import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';

@Injectable()
export class PrismaService
	extends PrismaClient<Prisma.PrismaClientOptions, 'query'>
	implements OnModuleInit, OnModuleDestroy
{
	constructor() {
		const logQueries = process.env.LOG_PRISMA_QUERIES === '1';

		super({
			log: logQueries ? [{ emit: 'event', level: 'query' }] : [],
		});

		if (logQueries) {
			this.$on('query', ({ query }) => {
				console.log(`[prisma:query] ${query.replace(/\s+/g, ' ').trim()}`);
			});
		}
	}

	async onModuleInit() {
		await this.$connect();
	}

	async onModuleDestroy() {
		await this.$disconnect();
	}
}
