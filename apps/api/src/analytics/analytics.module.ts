import { Module } from '@nestjs/common';
import { AnalyticsService } from './analytics.service';
import { BrandingService } from './branding.service';
import { ExportService } from './export.service';
import { BrandingController } from './branding.controller';
import {
  AdminAnalyticsController,
  OrganizerAnalyticsController,
  PublicAnalyticsController,
} from './analytics.controller';

@Module({
  controllers: [
    BrandingController,
    OrganizerAnalyticsController,
    AdminAnalyticsController,
    PublicAnalyticsController,
  ],
  providers: [AnalyticsService, BrandingService, ExportService],
  exports: [AnalyticsService, BrandingService, ExportService],
})
export class AnalyticsModule {}
