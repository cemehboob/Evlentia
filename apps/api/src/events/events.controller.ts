import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import {
  changeStatusSchema,
  createEventSchema,
  customFieldSchema,
  paginationSchema,
  reorderSchema,
  sessionSchema,
  ticketCategorySchema,
  updateEventSchema,
  type CreateEventInput,
  type CustomFieldInput,
  type EventStatus,
  type SessionInput,
  type TicketCategoryInput,
  type UpdateEventInput,
} from '@eventora/contracts';
import { EventsService } from './events.service';
import {
  AuthContext,
  AuthGuard,
  CurrentAuth,
  OrgRoles,
  OrgScopeGuard,
} from '../common/auth.guard';
import { ZodValidationPipe } from '../common/zod.pipe';

@ApiTags('Events (Organizer)')
@Controller('orgs/:orgId/events')
@UseGuards(AuthGuard, OrgScopeGuard)
export class EventsController {
  constructor(private readonly events: EventsService) {}

  @Get()
  list(
    @Param('orgId') orgId: string,
    @Query('status') status: string | undefined,
    @Query(new ZodValidationPipe(paginationSchema))
    pg: { page: number; pageSize: number; q?: string },
  ) {
    return this.events.list(orgId, { ...pg, status });
  }

  @Post()
  @OrgRoles('OWNER', 'ADMIN', 'MANAGER')
  create(
    @Param('orgId') orgId: string,
    @CurrentAuth() ctx: AuthContext,
    @Body(new ZodValidationPipe(createEventSchema)) body: CreateEventInput,
    @Req() req: Request,
  ) {
    return this.events.create(orgId, ctx.user.id, body, req);
  }

  @Get(':eventId')
  getOne(@Param('orgId') orgId: string, @Param('eventId') eventId: string) {
    return this.events.getById(orgId, eventId);
  }

  @Patch(':eventId')
  @OrgRoles('OWNER', 'ADMIN', 'MANAGER')
  update(
    @Param('orgId') orgId: string,
    @Param('eventId') eventId: string,
    @CurrentAuth() ctx: AuthContext,
    @Body(new ZodValidationPipe(updateEventSchema)) body: UpdateEventInput,
    @Req() req: Request,
  ) {
    return this.events.update(orgId, eventId, ctx.user.id, body, req);
  }

