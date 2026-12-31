import {
  Body,
  Controller,
  Get,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import {
  changePasswordSchema,
  displayPreferencesSchema,
  forgotPasswordSchema,
  loginSchema,
  mfaChallengeSchema,
  mfaEnableSchema,
  registerSchema,
  resetPasswordSchema,
  updateProfileSchema,
  verifyCodeSchema,
  type DisplayPreferences,
  type LoginInput,
  type RegisterInput,
} from '@eventora/contracts';
import { AuthService } from './auth.service';
import { AuthContext, AuthGuard, CurrentAuth } from '../common/auth.guard';
import { ZodValidationPipe } from '../common/zod.pipe';

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('register')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  register(
    @Body(new ZodValidationPipe(registerSchema)) body: RegisterInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.auth.register(body, req, res);
  }

  @Post('login')
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  login(
    @Body(new ZodValidationPipe(loginSchema)) body: LoginInput,
    @Query('audience') audience: string | undefined,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const aud = audience === 'admin' ? 'ADMIN' : 'WEB';
    return this.auth.login(body, aud, req, res);
  }

  @Post('mfa/setup')
  @UseGuards(AuthGuard)
  setupMfa(@CurrentAuth() ctx: AuthContext) {
    return this.auth.setupMfa(ctx.user.id);
  }

  @Post('mfa/setup-challenge')
  setupMfaChallenge(@Body() body: { challengeToken: string }) {
    return this.auth.setupMfaWithChallenge(body?.challengeToken ?? '');
  }

  @Post('mfa/enable')
  @UseGuards(AuthGuard)
  enableMfa(
    @CurrentAuth() ctx: AuthContext,
    @Body(new ZodValidationPipe(mfaEnableSchema)) body: { code: string },
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.auth.enableMfa(ctx.user.id, body.code, ctx.sessionId, ctx.audience, req, res);
  }

  @Post('mfa/verify')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  verifyMfa(
    @Body(new ZodValidationPipe(mfaChallengeSchema)) body: { challengeToken: string; code: string },
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.auth.verifyMfaChallenge(body.challengeToken, body.code, req, res);
  }

  @Post('refresh')
  refresh(
    @Query('audience') audience: string | undefined,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.auth.refresh(audience === 'admin' ? 'ADMIN' : 'WEB', req, res);
  }

  @Post('logout')
  @UseGuards(AuthGuard)
  logout(
    @CurrentAuth() ctx: AuthContext,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.auth.logout(ctx.sessionId, ctx.audience, res);
  }

  @Get('ui-controls')
  uiControls() {
    return this.auth.getUiControls();
  }

  @Get('preferences')
  @UseGuards(AuthGuard)
  getPreferences(@CurrentAuth() ctx: AuthContext) {
    return this.auth.getDisplayPreferences(ctx.user);
  }

  @Patch('preferences')
  @UseGuards(AuthGuard)
  updatePreferences(
    @CurrentAuth() ctx: AuthContext,
    @Body(new ZodValidationPipe(displayPreferencesSchema.partial()))
    body: Partial<DisplayPreferences>,
    @Req() req: Request,
  ) {
    return this.auth.updateDisplayPreferences(ctx.user, body, req);
  }

  @Get('me')
  @UseGuards(AuthGuard)
  me(@CurrentAuth() ctx: AuthContext) {
    return this.auth.getMe(ctx.user.id);
  }

  @Patch('profile')
  @UseGuards(AuthGuard)
  updateProfile(
    @CurrentAuth() ctx: AuthContext,
    @Body(new ZodValidationPipe(updateProfileSchema))
    body: { name?: string; mobile?: string | null },
  ) {
    return this.auth.updateProfile(ctx.user, body);
  }

  @Post('change-password')
  @UseGuards(AuthGuard)
  changePassword(
    @CurrentAuth() ctx: AuthContext,
    @Body(new ZodValidationPipe(changePasswordSchema))
    body: { currentPassword: string; newPassword: string },
    @Req() req: Request,
  ) {
    return this.auth.changePassword(
      ctx.user,
      ctx.sessionId,
      body.currentPassword,
      body.newPassword,
      req,
    );
  }

  @Post('verify-email/request')
  @UseGuards(AuthGuard)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async requestEmailVerify(@CurrentAuth() ctx: AuthContext) {
    await this.auth.sendVerificationCode(ctx.user, 'EMAIL_VERIFY', ctx.user.email);
    return { ok: true };
  }

  @Post('verify-email/confirm')
  @UseGuards(AuthGuard)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  confirmEmail(
    @CurrentAuth() ctx: AuthContext,
    @Body(new ZodValidationPipe(verifyCodeSchema)) body: { code: string },
  ) {
    return this.auth.confirmEmail(ctx.user.id, body.code);
  }

  @Post('verify-mobile/request')
  @UseGuards(AuthGuard)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  requestMobileVerify(@CurrentAuth() ctx: AuthContext) {
    return this.auth.requestMobileVerify(ctx.user);
  }

  @Post('verify-mobile/confirm')
  @UseGuards(AuthGuard)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  confirmMobile(
    @CurrentAuth() ctx: AuthContext,
    @Body(new ZodValidationPipe(verifyCodeSchema)) body: { code: string },
  ) {
    return this.auth.confirmMobile(ctx.user.id, body.code);
  }

  @Post('forgot-password')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  forgotPassword(@Body(new ZodValidationPipe(forgotPasswordSchema)) body: { email: string }) {
    return this.auth.forgotPassword(body.email);
  }

  @Post('reset-password')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  resetPassword(
    @Body(new ZodValidationPipe(resetPasswordSchema))
    body: { email: string; code: string; password: string },
    @Req() req: Request,
  ) {
    return this.auth.resetPassword(body.email, body.code, body.password, req);
  }

  @Get('me/export')
  @UseGuards(AuthGuard)
  exportMyData(@CurrentAuth() ctx: AuthContext) {
    return this.auth.exportPersonalData(ctx.user.id);
  }

  @Post('me/delete-account')
  @UseGuards(AuthGuard)
  deleteMyAccount(
    @CurrentAuth() ctx: AuthContext,
    @Body() body: { reason?: string },
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.auth.deleteAccount(ctx.user.id, body?.reason, req, res);
  }
}
