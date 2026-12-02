import { Body, Controller, Get, Param, Post, Req } from '@nestjs/common';
import { AuthenticatedRequest } from '../../auth/authenticated-request';
import { JwtAuth } from '../../auth/decorators/jwt-auth.decorator';
import { CreateProjectDto } from '../dto/create-project.dto';
import { ProjectsService } from '../projects.service';

@JwtAuth()
@Controller('workspaces/:workspaceId/projects')
export class WorkspaceProjectsController {
	constructor(private readonly projectsService: ProjectsService) {}

	@Post()
	create(
		@Param('workspaceId') workspaceId: string,
		@Body() dto: CreateProjectDto,
		@Req() request: AuthenticatedRequest,
	) {
		return this.projectsService.create(request.user.sub, workspaceId, dto);
	}

	@Get()
	getProjectsByWorkspaceId(
		@Param('workspaceId') workspaceId: string,
		@Req() req: AuthenticatedRequest,
	) {
		const userId = req.user.sub;
		return this.projectsService.getProjectsByWorkspaceId(userId, workspaceId);
	}
}
