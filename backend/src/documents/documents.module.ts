import { Module } from '@nestjs/common';
import { DocumentsController } from './documents.controller';
import { DocumentsService } from './documents.service';
import { ProjectsModule } from 'src/projects/projects.module';

@Module({
	controllers: [DocumentsController],
	providers: [DocumentsService],
	exports: [],
	imports: [ProjectsModule],
})
export class DocumentsModule {}
