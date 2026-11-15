import type { AuthenticatedRequest } from '../auth/authenticated-request';
import { Body, Controller, Delete, Get, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ProjectsService } from './projects.service';
import { CreateProjectDto } from './dto/create-project.dto';
import { UpdateProjectDto } from './dto/update-project.dto';

@Controller()
export class ProjectsController {
	constructor(private readonly projectsService: ProjectsService) {}

	@UseGuards(AuthGuard('jwt'))
	@Get('projects')
	list(@Req() request: AuthenticatedRequest) {
		return this.projectsService.list(request.user.sub);
	}

	@UseGuards(AuthGuard('jwt'))
	@Get('projects/:id')
	get(@Param('id') id: string, @Req() request: AuthenticatedRequest) {
		return this.projectsService.get(id, request.user.sub);
	}

	@UseGuards(AuthGuard('jwt'))
	@Post('workspaces/:workspaceId/projects')
	create(
		@Param('workspaceId') workspaceId: string,
		@Body() data: CreateProjectDto,
		@Req() request: AuthenticatedRequest,
	) {
		return this.projectsService.create(workspaceId, request.user.sub, data);
	}

	@UseGuards(AuthGuard('jwt'))
	@Patch('projects/:id')
	update(
		@Param('id') id: string,
		@Body() data: UpdateProjectDto,
		@Req() request: AuthenticatedRequest,
	) {
		return this.projectsService.update(id, request.user.sub, data);
	}

	@UseGuards(AuthGuard('jwt'))
	@Delete('projects/:id')
	remove(@Param('id') id: string, @Req() request: AuthenticatedRequest) {
		return this.projectsService.remove(id, request.user.sub);
	}
}
