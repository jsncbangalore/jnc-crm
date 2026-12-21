import { Module } from '@nestjs/common';
import { PublicDocumentsController } from './public-documents.controller';
import { InvoicingService } from './invoicing.service';
import { InvoicingController } from './invoicing.controller';
import { PrismaModule } from '../prisma/prisma.module';
import { AuthModule } from '../auth/auth.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { AuditModule } from '../audit/audit.module';
import { LedgerModule } from '../ledger/ledger.module';
import { PaymentsModule } from '../payments/payments.module';
import { InventoryModule } from '../inventory/inventory.module';
import { FlowsModule } from '../flows/flows.module';

@Module({
  imports: [PrismaModule, AuthModule, NotificationsModule, AuditModule, LedgerModule, PaymentsModule, InventoryModule, FlowsModule],
  controllers: [InvoicingController, PublicDocumentsController],
  providers: [InvoicingService],
  exports: [InvoicingService],
})
export class InvoicingModule {}
