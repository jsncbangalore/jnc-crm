import { Module } from '@nestjs/common';
import { InventoryService } from './inventory.service';
import { BillsService } from './bills.service';
import { StockService } from './stock.service';
import { ItemsService } from './items.service';
import { ProductsService } from './products.service';
import { ListCheckService } from './list-check.service';
import { DuplicatesService } from './duplicates.service';
import { InventoryController } from './inventory.controller';
import { AuthModule } from '../auth/auth.module';
import { AuditModule } from '../audit/audit.module';
import { BackupModule } from '../backup/backup.module';
import { LedgerModule } from '../ledger/ledger.module';

@Module({
  imports: [AuthModule, AuditModule, BackupModule, LedgerModule],
  controllers: [InventoryController],
  providers: [InventoryService, BillsService, StockService, ItemsService, ProductsService, ListCheckService, DuplicatesService],
  exports: [InventoryService, BillsService, StockService, ItemsService],
})
export class InventoryModule {}
