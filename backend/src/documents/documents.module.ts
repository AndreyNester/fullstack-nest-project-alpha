import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { DocumentsController } from './documents.controller';
import { DocumentsService } from './documents.service';

@Module({
	controllers: [DocumentsController],
	providers: [DocumentsService],
	exports: [],
	imports: [PrismaModule],
})
export class DocumentsModule {}
