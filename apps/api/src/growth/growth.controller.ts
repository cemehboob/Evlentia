import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import {
  apiKeyCreateSchema,
  campaignCreateSchema,
  drawCreateSchema,
  outboundWebhookCreateSchema,
  promoterLinkCreateSchema,
  reviewCreateSchema,
  seatMapUpsertSchema,
  ticketTransferCreateSchema,
  ticketTransferRespondSchema,
  waitlistJoinSchema,
  type ApiKeyCreateInput,
  type CampaignCreateInput,
  type DrawCreateInput,
  type OutboundWebhookCreateInput,
  type PromoterLinkCreateInput,
  type ReviewCreateInput,
  type SeatMapUpsertInput,
  type TicketTransferCreateInput,
  type WaitlistJoinInput,
} from '@eventora/contracts';
import {
  AuthContext,
  AuthGuard,
  CurrentAuth,
  OptionalAuthGuard,
  OrgRoles,
  OrgScopeGuard,
} from '../common/auth.guard';
import { ZodValidationPipe } from '../common/zod.pipe';
import { GrowthService } from './growth.service';

@ApiTags('Public Growth — Waitlist, Transfers, Favourites, Reviews, Seating')
@Controller('public')
export class PublicGrowthController {
  constructor(private readonly growth: GrowthService) {}

  @Post('events/:slug/waitlist')
  @UseGuards(OptionalAuthGuard)
  joinWaitlist(
    @Param('slug') slug: string,
    @CurrentAuth() ctx: AuthContext | undefined,
    @Body(new ZodValidationPipe(waitlistJoinSchema)) body: WaitlistJoinInput,
  ) {
    return this.growth.joinWaitlist(slug, body, ctx?.user.id);
  }

  @Post('passes/:reference/transfer')
  @UseGuards(OptionalAuthGuard)
  createTransfer(
    @Param('reference') reference: string,
    @CurrentAuth() ctx: AuthContext | undefined,
    @Body(new ZodValidationPipe(ticketTransferCreateSchema)) body: TicketTransferCreateInput,
    @Req() req: Request,
  ) {
    return this.growth.createTransfer(reference, body, ctx?.user.id, req);
  }

  @Get('transfers/:token')
  getTransfer(@Param('token') token: string) {
    return this.growth.getTransfer(token);
  }

  @Post('transfers/:token/respond')
  respondTransfer(
    @Param('token') token: string,
    @Body(new ZodValidationPipe(ticketTransferRespondSchema)) body: { action: 'ACCEPT' | 'DECLINE' },
    @Req() req: Request,
  ) {
    return this.growth.respondTransfer(token, body.action, req);
  }

  @Post('events/:slug/favorite')
  @ApiBearerAuth()
  @UseGuards(AuthGuard)
  addFavorite(@Param('slug') slug: string, @CurrentAuth() ctx: AuthContext) {
    return this.growth.setFavorite(ctx.user.id, slug, true);
  }

  @Delete('events/:slug/favorite')
  @ApiBearerAuth()
  @UseGuards(AuthGuard)
  removeFavorite(@Param('slug') slug: string, @CurrentAuth() ctx: AuthContext) {
    return this.growth.setFavorite(ctx.user.id, slug, false);
  }

  @Get('me/favorites')
  @ApiBearerAuth()
  @UseGuards(AuthGuard)
  listFavorites(@CurrentAuth() ctx: AuthContext) {
    return this.growth.listFavorites(ctx.user.id);
  }

  @Post('orgs/:orgId/follow')
  @ApiBearerAuth()
  @UseGuards(AuthGuard)
  followOrg(@Param('orgId') orgId: string, @CurrentAuth() ctx: AuthContext) {
    return this.growth.setFollow(ctx.user.id, orgId, true);
  }

  @Delete('orgs/:orgId/follow')
  @ApiBearerAuth()
  @UseGuards(AuthGuard)
  unfollowOrg(@Param('orgId') orgId: string, @CurrentAuth() ctx: AuthContext) {
    return this.growth.setFollow(ctx.user.id, orgId, false);
  }

