import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import argon2 from 'argon2';
import QRCode from 'qrcode';
import type { Request, Response } from 'express';
import type { CodePurpose, SessionAudience, User } from '@eventora/db';
import {
  DEFAULT_DISPLAY_PREFERENCES,
  DEFAULT_UI_CONTROLS,
  displayPreferencesSchema,
  uiControlsSchema,
  type DisplayPreferences,
  type LoginInput,
  type RegisterInput,
  type UiControls,
} from '@eventora/contracts';
import { PrismaService } from '../common/prisma.service';
import { QueueService } from '../common/queue.service';
import { AuditService } from '../common/audit.service';
import {
  decryptSecret,
  encryptSecret,
  generateTotpSecret,
  randomOtp,
  randomToken,
  sha256,
  signToken,
  totpUri,
  verifyToken,
  verifyTotp,
} from '../common/crypto';
import { env } from '../common/env';

const ACCESS_TTL_SEC = 15 * 60; // 15 minutes
const REFRESH_TTL_MS = 14 * 24 * 60 * 60 * 1000; // 14 days
const CODE_TTL_MS = 15 * 60 * 1000; // 15 minutes
const MAX_CODE_ATTEMPTS = 5;

export function sanitizeUser(u: User) {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    mobile: u.mobile,
    status: u.status,
    platformRole: u.platformRole,
    mfaEnabled: u.mfaEnabled,
    emailVerifiedAt: u.emailVerifiedAt,
    mobileVerifiedAt: u.mobileVerifiedAt,
    preferredLocale: u.preferredLocale,
    displayPreferences: (u.displayPreferences as DisplayPreferences | null) ?? null,
    lastLoginAt: u.lastLoginAt,
    createdAt: u.createdAt,
  };
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly queue: QueueService,
    private readonly audit: AuditService,
  ) {}

  private cookieNames(audience: SessionAudience) {
    return audience === 'ADMIN'
      ? { access: 'ev_admin_access', refresh: 'ev_admin_refresh' }
      : { access: 'ev_access', refresh: 'ev_refresh' };
  }

  private setSessionCookies(
    res: Response,
    audience: SessionAudience,
    accessToken: string,
    refreshToken: string,
  ) {
    const names = this.cookieNames(audience);
    const common = {
      httpOnly: true,
      sameSite: 'lax' as const,
      secure: env.cookieSecure,
      path: '/',
    };
    res.cookie(names.access, accessToken, { ...common, maxAge: ACCESS_TTL_SEC * 1000 });
    res.cookie(names.refresh, refreshToken, { ...common, maxAge: REFRESH_TTL_MS });
  }

  clearSessionCookies(res: Response, audience: SessionAudience) {
    const names = this.cookieNames(audience);
    res.clearCookie(names.access, { path: '/' });
    res.clearCookie(names.refresh, { path: '/' });
  }

  private async issueSession(
    user: User,
    audience: SessionAudience,
    mfaVerified: boolean,
    req: Request,
    res: Response,
  ) {
    const refreshRaw = randomToken(32);
    const session = await this.prisma.client.session.create({
      data: {
        userId: user.id,
        audience,
        refreshTokenHash: sha256(refreshRaw),
        mfaVerified,
        userAgent: req.headers['user-agent']?.slice(0, 300) ?? null,
        ip: req.ip ?? null,
        expiresAt: new Date(Date.now() + REFRESH_TTL_MS),
      },
    });

    const accessToken = signToken(
      { sub: user.id, sid: session.id, aud: audience, mfa: mfaVerified },
      ACCESS_TTL_SEC,
    );
    this.setSessionCookies(res, audience, accessToken, refreshRaw);
    return { accessToken, session };
  }

  async register(input: RegisterInput, req: Request, res: Response) {
    const existing = await this.prisma.client.user.findUnique({
      where: { email: input.email },
    });
    if (existing) {
      throw new ConflictException('An account with this email already exists');
    }

    const passwordHash = await argon2.hash(input.password, { type: argon2.argon2id });
    const user = await this.prisma.client.user.create({
      data: {
        name: input.name,
        email: input.email,
        mobile: input.mobile ?? null,
        passwordHash,
      },
    });

    await this.sendVerificationCode(user, 'EMAIL_VERIFY', user.email);
    const { accessToken } = await this.issueSession(user, 'WEB', false, req, res);

    await this.audit.log({
      actorId: user.id,
      action: 'auth.register',
      entity: 'User',
      entityId: user.id,
      req,
    });

    return { user: sanitizeUser(user), accessToken };
  }

  async login(
    input: LoginInput,
    audience: SessionAudience,
    req: Request,
    res: Response,
  ) {
    const user = await this.prisma.client.user.findUnique({
      where: { email: input.email },
    });

    if (!user) {
      throw new UnauthorizedException('Incorrect email or password');
    }
    if (user.status !== 'ACTIVE') {
      throw new ForbiddenException('Your account has been suspended');
    }
    if (user.lockedUntil && user.lockedUntil > new Date()) {
      throw new ForbiddenException('Too many failed sign-in attempts. Try again in 15 minutes.');
    }

    const valid = await argon2.verify(user.passwordHash, input.password);
    if (!valid) {
      const failed = user.failedLogins + 1;
      await this.prisma.client.user.update({
        where: { id: user.id },
        data: {
          failedLogins: failed,
          lockedUntil: failed >= 5 ? new Date(Date.now() + 15 * 60 * 1000) : null,
        },
      });
      throw new UnauthorizedException('Incorrect email or password');
    }

    if (audience === 'ADMIN' && user.platformRole === 'NONE') {
      throw new ForbiddenException('Administrator privileges are required for this portal');
    }

    // Reset lockout counter on valid password
    await this.prisma.client.user.update({
      where: { id: user.id },
      data: { failedLogins: 0, lockedUntil: null, lastLoginAt: new Date() },
    });

    // Admin portal ALWAYS requires MFA
    if (audience === 'ADMIN' && !user.mfaEnabled) {
      const challengeToken = signToken(
        { sub: user.id, purpose: 'MFA_SETUP', aud: 'ADMIN' },
        10 * 60,
      );
      return { mfaSetupRequired: true, challengeToken };
    }

    if (user.mfaEnabled) {
      if (input.mfaCode && user.mfaSecret) {
        const secret = decryptSecret(user.mfaSecret);
        if (!verifyTotp(secret, input.mfaCode)) {
          throw new UnauthorizedException('Invalid authentication code');
        }
        const { accessToken } = await this.issueSession(user, audience, true, req, res);
        await this.audit.log({
          actorId: user.id,
          action: 'auth.login',
          entity: 'User',
          entityId: user.id,
          data: { audience, mfa: true },
          req,
        });
        return { user: sanitizeUser(user), accessToken };
      }

      const challengeToken = signToken(
        { sub: user.id, purpose: 'MFA_VERIFY', aud: audience },
        5 * 60,
      );
      return { mfaRequired: true, challengeToken };
    }

    const { accessToken } = await this.issueSession(user, audience, false, req, res);
    await this.audit.log({
      actorId: user.id,
      action: 'auth.login',
      entity: 'User',
      entityId: user.id,
      data: { audience, mfa: false },
      req,
    });
    return { user: sanitizeUser(user), accessToken };
  }

  async setupMfa(userId: string) {
    const user = await this.prisma.client.user.findUnique({ where: { id: userId } });
    if (!user) throw new UnauthorizedException();

    const secret = generateTotpSecret();
    await this.prisma.client.user.update({
      where: { id: user.id },
      data: { mfaSecret: encryptSecret(secret) },
    });

    const uri = totpUri(user.email, secret);
    const qrDataUrl = await QRCode.toDataURL(uri, { width: 220, margin: 1 });
    return { secret, otpauthUri: uri, qrDataUrl };
  }

  async setupMfaWithChallenge(challengeToken: string) {
    const payload = verifyToken<{ sub: string; purpose: string; aud: SessionAudience }>(
      challengeToken,
    );
    if (!payload || payload.purpose !== 'MFA_SETUP') {
      throw new UnauthorizedException('Your MFA setup challenge has expired. Sign in again.');
    }
    return this.setupMfa(payload.sub);
  }

  async enableMfa(
    userId: string,
    code: string,
    sessionId: string | null,
    audience: SessionAudience,
    req: Request,
    res: Response,
  ) {
    const user = await this.prisma.client.user.findUnique({ where: { id: userId } });
    if (!user || !user.mfaSecret) {
      throw new BadRequestException('Start MFA setup before enabling it');
    }
    const secret = decryptSecret(user.mfaSecret);
    if (!verifyTotp(secret, code)) {
      throw new BadRequestException('That code did not match. Check your authenticator app and try again.');
    }

    const updated = await this.prisma.client.user.update({
      where: { id: user.id },
      data: { mfaEnabled: true },
    });

    let accessToken: string | undefined;
    if (sessionId) {
      await this.prisma.client.session.update({
        where: { id: sessionId },
        data: { mfaVerified: true },
      });
      accessToken = signToken(
        { sub: updated.id, sid: sessionId, aud: audience, mfa: true },
        ACCESS_TTL_SEC,
      );
      const names = this.cookieNames(audience);
      res.cookie(names.access, accessToken, {
        httpOnly: true,
        sameSite: 'lax',
        secure: env.cookieSecure,
        path: '/',
        maxAge: ACCESS_TTL_SEC * 1000,
      });
    } else {
      const issued = await this.issueSession(updated, audience, true, req, res);
      accessToken = issued.accessToken;
    }

    await this.audit.log({
      actorId: user.id,
      action: 'auth.mfa.enabled',
      entity: 'User',
      entityId: user.id,
      req,
    });

    return { user: sanitizeUser(updated), accessToken };
  }

  async verifyMfaChallenge(challengeToken: string, code: string, req: Request, res: Response) {
    const payload = verifyToken<{ sub: string; purpose: string; aud: SessionAudience }>(
      challengeToken,
    );
    if (!payload || (payload.purpose !== 'MFA_VERIFY' && payload.purpose !== 'MFA_SETUP')) {
      throw new UnauthorizedException('Authentication challenge expired. Sign in again.');
    }
    if (payload.purpose === 'MFA_SETUP') {
      return this.enableMfa(payload.sub, code, null, payload.aud, req, res);
    }

    const user = await this.prisma.client.user.findUnique({ where: { id: payload.sub } });
    if (!user || !user.mfaSecret || user.status !== 'ACTIVE') {
      throw new UnauthorizedException('Unable to verify authentication code');
    }
    const secret = decryptSecret(user.mfaSecret);
    if (!verifyTotp(secret, code)) {
      throw new UnauthorizedException('Invalid authentication code');
    }

    const { accessToken } = await this.issueSession(user, payload.aud, true, req, res);
    await this.audit.log({
      actorId: user.id,
      action: 'auth.login',
      entity: 'User',
      entityId: user.id,
      data: { audience: payload.aud, mfa: true },
      req,
    });
    return { user: sanitizeUser(user), accessToken };
  }

  async refresh(audience: SessionAudience, req: Request, res: Response) {
    const names = this.cookieNames(audience);
    const raw = (req.cookies as Record<string, string | undefined> | undefined)?.[names.refresh];
    if (!raw) throw new UnauthorizedException('No refresh token');

    const hash = sha256(raw);
    const session = await this.prisma.client.session.findFirst({
      where: { OR: [{ refreshTokenHash: hash }, { previousHash: hash }] },
      include: { user: true },
    });

    if (!session || session.revokedAt || session.expiresAt < new Date()) {
      this.clearSessionCookies(res, audience);
      throw new UnauthorizedException('Session expired');
    }

    // Reuse detection: if previousHash matched, a rotated token was replayed
    if (session.previousHash === hash) {
      await this.prisma.client.session.update({
        where: { id: session.id },
        data: { revokedAt: new Date() },
      });
      this.clearSessionCookies(res, audience);
      throw new UnauthorizedException('Session revoked due to token reuse');
    }

    if (session.user.status !== 'ACTIVE') {
      throw new ForbiddenException('Account suspended');
    }

    const nextRefresh = randomToken(32);
    await this.prisma.client.session.update({
      where: { id: session.id },
      data: {
        previousHash: session.refreshTokenHash,
        refreshTokenHash: sha256(nextRefresh),
        lastUsedAt: new Date(),
        expiresAt: new Date(Date.now() + REFRESH_TTL_MS),
      },
    });

    const accessToken = signToken(
      {
        sub: session.user.id,
        sid: session.id,
        aud: session.audience,
        mfa: session.mfaVerified,
      },
      ACCESS_TTL_SEC,
    );
    this.setSessionCookies(res, session.audience, accessToken, nextRefresh);
    return { user: sanitizeUser(session.user), accessToken };
  }

  async logout(sessionId: string, audience: SessionAudience, res: Response) {
    await this.prisma.client.session.updateMany({
      where: { id: sessionId },
      data: { revokedAt: new Date() },
    });
    this.clearSessionCookies(res, audience);
    return { ok: true };
  }

  async sendVerificationCode(user: User, purpose: CodePurpose, target: string) {
    const code = randomOtp();
    await this.prisma.client.verificationCode.create({
      data: {
        userId: user.id,
        purpose,
        target,
        codeHash: sha256(code),
        expiresAt: new Date(Date.now() + CODE_TTL_MS),
      },
    });

    if (purpose === 'MOBILE_VERIFY') {
      await this.queue.sendSms({
        to: target,
        body: `Your Evlentia verification code is ${code}. It expires in 15 minutes.`,
      });
    } else if (purpose === 'PASSWORD_RESET') {
      const resetLink = `${env.webUrl}/auth/login?mode=reset&email=${encodeURIComponent(target)}&code=${code}`;
      await this.queue.sendEmail({
        to: target,
        subject: 'Reset your Evlentia password',
        text: `Use this 6-digit code to reset your Evlentia password: ${code}\n\nOr click this link to set your new password directly:\n${resetLink}\n\nThis code expires in 15 minutes. If you did not request a reset, you can ignore this email.`,
      });
    } else {
      await this.queue.sendEmail({
        to: target,
        subject: 'Verify your Evlentia email',
        text: `Welcome to Evlentia!\n\nYour 6-digit verification code is: ${code}\n\nIt expires in 15 minutes.`,
      });
    }
  }

  async confirmCode(userId: string, purpose: CodePurpose, code: string) {
    const latest = await this.prisma.client.verificationCode.findFirst({
      where: { userId, purpose, usedAt: null },
      orderBy: { createdAt: 'desc' },
    });
    if (!latest || latest.expiresAt < new Date()) {
      throw new BadRequestException('This code has expired. Request a new one.');
    }
    if (latest.attempts >= MAX_CODE_ATTEMPTS) {
      throw new BadRequestException('Too many incorrect attempts. Request a new code.');
    }
    if (latest.codeHash !== sha256(code)) {
      await this.prisma.client.verificationCode.update({
        where: { id: latest.id },
        data: { attempts: { increment: 1 } },
      });
      throw new BadRequestException('Incorrect verification code');
    }

    await this.prisma.client.verificationCode.update({
      where: { id: latest.id },
      data: { usedAt: new Date() },
    });
    return latest;
  }

  async confirmEmail(userId: string, code: string) {
    await this.confirmCode(userId, 'EMAIL_VERIFY', code);
    const user = await this.prisma.client.user.update({
      where: { id: userId },
      data: { emailVerifiedAt: new Date() },
    });
    return { user: sanitizeUser(user) };
  }

  async requestMobileVerify(user: User) {
    if (!user.mobile) {
      throw new BadRequestException('Add a mobile number to your profile first');
    }
    await this.sendVerificationCode(user, 'MOBILE_VERIFY', user.mobile);
    return { ok: true };
  }

  async confirmMobile(userId: string, code: string) {
    await this.confirmCode(userId, 'MOBILE_VERIFY', code);
    const user = await this.prisma.client.user.update({
      where: { id: userId },
      data: { mobileVerifiedAt: new Date() },
    });
    return { user: sanitizeUser(user) };
  }

  async forgotPassword(email: string) {
    const user = await this.prisma.client.user.findUnique({ where: { email } });
    // Always return ok to avoid user enumeration
    if (user && user.status === 'ACTIVE') {
      await this.sendVerificationCode(user, 'PASSWORD_RESET', user.email);
    }
    return { ok: true };
  }

  async resetPassword(email: string, code: string, newPassword: string, req: Request) {
    const user = await this.prisma.client.user.findUnique({ where: { email } });
    if (!user) throw new BadRequestException('Invalid reset code');

    await this.confirmCode(user.id, 'PASSWORD_RESET', code);
    const passwordHash = await argon2.hash(newPassword, { type: argon2.argon2id });
    await this.prisma.client.$transaction([
      this.prisma.client.user.update({
        where: { id: user.id },
        data: { passwordHash, failedLogins: 0, lockedUntil: null },
      }),
      this.prisma.client.session.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);

    await this.audit.log({
      actorId: user.id,
      action: 'auth.password_reset',
      entity: 'User',
      entityId: user.id,
      req,
    });
    return { ok: true };
  }

  async changePassword(
    user: User,
    currentSessionId: string,
    currentPassword: string,
    newPassword: string,
    req: Request,
  ) {
    const ok = await argon2.verify(user.passwordHash, currentPassword);
    if (!ok) throw new BadRequestException('Current password is incorrect');
    const passwordHash = await argon2.hash(newPassword, { type: argon2.argon2id });
    await this.prisma.client.$transaction([
      this.prisma.client.user.update({
        where: { id: user.id },
        data: { passwordHash },
      }),
      this.prisma.client.session.updateMany({
        where: { userId: user.id, id: { not: currentSessionId }, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);
    await this.audit.log({
      actorId: user.id,
      action: 'auth.password_changed',
      entity: 'User',
      entityId: user.id,
      req,
    });
    return { ok: true };
  }

  async updateProfile(user: User, input: { name?: string; mobile?: string | null }) {
    const mobileChanged = input.mobile !== undefined && input.mobile !== user.mobile;
    const updated = await this.prisma.client.user.update({
      where: { id: user.id },
      data: {
        name: input.name ?? user.name,
        mobile: input.mobile !== undefined ? input.mobile : user.mobile,
        mobileVerifiedAt: mobileChanged ? null : user.mobileVerifiedAt,
      },
    });
    return { user: sanitizeUser(updated) };
  }

  async getUiControls(): Promise<UiControls> {
    const row = await this.prisma.client.platformSetting.findUnique({
      where: { key: 'platform' },
    });
    const raw = (row?.value as { uiControls?: unknown } | null)?.uiControls;
    const parsed = uiControlsSchema.safeParse(raw ?? DEFAULT_UI_CONTROLS);
    return parsed.success ? parsed.data : DEFAULT_UI_CONTROLS;
  }

  async getDisplayPreferences(user: User) {
    const uiControls = await this.getUiControls();
    const parsed = displayPreferencesSchema.safeParse(
      user.displayPreferences ?? uiControls.defaults ?? DEFAULT_DISPLAY_PREFERENCES,
    );
    return {
      preferences: parsed.success ? parsed.data : DEFAULT_DISPLAY_PREFERENCES,
      uiControls,
    };
  }

  async updateDisplayPreferences(user: User, input: Partial<DisplayPreferences>, req: Request) {
    const uiControls = await this.getUiControls();
    const isSuperAdmin = user.platformRole === 'SUPER_ADMIN';
    if (!isSuperAdmin && !uiControls.allowUserCustomization) {
      throw new ForbiddenException('Display customization is currently disabled by administrator');
    }

    const currentParsed = displayPreferencesSchema.safeParse(
      user.displayPreferences ?? uiControls.defaults ?? DEFAULT_DISPLAY_PREFERENCES,
    );
    const current = currentParsed.success ? currentParsed.data : DEFAULT_DISPLAY_PREFERENCES;

    // For non-super-admins, only apply fields that Admin has enabled
    const merged: DisplayPreferences = {
      themeMode:
        isSuperAdmin || uiControls.showThemeMode
          ? (input.themeMode ?? current.themeMode)
          : current.themeMode,
      menuStyle:
        isSuperAdmin || uiControls.showMenuStyle
          ? (input.menuStyle ?? current.menuStyle)
          : current.menuStyle,
      layoutDensity:
        isSuperAdmin || uiControls.showLayoutDensity
          ? (input.layoutDensity ?? current.layoutDensity)
          : current.layoutDensity,
      fontSize:
        isSuperAdmin || uiControls.showFontSize
          ? (input.fontSize ?? current.fontSize)
          : current.fontSize,
      fontColor:
        isSuperAdmin || uiControls.showFontColor
          ? (input.fontColor !== undefined ? input.fontColor : current.fontColor)
          : current.fontColor,
      backgroundColor:
        isSuperAdmin || uiControls.showBackgroundColor
          ? (input.backgroundColor !== undefined ? input.backgroundColor : current.backgroundColor)
          : current.backgroundColor,
      accentColor:
        isSuperAdmin || uiControls.showAccentColor
          ? (input.accentColor !== undefined ? input.accentColor : current.accentColor)
          : current.accentColor,
    };

    const updated = await this.prisma.client.user.update({
      where: { id: user.id },
      data: { displayPreferences: merged as object },
    });

    await this.audit.log({
      actorId: user.id,
      action: 'user.display_preferences.update',
      entity: 'User',
      entityId: user.id,
      data: merged as unknown as Record<string, unknown>,
      req,
    });

    return {
      preferences: merged,
      uiControls,
      user: sanitizeUser(updated),
    };
  }

  async getMe(userId: string) {
    const [user, uiControls] = await Promise.all([
      this.prisma.client.user.findUnique({
        where: { id: userId },
        include: {
          memberships: {
            include: {
              organization: {
                select: {
                  id: true,
                  name: true,
                  slug: true,
                  country: true,
                  currency: true,
                  status: true,
                  verificationStatus: true,
                  logoKey: true,
                },
              },
            },
            orderBy: { createdAt: 'asc' },
          },
        },
      }),
      this.getUiControls(),
    ]);
    if (!user) throw new UnauthorizedException();
    return {
      user: sanitizeUser(user),
      uiControls,
      memberships: user.memberships.map((m) => ({
        id: m.id,
        role: m.role,
        organization: {
          ...m.organization,
          logoUrl: m.organization.logoKey
            ? `${env.apiUrl}/api/v1/media/${m.organization.logoKey}`
            : null,
        },
      })),
    };
  }

  async exportPersonalData(userId: string) {
    const [user, memberships, attendees, orders, consents] = await Promise.all([
      this.prisma.client.user.findUnique({ where: { id: userId } }),
      this.prisma.client.membership.findMany({
        where: { userId },
        include: { organization: { select: { id: true, name: true, slug: true } } },
      }),
      this.prisma.client.attendee.findMany({
        where: { userId },
        include: { event: { select: { title: true, slug: true, startsAt: true } } },
      }),
      this.prisma.client.order.findMany({
        where: { buyerId: userId },
        select: { id: true, currency: true, totalMinor: true, status: true, createdAt: true },
      }),
      this.prisma.client.consentRecord.findMany({ where: { userId } }),
    ]);
    if (!user) throw new UnauthorizedException();

    await this.prisma.client.dataRequest.create({
      data: { userId, type: 'EXPORT', status: 'COMPLETED', processedAt: new Date() },
    });

    return {
      exportedAt: new Date().toISOString(),
      user: sanitizeUser(user),
      memberships,
      registrations: attendees,
      orders,
      consents,
    };
  }

  async deleteAccount(userId: string, reason: string | undefined, req: Request, res: Response) {
    const user = await this.prisma.client.user.findUnique({ where: { id: userId } });
    if (!user) throw new UnauthorizedException();
    if (user.platformRole === 'SUPER_ADMIN') {
      throw new ForbiddenException('Super Admin accounts cannot be self-deleted');
    }

    const anonymizedEmail = `deleted-${user.id.slice(0, 8)}@deleted.evlentia.local`;
    await this.prisma.client.$transaction([
      this.prisma.client.user.update({
        where: { id: userId },
        data: {
          name: 'Deleted User',
          email: anonymizedEmail,
          mobile: null,
          status: 'SUSPENDED',
          mfaEnabled: false,
          mfaSecret: null,
        },
      }),
      this.prisma.client.session.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
      this.prisma.client.dataRequest.create({
        data: {
          userId,
          type: 'DELETE',
          status: 'COMPLETED',
          reason: reason ?? 'User self-service deletion',
          processedAt: new Date(),
        },
      }),
    ]);

    await this.audit.log({
      actorId: userId,
      action: 'auth.account_deleted',
      entity: 'User',
      entityId: userId,
      req,
    });

    this.clearSessionCookies(res, 'WEB');
    return { ok: true };
  }
}
