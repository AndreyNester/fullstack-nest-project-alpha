import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AuthModule } from './auth/auth.module';
import { DocumentsModule } from './documents/documents.module';
import { HealthController } from './health.controller';
import { PrismaService } from './prisma/prisma.service';
import { ProjectsModule } from './projects/projects.module';

@Module({
	imports: [
		ConfigModule.forRoot({
			isGlobal: true,
		}),
		AuthModule,
		ProjectsModule,
		DocumentsModule,
	],
	controllers: [HealthController],
	providers: [PrismaService],
})
export class AppModule {}