  @Get('events/:slug/reviews')
  listReviews(@Param('slug') slug: string) {
    return this.growth.listReviews(slug);
  }

  @Post('events/:slug/reviews')
  @ApiBearerAuth()
  @UseGuards(AuthGuard)
  createReview(
    @Param('slug') slug: string,
    @CurrentAuth() ctx: AuthContext,
    @Body(new ZodValidationPipe(reviewCreateSchema)) body: ReviewCreateInput,
  ) {
    return this.growth.createReview(ctx.user.id, slug, body);
  }

  @Get('events/:slug/seats')
  getPublicSeats(@Param('slug') slug: string) {
    return this.growth.getPublicSeats(slug);
  }
}

@ApiTags('Organizer Growth — Duplicate, Waitlist, Campaigns, Promoters, Draws, Seating, API')
@ApiBearerAuth()
@UseGuards(AuthGuard, OrgScopeGuard)
@Controller('orgs/:orgId')
export class OrgGrowthController {
  constructor(private readonly growth: GrowthService) {}

  @Post('events/:eventId/duplicate')
  @OrgRoles('OWNER', 'ADMIN', 'MANAGER')
  duplicateEvent(
    @Param('orgId') orgId: string,
    @Param('eventId') eventId: string,
    @CurrentAuth() ctx: AuthContext,
    @Req() req: Request,
  ) {
    return this.growth.duplicateEvent(orgId, eventId, ctx.user.id, req);
  }

  @Get('events/:eventId/waitlist')
  @OrgRoles('OWNER', 'ADMIN', 'MANAGER')
  listWaitlist(@Param('orgId') orgId: string, @Param('eventId') eventId: string) {
    return this.growth.listWaitlist(orgId, eventId);
  }

  @Post('events/:eventId/waitlist/:entryId/offer')
  @OrgRoles('OWNER', 'ADMIN', 'MANAGER')
  offerWaitlist(
    @Param('orgId') orgId: string,
    @Param('eventId') eventId: string,
    @Param('entryId') entryId: string,
    @CurrentAuth() ctx: AuthContext,
    @Req() req: Request,
  ) {
    return this.growth.offerWaitlist(orgId, eventId, entryId, ctx.user.id, req);
  }

  @Get('events/:eventId/campaigns')
  @OrgRoles('OWNER', 'ADMIN', 'MANAGER')
  listCampaigns(@Param('orgId') orgId: string, @Param('eventId') eventId: string) {
    return this.growth.listCampaigns(orgId, eventId);
  }

  @Post('events/:eventId/campaigns')
  @OrgRoles('OWNER', 'ADMIN', 'MANAGER')
  sendCampaign(
    @Param('orgId') orgId: string,
    @Param('eventId') eventId: string,
    @CurrentAuth() ctx: AuthContext,
    @Body(new ZodValidationPipe(campaignCreateSchema)) body: CampaignCreateInput,
    @Req() req: Request,
  ) {
    return this.growth.sendCampaign(orgId, eventId, ctx.user.id, body, req);
  }

  @Get('events/:eventId/promoters')
  @OrgRoles('OWNER', 'ADMIN', 'MANAGER')
  listPromoters(@Param('orgId') orgId: string, @Param('eventId') eventId: string) {
    return this.growth.listPromoters(orgId, eventId);
  }

  @Post('events/:eventId/promoters')
  @OrgRoles('OWNER', 'ADMIN', 'MANAGER')
  createPromoter(
    @Param('orgId') orgId: string,
    @Param('eventId') eventId: string,
    @CurrentAuth() ctx: AuthContext,
    @Body(new ZodValidationPipe(promoterLinkCreateSchema)) body: PromoterLinkCreateInput,
    @Req() req: Request,
  ) {
    return this.growth.createPromoter(orgId, eventId, ctx.user.id, body, req);
  }

  @Delete('events/:eventId/promoters/:promoterId')
  @OrgRoles('OWNER', 'ADMIN', 'MANAGER')
  deletePromoter(
    @Param('orgId') orgId: string,
    @Param('eventId') eventId: string,
    @Param('promoterId') promoterId: string,
    @CurrentAuth() ctx: AuthContext,
    @Req() req: Request,
  ) {
    return this.growth.deletePromoter(orgId, eventId, promoterId, ctx.user.id, req);
  }

