import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { AuthModule } from '../auth/auth.module';
import { FeedbackController, PlatformFeedbackController } from './feedback.controller';
import { FeedbackService } from './feedback.service';
import { PlatformAutomationsModule } from '../platform-automations/automations.module';

@Module({ imports: [PrismaModule, AuthModule, PlatformAutomationsModule], controllers: [FeedbackController, PlatformFeedbackController], providers: [FeedbackService] })
export class FeedbackModule {}
