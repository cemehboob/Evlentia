import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  Query,
  Req,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import {
  adminGrantLicenseSchema,
  couponCreateSchema,
  exchangeRateSchema,
  inventoryHoldSchema,
  purchaseLicenseSchema,
  refundRequestSchema,
  ticketLicensePackageSchema,
  ticketRateTierSchema,
  type AdminGrantLicenseInput,
  type CouponCreateInput,
  type ExchangeRateInput,
  type InventoryHoldInput,
  type PurchaseLicenseInput,
  type RefundRequestInput,
  type TicketLicensePackageInput,
  type TicketRateTierInput,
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
import { FxService } from './fx.service';
import { LicenseService } from './license.service';
import { CommerceService } from './commerce.service';

@ApiTags('Public FX, Holds, Coupons & Invoices')
@Controller('public')
export class PublicCommerceController {
  constructor(
    private readonly fx: FxService,
    private readonly commerce: CommerceService,
  ) {}

  @Get('fx-rates')
  listRates() {
    return this.fx.listRates();
  }

  @Get('app-config')
  appConfig() {
    return {
      minMobileVersion: {
        attendee: '1.0.0',
        organizer: '1.0.0',
        admin: '1.0.0',
      },
      supportedLocales: ['en', 'ar', 'fr', 'es', 'ur', 'hi'],
      defaultCurrency: 'BHD',
    };
  }

  @Post('events/:slug/coupons/validate')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  validateCoupon(
    @Param('slug') slug: string,
    @Body() body: { code?: string; subtotalMinor?: number },
  ) {
    return this.commerce.validateCoupon(slug, body?.code ?? '', Number(body?.subtotalMinor ?? 0));
  }

  @Post('events/:slug/holds')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  createHold(
    @Param('slug') slug: string,
    @Body(new ZodValidationPipe(inventoryHoldSchema)) body: InventoryHoldInput,
  ) {
    return this.commerce.createInventoryHold(slug, body);
  }

  @Post('passes/:reference/refund-request')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  requestRefund(
    @Param('reference') reference: string,
    @Body(new ZodValidationPipe(refundRequestSchema)) body: RefundRequestInput,
  ) {
    return this.commerce.requestRefundByReference(reference, body.reason);
  }

  @Get('invoices/:reference/pdf')
  async downloadInvoicePdf(@Param('reference') reference: string, @Res() res: Response) {
    const { filename, buffer } = await this.commerce.renderInvoicePdfBuffer(reference);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(buffer);
  }
}

@ApiTags('Organizer Licenses, Logos, Coupons & Refunds')
@ApiBearerAuth()
@UseGuards(AuthGuard, OrgScopeGuard)
@Controller('orgs/:orgId')
export class OrgCommerceController {
  constructor(
    private readonly licenses: LicenseService,
    private readonly commerce: CommerceService,
  ) {}

  @Post('logo')
  @OrgRoles('OWNER', 'ADMIN', 'MANAGER')
  @UseInterceptors(FileInterceptor('file'))
  uploadLogo(
    @Param('orgId') orgId: string,
    @CurrentAuth() ctx: AuthContext,
    @UploadedFile() file: { buffer: Buffer; size: number; mimetype?: string } | undefined,
    @Req() req: Request,
  ) {
    return this.commerce.uploadOrgLogo(orgId, ctx.user.id, file, req);
  }

  @Get('license')
  @OrgRoles('OWNER', 'ADMIN', 'MANAGER')
  getLicense(@Param('orgId') orgId: string) {
    return this.licenses.getOrganizationWallet(orgId);
  }

  @Get('license/quote')
  @OrgRoles('OWNER', 'ADMIN', 'MANAGER')
  quoteCustom(
    @Query('tickets') tickets: string,
    @Query('currency') currency: string | undefined,
  ) {
    return this.licenses.quoteCustomTickets(Number(tickets), currency ?? 'USD');
  }

  @Post('license/purchase')
  @OrgRoles('OWNER', 'ADMIN')
  purchase(
    @Param('orgId') orgId: string,
    @CurrentAuth() ctx: AuthContext,
    @Body(new ZodValidationPipe(purchaseLicenseSchema)) body: PurchaseLicenseInput,
    @Req() req: Request,
  ) {
    return this.licenses.purchaseLicense(orgId, ctx.user.id, body, req);
  }

  @Get('events/:eventId/coupons')
  @OrgRoles('OWNER', 'ADMIN', 'MANAGER')
  listCoupons(@Param('orgId') orgId: string, @Param('eventId') eventId: string) {
    return this.commerce.listCoupons(orgId, eventId);
  }

  @Post('events/:eventId/coupons')
  @OrgRoles('OWNER', 'ADMIN', 'MANAGER')
  createCoupon(
    @Param('orgId') orgId: string,
    @Param('eventId') eventId: string,
    @CurrentAuth() ctx: AuthContext,
    @Body(new ZodValidationPipe(couponCreateSchema)) body: CouponCreateInput,
    @Req() req: Request,
  ) {
    return this.commerce.createCoupon(orgId, eventId, ctx.user.id, body, req);
  }

  @Delete('events/:eventId/coupons/:couponId')
  @OrgRoles('OWNER', 'ADMIN', 'MANAGER')
  deleteCoupon(
    @Param('orgId') orgId: string,
    @Param('eventId') eventId: string,
    @Param('couponId') couponId: string,
    @CurrentAuth() ctx: AuthContext,
    @Req() req: Request,
  ) {
    return this.commerce.deleteCoupon(orgId, eventId, couponId, ctx.user.id, req);
  }

  @Post('events/:eventId/refunds/:refundId/decision')
  @OrgRoles('OWNER', 'ADMIN')
  decideRefund(
    @Param('orgId') orgId: string,
    @Param('eventId') eventId: string,
    @Param('refundId') refundId: string,
    @CurrentAuth() ctx: AuthContext,
    @Body() body: { approve?: boolean },
    @Req() req: Request,
  ) {
    return this.commerce.decideRefund(orgId, eventId, refundId, Boolean(body?.approve), ctx.user.id, req);
  }
}

@ApiTags('Admin FX Rates & Ticket Licenses')
@ApiBearerAuth()
@UseGuards(AdminGuard)
@Controller('admin')
export class AdminCommerceController {
  constructor(
    private readonly fx: FxService,
    private readonly licenses: LicenseService,
  ) {}

  @Get('fx-rates')
  listRates() {
    return this.fx.listRates();
  }

  @Get('app-config')
  appConfig() {
    return {
      minMobileVersion: {
        attendee: '1.0.0',
        organizer: '1.0.0',
        admin: '1.0.0',
      },
      supportedLocales: ['en', 'ar', 'fr', 'es', 'ur', 'hi'],
      defaultCurrency: 'BHD',
    };
  }

  @Put('fx-rates')
  @RequireSuperAdmin()
  upsertRate(
    @CurrentAuth() ctx: AuthContext,
    @Body(new ZodValidationPipe(exchangeRateSchema)) body: ExchangeRateInput,
    @Req() req: Request,
  ) {
    return this.fx.upsertRate(body.currencyCode, body.rateFromUsd, ctx.user.id, req);
  }

  @Post('fx-rates/sync')
  @RequireSuperAdmin()
  syncRates(@CurrentAuth() ctx: AuthContext, @Req() req: Request) {
    return this.fx.syncLiveRates(ctx.user.id, req);
  }

  @Get('licenses/rate-tiers')
  listRateTiers() {
    return this.licenses.listRateTiers();
  }

  @Post('licenses/rate-tiers')
  @RequireSuperAdmin()
  createRateTier(
    @CurrentAuth() ctx: AuthContext,
    @Body(new ZodValidationPipe(ticketRateTierSchema)) body: TicketRateTierInput,
    @Req() req: Request,
  ) {
    return this.licenses.createRateTier(ctx.user.id, body, req);
  }

  @Post('licenses/rate-tiers/:id/end')
  @RequireSuperAdmin()
  endRateTier(
    @Param('id') id: string,
    @CurrentAuth() ctx: AuthContext,
    @Body() body: { endDate?: string },
    @Req() req: Request,
  ) {
    return this.licenses.endRateTier(id, body?.endDate, ctx.user.id, req);
  }

  @Delete('licenses/rate-tiers/:id')
  @RequireSuperAdmin()
  deleteRateTier(@Param('id') id: string, @CurrentAuth() ctx: AuthContext, @Req() req: Request) {
    return this.licenses.deleteRateTier(id, ctx.user.id, req);
  }

  @Get('licenses/packages')
  listPackages() {
    return this.licenses.listPackages(false);
  }

  @Post('licenses/packages')
  @RequireSuperAdmin()
  createPackage(
    @CurrentAuth() ctx: AuthContext,
    @Body(new ZodValidationPipe(ticketLicensePackageSchema)) body: TicketLicensePackageInput,
    @Req() req: Request,
  ) {
    return this.licenses.createPackage(ctx.user.id, body, req);
  }

  @Post('licenses/packages/:id/end')
  @RequireSuperAdmin()
  endPackage(
    @Param('id') id: string,
    @CurrentAuth() ctx: AuthContext,
    @Body() body: { endDate?: string },
    @Req() req: Request,
  ) {
    return this.licenses.endPackage(id, body?.endDate, ctx.user.id, req);
  }

  @Delete('licenses/packages/:id')
  @RequireSuperAdmin()
  deletePackage(@Param('id') id: string, @CurrentAuth() ctx: AuthContext, @Req() req: Request) {
    return this.licenses.deletePackage(id, ctx.user.id, req);
  }

  @Get('licenses/orgs')
  listOrgLicenses() {
    return this.licenses.listAllOrgLicenses();
  }

  @Post('licenses/orgs/:orgId/grant')
  @RequireSuperAdmin()
  grantOrgLicense(
    @Param('orgId') orgId: string,
    @CurrentAuth() ctx: AuthContext,
    @Body(new ZodValidationPipe(adminGrantLicenseSchema)) body: AdminGrantLicenseInput,
    @Req() req: Request,
  ) {
    return this.licenses.adminGrantOrAdjust(orgId, ctx.user.id, body, req);
  }

  @Post('licenses/orgs/:orgId/toggle-suspend')
  @RequireSuperAdmin()
  toggleSuspend(
    @Param('orgId') orgId: string,
    @CurrentAuth() ctx: AuthContext,
    @Body() body: { suspended?: boolean },
    @Req() req: Request,
  ) {
    return this.licenses.adminToggleSuspend(orgId, Boolean(body?.suspended), ctx.user.id, req);
  }

  @Post('licenses/ledger/:id/mark-paid')
  @RequireSuperAdmin()
  markLedgerPaid(@Param('id') id: string, @CurrentAuth() ctx: AuthContext, @Req() req: Request) {
    return this.licenses.adminMarkLedgerPaid(id, ctx.user.id, req);
  }
}
