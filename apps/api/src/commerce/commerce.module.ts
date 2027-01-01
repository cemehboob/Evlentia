import { Global, Module } from '@nestjs/common';
import { FxService } from './fx.service';
import { LicenseService } from './license.service';
import { CommerceService } from './commerce.service';
import { CreditsService } from './credits.service';
import { WhatsAppService } from './whatsapp.service';
import { PaymentProofService } from './payment-proof.service';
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
import { AdminWhatsAppController, WhatsAppWebhookController } from './whatsapp.controller';
import {
  AdminAiModelsController,
  OrgPaymentProofController,
  PublicPaymentProofController,
} from './payment-proof.controller';

@Global()
@Module({
  controllers: [
    PublicCommerceController,
    OrgCommerceController,
    AdminCommerceController,
    PublicCreditPacksController,
    OrgCreditsController,
    AdminCreditsController,
    AdminWhatsAppController,
    WhatsAppWebhookController,
    PublicPaymentProofController,
    OrgPaymentProofController,
    AdminAiModelsController,
  ],
  providers: [
    FxService,
    LicenseService,
    CommerceService,
    CreditsService,
    WhatsAppService,
    PaymentProofService,
  ],
  exports: [
    FxService,
    LicenseService,
    CommerceService,
    CreditsService,
    WhatsAppService,
    PaymentProofService,
  ],
})
export class CommerceModule {}
