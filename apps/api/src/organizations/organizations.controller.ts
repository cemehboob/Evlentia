import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import type { MembershipRole } from '@eventora/db';
import {
  addMemberSchema,
  createOrgSchema,
  updateMemberSchema,
  updateOrgSchema,
  verificationRequestSchema,
  type CreateOrgInput,
} from '@eventora/contracts';
import { OrganizationsService } from './organizations.service';
import {
  AuthContext,
  AuthGuard,
  CurrentAuth,
  OrgRoles,
  OrgScopeGuard,
} from '../common/auth.guard';
import { ZodValidationPipe } from '../common/zod.pipe';

@ApiTags('Organizations')
@Controller('orgs')
@UseGuards(AuthGuard)
export class OrganizationsController {
  constructor(private readonly orgs: OrganizationsService) {}

  @Get()
  list(@CurrentAuth() ctx: AuthContext) {
    return this.orgs.listForUser(ctx.user.id);
  }

  @Post()
  create(
    @CurrentAuth() ctx: AuthContext,
    @Body(new ZodValidationPipe(createOrgSchema)) body: CreateOrgInput,
    @Req() req: Request,
  ) {
    return this.orgs.create(ctx.user.id, body, req);
  }

  @Get(':orgId')
  @UseGuards(OrgScopeGuard)
  getOne(@Param('orgId') orgId: string) {
    return this.orgs.getById(orgId);
  }

  @Patch(':orgId')
  @UseGuards(OrgScopeGuard)
  @OrgRoles('OWNER', 'ADMIN')
  update(
    @Param('orgId') orgId: string,
    @CurrentAuth() ctx: AuthContext,
    @Body(new ZodValidationPipe(updateOrgSchema)) body: Record<string, unknown>,
    @Req() req: Request,
  ) {
    return this.orgs.update(orgId, ctx.user.id, body, req);
  }

  @Get(':orgId/members')
  @UseGuards(OrgScopeGuard)
  listMembers(@Param('orgId') orgId: string) {
    return this.orgs.listMembers(orgId);
  }

  @Post(':orgId/members')
  @UseGuards(OrgScopeGuard)
  @OrgRoles('OWNER', 'ADMIN')
  addMember(
    @Param('orgId') orgId: string,
    @CurrentAuth() ctx: AuthContext,
    @Body(new ZodValidationPipe(addMemberSchema))
    body: { email: string; role: MembershipRole },
    @Req() req: Request,
  ) {
    return this.orgs.addMember(orgId, ctx.user.id, body, req);
  }

  @Patch(':orgId/members/:memberId')
  @UseGuards(OrgScopeGuard)
  @OrgRoles('OWNER', 'ADMIN')
  updateMember(
    @Param('orgId') orgId: string,
    @Param('memberId') memberId: string,
    @CurrentAuth() ctx: AuthContext,
    @Body(new ZodValidationPipe(updateMemberSchema)) body: { role: MembershipRole },
    @Req() req: Request,
  ) {
    return this.orgs.updateMember(orgId, memberId, ctx.user.id, body.role, req);
  }

  @Delete(':orgId/members/:memberId')
  @UseGuards(OrgScopeGuard)
  @OrgRoles('OWNER', 'ADMIN')
  removeMember(
    @Param('orgId') orgId: string,
    @Param('memberId') memberId: string,
    @CurrentAuth() ctx: AuthContext,
    @Req() req: Request,
  ) {
    return this.orgs.removeMember(orgId, memberId, ctx.user.id, req);
  }

  @Post(':orgId/verification')
  @UseGuards(OrgScopeGuard)
  @OrgRoles('OWNER', 'ADMIN')
  submitVerification(
    @Param('orgId') orgId: string,
    @CurrentAuth() ctx: AuthContext,
    @Body(new ZodValidationPipe(verificationRequestSchema)) body: Record<string, unknown>,
    @Req() req: Request,
  ) {
    return this.orgs.submitVerification(orgId, ctx.user.id, body, req);
  }
}
