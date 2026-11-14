import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { ProjectsController } from './projects.controller';
import { ProjectsService } from './projects.service';

@Module({
	providers: [ProjectsService],
	imports: [PrismaModule],
	controllers: [ProjectsController],
	exports: [],
})
export class ProjectsModule {}
