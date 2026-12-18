import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { AuthModule } from '../auth/auth.module';
import { FeedbackController, PlatformBookingsController, PlatformFeedbackController, SupportBookingsController } from './feedback.controller';
import { BookingsService } from './bookings.service';
import { FeedbackService } from './feedback.service';
import { PlatformAutomationsModule } from '../platform-automations/automations.module';

@Module({ imports: [PrismaModule, AuthModule, PlatformAutomationsModule], controllers: [FeedbackController, PlatformFeedbackController, SupportBookingsController, PlatformBookingsController], providers: [FeedbackService, BookingsService] })
export class FeedbackModule {}
