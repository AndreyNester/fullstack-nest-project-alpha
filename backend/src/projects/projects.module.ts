import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module';
import { ProjectsController } from './controllers/projects.controller';
import { WorkspaceProjectsController } from './controllers/workspace-projects.controller';
import { ProjectsService } from './projects.service';

@Module({
	controllers: [ProjectsController, WorkspaceProjectsController],
	providers: [ProjectsService],
	exports: [ProjectsService],
	imports: [AccessModule],
})
export class ProjectsModule {}
