import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ScopedUser } from '../auth/scoping.service';
import { formatIndianCurrency, resolveFontPaths } from '../invoicing/pdf-generator';
import { ReportDto } from './project-work.dto';
import { ProjectsService } from './projects.service';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const PDFDocument = require('pdfkit');

const KIND: Record<string, string> = {
  post: 'Posts', reel: 'Reels', story: 'Stories', video: 'Videos', blog: 'Blog articles', ad: 'Ads', email: 'Emails', report: 'Reports', other: 'Other work',
};
const MARGIN = 42;
const INK = '#111827';
const SOFT = '#4b5563';
const LINE = '#d1d5db';
type Column = { label: string; width: number; right?: boolean };

/** The monthly report a marketing customer gets */
@Injectable()
export class ProjectReportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly projects: ProjectsService,
  ) {}

  private async facts(id: string, month: string, user: ScopedUser) {
    const { tenantId } = await this.projects.find(id, user);
    const inMonth = { gte: `${month}-01`, lte: `${month}-31` };
    const [project, tenant, packages, posted, campaigns] = await Promise.all([
      this.prisma.project.findUniqueOrThrow({ where: { id }, select: { name: true, customer: { select: { name: true } } } }),
      this.prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { name: true, phone: true, email: true, website: true } }),
      this.prisma.packageItem.findMany({ where: { projectId: id } }),
      this.prisma.contentItem.findMany({ where: { projectId: id, status: 'posted', day: inMonth }, orderBy: { day: 'asc' } }),
      this.prisma.campaign.findMany({ where: { projectId: id, figures: { some: { day: inMonth } } }, include: { figures: { where: { day: inMonth } } }, orderBy: { createdAt: 'asc' } }),
    ]);
    const kinds = [...new Set([...packages.map((p) => p.kind), ...posted.map((p) => p.kind)])];
    const work = kinds.map((k) => ({ kind: KIND[k] || k, planned: packages.find((p) => p.kind === k)?.perMonth ?? null, done: posted.filter((p) => p.kind === k).length }));
    const ads = campaigns.map((c) => {
      const clicks = c.figures.filter((f) => f.clicks != null);
      return {
        name: c.name,
        platform: c.platform,
        spend: c.figures.reduce((s, f) => s + f.spend, 0),
        leads: c.figures.reduce((s, f) => s + f.leads, 0),
        clicks: clicks.length ? clicks.reduce((s, f) => s + f.clicks!, 0) : null,
      };
    });
    return { project, tenant, work, posted, ads };
  }

  async pdf(id: string, dto: ReportDto, user: ScopedUser): Promise<{ data: Buffer; filename: string }> {
    const f = await this.facts(id, dto.month, user);
    const title = new Date(`${dto.month}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
    const data = await this.draw(f, title, dto.note?.trim() || '');
    return { data, filename: `Report ${f.project.name} ${dto.month}.pdf`.replace(/[^\w .-]+/g, '-') };
  }

  private draw(f: Awaited<ReturnType<ProjectReportService['facts']>>, month: string, note: string): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const doc = new PDFDocument({ size: 'A4', margin: MARGIN, bufferPages: true, info: { Title: `Monthly report, ${month}`, Author: f.tenant.name } });
      const parts: Buffer[] = [];
      doc.on('data', (d: Buffer) => parts.push(d));
      doc.on('end', () => resolve(Buffer.concat(parts)));
      doc.on('error', reject);
      const fonts = resolveFontPaths();
      const own = Boolean(fonts.regular && fonts.bold);
      const [regular, bold] = own ? ['Report', 'Report-Bold'] : ['Helvetica', 'Helvetica-Bold'];
      if (own) {
        doc.registerFont(regular, fonts.regular);
        doc.registerFont(bold, fonts.bold);
      }
      const rupees = (n: number) => `${own ? '₹' : 'Rs. '}${formatIndianCurrency(n)}`;
      const width = doc.page.width - 2 * MARGIN;
      const bottom = () => doc.page.height - MARGIN - 24;
      const room = (h: number) => {
        if (doc.y + h > bottom()) doc.addPage();
      };
      const heading = (text: string) => {
        room(70);
        doc.moveDown(1.2).font(bold).fontSize(12).fillColor(INK).text(text, MARGIN, doc.y, { width });
        doc.moveDown(0.4);
      };
      const row = (columns: Column[], cells: string[], font: string, color: string) => {
        doc.font(font).fontSize(9);
        const height = Math.max(...cells.map((c, i) => doc.heightOfString(c || ' ', { width: columns[i].width - 8 }))) + 8;
        room(height);
        const y = doc.y;
        let x = MARGIN;
        cells.forEach((c, i) => {
          doc.fillColor(color).text(c, x + 4, y + 4, { width: columns[i].width - 8, align: columns[i].right ? 'right' : 'left' });
          x += columns[i].width;
        });
        doc.strokeColor(LINE).lineWidth(0.5).moveTo(MARGIN, y + height).lineTo(MARGIN + width, y + height).stroke();
        doc.x = MARGIN;
        doc.y = y + height;
      };
      const table = (columns: Column[], rows: string[][], total?: string[]) => {
        row(columns, columns.map((c) => c.label), bold, SOFT);
        rows.forEach((r) => row(columns, r, regular, INK));
        if (total) row(columns, total, bold, INK);
      };
      const perLead = (a: { spend: number; leads: number }) => (a.leads ? rupees(a.spend / a.leads) : '-');

      doc.font(bold).fontSize(10).fillColor(SOFT).text(f.tenant.name, { width });
      doc.moveDown(0.6).font(bold).fontSize(20).fillColor(INK).text(`Monthly report, ${month}`, { width });
      doc.font(regular).fontSize(11).fillColor(SOFT).text([f.project.customer?.name, f.project.name].filter(Boolean).join(' - '), { width });
      if (note) {
        heading('Summary');
        doc.font(regular).fontSize(10).fillColor(INK).text(note, MARGIN, doc.y, { width, lineGap: 2 });
      }

      heading('Work done');
      if (f.work.length) {
        const c = width / 3;
        table([{ label: 'Work', width: c }, { label: 'In the package', width: c, right: true }, { label: 'Done', width: c, right: true }], f.work.map((w) => [w.kind, w.planned == null ? '-' : String(w.planned), String(w.done)]));
      } else doc.font(regular).fontSize(10).fillColor(SOFT).text('Nothing was posted this month.', { width });

      if (f.posted.length) {
        heading('What was posted');
        table(
          [{ label: 'Day', width: 64 }, { label: 'Platform', width: 92 }, { label: 'Title', width: width - 64 - 92 - 170 }, { label: 'Link', width: 170 }],
          f.posted.map((p) => [(p.day || '').split('-').reverse().join('-'), p.platform || '-', p.title, p.postedLink || '-']),
        );
      }

      if (f.ads.length) {
        heading('Campaigns');
        const sum = (k: 'spend' | 'leads') => f.ads.reduce((s, a) => s + a[k], 0);
        const total = { spend: sum('spend'), leads: sum('leads') };
        table(
          [
            { label: 'Campaign', width: width - 92 - 92 - 58 - 58 - 92 }, { label: 'Platform', width: 92 }, { label: 'Money spent', width: 92, right: true }, { label: 'Clicks', width: 58, right: true },
            { label: 'Leads', width: 58, right: true }, { label: 'Cost per lead', width: 92, right: true },
          ],
          f.ads.map((a) => [a.name, a.platform, rupees(a.spend), a.clicks == null ? '-' : String(a.clicks), String(a.leads), perLead(a)]),
          f.ads.length > 1 ? ['Total', '', rupees(total.spend), '', String(total.leads), perLead(total)] : undefined,
        );
      }

      // Page numbers and contact details at the foot of every page
      const pages = doc.bufferedPageRange();
      const foot = [f.tenant.phone, f.tenant.email, f.tenant.website].filter(Boolean).join('   ');
      for (let i = 0; i < pages.count; i++) {
        doc.switchToPage(i);
        doc.page.margins.bottom = 0; // text this low would start a new page
        doc.font(regular).fontSize(8).fillColor(SOFT);
        doc.text(foot, MARGIN, doc.page.height - 34, { width: width - 80, lineBreak: false });
        doc.text(`Page ${i + 1} of ${pages.count}`, MARGIN + width - 80, doc.page.height - 34, { width: 80, align: 'right', lineBreak: false });
      }
      doc.end();
    });
  }
}
