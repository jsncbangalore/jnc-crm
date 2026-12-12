import { Body, Controller, Get, HttpCode, Param, Patch, Post, Put, Query, Res, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import { Response } from 'express';
import { RolesGuard } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { PageAccess, Public } from '../auth/page-access.decorator';
import { ScopedUser } from '../auth/scoping.service';
import { ProjectBillingService } from './project-billing.service';
import { ProjectContentService } from './project-content.service';
import { MAX_FILE, ProjectFilesService } from './project-files.service';
import { ProjectMoneyService } from './project-money.service';
import { ProjectNoticesService } from './project-notices.service';
import { ProjectReportService } from './project-report.service';
import { ProjectSupportService } from './project-support.service';
import {
  ApprovalAnswerDto, CampaignDto, ChargeDoneDto, ChargeDto, ChargePeriodDto, ChargeableDto, ChargesDto, ContentDto, FiguresDto, PackageDto, RenewDto, RenewalDto, ReportDto, StaffCostDto, SupportRequestDto,
} from './project-work.dto';
import { BILLING, ProjectsService, hasRole } from './projects.service';

/** Pictures and PDFs open in the browser, but nothing inside them can run */
function sendFile(res: Response, file: { mimeType: string; name: string; data: Uint8Array }) {
  res.setHeader('Content-Type', file.mimeType);
  res.setHeader('Content-Disposition', `${file.mimeType.startsWith('image/') ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(file.name)}`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.setHeader('Cache-Control', 'private, no-store');
  return res.send(Buffer.from(file.data));
}

/** Money, support, content, campaigns and files. Registered before ProjectsController, so "/projects/to-do" is not read as a project id. */
@Controller('projects')
@UseGuards(AuthGuard('jwt'), RolesGuard)
@PageAccess('daily_activities')
export class ProjectWorkController {
  constructor(
    private readonly projects: ProjectsService,
    private readonly money: ProjectMoneyService,
    private readonly billing: ProjectBillingService,
    private readonly support: ProjectSupportService,
    private readonly content: ProjectContentService,
    private readonly files: ProjectFilesService,
    private readonly report: ProjectReportService,
    private readonly notices: ProjectNoticesService,
  ) {}

  // ─── All projects together ───────────────────────────────────────────────

  /** Invoices to make, what ends soon and open support requests */
  @Get('to-do')
  async toDo(@CurrentUser() user: ScopedUser) {
    const where = this.projects.visible(user);
    const canBill = hasRole(user, BILLING);
    void this.notices.sweep(where.tenantId); // a server that slept catches up with its reminders
    const [invoices, renewals, requests] = await Promise.all([canBill ? this.billing.due(where) : [], this.support.ending(where), this.support.openRequests(where)]);
    return { invoices, renewals, requests, canBill };
  }

  @Get('money')
  overview(@CurrentUser() user: ScopedUser) {
    return this.money.overview(user);
  }

  @Get('staff-costs')
  staffCosts(@CurrentUser() user: ScopedUser) {
    return this.money.staffCosts(user);
  }

  @Put('staff-costs')
  saveStaffCost(@Body() dto: StaffCostDto, @CurrentUser() user: ScopedUser) {
    return this.money.saveStaffCost(dto, user);
  }

  // ─── Money ───────────────────────────────────────────────────────────────

  @Get(':id/money')
  getMoney(@Param('id') id: string, @CurrentUser() user: ScopedUser) {
    return this.money.get(id, user);
  }

  @Post(':id/charges')
  addCharges(@Param('id') id: string, @Body() dto: ChargesDto, @CurrentUser() user: ScopedUser) {
    return this.billing.add(id, dto.charges, user);
  }

  @Patch(':id/charges/:chargeId')
  changeCharge(@Param('id') id: string, @Param('chargeId') chargeId: string, @Body() dto: ChargeDto, @CurrentUser() user: ScopedUser) {
    return this.billing.change(id, chargeId, dto, user);
  }

  @Post(':id/charges/:chargeId/remove')
  removeCharge(@Param('id') id: string, @Param('chargeId') chargeId: string, @CurrentUser() user: ScopedUser) {
    return this.billing.remove(id, chargeId, user);
  }

  @Post(':id/charges/:chargeId/done')
  chargeDone(@Param('id') id: string, @Param('chargeId') chargeId: string, @Body() dto: ChargeDoneDto, @CurrentUser() user: ScopedUser) {
    return this.billing.setDone(id, chargeId, dto.done, user);
  }

  @Get(':id/charges/:chargeId/invoice')
  invoiceValues(@Param('id') id: string, @Param('chargeId') chargeId: string, @Query('period') period: string, @CurrentUser() user: ScopedUser) {
    return this.billing.prefill(id, chargeId, String(period || 'once'), user);
  }

  @Post(':id/charges/:chargeId/invoice')
  settle(@Param('id') id: string, @Param('chargeId') chargeId: string, @Body() dto: ChargePeriodDto, @CurrentUser() user: ScopedUser) {
    return this.billing.settle(id, chargeId, dto, user);
  }

  @Post(':id/charges/:chargeId/unskip')
  unskip(@Param('id') id: string, @Param('chargeId') chargeId: string, @Body() dto: ChargePeriodDto, @CurrentUser() user: ScopedUser) {
    return this.billing.unskip(id, chargeId, dto.period, user);
  }

  @Patch(':id/hours/:entryId')
  setChargeable(@Param('id') id: string, @Param('entryId') entryId: string, @Body() dto: ChargeableDto, @CurrentUser() user: ScopedUser) {
    return this.projects.setChargeable(id, entryId, dto.chargeable, user);
  }

  // ─── Support ─────────────────────────────────────────────────────────────

  @Get(':id/support')
  getSupport(@Param('id') id: string, @CurrentUser() user: ScopedUser) {
    return this.support.get(id, user);
  }

  @Post(':id/support')
  addRequest(@Param('id') id: string, @Body() dto: SupportRequestDto, @CurrentUser() user: ScopedUser) {
    return this.support.addRequest(id, dto, user);
  }

  @Patch(':id/support/:requestId')
  changeRequest(@Param('id') id: string, @Param('requestId') requestId: string, @Body() dto: SupportRequestDto, @CurrentUser() user: ScopedUser) {
    return this.support.changeRequest(id, requestId, dto, user);
  }

  @Post(':id/support/:requestId/remove')
  removeRequest(@Param('id') id: string, @Param('requestId') requestId: string, @CurrentUser() user: ScopedUser) {
    return this.support.removeRequest(id, requestId, user);
  }

  @Post(':id/renewals')
  addRenewal(@Param('id') id: string, @Body() dto: RenewalDto, @CurrentUser() user: ScopedUser) {
    return this.support.addRenewal(id, dto, user);
  }

  @Patch(':id/renewals/:renewalId')
  changeRenewal(@Param('id') id: string, @Param('renewalId') renewalId: string, @Body() dto: RenewalDto, @CurrentUser() user: ScopedUser) {
    return this.support.changeRenewal(id, renewalId, dto, user);
  }

  @Post(':id/renewals/:renewalId/renew')
  renew(@Param('id') id: string, @Param('renewalId') renewalId: string, @Body() dto: RenewDto, @CurrentUser() user: ScopedUser) {
    return this.support.renew(id, renewalId, dto, user);
  }

  @Post(':id/renewals/:renewalId/remove')
  removeRenewal(@Param('id') id: string, @Param('renewalId') renewalId: string, @CurrentUser() user: ScopedUser) {
    return this.support.removeRenewal(id, renewalId, user);
  }

  // ─── Content ─────────────────────────────────────────────────────────────

  @Get(':id/content')
  getContent(@Param('id') id: string, @CurrentUser() user: ScopedUser) {
    return this.content.get(id, user);
  }

  @Post(':id/content')
  addContent(@Param('id') id: string, @Body() dto: ContentDto, @CurrentUser() user: ScopedUser) {
    return this.content.add(id, dto, user);
  }

  @Patch(':id/content/:contentId')
  changeContent(@Param('id') id: string, @Param('contentId') contentId: string, @Body() dto: ContentDto, @CurrentUser() user: ScopedUser) {
    return this.content.change(id, contentId, dto, user);
  }

  @Post(':id/content/:contentId/remove')
  removeContent(@Param('id') id: string, @Param('contentId') contentId: string, @CurrentUser() user: ScopedUser) {
    return this.content.remove(id, contentId, user);
  }

  @Put(':id/package')
  savePackage(@Param('id') id: string, @Body() dto: PackageDto, @CurrentUser() user: ScopedUser) {
    return this.content.savePackage(id, dto, user);
  }

  @Post(':id/approval-link')
  makeLink(@Param('id') id: string, @CurrentUser() user: ScopedUser) {
    return this.content.link(id, 'make', user);
  }

  @Post(':id/approval-link/renew')
  renewLink(@Param('id') id: string, @CurrentUser() user: ScopedUser) {
    return this.content.link(id, 'renew', user);
  }

  @Post(':id/approval-link/stop')
  stopLink(@Param('id') id: string, @CurrentUser() user: ScopedUser) {
    return this.content.link(id, 'stop', user);
  }

  @Post(':id/report')
  @HttpCode(200)
  async monthlyReport(@Param('id') id: string, @Body() dto: ReportDto, @CurrentUser() user: ScopedUser, @Res() res: Response) {
    const { data, filename } = await this.report.pdf(id, dto, user);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return res.send(data);
  }

  // ─── Campaigns ───────────────────────────────────────────────────────────

  @Get(':id/campaigns')
  campaigns(@Param('id') id: string, @CurrentUser() user: ScopedUser) {
    return this.content.campaigns(id, user);
  }

  @Post(':id/campaigns')
  addCampaign(@Param('id') id: string, @Body() dto: CampaignDto, @CurrentUser() user: ScopedUser) {
    return this.content.addCampaign(id, dto, user);
  }

  @Post(':id/campaigns/figures')
  saveFigures(@Param('id') id: string, @Body() dto: FiguresDto, @CurrentUser() user: ScopedUser) {
    return this.content.saveFigures(id, dto.rows, user);
  }

  @Post(':id/campaigns/figures/:figureId/remove')
  removeFigure(@Param('id') id: string, @Param('figureId') figureId: string, @CurrentUser() user: ScopedUser) {
    return this.content.removeFigure(id, figureId, user);
  }

  @Patch(':id/campaigns/:campaignId')
  changeCampaign(@Param('id') id: string, @Param('campaignId') campaignId: string, @Body() dto: CampaignDto, @CurrentUser() user: ScopedUser) {
    return this.content.changeCampaign(id, campaignId, dto, user);
  }

  @Post(':id/campaigns/:campaignId/remove')
  removeCampaign(@Param('id') id: string, @Param('campaignId') campaignId: string, @CurrentUser() user: ScopedUser) {
    return this.content.removeCampaign(id, campaignId, user);
  }

  // ─── Files ───────────────────────────────────────────────────────────────

  @Get(':id/files')
  listFiles(@Param('id') id: string, @CurrentUser() user: ScopedUser) {
    return this.files.list(id, user);
  }

  @Post(':id/files')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_FILE } }))
  addFile(@Param('id') id: string, @UploadedFile() file: Express.Multer.File, @Query('contentId') contentId: string | undefined, @CurrentUser() user: ScopedUser) {
    return this.files.add(id, file, contentId, user);
  }

  @Get(':id/files/:fileId')
  async openFile(@Param('id') id: string, @Param('fileId') fileId: string, @CurrentUser() user: ScopedUser, @Res() res: Response) {
    return sendFile(res, await this.files.open(id, fileId, user));
  }

  @Post(':id/files/:fileId/remove')
  deleteFile(@Param('id') id: string, @Param('fileId') fileId: string, @CurrentUser() user: ScopedUser) {
    return this.files.remove(id, fileId, user);
  }
}

/** The page a customer opens from a link, without login. The secret in the link is the only key. */
@Controller('public-approval')
@Public()
export class PublicApprovalController {
  constructor(private readonly content: ProjectContentService) {}

  @Get(':token')
  page(@Param('token') token: string) {
    return this.content.publicPage(token);
  }

  @Get(':token/files/:fileId')
  async file(@Param('token') token: string, @Param('fileId') fileId: string, @Res() res: Response) {
    return sendFile(res, await this.content.publicFile(token, fileId));
  }

  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @Post(':token/:contentId')
  @HttpCode(200)
  answer(@Param('token') token: string, @Param('contentId') contentId: string, @Body() dto: ApprovalAnswerDto) {
    return this.content.answer(token, contentId, dto);
  }
}
