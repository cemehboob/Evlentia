import { Module } from '@nestjs/common';
import { CheckInService } from './checkin.service';
import {
  AdminTicketScannerController,
  CheckInController,
  OrgTicketScannerController,
  PushTokenController,
} from './checkin.controller';

@Module({
  controllers: [
    CheckInController,
    PushTokenController,
    OrgTicketScannerController,
    AdminTicketScannerController,
  ],
  providers: [CheckInService],
  exports: [CheckInService],
})
export class CheckInModule {}
