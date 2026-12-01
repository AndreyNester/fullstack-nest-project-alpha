import { Module } from '@nestjs/common';
import { WorkspaceAccessPolicyService } from './workspace-access.policy';

@Module({
	providers: [WorkspaceAccessPolicyService],
	exports: [WorkspaceAccessPolicyService],
})
export class AccessModule {}
