import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module';
import { ExportController } from './export.controller';
import { ExportService } from './export.service';

@Module({
  imports: [AccessModule],
  controllers: [ExportController],
  providers: [ExportService],
  exports: [ExportService],
})
export class ExportModule {}
