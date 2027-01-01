import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import {
  AdminGuard,
  AuthContext,
  CurrentAuth,
  RequireSuperAdmin,
} from '../common/auth.guard';
import { WhatsAppService } from './whatsapp.service';

@ApiTags('Admin WhatsApp')
@Controller('admin/whatsapp')
@UseGuards(AdminGuard)
export class AdminWhatsAppController {
  constructor(private readonly wa: WhatsAppService) {}

  @Get('config')
  getConfig() {
    return this.wa.getConfig();
  }

  @Put('config')
  @RequireSuperAdmin()
  saveConfig(
    @CurrentAuth() auth: AuthContext,
    @Req() req: Request,
    @Body()
    body: {
      provider: 'SANDBOX' | 'OPENWA' | 'CLOUD_API';
      environment: 'TEST' | 'PRODUCTION';
      baseUrl?: string | null;
      sessionId?: string | null;
      phoneNumberId?: string | null;
      businessAccountId?: string | null;
      apiKey?: string | null;
      webhookSecret?: string | null;
    },
  ) {
    return this.wa.saveConfig(auth.user.id, body, req);
  }

  @Post('test')
  @RequireSuperAdmin()
  sendTest(@Body() body: { phoneE164: string; text?: string }) {
    return this.wa.sendMessage({
      phoneE164: body.phoneE164,
      templateKey: 'admin_test',
      text: body.text?.trim() || 'Evlentia WhatsApp test message — connection is working!',
      idempotencyKey: `wa-test:${body.phoneE164}:${Date.now()}`,
    });
  }

  @Get('messages')
  listMessages(@Query('limit') limit?: string) {
    return this.wa.listMessages(Number(limit ?? 50));
  }

  @Post('test-recipients')
  @RequireSuperAdmin()
  addRecipient(
    @CurrentAuth() auth: AuthContext,
    @Body() body: { phoneE164: string; label?: string },
  ) {
    return this.wa.addTestRecipient(auth.user.id, body.phoneE164, body.label);
  }

  @Delete('test-recipients/:phone')
  @RequireSuperAdmin()
  removeRecipient(@Param('phone') phone: string) {
    return this.wa.removeTestRecipient(decodeURIComponent(phone));
  }
}

@ApiTags('WhatsApp Webhooks')
@Controller('webhooks/whatsapp')
export class WhatsAppWebhookController {
  constructor(private readonly wa: WhatsAppService) {}

  @Post(':provider')
  receive(
    @Param('provider') provider: string,
    @Headers('x-openwa-signature') openwaSig: string | undefined,
    @Headers('x-hub-signature-256') metaSig: string | undefined,
    @Body() body: any,
  ) {
    const raw = JSON.stringify(body ?? {});
    return this.wa.handleWebhook(provider, raw, openwaSig ?? metaSig, body);
  }
}
