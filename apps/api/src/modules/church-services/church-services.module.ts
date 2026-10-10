import { Module } from '@nestjs/common';
import { ChurchServicesService } from './church-services.service';
import { ChurchServicesController } from './church-services.controller';

@Module({
  providers: [ChurchServicesService],
  controllers: [ChurchServicesController],
  exports: [ChurchServicesService],
})
export class ChurchServicesModule {}
