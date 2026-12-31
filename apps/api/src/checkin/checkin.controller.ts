import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import {
  checkInScanSchema,
  checkInSyncSchema,
  gateCreateSchema,
  pushTokenSchema,
  scanDeviceRegisterSchema,
  type CheckInScanInput,
  type CheckInSyncInput,
  type GateCreateInput,
  type PushTokenInput,
  type ScanDeviceRegisterInput,
} from '@eventora/contracts';
import {
  AdminGuard,
  AuthContext,
  AuthGuard,
  CurrentAuth,
  OrgRoles,
  OrgScopeGuard,
} from '../common/auth.guard';
import { ZodValidationPipe } from '../common/zod.pipe';
import { CheckInService } from './checkin.service';

@ApiTags('Gate Check-In & Scan Devices')
@ApiBearerAuth()
@UseGuards(AuthGuard, OrgScopeGuard)
@Controller('orgs/:orgId/events/:eventId')
export class CheckInController {
  constructor(private readonly checkIn: CheckInService) {}

  @Get('gates')
  @OrgRoles('OWNER', 'ADMIN', 'MANAGER')
  listGates(@Param('orgId') orgId: string, @Param('eventId') eventId: string) {
    return this.checkIn.listGates(orgId, eventId);
  }

  @Post('gates')
  @OrgRoles('OWNER', 'ADMIN', 'MANAGER')
  createGate(
    @Param('orgId') orgId: string,
    @Param('eventId') eventId: string,
    @CurrentAuth() ctx: AuthContext,
    @Body(new ZodValidationPipe(gateCreateSchema)) body: GateCreateInput,
    @Req() req: Request,
  ) {
    return this.checkIn.createGate(orgId, eventId, ctx.user.id, body, req);
  }

  @Delete('gates/:gateId')
  @OrgRoles('OWNER', 'ADMIN', 'MANAGER')
  deleteGate(
    @Param('orgId') orgId: string,
    @Param('eventId') eventId: string,
    @Param('gateId') gateId: string,
    @CurrentAuth() ctx: AuthContext,
    @Req() req: Request,
  ) {
    return this.checkIn.deleteGate(orgId, eventId, gateId, ctx.user.id, req);
  }

  @Get('devices')
  @OrgRoles('OWNER', 'ADMIN', 'MANAGER')
  listDevices(@Param('orgId') orgId: string, @Param('eventId') eventId: string) {
    return this.checkIn.listDevices(orgId, eventId);
  }

  @Post('devices')
  @OrgRoles('OWNER', 'ADMIN', 'MANAGER')
  registerDevice(
    @Param('orgId') orgId: string,
    @Param('eventId') eventId: string,
    @CurrentAuth() ctx: AuthContext,
    @Body(new ZodValidationPipe(scanDeviceRegisterSchema)) body: ScanDeviceRegisterInput,
    @Req() req: Request,
  ) {
    return this.checkIn.registerDevice(orgId, eventId, ctx.user.id, body, req);
  }

  @Delete('devices/:deviceId')
  @OrgRoles('OWNER', 'ADMIN', 'MANAGER')
  revokeDevice(
    @Param('orgId') orgId: string,
    @Param('eventId') eventId: string,
    @Param('deviceId') deviceId: string,
    @CurrentAuth() ctx: AuthContext,
    @Req() req: Request,
  ) {
    return this.checkIn.revokeDevice(orgId, eventId, deviceId, ctx.user.id, req);
  }

  @Post('checkin/scan')
  @OrgRoles('OWNER', 'ADMIN', 'MANAGER')
  scan(
    @Param('orgId') orgId: string,
    @Param('eventId') eventId: string,
    @CurrentAuth() ctx: AuthContext,
    @Body(new ZodValidationPipe(checkInScanSchema)) body: CheckInScanInput,
    @Req() req: Request,
  ) {
    return this.checkIn.scanOnline(orgId, eventId, ctx.user.id, body, req);
  }

  @Get('checkin/manifest')
  @OrgRoles('OWNER', 'ADMIN', 'MANAGER')
  manifest(@Param('orgId') orgId: string, @Param('eventId') eventId: string) {
    return this.checkIn.getOfflineManifest(orgId, eventId);
  }

  @Post('checkin/sync')
  @OrgRoles('OWNER', 'ADMIN', 'MANAGER')
  sync(
    @Param('orgId') orgId: string,
    @Param('eventId') eventId: string,
    @CurrentAuth() ctx: AuthContext,
    @Body(new ZodValidationPipe(checkInSyncSchema)) body: CheckInSyncInput,
    @Req() req: Request,
  ) {
    return this.checkIn.syncOfflineScans(orgId, eventId, ctx.user.id, body, req);
  }

  @Get('checkin/search')
  @OrgRoles('OWNER', 'ADMIN', 'MANAGER')
  search(
    @Param('orgId') orgId: string,
    @Param('eventId') eventId: string,
    @Query('q') q = '',
  ) {
    return this.checkIn.searchTickets(orgId, eventId, q);
  }
}

@ApiTags('Push Notification Tokens')
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller('push-tokens')
export class PushTokenController {
  constructor(private readonly checkIn: CheckInService) {}

  @Post()
  register(
    @CurrentAuth() ctx: AuthContext,
    @Body(new ZodValidationPipe(pushTokenSchema)) body: PushTokenInput,
  ) {
    return this.checkIn.registerPushToken(ctx.user.id, body);
  }

  @Delete()
  unregister(@CurrentAuth() ctx: AuthContext, @Body() body: { token?: string }) {
    return this.checkIn.unregisterPushToken(ctx.user.id, body?.token ?? '');
  }
}

@ApiTags('Organizer Universal Ticket Scanner')
@ApiBearerAuth()
@UseGuards(AuthGuard, OrgScopeGuard)
@Controller('orgs/:orgId/tickets')
export class OrgTicketScannerController {
  constructor(private readonly checkIn: CheckInService) {}

  @Post('scan')
  @OrgRoles('OWNER', 'ADMIN', 'MANAGER')
  scan(
    @Param('orgId') orgId: string,
    @CurrentAuth() ctx: AuthContext,
    @Body() body: { code?: string; mode?: 'CHECKIN' | 'VERIFY_ONLY'; eventId?: string },
    @Req() req: Request,
  ) {
    return this.checkIn.verifyOrScanApplicationTicket(
      {
        code: body?.code ?? '',
        mode: body?.mode,
        orgId,
        eventId: body?.eventId ?? null,
        actorId: ctx.user.id,
      },
      req,
    );
  }
}

@ApiTags('Admin Universal Ticket Scanner')
@ApiBearerAuth()
@UseGuards(AdminGuard)
@Controller('admin/tickets')
export class AdminTicketScannerController {
  constructor(private readonly checkIn: CheckInService) {}

  @Post('scan')
  scan(
    @CurrentAuth() ctx: AuthContext,
    @Body() body: { code?: string; mode?: 'CHECKIN' | 'VERIFY_ONLY' },
    @Req() req: Request,
  ) {
    return this.checkIn.verifyOrScanApplicationTicket(
      {
        code: body?.code ?? '',
        mode: body?.mode,
        orgId: null,
        eventId: null,
        actorId: ctx.user.id,
      },
      req,
    );
  }
}
