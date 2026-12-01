import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module';
import { ProjectsModule } from '../projects/projects.module';
import { DocumentsController } from './controllers/documents.controller';
import { ProjectDocumentsController } from './controllers/project-documents.controller';
import { DocumentsService } from './documents.service';

@Module({
	imports: [ProjectsModule, AccessModule],
	controllers: [DocumentsController, ProjectDocumentsController],
	providers: [DocumentsService],
})
export class DocumentsModule {}
