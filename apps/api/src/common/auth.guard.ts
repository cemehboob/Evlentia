import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
  UnauthorizedException,
  createParamDecorator,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import type { MembershipRole, PlatformRole, User } from '@eventora/db';
import { PrismaService } from './prisma.service';
import { AccessTokenPayload, verifyToken } from './crypto';

export interface AuthContext {
  user: User;
  sessionId: string;
  audience: 'WEB' | 'ADMIN' | 'MOBILE';
  mfaVerified: boolean;
}

export interface OrgContext {
  organizationId: string;
  role: MembershipRole | 'PLATFORM_ADMIN';
}

export interface AuthedRequest extends Request {
  auth?: AuthContext;
  org?: OrgContext;
}

export const ORG_ROLES_KEY = 'evlentia:org_roles';
export const OrgRoles = (...roles: MembershipRole[]) => SetMetadata(ORG_ROLES_KEY, roles);

export const SUPER_ADMIN_KEY = 'evlentia:super_admin';
export const RequireSuperAdmin = () => SetMetadata(SUPER_ADMIN_KEY, true);

export const CurrentAuth = createParamDecorator((_data: unknown, ctx: ExecutionContext) => {
  const req = ctx.switchToHttp().getRequest<AuthedRequest>();
  return req.auth;
});

export function extractToken(req: Request, audienceHint?: 'WEB' | 'ADMIN'): string | null {
  const header = req.headers.authorization;
  if (header?.startsWith('Bearer ')) return header.slice(7).trim();
  const cookies = (req.cookies ?? {}) as Record<string, string | undefined>;
  if (audienceHint === 'ADMIN') {
    return cookies.ev_admin_access ?? null;
  }
  return cookies.ev_access ?? cookies.ev_admin_access ?? null;
}

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    const token = extractToken(req);
    if (!token) throw new UnauthorizedException('Sign in to continue');

    const payload = verifyToken<AccessTokenPayload>(token);
    if (!payload) throw new UnauthorizedException('Your session has expired');

    const session = await this.prisma.client.session.findUnique({
      where: { id: payload.sid },
      include: { user: true },
    });
    if (!session || session.revokedAt || session.expiresAt < new Date()) {
      throw new UnauthorizedException('Your session is no longer active');
    }
    if (session.user.status !== 'ACTIVE') {
      throw new ForbiddenException('Your account has been suspended');
    }

    req.auth = {
      user: session.user,
      sessionId: session.id,
      audience: session.audience,
      mfaVerified: session.mfaVerified,
    };
    return true;
  }
}

@Injectable()
export class OptionalAuthGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    const token = extractToken(req);
    if (!token) return true;
    const payload = verifyToken<AccessTokenPayload>(token);
    if (!payload) return true;
    const session = await this.prisma.client.session.findUnique({
      where: { id: payload.sid },
      include: { user: true },
    });
    if (session && !session.revokedAt && session.expiresAt >= new Date() && session.user.status === 'ACTIVE') {
      req.auth = {
        user: session.user,
        sessionId: session.id,
        audience: session.audience,
        mfaVerified: session.mfaVerified,
      };
    }
    return true;
  }
}

/**
 * Enforces tenant isolation on organization-scoped routes.
 * Requires AuthGuard to run first.
 */
@Injectable()
export class OrgScopeGuard implements CanActivate {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    if (!req.auth) throw new UnauthorizedException('Sign in to continue');

    const rawOrgId = req.params.orgId;
    const orgId = Array.isArray(rawOrgId) ? rawOrgId[0] : rawOrgId;
    if (!orgId) throw new ForbiddenException('Organization scope is required');

    const allowedRoles = this.reflector.getAllAndOverride<MembershipRole[] | undefined>(
      ORG_ROLES_KEY,
      [ctx.getHandler(), ctx.getClass()],
    );

    const membership = await this.prisma.client.membership.findUnique({
      where: {
        organizationId_userId: {
          organizationId: orgId,
          userId: req.auth.user.id,
        },
      },
      include: { organization: true },
    });

    if (!membership) {
      // Super admins may access any org for platform operations
      if (
        req.auth.user.platformRole === 'SUPER_ADMIN' &&
        (!req.auth.user.mfaEnabled || req.auth.mfaVerified)
      ) {
        req.org = { organizationId: orgId, role: 'PLATFORM_ADMIN' };
        return true;
      }
      throw new ForbiddenException('You do not have access to this organization');
    }

    if (membership.organization.status !== 'ACTIVE') {
      throw new ForbiddenException('This organization is currently suspended');
    }

    if (allowedRoles && allowedRoles.length > 0 && !allowedRoles.includes(membership.role)) {
      throw new ForbiddenException('Your role does not allow this action');
    }

    req.org = { organizationId: orgId, role: membership.role };
    return true;
  }
}

/**
 * Protects all /api/v1/admin/* endpoints.
 * Requires platformRole (SUPER_ADMIN or SUPPORT) AND a verified MFA session.
 */
@Injectable()
export class AdminGuard implements CanActivate {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    const token = extractToken(req, 'ADMIN') ?? extractToken(req);
    if (!token) throw new UnauthorizedException('Administrator sign-in required');

    const payload = verifyToken<AccessTokenPayload>(token);
    if (!payload) throw new UnauthorizedException('Your administrator session has expired');

    const session = await this.prisma.client.session.findUnique({
      where: { id: payload.sid },
      include: { user: true },
    });
    if (!session || session.revokedAt || session.expiresAt < new Date()) {
      throw new UnauthorizedException('Your administrator session is no longer active');
    }
    if (session.user.status !== 'ACTIVE') {
      throw new ForbiddenException('Account suspended');
    }

    const allowed: PlatformRole[] = ['SUPER_ADMIN', 'SUPPORT'];
    if (!allowed.includes(session.user.platformRole)) {
      throw new ForbiddenException('Administrator privileges required');
    }

    if (session.user.mfaEnabled && !session.mfaVerified) {
      throw new ForbiddenException('Multi-factor authentication is required for this account');
    }

    const superOnly = this.reflector.getAllAndOverride<boolean>(SUPER_ADMIN_KEY, [
      ctx.getHandler(),
      ctx.getClass(),
    ]);
    if (superOnly && session.user.platformRole !== 'SUPER_ADMIN') {
      throw new ForbiddenException('Super administrator privileges required for this action');
    }

    req.auth = {
      user: session.user,
      sessionId: session.id,
      audience: session.audience,
      mfaVerified: session.mfaVerified,
    };
    return true;
  }
}
