import { Body, Controller, Delete, Get, Param, Patch, Post, Req } from '@nestjs/common';
import { AuthenticatedRequest } from '../../auth/authenticated-request';
import { JwtAuth } from '../../auth/decorators/jwt-auth.decorator';
import { CreateWorkspaceDto } from '../dto/create-workspace.dto';
import { UpdateWorkspaceDto } from '../dto/update-workspace.dto';
import { WorkspacesService } from '../workspaces.service';

@JwtAuth()
@Controller('workspaces')
export class WorkspacesController {
	constructor(private readonly workspacesService: WorkspacesService) {}
	@Post()
	create(@Body() dto: CreateWorkspaceDto, @Req() req: AuthenticatedRequest) {
		const { name } = dto;
		const userId = req.user.sub;
		return this.workspacesService.createWorkspace(name, userId);
	}

	@Patch(':workspaceId')
	update(
		@Body() dto: UpdateWorkspaceDto,
		@Param('workspaceId') workspaceId: string,
		@Req() req: AuthenticatedRequest,
	) {
		const { name } = dto;
		const userId = req.user.sub;
		return this.workspacesService.updateWorkspace(userId, workspaceId, name);
	}

	@Get()
	getAll(@Req() req: AuthenticatedRequest) {
		const userId = req.user.sub;
		return this.workspacesService.getList(userId);
	}

	@Get(':workspaceId')
	getById(@Req() req: AuthenticatedRequest, @Param('workspaceId') workspaceId: string) {
		const userId = req.user.sub;
		return this.workspacesService.getWorkspaceById(userId, workspaceId);
	}

	@Patch(':workspaceId/archive')
	archiveWorkspace(@Req() req: AuthenticatedRequest, @Param('workspaceId') workspaceId: string) {
		const userId = req.user.sub;
		return this.workspacesService.archiveWorkspace(userId, workspaceId);
	}

	@Delete(':workspaceId')
	async delete(@Req() req: AuthenticatedRequest, @Param('workspaceId') workspaceId: string) {
		const userId = req.user.sub;
		return this.workspacesService.deleteWorkspace(userId, workspaceId);
	}
}
