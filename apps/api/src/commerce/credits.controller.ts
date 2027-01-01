import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import {
  creditAdjustSchema,
  creditPackSchema,
  creditPolicyUpdateSchema,
  creditPurchaseSchema,
  creditReferralSchema,
} from '@eventora/contracts';
import {
  AdminGuard,
  AuthContext,
  AuthGuard,
  CurrentAuth,
  OrgRoles,
  OrgScopeGuard,
  RequireSuperAdmin,
} from '../common/auth.guard';
import { ZodValidationPipe } from '../common/zod.pipe';
import { CreditsService } from './credits.service';

@ApiTags('Ticket Credits (Public)')
@Controller('credit-packs')
export class PublicCreditPacksController {
  constructor(private readonly credits: CreditsService) {}

  @Get()
  listActivePacks() {
    return this.credits.listPacks(true);
  }
}

@ApiTags('Organizer Ticket Credits')
@Controller('orgs/:orgId/credits')
@UseGuards(AuthGuard, OrgScopeGuard)
export class OrgCreditsController {
  constructor(private readonly credits: CreditsService) {}

  @Get()
  @OrgRoles('OWNER', 'ADMIN', 'MANAGER')
  getWallet(@Param('orgId') orgId: string) {
    return this.credits.getOrgWallet(orgId);
  }

  @Get('transactions')
  @OrgRoles('OWNER', 'ADMIN', 'MANAGER')
  listTransactions(
    @Param('orgId') orgId: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.credits.listOrgTransactions(
      orgId,
      Number(page ?? 1),
      Number(pageSize ?? 50),
    );
  }

  @Get('estimate')
  @OrgRoles('OWNER', 'ADMIN', 'MANAGER')
  estimate(@Param('orgId') orgId: string, @Query('capacity') capacity?: string) {
    return this.credits.estimateEventCredits(orgId, Number(capacity ?? 0));
  }

  @Post('purchases')
  @OrgRoles('OWNER', 'ADMIN')
  purchase(
    @Param('orgId') orgId: string,
    @CurrentAuth() auth: AuthContext,
    @Req() req: Request,
    @Body(new ZodValidationPipe(creditPurchaseSchema)) body: any,
  ) {
    return this.credits.purchasePack(orgId, auth.user.id, body, req);
  }

  @Post('custom-purchase')
  @OrgRoles('OWNER', 'ADMIN')
  purchaseCustom(
    @Param('orgId') orgId: string,
    @CurrentAuth() auth: AuthContext,
    @Req() req: Request,
    @Body() body: { ticketCount: number; currency?: string; paymentMethod?: string },
  ) {
    return this.credits.purchaseCustomCredits(orgId, auth.user.id, body, req);
  }

  @Post('welcome-bonus')
  @OrgRoles('OWNER', 'ADMIN')
  claimWelcomeBonus(
    @Param('orgId') orgId: string,
    @CurrentAuth() auth: AuthContext,
    @Req() req: Request,
  ) {
    return this.credits.claimWelcomeBonus(orgId, auth.user.id, req);
  }

  @Post('referral')
  @OrgRoles('OWNER', 'ADMIN')
  applyReferral(
    @Param('orgId') orgId: string,
    @CurrentAuth() auth: AuthContext,
    @Req() req: Request,
    @Body(new ZodValidationPipe(creditReferralSchema)) body: any,
  ) {
    return this.credits.applyReferralCode(orgId, auth.user.id, body, req);
  }
}

@ApiTags('Admin Ticket Credits')
@Controller('admin')
@UseGuards(AdminGuard)
export class AdminCreditsController {
  constructor(private readonly credits: CreditsService) {}

  @Get('credit-policies')
  listPolicies() {
    return this.credits.listPolicies();
  }

  @Put('credit-policies')
  @RequireSuperAdmin()
  upsertPolicy(
    @CurrentAuth() auth: AuthContext,
    @Req() req: Request,
    @Body(new ZodValidationPipe(creditPolicyUpdateSchema)) body: any,
  ) {
    return this.credits.upsertPolicy(auth.user.id, body, req);
  }

  @Get('credit-packs')
  listPacks() {
    return this.credits.listPacks(false);
  }

  @Post('credit-packs')
  @RequireSuperAdmin()
  createPack(
    @CurrentAuth() auth: AuthContext,
    @Req() req: Request,
    @Body(new ZodValidationPipe(creditPackSchema)) body: any,
  ) {
    return this.credits.createPack(auth.user.id, body, req);
  }

  @Patch('credit-packs/:packId')
  @RequireSuperAdmin()
  updatePack(
    @Param('packId') packId: string,
    @CurrentAuth() auth: AuthContext,
    @Req() req: Request,
    @Body(new ZodValidationPipe(creditPackSchema.partial())) body: any,
  ) {
    return this.credits.updatePack(auth.user.id, packId, body, req);
  }

  @Post('orgs/:orgId/credits/adjustments')
  @RequireSuperAdmin()
  adjustOrgCredits(
    @Param('orgId') orgId: string,
    @CurrentAuth() auth: AuthContext,
    @Req() req: Request,
    @Body(new ZodValidationPipe(creditAdjustSchema)) body: any,
  ) {
    return this.credits.manualAdjust(auth.user.id, orgId, body, req);
  }

  @Post('credit-purchases/:purchaseId/refund')
  @RequireSuperAdmin()
  refundPurchase(
    @Param('purchaseId') purchaseId: string,
    @CurrentAuth() auth: AuthContext,
    @Req() req: Request,
    @Body() body: { reason?: string },
  ) {
    return this.credits.refundPurchase(
      auth.user.id,
      purchaseId,
      body?.reason?.trim() || 'Admin refunded credit pack purchase',
      req,
    );
  }

  @Get('credits/report')
  getReport() {
    return this.credits.getAdminReport();
  }
}
