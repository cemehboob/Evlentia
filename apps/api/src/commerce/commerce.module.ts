import { Global, Module } from '@nestjs/common';
import { FxService } from './fx.service';
import { LicenseService } from './license.service';
import { CommerceService } from './commerce.service';
import { CreditsService } from './credits.service';
import {
  AdminCommerceController,
  OrgCommerceController,
  PublicCommerceController,
} from './commerce.controller';
import {
  AdminCreditsController,
  OrgCreditsController,
  PublicCreditPacksController,
} from './credits.controller';

@Global()
@Module({
  controllers: [
    PublicCommerceController,
    OrgCommerceController,
    AdminCommerceController,
    PublicCreditPacksController,
    OrgCreditsController,
    AdminCreditsController,
  ],
  providers: [FxService, LicenseService, CommerceService, CreditsService],
  exports: [FxService, LicenseService, CommerceService, CreditsService],
})
export class CommerceModule {}
