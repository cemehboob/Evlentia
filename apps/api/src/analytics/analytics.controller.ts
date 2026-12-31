import {
  Body,
  Controller,
  Delete,
  Get,
  MessageEvent,
  Param,
  Post,
  Query,
  Req,
  Res,
  Sse,
  UseGuards,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { interval, switchMap, startWith, map, type Observable } from 'rxjs';
import {
  analyticsFilterSchema,
  createExportSchema,
  reportScheduleSchema,
  savedViewSchema,
  trackAnalyticsSchema,
  type AnalyticsFilter,
  type ReportKey,
} from '@eventora/contracts';
import type { ReportFormat, ScheduleFrequency } from '@eventora/db';
import { AnalyticsService } from './analytics.service';
import { ExportService } from './export.service';
import { PrismaService } from '../common/prisma.service';
import {
  AdminGuard,
  AuthContext,
  AuthGuard,
  CurrentAuth,
  OrgRoles,
  OrgScopeGuard,
} from '../common/auth.guard';
import { ZodValidationPipe } from '../common/zod.pipe';

@ApiTags('Analytics & Reports (Organizer)')
@Controller('orgs/:orgId/analytics')
@UseGuards(AuthGuard, OrgScopeGuard)
export class OrganizerAnalyticsController {
  constructor(
    private readonly analytics: AnalyticsService,
    private readonly exportsSvc: ExportService,
    private readonly prisma: PrismaService,
  ) {}

  @Get('overview')
  overview(
    @Param('orgId') orgId: string,
    @Query(new ZodValidationPipe(analyticsFilterSchema)) filter: AnalyticsFilter,
  ) {
    return this.analytics.getOrganizerOverview(orgId, filter);
  }

  @Get('sales')
  sales(
    @Param('orgId') orgId: string,
    @Query(new ZodValidationPipe(analyticsFilterSchema)) filter: AnalyticsFilter,
  ) {
    return this.analytics.getSalesReport(orgId, filter);
  }

  @Get('payments')
  payments(
    @Param('orgId') orgId: string,
    @Query(new ZodValidationPipe(analyticsFilterSchema)) filter: AnalyticsFilter,
  ) {
    return this.analytics.getPaymentsReport(orgId, filter);
  }

  @Get('attendance')
  attendance(
    @Param('orgId') orgId: string,
    @Query(new ZodValidationPipe(analyticsFilterSchema)) filter: AnalyticsFilter,
  ) {
    return this.analytics.getAttendanceReport(orgId, filter);
  }

  /** Live attendance updates via Server-Sent Events (§8, target <= 5s). */
  @Sse('attendance/stream')
  attendanceStream(
    @Param('orgId') orgId: string,
    @Query('eventId') eventId?: string,
  ): Observable<MessageEvent> {
    return interval(4000).pipe(
      startWith(0),
      switchMap(() => this.analytics.getAttendanceReport(orgId, { eventId })),
      map((data) => ({ data }) as MessageEvent),
    );
  }

  @Get('delivery')
  delivery(
    @Param('orgId') orgId: string,
    @Query(new ZodValidationPipe(analyticsFilterSchema)) filter: AnalyticsFilter,
  ) {
    return this.analytics.getDeliveryReport(orgId, filter);
  }

  @Get('promoters')
  promoters(
    @Param('orgId') orgId: string,
    @Query(new ZodValidationPipe(analyticsFilterSchema)) filter: AnalyticsFilter,
  ) {
    return this.analytics.getPromotersReport(orgId, filter);
  }

  // ───────────── Saved Views ─────────────

  @Get('views')
  listViews(@Param('orgId') orgId: string, @CurrentAuth() ctx: AuthContext) {
    return this.prisma.client.savedView.findMany({
      where: { organizationId: orgId, userId: ctx.user.id, scope: 'ORGANIZER' },
      orderBy: { createdAt: 'desc' },
    });
  }

  @Post('views')
  createView(
    @Param('orgId') orgId: string,
    @CurrentAuth() ctx: AuthContext,
    @Body(new ZodValidationPipe(savedViewSchema))
    body: { reportKey: string; name: string; filters: Record<string, unknown>; columns?: string[] },
  ) {
    return this.prisma.client.savedView.create({
      data: {
        organizationId: orgId,
        userId: ctx.user.id,
        scope: 'ORGANIZER',
        reportKey: body.reportKey,
        name: body.name,
        filters: body.filters as object,
        columns: (body.columns as object | undefined) ?? undefined,
      },
    });
  }

  @Delete('views/:viewId')
  async deleteView(
    @Param('orgId') orgId: string,
    @Param('viewId') viewId: string,
    @CurrentAuth() ctx: AuthContext,
  ) {
    await this.prisma.client.savedView.deleteMany({
      where: { id: viewId, organizationId: orgId, userId: ctx.user.id },
    });
    return { ok: true };
  }

  // ───────────── Scheduled Reports ─────────────

  @Get('schedules')
  listSchedules(@Param('orgId') orgId: string) {
    return this.prisma.client.reportSchedule.findMany({
      where: { organizationId: orgId, scope: 'ORGANIZER' },
      orderBy: { createdAt: 'desc' },
    });
  }

  @Post('schedules')
  @OrgRoles('OWNER', 'ADMIN', 'MANAGER')
  createSchedule(
    @Param('orgId') orgId: string,
    @CurrentAuth() ctx: AuthContext,
    @Body(new ZodValidationPipe(reportScheduleSchema))
    body: {
      reportKey: string;
      name: string;
      frequency: ScheduleFrequency;
      format: ReportFormat;
      filters: Record<string, unknown>;
      recipients: string[];
      active: boolean;
    },
  ) {
    const nextRunAt = new Date(
      Date.now() +
        (body.frequency === 'DAILY'
          ? 86400_000
          : body.frequency === 'WEEKLY'
            ? 7 * 86400_000
            : 30 * 86400_000),
    );
    return this.prisma.client.reportSchedule.create({
      data: {
        organizationId: orgId,
        userId: ctx.user.id,
        scope: 'ORGANIZER',
        reportKey: body.reportKey,
        name: body.name,
        frequency: body.frequency,
        format: body.format,
        filters: body.filters as object,
        recipients: body.recipients as object,
        active: body.active,
        nextRunAt,
      },
    });
  }

  @Delete('schedules/:scheduleId')
  @OrgRoles('OWNER', 'ADMIN', 'MANAGER')
  async deleteSchedule(@Param('orgId') orgId: string, @Param('scheduleId') scheduleId: string) {
    await this.prisma.client.reportSchedule.deleteMany({
      where: { id: scheduleId, organizationId: orgId },
    });
    return { ok: true };
  }

  // ───────────── Exports (PDF / Excel / CSV) ─────────────

  @Get('exports')
  listExports(@Param('orgId') orgId: string) {
    return this.exportsSvc.listExports(orgId, 'ORGANIZER');
  }

  @Post('exports')
  @OrgRoles('OWNER', 'ADMIN', 'MANAGER')
  createExport(
    @Param('orgId') orgId: string,
    @CurrentAuth() ctx: AuthContext,
    @Body(new ZodValidationPipe(createExportSchema))
    body: {
      reportKey: ReportKey;
      format: ReportFormat;
      pageSize: 'A4' | 'LETTER';
      orientation: 'PORTRAIT' | 'LANDSCAPE';
      filters: Record<string, unknown>;
      maskPii: boolean;
    },
    @Req() req: Request,
  ) {
    return this.exportsSvc.createExport({
      scope: 'ORGANIZER',
      organizationId: orgId,
      userId: ctx.user.id,
      userEmail: ctx.user.email,
      reportKey: body.reportKey,
      format: body.format,
      pageSize: body.pageSize,
      orientation: body.orientation,
      filters: body.filters as Partial<AnalyticsFilter>,
      maskPii: body.maskPii,
      req,
    });
  }

  @Get('exports/:exportId/download')
  async downloadExport(
    @Param('orgId') orgId: string,
    @Param('exportId') exportId: string,
    @Res() res: Response,
  ) {
    const file = await this.exportsSvc.downloadExport(exportId, orgId, 'ORGANIZER');
    res.setHeader('Content-Type', file.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
    res.send(file.body);
  }
}

@ApiTags('Analytics & Reports (Admin)')
@Controller('admin/analytics')
@UseGuards(AdminGuard)
export class AdminAnalyticsController {
  constructor(
    private readonly analytics: AnalyticsService,
    private readonly exportsSvc: ExportService,
  ) {}

  @Get('platform')
  platform(@Query(new ZodValidationPipe(analyticsFilterSchema)) filter: AnalyticsFilter) {
    return this.analytics.getAdminPlatformReport(filter);
  }

  @Get('exports')
  listExports() {
    return this.exportsSvc.listExports(null, 'ADMIN');
  }

  @Post('exports')
  createExport(
    @CurrentAuth() ctx: AuthContext,
    @Body(new ZodValidationPipe(createExportSchema))
    body: {
      reportKey: ReportKey;
      format: ReportFormat;
      pageSize: 'A4' | 'LETTER';
      orientation: 'PORTRAIT' | 'LANDSCAPE';
      filters: Record<string, unknown>;
      maskPii: boolean;
    },
    @Req() req: Request,
  ) {
    return this.exportsSvc.createExport({
      scope: 'ADMIN',
      organizationId: null,
      userId: ctx.user.id,
      userEmail: ctx.user.email,
      reportKey: 'admin_platform',
      format: body.format,
      pageSize: body.pageSize,
      orientation: body.orientation,
      filters: body.filters as Partial<AnalyticsFilter>,
      maskPii: body.maskPii,
      req,
    });
  }

  @Get('exports/:exportId/download')
  async downloadExport(@Param('exportId') exportId: string, @Res() res: Response) {
    const file = await this.exportsSvc.downloadExport(exportId, null, 'ADMIN');
    res.setHeader('Content-Type', file.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
    res.send(file.body);
  }
}

@ApiTags('Public Analytics Tracking')
@Controller('public/events')
export class PublicAnalyticsController {
  constructor(private readonly analytics: AnalyticsService) {}

  @Post(':slug/track')
  track(
    @Param('slug') slug: string,
    @Body(new ZodValidationPipe(trackAnalyticsSchema))
    body: {
      eventType: 'PAGE_VIEW' | 'TICKET_SELECT' | 'CHECKOUT_START';
      sessionId?: string;
      buyerCountry?: string;
      channel?: string;
    },
  ) {
    return this.analytics.trackEvent(slug, body);
  }
}
