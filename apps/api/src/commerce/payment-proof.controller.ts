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
  AdminGuard,
  AuthContext,
  AuthGuard,
  CurrentAuth,
  OrgRoles,
  OrgScopeGuard,
  RequireSuperAdmin,
} from '../common/auth.guard';
import { PaymentProofService } from './payment-proof.service';

@ApiTags('Public Payment Proof')
@Controller('public')
export class PublicPaymentProofController {
  constructor(private readonly proofs: PaymentProofService) {}

  @Get('events/:slug/payment-methods')
  listEventMethods(@Param('slug') slug: string) {
    return this.proofs.listPublicEventPaymentMethods(slug);
  }

  @Post('orders/:reference/payment-proof')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024 } }))
  submitProof(
    @Param('reference') reference: string,
    @UploadedFile() file: { buffer: Buffer; size: number; mimetype?: string } | undefined,
    @Body()
    body: {
      paymentMethodId?: string;
      enteredReference: string;
      enteredDate: string;
      enteredAmountMinor: string | number;
      whatsappOptIn?: string | boolean;
    },
    @Req() req: Request,
  ) {
    return this.proofs.submitPaymentProof({
      reference,
      paymentMethodId: body.paymentMethodId || null,
      enteredReference: body.enteredReference,
      enteredDate: body.enteredDate,
      enteredAmountMinor: Number(body.enteredAmountMinor),
      whatsappOptIn: body.whatsappOptIn === true || body.whatsappOptIn === 'true',
      file,
      req,
    });
  }
}

@ApiTags('Organizer Payment Methods & Slip Review')
@Controller('orgs/:orgId')
@UseGuards(AuthGuard, OrgScopeGuard)
export class OrgPaymentProofController {
  constructor(private readonly proofs: PaymentProofService) {}

  @Get('payment-methods')
  @OrgRoles('OWNER', 'ADMIN', 'MANAGER', 'FINANCE')
  listMethods(@Param('orgId') orgId: string) {
    return this.proofs.listOrgPaymentMethods(orgId, false);
  }

  @Post('payment-methods')
  @OrgRoles('OWNER', 'ADMIN', 'FINANCE')
  createMethod(
    @Param('orgId') orgId: string,
    @CurrentAuth() auth: AuthContext,
    @Req() req: Request,
    @Body() body: any,
  ) {
    return this.proofs.createPaymentMethod(orgId, auth.user.id, body, req);
  }

  @Patch('payment-methods/:methodId')
  @OrgRoles('OWNER', 'ADMIN', 'FINANCE')
  toggleMethod(
    @Param('orgId') orgId: string,
    @Param('methodId') methodId: string,
    @CurrentAuth() auth: AuthContext,
    @Req() req: Request,
    @Body() body: { isActive: boolean },
  ) {
    return this.proofs.togglePaymentMethod(orgId, methodId, Boolean(body.isActive), auth.user.id, req);
  }

  @Delete('payment-methods/:methodId')
  @OrgRoles('OWNER', 'ADMIN')
  deleteMethod(
    @Param('orgId') orgId: string,
    @Param('methodId') methodId: string,
    @CurrentAuth() auth: AuthContext,
    @Req() req: Request,
  ) {
    return this.proofs.deletePaymentMethod(orgId, methodId, auth.user.id, req);
  }

  @Get('payment-proofs')
  @OrgRoles('OWNER', 'ADMIN', 'MANAGER', 'FINANCE')
  listProofs(@Param('orgId') orgId: string, @Query('status') status?: string) {
    return this.proofs.listOrgProofs(orgId, status);
  }

  @Post('payment-proofs/:proofId/approve')
  @OrgRoles('OWNER', 'ADMIN', 'FINANCE')
  approveProof(
    @Param('orgId') orgId: string,
    @Param('proofId') proofId: string,
    @CurrentAuth() auth: AuthContext,
    @Req() req: Request,
    @Body() body: { confirmedFundsReceived?: boolean; note?: string },
  ) {
    return this.proofs.approveProof(orgId, proofId, auth.user.id, body, req);
  }

  @Post('payment-proofs/:proofId/reject')
  @OrgRoles('OWNER', 'ADMIN', 'FINANCE')
  rejectProof(
    @Param('orgId') orgId: string,
    @Param('proofId') proofId: string,
    @CurrentAuth() auth: AuthContext,
    @Req() req: Request,
    @Body() body: { reason: string },
  ) {
    return this.proofs.rejectProof(orgId, proofId, auth.user.id, body.reason, req);
  }

  @Post('payment-proofs/:proofId/request-info')
  @OrgRoles('OWNER', 'ADMIN', 'FINANCE')
  requestInfo(
    @Param('orgId') orgId: string,
    @Param('proofId') proofId: string,
    @CurrentAuth() auth: AuthContext,
    @Req() req: Request,
    @Body() body: { note: string },
  ) {
    return this.proofs.requestMoreInfo(orgId, proofId, auth.user.id, body.note, req);
  }
}

@ApiTags('Admin AI Models')
@Controller('admin/ai-models')
@UseGuards(AdminGuard)
export class AdminAiModelsController {
  constructor(private readonly proofs: PaymentProofService) {}

  @Get()
  listModels() {
    return this.proofs.listAiModels();
  }

  @Patch(':id')
  @RequireSuperAdmin()
  updateModel(
    @Param('id') id: string,
    @CurrentAuth() auth: AuthContext,
    @Req() req: Request,
    @Body() body: any,
  ) {
    return this.proofs.updateAiModel(auth.user.id, id, body, req);
  }

  @Post(':id/test')
  @RequireSuperAdmin()
  testModel(@Param('id') id: string) {
    return this.proofs.testAiModel(id);
  }
}
