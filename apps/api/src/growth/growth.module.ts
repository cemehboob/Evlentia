import { Module } from '@nestjs/common';
import { OrgGrowthController, PublicGrowthController } from './growth.controller';
import { GrowthService } from './growth.service';

@Module({
  controllers: [PublicGrowthController, OrgGrowthController],
  providers: [GrowthService],
  exports: [GrowthService],
})
export class GrowthModule {}
