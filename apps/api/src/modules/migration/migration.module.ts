import { Module } from '@nestjs/common';
import { MigrationService } from './migration.service';
import { MigrationController, SafeWorkbookUploadInterceptor } from './migration.controller';

@Module({
  providers: [MigrationService, SafeWorkbookUploadInterceptor],
  controllers: [MigrationController],
})
export class MigrationModule {}
