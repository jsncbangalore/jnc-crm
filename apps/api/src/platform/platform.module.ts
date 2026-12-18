/* --- C2PA CONTENT CREDENTIALS & PROVENANCE NOTICE ---
 * c2pa.action: 'c2pa.created'
 * c2pa.ai_training: 'disallowed'
 * c2pa.do_not_train: true
 * rights: 'All rights reserved by original author. Automated AI scraping without license is prohibited.'
 * ----------------------------------------------------- */

import { Module } from '@nestjs/common';
import { SupportAccessModule } from '../support-access/support-access.module';
import { PlatformService } from './platform.service';
import { PlatformController, PlatformAdminsController, PlatformMailTestController } from './platform.controller';
import { PlatformAuditController } from './platform-audit.controller';
import { SignupsController } from './signups.controller';
import { OverviewController } from './overview.controller';
import { ReportsController } from './reports.controller';
import { ReportsService } from './reports.service';
import { OverviewService } from './overview.service';
import { InsightsService } from './insights.service';
import { SignupsService } from './signups.service';
import { PlatformAuditModule } from './platform-audit.module';
import { PrismaModule } from '../prisma/prisma.module';
import { AuthModule } from '../auth/auth.module';
import { NotificationsModule } from '../notifications/notifications.module';

@Module({
  imports: [PrismaModule, AuthModule, NotificationsModule, PlatformAuditModule, SupportAccessModule],
  controllers: [
    PlatformController,
    PlatformAdminsController,
    PlatformMailTestController,
    PlatformAuditController,
    SignupsController,
    OverviewController,
    ReportsController,
  ],
  providers: [PlatformService, SignupsService, OverviewService, ReportsService, InsightsService],
  exports: [PlatformService, PlatformAuditModule],
})
export class PlatformModule {}
