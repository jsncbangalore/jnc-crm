import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AuditModule } from '../audit/audit.module';
import { InventoryModule } from '../inventory/inventory.module';
import { ProjectBillingService } from './project-billing.service';
import { ProjectContentService } from './project-content.service';
import { ProjectFilesService } from './project-files.service';
import { ProjectMoneyService } from './project-money.service';
import { ProjectNoticesService } from './project-notices.service';
import { ProjectPartsService } from './project-parts.service';
import { ProjectReportService } from './project-report.service';
import { ProjectSupportService } from './project-support.service';
import { ProjectTemplatesService } from './project-templates.service';
import { ProjectWorkController, PublicApprovalController } from './project-work.controller';
import { ProjectItemsController } from './project-items.controller';
import { ProjectItemsService } from './project-items.service';
import { ProjectsController } from './projects.controller';
import { ProjectsService } from './projects.service';

@Module({
  imports: [AuthModule, AuditModule, InventoryModule],
  controllers: [ProjectWorkController, ProjectsController, ProjectItemsController, PublicApprovalController],
  providers: [
    ProjectsService, ProjectPartsService, ProjectTemplatesService, ProjectMoneyService, ProjectBillingService, ProjectSupportService, ProjectContentService, ProjectFilesService, ProjectReportService,
    ProjectNoticesService, ProjectItemsService,
  ],
  exports: [ProjectsService],
})
export class ProjectsModule {}
