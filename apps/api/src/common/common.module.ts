import { Global, Module } from '@nestjs/common';
import { PrismaService } from './prisma.service';
import { AdaptersService } from './adapters.service';
import { QueueService } from './queue.service';
import { AuditService } from './audit.service';
import { AdminGuard, AuthGuard, OptionalAuthGuard, OrgScopeGuard } from './auth.guard';

@Global()
@Module({
  providers: [
    PrismaService,
    AdaptersService,
    QueueService,
    AuditService,
    AuthGuard,
    OptionalAuthGuard,
    OrgScopeGuard,
    AdminGuard,
  ],
  exports: [
    PrismaService,
    AdaptersService,
    QueueService,
    AuditService,
    AuthGuard,
    OptionalAuthGuard,
    OrgScopeGuard,
    AdminGuard,
  ],
})
export class CommonModule {}
