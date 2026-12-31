import { Module } from '@nestjs/common';
import { EventsController } from './events.controller';
import { MediaController } from './media.controller';
import { EventsService } from './events.service';
import { OrganizationsModule } from '../organizations/organizations.module';

@Module({
  imports: [OrganizationsModule],
  controllers: [EventsController, MediaController],
  providers: [EventsService],
  exports: [EventsService],
})
export class EventsModule {}
