import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { env } from '../common/env';
import {
  paginationSchema,
  registrationSchema,
  reportEventSchema,
  unlockEventSchema,
  type RegistrationInput,
} from '@eventora/contracts';
import { PublicEventsService } from './public-events.service';
import { AuthContext, AuthGuard, CurrentAuth, OptionalAuthGuard } from '../common/auth.guard';
import { ZodValidationPipe } from '../common/zod.pipe';

@ApiTags('Public Events & Registration')
@Controller('public')
export class PublicEventsController {
  constructor(private readonly pub: PublicEventsService) {}

  @Get('events')
  explore(
    @Query('category') category: string | undefined,
    @Query('country') country: string | undefined,
    @Query('date') date: string | undefined,
    @Query('sort') sort: string | undefined,
    @Query(new ZodValidationPipe(paginationSchema))
    pg: { page: number; pageSize: number; q?: string },
  ) {
    return this.pub.explore({ ...pg, category, country, date, sort });
  }

  @Get('announcements')
  announcements() {
    return this.pub.activeAnnouncements();
  }

  @Get('site-config')
  siteConfig() {
    return this.pub.getSiteConfig();
  }

  @Get('events/:slug')
  getEvent(
    @Param('slug') slug: string,
    @Headers('x-event-unlock') unlockToken: string | undefined,
  ) {
    return this.pub.getBySlug(slug, unlockToken ?? null);
  }

  @Post('events/:slug/unlock')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  unlock(
    @Param('slug') slug: string,
    @Body(new ZodValidationPipe(unlockEventSchema)) body: { password: string },
  ) {
    return this.pub.unlock(slug, body.password);
  }

  @Post('events/:slug/register')
  @UseGuards(OptionalAuthGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  register(
    @Param('slug') slug: string,
    @CurrentAuth() ctx: AuthContext | undefined,
    @Headers('x-event-unlock') unlockToken: string | undefined,
    @Body(new ZodValidationPipe(registrationSchema)) body: RegistrationInput,
    @Req() req: Request,
  ) {
    return this.pub.register(slug, body, ctx?.user.id ?? null, unlockToken ?? null, req);
  }

  @Post('events/:slug/report')
  @UseGuards(OptionalAuthGuard)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  report(
    @Param('slug') slug: string,
    @CurrentAuth() ctx: AuthContext | undefined,
    @Body(new ZodValidationPipe(reportEventSchema))
    body: { reason: string; details?: string | null; email?: string | null },
    @Req() req: Request,
  ) {
    return this.pub.reportEvent(slug, body, ctx?.user.id ?? null, req);
  }

  @Post('passes/lookup/request-otp')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  requestLookupOtp(@Body() body: { contact?: string }) {
    return this.pub.requestPassLookupOtp({ contact: body?.contact ?? '' });
  }

  @Post('passes/lookup/verify-otp')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  verifyLookupOtp(@Body() body: { challengeToken?: string; code?: string }) {
    return this.pub.verifyPassLookupOtp({
      challengeToken: body?.challengeToken ?? '',
      code: body?.code ?? '',
    });
  }

  @Get('passes/:reference')
  @UseGuards(OptionalAuthGuard)
  getPass(
    @Param('reference') reference: string,
    @Query('t') tokenQuery: string | undefined,
    @Headers('x-pass-token') tokenHeader: string | undefined,
    @CurrentAuth() ctx: AuthContext | undefined,
    @Req() req: Request,
  ) {
    const sessionCookie = (req.cookies as Record<string, string> | undefined)?.ev_pass_session;
    const sessionHeader = req.headers['x-pass-session'] as string | undefined;
    return this.pub.getPassByReference(reference, {
      userId: ctx?.user.id ?? null,
      platformRole: ctx?.user.platformRole ?? null,
      accessToken: tokenQuery || tokenHeader || null,
      sessionToken: sessionHeader || sessionCookie || null,
    });
  }

  @Post('passes/:reference/request-otp')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  requestPassOtp(
    @Param('reference') reference: string,
    @Body() body: { channel?: 'email' | 'sms'; contact?: string },
  ) {
    return this.pub.requestPassOtp(reference, body ?? {});
  }

  @Post('passes/:reference/verify-otp')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async verifyPassOtp(
    @Param('reference') reference: string,
    @Body() body: { challengeToken?: string; code?: string },
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.pub.verifyPassOtp(reference, {
      challengeToken: body?.challengeToken ?? '',
      code: body?.code ?? '',
    });
    res.cookie('ev_pass_session', result.passSessionToken, {
      httpOnly: true,
      sameSite: 'lax',
      secure: env.cookieSecure,
      maxAge: 24 * 60 * 60 * 1000,
    });
    return result;
  }

  @Post('passes/:reference/verify-contact')
  @Throttle({ default: { limit: 8, ttl: 60_000 } })
  async verifyPassContact(
    @Param('reference') reference: string,
    @Body() body: { contact?: string },
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.pub.verifyPassContact(reference, {
      contact: body?.contact ?? '',
    });
    res.cookie('ev_pass_session', result.passSessionToken, {
      httpOnly: true,
      sameSite: 'lax',
      secure: env.cookieSecure,
      maxAge: 24 * 60 * 60 * 1000,
    });
    return result;
  }

  @Get('me/registrations')
  @UseGuards(AuthGuard)
  myRegistrations(@CurrentAuth() ctx: AuthContext) {
    return this.pub.myRegistrations(ctx.user.id);
  }
}
