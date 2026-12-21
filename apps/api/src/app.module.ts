/* --- C2PA CONTENT CREDENTIALS & PROVENANCE NOTICE ---
 * c2pa.action: 'c2pa.created'
 * c2pa.ai_training: 'disallowed'
 * c2pa.do_not_train: true
 * rights: 'All rights reserved by original author. Automated AI scraping without license is prohibited.'
 * ----------------------------------------------------- */

import { Module } from '@nestjs/common';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { DualKeyThrottlerGuard } from './common/dual-key-throttler.guard';
import { ImpersonationAuditInterceptor } from './common/impersonation-audit.interceptor';
import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './auth/auth.module';
import { AuditModule } from './audit/audit.module';
import { NotificationsModule } from './notifications/notifications.module';
import { LeadsModule } from './leads/leads.module';
import { WebhooksModule } from './webhooks/webhooks.module';
import { OrdersModule } from './orders/orders.module';
import { InventoryModule } from './inventory/inventory.module';
import { SuppliersModule } from './suppliers/suppliers.module';
import { DashboardModule } from './dashboard/dashboard.module';
import { InvoicingModule } from './invoicing/invoicing.module';
import { UsersModule } from './users/users.module';
import { TeamsModule } from './teams/teams.module';
import { CompaniesModule } from './companies/companies.module';
import { QuotationsModule } from './quotations/quotations.module';
import { BackupModule } from './backup/backup.module';
import { SettingsModule } from './settings/settings.module';
import { ActivitiesModule } from './activities/activities.module';
import { ProjectsModule } from './projects/projects.module';
import { FlowsModule } from './flows/flows.module';
import { WhatsAppModule } from './whatsapp/whatsapp.module';
import { LeadSourcesModule } from './lead-sources/lead-sources.module';
import { RememberModule } from './remember/remember.module';
import { FeedbackModule } from './feedback/feedback.module';
import { SupportAccessModule } from './support-access/support-access.module';
import { AccessRequestsModule } from './access-requests/access-requests.module';
import { PlatformAutomationsModule } from './platform-automations/automations.module';
import { PlatformModule } from './platform/platform.module';
import { PlatformAuditModule } from './platform/platform-audit.module';
import { LedgerModule } from './ledger/ledger.module';
import { PaymentsModule } from './payments/payments.module';
import { HealthController } from './health/health.controller';
import { ClientErrorsController } from './common/client-errors.controller';

@Module({
  imports: [
    ThrottlerModule.forRoot([
      {
        name: 'default',
        ttl: 60000,
        limit: (process.env.NODE_ENV === 'production' || process.env.NODE_ENV === 'staging') ? 100 : 10000,
      },
    ]),
    PrismaModule,
    AuthModule,
    AuditModule,
    NotificationsModule,
    LeadsModule,
    WebhooksModule,
    OrdersModule,
    InventoryModule,
    SuppliersModule,
    DashboardModule,
    InvoicingModule,
    UsersModule,
    TeamsModule,
    CompaniesModule,
    QuotationsModule,
    BackupModule,
    SettingsModule,
    ActivitiesModule,
    ProjectsModule,
    FlowsModule,
    LeadSourcesModule,
    WhatsAppModule,
    RememberModule,
    FeedbackModule,
    SupportAccessModule,
    AccessRequestsModule,
    PlatformAutomationsModule,
    PlatformModule,
    PlatformAuditModule,
    LedgerModule,
    PaymentsModule,
  ],
  controllers: [HealthController, ClientErrorsController],
  providers: [
    {
      provide: APP_GUARD,
      useClass: DualKeyThrottlerGuard,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: ImpersonationAuditInterceptor,
    },
  ],
})
export class AppModule {}
