import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { AuthModule } from '../auth/auth.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { AutomationsController } from './automations.controller';
import { AutomationsService } from './automations.service';
import { RulesService } from './rules.service';

@Module({ imports: [PrismaModule, AuthModule, NotificationsModule], controllers: [AutomationsController], providers: [AutomationsService, RulesService], exports: [AutomationsService, RulesService] })
export class PlatformAutomationsModule {}
