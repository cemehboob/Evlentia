import { Global, Module } from '@nestjs/common';
import { FxService } from './fx.service';
import { LicenseService } from './license.service';
import { CommerceService } from './commerce.service';
import {
  AdminCommerceController,
  OrgCommerceController,
  PublicCommerceController,
} from './commerce.controller';

@Global()
@Module({
  controllers: [PublicCommerceController, OrgCommerceController, AdminCommerceController],
  providers: [FxService, LicenseService, CommerceService],
  exports: [FxService, LicenseService, CommerceService],
})
export class CommerceModule {}
