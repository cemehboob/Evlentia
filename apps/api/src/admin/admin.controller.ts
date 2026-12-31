import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import type { PlatformRole, UserStatus } from '@eventora/db';
import {
  announcementSchema,
  eventModerationSchema,
  featureFlagSchema,
  orgDecisionSchema,
  paginationSchema,
  platformSettingsSchema,
  reportResolutionSchema,
  updateEventSchema,
  userAdminUpdateSchema,
  type PlatformSettings,
  type UpdateEventInput,
} from '@eventora/contracts';
import { AdminService } from './admin.service';
import {
  AdminGuard,
  AuthContext,
  CurrentAuth,
  RequireSuperAdmin,
} from '../common/auth.guard';
import { ZodValidationPipe } from '../common/zod.pipe';

@ApiTags('Admin Portal')
@Controller('admin')
@UseGuards(AdminGuard)
export class AdminController {
  constructor(private readonly admin: AdminService) {}

  @Get('overview')
  overview() {
    return this.admin.overview();
  }

  @Get('organizers')
  listOrganizers(
    @Query('verificationStatus') verificationStatus: string | undefined,
    @Query('status') status: string | undefined,
    @Query(new ZodValidationPipe(paginationSchema))
    pg: { page: number; pageSize: number; q?: string },
  ) {
    return this.admin.listOrganizers({ ...pg, verificationStatus, status });
  }

  @Post('organizers/:orgId/decision')
  @RequireSuperAdmin()
  decideOrganizer(
    @Param('orgId') orgId: string,
    @CurrentAuth() ctx: AuthContext,
    @Body(new ZodValidationPipe(orgDecisionSchema))
    body: { decision: 'VERIFY' | 'REJECT' | 'SUSPEND' | 'REACTIVATE'; note?: string | null },
    @Req() req: Request,
  ) {
    return this.admin.decideOrganizer(orgId, ctx.user.id, body, req);
  }

  @Get('users')
  listUsers(
    @Query('status') status: string | undefined,
    @Query('platformRole') platformRole: string | undefined,
    @Query(new ZodValidationPipe(paginationSchema))
    pg: { page: number; pageSize: number; q?: string },
  ) {
    return this.admin.listUsers({ ...pg, status, platformRole });
  }

  @Patch('users/:userId')
  @RequireSuperAdmin()
  updateUser(
    @Param('userId') userId: string,
    @CurrentAuth() ctx: AuthContext,
    @Body(new ZodValidationPipe(userAdminUpdateSchema))
    body: { status?: UserStatus; platformRole?: PlatformRole },
    @Req() req: Request,
  ) {
    return this.admin.updateUser(userId, ctx.user.id, body, req);
  }

  @Get('events')
  listEvents(
    @Query('moderationStatus') moderationStatus: string | undefined,
    @Query('status') status: string | undefined,
    @Query(new ZodValidationPipe(paginationSchema))
    pg: { page: number; pageSize: number; q?: string },
  ) {
    return this.admin.listEvents({ ...pg, moderationStatus, status });
  }

  @Patch('events/:eventId')
  @RequireSuperAdmin()
  updateEvent(
    @Param('eventId') eventId: string,
    @CurrentAuth() ctx: AuthContext,
    @Body(new ZodValidationPipe(updateEventSchema)) body: UpdateEventInput,
    @Req() req: Request,
  ) {
    return this.admin.updateEvent(eventId, ctx.user.id, body, req);
  }

  @Post('events/:eventId/moderation')
  moderateEvent(
    @Param('eventId') eventId: string,
    @CurrentAuth() ctx: AuthContext,
    @Body(new ZodValidationPipe(eventModerationSchema))
    body: { action: 'SUSPEND' | 'RESTORE'; note?: string | null },
    @Req() req: Request,
  ) {
    return this.admin.moderateEvent(eventId, ctx.user.id, body, req);
  }

  @Get('reports')
  listReports(
    @Query('status') status: string | undefined,
    @Query(new ZodValidationPipe(paginationSchema)) pg: { page: number; pageSize: number },
  ) {
    return this.admin.listReports({ ...pg, status });
  }

  @Post('reports/:reportId/resolve')
  resolveReport(
    @Param('reportId') reportId: string,
    @CurrentAuth() ctx: AuthContext,
    @Body(new ZodValidationPipe(reportResolutionSchema))
    body: { status: 'RESOLVED' | 'DISMISSED'; resolution?: string | null; suspendEvent: boolean },
    @Req() req: Request,
  ) {
    return this.admin.resolveReport(reportId, ctx.user.id, body, req);
  }

  @Get('settings')
  getSettings() {
    return this.admin.getSettings();
  }

  @Put('settings')
  @RequireSuperAdmin()
  updateSettings(
    @CurrentAuth() ctx: AuthContext,
    @Body(new ZodValidationPipe(platformSettingsSchema)) body: PlatformSettings,
    @Req() req: Request,
  ) {
    return this.admin.updateSettings(ctx.user.id, body, req);
  }

  @Get('flags')
  listFlags() {
    return this.admin.listFlags();
  }

  @Put('flags')
  @RequireSuperAdmin()
  upsertFlag(
    @CurrentAuth() ctx: AuthContext,
    @Body(new ZodValidationPipe(featureFlagSchema))
    body: { key: string; description?: string | null; enabled: boolean },
    @Req() req: Request,
  ) {
    return this.admin.upsertFlag(ctx.user.id, body, req);
  }

  @Get('announcements')
  listAnnouncements() {
    return this.admin.listAnnouncements();
  }

  @Post('announcements')
  @RequireSuperAdmin()
  createAnnouncement(
    @CurrentAuth() ctx: AuthContext,
    @Body(new ZodValidationPipe(announcementSchema))
    body: {
      title: string;
      body: string;
      audience: string;
      active: boolean;
      startsAt?: string | null;
      endsAt?: string | null;
    },
    @Req() req: Request,
  ) {
    return this.admin.createAnnouncement(ctx.user.id, body, req);
  }

  @Delete('announcements/:id')
  @RequireSuperAdmin()
  deleteAnnouncement(
    @Param('id') id: string,
    @CurrentAuth() ctx: AuthContext,
    @Req() req: Request,
  ) {
    return this.admin.deleteAnnouncement(id, ctx.user.id, req);
  }

  @Get('audit')
  listAudit(
    @Query('action') action: string | undefined,
    @Query('entity') entity: string | undefined,
    @Query(new ZodValidationPipe(paginationSchema)) pg: { page: number; pageSize: number },
  ) {
    return this.admin.listAudit({ ...pg, action, entity });
  }

  @Post('users/:userId/force-logout')
  @RequireSuperAdmin()
  forceLogoutUser(
    @Param('userId') userId: string,
    @CurrentAuth() ctx: AuthContext,
    @Req() req: Request,
  ) {
    return this.admin.forceLogoutUser(userId, ctx.user.id, req);
  }

  @Get('audit/export')
  async exportAudit(@Res() res: Response) {
    const csv = await this.admin.exportAuditCsv();
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="evlentia-audit-log.csv"');
    res.send(csv);
  }

  @Get('privacy/requests')
  listDataRequests() {
    return this.admin.listDataRequests();
  }

  @Get('health')
  health() {
    return this.admin.health();
  }

  @Post('outbox/:jobId/retry')
  @RequireSuperAdmin()
  retryOutboxJob(
    @Param('jobId') jobId: string,
    @CurrentAuth() ctx: AuthContext,
    @Req() req: Request,
  ) {
    return this.admin.retryDeadLetterJob(jobId, ctx.user.id, req);
  }
}
