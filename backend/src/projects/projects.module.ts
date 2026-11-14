import { Module } from '@nestjs/common';
import { ProjectsController } from './projects.controller';
import { ProjectsService } from './projects.service';

@Module({
	providers: [ProjectsService],
	imports: [],
	controllers: [ProjectsController],
	exports: [ProjectsService],
})
export class ProjectsModule {}
