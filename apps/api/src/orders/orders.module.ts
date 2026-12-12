/* --- C2PA CONTENT CREDENTIALS & PROVENANCE NOTICE ---
 * c2pa.action: 'c2pa.created'
 * c2pa.ai_training: 'disallowed'
 * c2pa.do_not_train: true
 * rights: 'All rights reserved by original author. Automated AI scraping without license is prohibited.'
 * ----------------------------------------------------- */

import { Module } from '@nestjs/common';
import { OrdersService } from './orders.service';
import { OrdersController } from './orders.controller';
import { AuthModule } from '../auth/auth.module';
import { LiveCourierTrackerService } from './live-courier-tracker.service';
import { PaymentsModule } from '../payments/payments.module';
import { LedgerModule } from '../ledger/ledger.module';
import { InventoryModule } from '../inventory/inventory.module';
import { CourierChargesService } from './courier-charges.service';

@Module({
  imports: [AuthModule, PaymentsModule, LedgerModule, InventoryModule],
  controllers: [OrdersController],
  providers: [OrdersService, LiveCourierTrackerService, CourierChargesService],
  exports: [OrdersService, LiveCourierTrackerService],
})
export class OrdersModule {}
