import { Module } from '@nestjs/common';
import { GovernorsService } from './governors.service';
import { GovernorsController } from './governors.controller';

@Module({
  providers: [GovernorsService],
  controllers: [GovernorsController],
  exports: [GovernorsService],
})
export class GovernorsModule {}
