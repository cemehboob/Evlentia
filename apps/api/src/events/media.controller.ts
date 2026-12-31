import {
  Controller,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { AdaptersService } from '../common/adapters.service';
import { PrismaService } from '../common/prisma.service';
import { CurrentAuth, OptionalAuthGuard, type AuthContext } from '../common/auth.guard';
import { verifyMediaToken } from '../common/crypto';

@Controller('media')
export class MediaController {
  constructor(
    private readonly adapters: AdaptersService,
    private readonly prisma: PrismaService,
  ) {}

  @Get('*path')
  @UseGuards(OptionalAuthGuard)
  async get(
    @Param('path') pathParam: string | string[],
    @Query('sig') sig: string | undefined,
    @CurrentAuth() ctx: AuthContext | undefined,
    @Res() res: Response,
  ) {
    const key = Array.isArray(pathParam) ? pathParam.join('/') : pathParam;

    // Protect private QR pass images (passes/<eventId>/<ticketId>.png)
    const isPrivatePass = key.startsWith('passes/');
    if (isPrivatePass) {
      let allowed = Boolean(sig && verifyMediaToken(sig, key));
      if (!allowed && ctx?.user) {
        if (ctx.user.platformRole === 'SUPER_ADMIN') {
          allowed = true;
        } else {
          const parts = key.split('/');
          const eventId = parts[1];
          if (eventId) {
            const event = await this.prisma.client.event.findUnique({
              where: { id: eventId },
              select: { organizationId: true },
            });
            if (event) {
              const member = await this.prisma.client.membership.findUnique({
                where: {
                  organizationId_userId: {
                    organizationId: event.organizationId,
                    userId: ctx.user.id,
                  },
                },
              });
              if (member) allowed = true;
            }
          }
        }
      }
      if (!allowed) {
        throw new ForbiddenException('Valid pass signature or authorization required');
      }
    }

    const obj = await this.adapters.storage.get(key);
    if (!obj) throw new NotFoundException('File not found');
    res.setHeader('Content-Type', obj.contentType);
    res.setHeader(
      'Cache-Control',
      isPrivatePass ? 'private, no-store' : 'public, max-age=3600',
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(obj.body);
  }
}
