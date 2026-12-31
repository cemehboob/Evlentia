import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { CommonModule } from './common/common.module';
import { AuthModule } from './auth/auth.module';
import { OrganizationsModule } from './organizations/organizations.module';
import { EventsModule } from './events/events.module';
import { PublicEventsModule } from './public/public-events.module';
import { AdminModule } from './admin/admin.module';
import { AnalyticsModule } from './analytics/analytics.module';
import { CommerceModule } from './commerce/commerce.module';
import { CheckInModule } from './checkin/checkin.module';
import { GrowthModule } from './growth/growth.module';
import { HealthController } from './health.controller';
import { env } from './common/env';

@Module({
  imports: [
    ThrottlerModule.forRoot([
      {
        ttl: 60_000,
        limit: env.isTest ? 10_000 : 120,
      },
    ]),
    CommonModule,
    AuthModule,
    OrganizationsModule,
    EventsModule,
    PublicEventsModule,
    AdminModule,
    AnalyticsModule,
    CommerceModule,
    CheckInModule,
    GrowthModule,
  ],
  controllers: [HealthController],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
