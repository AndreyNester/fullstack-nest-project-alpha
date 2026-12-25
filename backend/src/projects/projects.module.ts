import { Module } from '@nestjs/common';
import { CacheModule } from '../cache/cache.module';
import { AccessModule } from '../access/access.module';
import { ProjectsController } from './controllers/projects.controller';
import { WorkspaceProjectsController } from './controllers/workspace-projects.controller';
import { ProjectsService } from './projects.service';

@Module({
	imports: [AccessModule, CacheModule],
	controllers: [ProjectsController, WorkspaceProjectsController],
	providers: [ProjectsService],
})
export class ProjectsModule {}