  @Get('events/:eventId/draws')
  @OrgRoles('OWNER', 'ADMIN', 'MANAGER')
  listDraws(@Param('orgId') orgId: string, @Param('eventId') eventId: string) {
    return this.growth.listDraws(orgId, eventId);
  }

  @Post('events/:eventId/draws')
  @OrgRoles('OWNER', 'ADMIN', 'MANAGER')
  runDraw(
    @Param('orgId') orgId: string,
    @Param('eventId') eventId: string,
    @CurrentAuth() ctx: AuthContext,
    @Body(new ZodValidationPipe(drawCreateSchema)) body: DrawCreateInput,
    @Req() req: Request,
  ) {
    return this.growth.runDraw(orgId, eventId, ctx.user.id, body, req);
  }

  @Get('events/:eventId/seat-map')
  @OrgRoles('OWNER', 'ADMIN', 'MANAGER')
  getSeatMap(@Param('orgId') orgId: string, @Param('eventId') eventId: string) {
    return this.growth.getSeatMap(orgId, eventId);
  }

  @Put('events/:eventId/seat-map')
  @OrgRoles('OWNER', 'ADMIN', 'MANAGER')
  upsertSeatMap(
    @Param('orgId') orgId: string,
    @Param('eventId') eventId: string,
    @CurrentAuth() ctx: AuthContext,
    @Body(new ZodValidationPipe(seatMapUpsertSchema)) body: SeatMapUpsertInput,
    @Req() req: Request,
  ) {
    return this.growth.upsertSeatMap(orgId, eventId, ctx.user.id, body, req);
  }

  @Get('events/:eventId/checkin/occupancy')
  @OrgRoles('OWNER', 'ADMIN', 'MANAGER')
  getLiveOccupancy(@Param('orgId') orgId: string, @Param('eventId') eventId: string) {
    return this.growth.getLiveOccupancy(orgId, eventId);
  }

  @Get('api-keys')
  @OrgRoles('OWNER', 'ADMIN')
  listApiKeys(@Param('orgId') orgId: string) {
    return this.growth.listApiKeys(orgId);
  }

  @Post('api-keys')
  @OrgRoles('OWNER', 'ADMIN')
  createApiKey(
    @Param('orgId') orgId: string,
    @CurrentAuth() ctx: AuthContext,
    @Body(new ZodValidationPipe(apiKeyCreateSchema)) body: ApiKeyCreateInput,
    @Req() req: Request,
  ) {
    return this.growth.createApiKey(orgId, ctx.user.id, body, req);
  }

  @Delete('api-keys/:keyId')
  @OrgRoles('OWNER', 'ADMIN')
  revokeApiKey(
    @Param('orgId') orgId: string,
    @Param('keyId') keyId: string,
    @CurrentAuth() ctx: AuthContext,
    @Req() req: Request,
  ) {
    return this.growth.revokeApiKey(orgId, keyId, ctx.user.id, req);
  }

  @Get('webhooks')
  @OrgRoles('OWNER', 'ADMIN')
  listWebhooks(@Param('orgId') orgId: string) {
    return this.growth.listWebhooks(orgId);
  }

  @Post('webhooks')
  @OrgRoles('OWNER', 'ADMIN')
  createWebhook(
    @Param('orgId') orgId: string,
    @CurrentAuth() ctx: AuthContext,
    @Body(new ZodValidationPipe(outboundWebhookCreateSchema)) body: OutboundWebhookCreateInput,
    @Req() req: Request,
  ) {
    return this.growth.createWebhook(orgId, ctx.user.id, body, req);
  }

  @Delete('webhooks/:webhookId')
  @OrgRoles('OWNER', 'ADMIN')
  deleteWebhook(
    @Param('orgId') orgId: string,
    @Param('webhookId') webhookId: string,
    @CurrentAuth() ctx: AuthContext,
    @Req() req: Request,
  ) {
    return this.growth.deleteWebhook(orgId, webhookId, ctx.user.id, req);
  }
}
