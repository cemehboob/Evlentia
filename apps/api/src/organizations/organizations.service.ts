import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Request } from 'express';
import type { MembershipRole } from '@eventora/db';
import { slugify, type CreateOrgInput, type PlatformSettings } from '@eventora/contracts';
import { PrismaService } from '../common/prisma.service';
import { AuditService } from '../common/audit.service';

@Injectable()
export class OrganizationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async getPlatformSettings(): Promise<PlatformSettings | null> {
    const row = await this.prisma.client.platformSetting.findUnique({
      where: { key: 'platform' },
    });
    return (row?.value as PlatformSettings | undefined) ?? null;
  }

  async checkCountryAndCurrency(country?: string | null, currency?: string | null) {
    const settings = await this.getPlatformSettings();
    if (!settings) return;
    if (country) {
      if (settings.blockedCountries?.includes(country)) {
        throw new ForbiddenException(`Country ${country} is not currently supported`);
      }
      if (
        settings.enabledCountries &&
        settings.enabledCountries.length > 0 &&
        !settings.enabledCountries.includes(country)
      ) {
        throw new ForbiddenException(`Country ${country} is not enabled on this platform`);
      }
    }
    if (currency && settings.enabledCurrencies?.length > 0) {
      if (!settings.enabledCurrencies.includes(currency)) {
        throw new BadRequestException(`Currency ${currency} is not enabled on this platform`);
      }
    }
  }

  async listForUser(userId: string) {
    const memberships = await this.prisma.client.membership.findMany({
      where: { userId },
      include: {
        organization: {
          include: {
            _count: { select: { events: true, memberships: true } },
          },
        },
      },
      orderBy: { createdAt: 'asc' },
    });
    return memberships.map((m) => ({
      role: m.role,
      ...m.organization,
    }));
  }

  async create(userId: string, input: CreateOrgInput, req: Request) {
    await this.checkCountryAndCurrency(input.country, input.currency);

    const base = slugify(input.name) || 'org';
    let slug = base;
    for (let i = 1; i < 50; i++) {
      const exists = await this.prisma.client.organization.findUnique({ where: { slug } });
      if (!exists) break;
      slug = `${base}-${i + 1}`;
    }

    const org = await this.prisma.client.organization.create({
      data: {
        name: input.name,
        slug,
        country: input.country,
        currency: input.currency,
        contactEmail: input.contactEmail ?? null,
        memberships: {
          create: { userId, role: 'OWNER' },
        },
      },
    });

    await this.audit.log({
      organizationId: org.id,
      actorId: userId,
      action: 'organization.create',
      entity: 'Organization',
      entityId: org.id,
      data: { name: org.name, country: org.country, currency: org.currency },
      req,
    });

    return org;
  }

  async getById(orgId: string) {
    const org = await this.prisma.client.organization.findUnique({
      where: { id: orgId },
      include: {
        _count: { select: { events: true, memberships: true } },
      },
    });
    if (!org) throw new NotFoundException('Organization not found');
    return org;
  }

  async update(
    orgId: string,
    actorId: string,
    input: {
      name?: string;
      country?: string;
      currency?: string;
      contactEmail?: string | null;
      contactPhone?: string | null;
      website?: string | null;
      taxId?: string | null;
    },
    req: Request,
  ) {
    await this.checkCountryAndCurrency(input.country, input.currency);
    const org = await this.prisma.client.organization.update({
      where: { id: orgId },
      data: input,
    });
    await this.audit.log({
      organizationId: orgId,
      actorId,
      action: 'organization.update',
      entity: 'Organization',
      entityId: orgId,
      data: input,
      req,
    });
    return org;
  }

  async listMembers(orgId: string) {
    const rows = await this.prisma.client.membership.findMany({
      where: { organizationId: orgId },
      include: {
        user: {
          select: { id: true, name: true, email: true, status: true, lastLoginAt: true },
        },
      },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((r) => ({
      id: r.id,
      role: r.role,
      createdAt: r.createdAt,
      user: r.user,
    }));
  }

  async addMember(
    orgId: string,
    actorId: string,
    input: { email: string; role: MembershipRole },
    req: Request,
  ) {
    const user = await this.prisma.client.user.findUnique({ where: { email: input.email } });
    if (!user) {
      throw new NotFoundException(
        'No Evlentia account was found with that email. Ask them to register first.',
      );
    }

    const existing = await this.prisma.client.membership.findUnique({
      where: { organizationId_userId: { organizationId: orgId, userId: user.id } },
    });
    if (existing) {
      throw new ConflictException('That user is already a member of this organization');
    }

    const member = await this.prisma.client.membership.create({
      data: { organizationId: orgId, userId: user.id, role: input.role },
      include: {
        user: { select: { id: true, name: true, email: true, status: true } },
      },
    });

    await this.audit.log({
      organizationId: orgId,
      actorId,
      action: 'organization.member.add',
      entity: 'Membership',
      entityId: member.id,
      data: { userId: user.id, role: input.role },
      req,
    });
    return member;
  }

  async updateMember(
    orgId: string,
    memberId: string,
    actorId: string,
    role: MembershipRole,
    req: Request,
  ) {
    const member = await this.prisma.client.membership.findFirst({
      where: { id: memberId, organizationId: orgId },
    });
    if (!member) throw new NotFoundException('Member not found');
    if (member.role === 'OWNER') {
      throw new ForbiddenException('The organization owner role cannot be changed');
    }

    const updated = await this.prisma.client.membership.update({
      where: { id: member.id },
      data: { role },
      include: { user: { select: { id: true, name: true, email: true } } },
    });
    await this.audit.log({
      organizationId: orgId,
      actorId,
      action: 'organization.member.update',
      entity: 'Membership',
      entityId: member.id,
      data: { role },
      req,
    });
    return updated;
  }

  async removeMember(orgId: string, memberId: string, actorId: string, req: Request) {
    const member = await this.prisma.client.membership.findFirst({
      where: { id: memberId, organizationId: orgId },
    });
    if (!member) throw new NotFoundException('Member not found');
    if (member.role === 'OWNER') {
      throw new ForbiddenException('The organization owner cannot be removed');
    }

    await this.prisma.client.membership.delete({ where: { id: member.id } });
    await this.audit.log({
      organizationId: orgId,
      actorId,
      action: 'organization.member.remove',
      entity: 'Membership',
      entityId: member.id,
      data: { userId: member.userId },
      req,
    });
    return { ok: true };
  }

  async submitVerification(
    orgId: string,
    actorId: string,
    data: Record<string, unknown>,
    req: Request,
  ) {
    const org = await this.prisma.client.organization.update({
      where: { id: orgId },
      data: {
        verificationStatus: 'PENDING',
        verificationData: data as object,
        verificationNote: null,
      },
    });
    await this.audit.log({
      organizationId: orgId,
      actorId,
      action: 'organization.verification.submit',
      entity: 'Organization',
      entityId: orgId,
      req,
    });
    return org;
  }
}
