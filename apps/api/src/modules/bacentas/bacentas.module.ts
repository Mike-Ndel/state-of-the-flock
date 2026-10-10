import { Module } from '@nestjs/common';
import { BacentasService } from './bacentas.service';
import { BacentasController } from './bacentas.controller';

@Module({
  providers: [BacentasService],
  controllers: [BacentasController],
  exports: [BacentasService],
})
export class BacentasModule {}