  @Post(':eventId/banner')
  @OrgRoles('OWNER', 'ADMIN', 'MANAGER')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024 } }))
  uploadBanner(
    @Param('orgId') orgId: string,
    @Param('eventId') eventId: string,
    @CurrentAuth() ctx: AuthContext,
    @UploadedFile() file: { buffer: Buffer; size: number; mimetype?: string } | undefined,
    @Req() req: Request,
  ) {
    return this.events.uploadBanner(orgId, eventId, ctx.user.id, file, req);
  }

  @Post(':eventId/gallery')
  @OrgRoles('OWNER', 'ADMIN', 'MANAGER')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024 } }))
  uploadGalleryPhoto(
    @Param('orgId') orgId: string,
    @Param('eventId') eventId: string,
    @CurrentAuth() ctx: AuthContext,
    @UploadedFile() file: { buffer: Buffer; size: number; mimetype?: string } | undefined,
    @Req() req: Request,
  ) {
    return this.events.uploadGalleryPhoto(orgId, eventId, ctx.user.id, file, req);
  }

  @Delete(':eventId/gallery/:index')
  @OrgRoles('OWNER', 'ADMIN', 'MANAGER')
  deleteGalleryPhoto(
    @Param('orgId') orgId: string,
    @Param('eventId') eventId: string,
    @Param('index') index: string,
    @CurrentAuth() ctx: AuthContext,
    @Req() req: Request,
  ) {
    return this.events.deleteGalleryPhoto(orgId, eventId, Number(index), ctx.user.id, req);
  }

  @Post(':eventId/sessions')
  @OrgRoles('OWNER', 'ADMIN', 'MANAGER')
  addSession(
    @Param('orgId') orgId: string,
    @Param('eventId') eventId: string,
    @CurrentAuth() ctx: AuthContext,
    @Body(new ZodValidationPipe(sessionSchema)) body: SessionInput,
    @Req() req: Request,
  ) {
    return this.events.addSession(orgId, eventId, ctx.user.id, body, req);
  }

  @Patch(':eventId/sessions/:sessionId')
  @OrgRoles('OWNER', 'ADMIN', 'MANAGER')
  updateSession(
    @Param('orgId') orgId: string,
    @Param('eventId') eventId: string,
    @Param('sessionId') sessionId: string,
    @CurrentAuth() ctx: AuthContext,
    @Body(new ZodValidationPipe(sessionSchema)) body: SessionInput,
    @Req() req: Request,
  ) {
    return this.events.updateSession(orgId, eventId, sessionId, ctx.user.id, body, req);
  }

  @Delete(':eventId/sessions/:sessionId')
  @OrgRoles('OWNER', 'ADMIN', 'MANAGER')
  deleteSession(
    @Param('orgId') orgId: string,
    @Param('eventId') eventId: string,
    @Param('sessionId') sessionId: string,
    @CurrentAuth() ctx: AuthContext,
    @Req() req: Request,
  ) {
    return this.events.deleteSession(orgId, eventId, sessionId, ctx.user.id, req);
  }

  @Post(':eventId/fields')
  @OrgRoles('OWNER', 'ADMIN', 'MANAGER')
  addField(
    @Param('orgId') orgId: string,
    @Param('eventId') eventId: string,
    @CurrentAuth() ctx: AuthContext,
    @Body(new ZodValidationPipe(customFieldSchema)) body: CustomFieldInput,
    @Req() req: Request,
  ) {
    return this.events.addField(orgId, eventId, ctx.user.id, body, req);
  }

  @Patch(':eventId/fields/:fieldId')
  @OrgRoles('OWNER', 'ADMIN', 'MANAGER')
  updateField(
    @Param('orgId') orgId: string,
    @Param('eventId') eventId: string,
    @Param('fieldId') fieldId: string,
    @CurrentAuth() ctx: AuthContext,
    @Body(new ZodValidationPipe(customFieldSchema)) body: CustomFieldInput,
    @Req() req: Request,
  ) {
    return this.events.updateField(orgId, eventId, fieldId, ctx.user.id, body, req);
  }

  @Delete(':eventId/fields/:fieldId')
  @OrgRoles('OWNER', 'ADMIN', 'MANAGER')
  deleteField(
    @Param('orgId') orgId: string,
    @Param('eventId') eventId: string,
    @Param('fieldId') fieldId: string,
    @CurrentAuth() ctx: AuthContext,
    @Req() req: Request,
  ) {
    return this.events.deleteField(orgId, eventId, fieldId, ctx.user.id, req);
  }

  @Post(':eventId/fields/reorder')
  @OrgRoles('OWNER', 'ADMIN', 'MANAGER')
  reorderFields(
    @Param('orgId') orgId: string,
    @Param('eventId') eventId: string,
    @Body(new ZodValidationPipe(reorderSchema)) body: { ids: string[] },
  ) {
    return this.events.reorderFields(orgId, eventId, body.ids);
  }

  @Post(':eventId/status')
  @OrgRoles('OWNER', 'ADMIN', 'MANAGER')
  changeStatus(
    @Param('orgId') orgId: string,
    @Param('eventId') eventId: string,
    @CurrentAuth() ctx: AuthContext,
    @Body(new ZodValidationPipe(changeStatusSchema))
    body: { status: EventStatus; reason?: string | null; newStartsAt?: string; notify: boolean },
    @Req() req: Request,
  ) {
    return this.events.changeStatus(orgId, eventId, ctx.user.id, body, req);
  }

  @Get(':eventId/attendees')
  @OrgRoles('OWNER', 'ADMIN', 'MANAGER')
  listAttendees(
    @Param('orgId') orgId: string,
    @Param('eventId') eventId: string,
    @Query(new ZodValidationPipe(paginationSchema))
    pg: { page: number; pageSize: number; q?: string },
  ) {
    return this.events.listAttendees(orgId, eventId, pg);
  }

  @Delete(':eventId/attendees/:attendeeId')
  @OrgRoles('OWNER', 'ADMIN', 'MANAGER')
  cancelAttendee(
    @Param('orgId') orgId: string,
    @Param('eventId') eventId: string,
    @Param('attendeeId') attendeeId: string,
    @CurrentAuth() ctx: AuthContext,
    @Req() req: Request,
  ) {
    return this.events.cancelAttendee(orgId, eventId, attendeeId, ctx.user.id, req);
  }

  @Post(':eventId/categories')
  @OrgRoles('OWNER', 'ADMIN', 'MANAGER')
  addCategory(
    @Param('orgId') orgId: string,
    @Param('eventId') eventId: string,
    @CurrentAuth() ctx: AuthContext,
    @Body(new ZodValidationPipe(ticketCategorySchema)) body: TicketCategoryInput,
    @Req() req: Request,
  ) {
    return this.events.addCategory(orgId, eventId, ctx.user.id, body, req);
  }

  @Patch(':eventId/categories/:categoryId')
  @OrgRoles('OWNER', 'ADMIN', 'MANAGER')
  updateCategory(
    @Param('orgId') orgId: string,
    @Param('eventId') eventId: string,
    @Param('categoryId') categoryId: string,
    @CurrentAuth() ctx: AuthContext,
    @Body(new ZodValidationPipe(ticketCategorySchema.partial())) body: Partial<TicketCategoryInput>,
    @Req() req: Request,
  ) {
    return this.events.updateCategory(orgId, eventId, categoryId, ctx.user.id, body, req);
  }

  @Delete(':eventId/categories/:categoryId')
  @OrgRoles('OWNER', 'ADMIN', 'MANAGER')
  deleteCategory(
    @Param('orgId') orgId: string,
    @Param('eventId') eventId: string,
    @Param('categoryId') categoryId: string,
    @CurrentAuth() ctx: AuthContext,
    @Req() req: Request,
  ) {
    return this.events.deleteCategory(orgId, eventId, categoryId, ctx.user.id, req);
  }

  @Post(':eventId/attendees/:attendeeId/mark-paid')
  @OrgRoles('OWNER', 'ADMIN', 'MANAGER')
  markCashPaid(
    @Param('orgId') orgId: string,
    @Param('eventId') eventId: string,
    @Param('attendeeId') attendeeId: string,
    @CurrentAuth() ctx: AuthContext,
    @Req() req: Request,
  ) {
    return this.events.markCashPaid(orgId, eventId, attendeeId, ctx.user.id, req);
  }
}
