/**
 * Times the CRM team can be booked (Settings > Help > Book a time): 30-minute slots in the team's working hours,
 * India time, from 2 hours ahead up to 14 days ahead, one booking per slot. The hours live in the
 * PlatformAutomation row "support_hours" so the platform team can change them; until then Mon-Fri 10:00-18:00.
 */
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { requireTenantId } from '../common/tenant.util';
import { AutomationsService } from '../platform-automations/automations.service';

const IST = 330 * 60000;
const SLOT = 30 * 60000;
const DAY = 86400000;
const NOTICE = 2 * 3600000;
const AHEAD_DAYS = 14;
const MAX_OPEN = 2; // upcoming bookings one person may have
const HOURS_KEY = 'support_hours';
export interface Hours { days: number[]; from: number; to: number } // days: 0 Sunday .. 6 Saturday; hours 0-24
export const DEFAULT_HOURS: Hours = { days: [1, 2, 3, 4, 5], from: 10, to: 18 };
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

@Injectable()
export class BookingsService {
  constructor(private readonly prisma: PrismaService, private readonly automations: AutomationsService) {}

  now() { return new Date(); }

  async hours(): Promise<Hours> {
    const r = await this.prisma.platformAutomation.findUnique({ where: { key: HOURS_KEY } }).catch(() => null);
    try { const h = JSON.parse(r?.settings || ''); if (this.validHours(h)) return h; } catch { /* the default */ }
    return DEFAULT_HOURS;
  }

  validHours(h: any): h is Hours {
    return h && Array.isArray(h.days) && h.days.length > 0 && h.days.every((d: any) => Number.isInteger(d) && d >= 0 && d <= 6)
      && Number.isInteger(h.from) && Number.isInteger(h.to) && h.from >= 0 && h.to <= 24 && h.from < h.to;
  }

  async setHours(h: Hours, user: any) {
    if (!this.validHours(h)) throw new BadRequestException('Choose at least one day, and a start before the end.');
    const settings = JSON.stringify({ days: [...new Set(h.days)].sort(), from: h.from, to: h.to });
    await this.prisma.platformAutomation.upsert({ where: { key: HOURS_KEY }, create: { key: HOURS_KEY, enabled: true, settings, updatedByName: user?.name || null }, update: { settings, updatedByName: user?.name || null } });
    return this.hours();
  }

  /** The India-time weekday and minutes of a moment */
  private india(d: Date) { const x = new Date(d.getTime() + IST); return { day: x.getUTCDay(), min: x.getUTCHours() * 60 + x.getUTCMinutes(), date: x.toISOString().slice(0, 10) }; }

  private inHours(d: Date, h: Hours) { const i = this.india(d); return h.days.includes(i.day) && i.min >= h.from * 60 && i.min + 30 <= h.to * 60; }

  /** Is the team at work now, and if not, when next */
  async status() {
    const h = await this.hours();
    const now = this.now();
    const open = this.inHours(now, h);
    let next: Date | null = null;
    if (!open) {
      const start = Math.ceil(now.getTime() / SLOT) * SLOT;
      for (let t = start; t < start + 8 * DAY; t += SLOT) if (this.inHours(new Date(t), h)) { next = new Date(t); break; }
    }
    return { open, next, hours: h, text: this.hoursText(h) };
  }

  hoursText(h: Hours) {
    const d = [...h.days].sort();
    const run = d.every((x, i) => i === 0 || x === d[i - 1] + 1);
    const days = d.length === 1 ? DAY_NAMES[d[0]] : run ? `${DAY_NAMES[d[0]].slice(0, 3)} to ${DAY_NAMES[d[d.length - 1]].slice(0, 3)}` : d.map((x) => DAY_NAMES[x].slice(0, 3)).join(', ');
    const t = (x: number) => `${x % 12 || 12}${x < 12 || x === 24 ? ' am' : ' pm'}`;
    return `${days}, ${t(h.from)} to ${t(h.to)} (India time)`;
  }

  /** Free and taken slots for the next 14 days, day by day */
  async slots() {
    const h = await this.hours();
    const now = this.now();
    const first = Math.ceil((now.getTime() + NOTICE) / SLOT) * SLOT;
    const last = now.getTime() + AHEAD_DAYS * DAY;
    const taken = new Set((await this.prisma.supportBooking.findMany({ where: { status: 'booked', startsAt: { gte: new Date(first), lte: new Date(last) } }, select: { startsAt: true } })).map((b) => b.startsAt.getTime()));
    const days: { date: string; slots: { at: string; free: boolean }[] }[] = [];
    for (let t = first; t <= last; t += SLOT) {
      const d = new Date(t);
      if (!this.inHours(d, h)) continue;
      const date = this.india(d).date;
      if (days[days.length - 1]?.date !== date) days.push({ date, slots: [] });
      days[days.length - 1].slots.push({ at: d.toISOString(), free: !taken.has(t) });
    }
    return { days, text: this.hoursText(h) };
  }

  async mine(user: any) {
    const items = await this.prisma.supportBooking.findMany({
      where: { userId: user.id, tenantId: requireTenantId(user) },
      orderBy: { startsAt: 'desc' },
      take: 20,
      select: { id: true, way: true, phone: true, startsAt: true, problem: true, status: true, link: true, feedbackId: true, cancelledBy: true, createdAt: true },
    });
    return { items };
  }

  async book(dto: { startsAt: string; way: string; phone?: string; problem: string; feedbackId?: string }, user: any) {
    if (user.isImpersonating || user.impersonatorAdminId) throw new ForbiddenException('Only the person themself can book a time.');
    const tenantId = requireTenantId(user);
    const at = new Date(dto.startsAt);
    const h = await this.hours();
    const now = this.now();
    if (Number.isNaN(at.getTime()) || at.getTime() % SLOT !== 0 || !this.inHours(at, h)) throw new BadRequestException('Choose one of the free times.');
    if (at.getTime() < now.getTime() + NOTICE - 60000 || at.getTime() > now.getTime() + AHEAD_DAYS * DAY) throw new BadRequestException('Choose a time from 2 hours ahead and within the next 14 days.');
    if (dto.way === 'call' && !dto.phone) throw new BadRequestException('Write the phone number the CRM team should call.');
    if (dto.feedbackId && !(await this.prisma.feedback.count({ where: { id: dto.feedbackId, userId: user.id, tenantId } }))) throw new NotFoundException('This chat was not found.');
    const open = await this.prisma.supportBooking.count({ where: { userId: user.id, status: 'booked', startsAt: { gte: now } } });
    if (open >= MAX_OPEN) throw new ConflictException('You already have 2 times booked. Cancel one to book another.');
    // one booking per slot: checked inside the same transaction
    const b = await this.prisma.$transaction(async (tx) => {
      if (await tx.supportBooking.count({ where: { startsAt: at, status: 'booked' } })) throw new ConflictException('Somebody just booked this time. Please choose another.');
      return tx.supportBooking.create({ data: { tenantId, userId: user.id, userName: user.name || 'User', userEmail: user.email || null, phone: dto.way === 'call' ? dto.phone : null, way: dto.way, startsAt: at, problem: dto.problem, feedbackId: dto.feedbackId || null } });
    }, { isolationLevel: 'Serializable' }).catch((e) => { if (e?.code === 'P2034') throw new ConflictException('Somebody just booked this time. Please choose another.'); throw e; });
    const when = this.when(at);
    if (b.feedbackId) {
      await this.prisma.$transaction([
        this.prisma.feedbackMessage.create({ data: { feedbackId: b.feedbackId, fromPlatform: false, authorId: user.id, authorName: user.name || 'User', text: `Booked a ${b.way === 'call' ? 'phone call' : 'video meeting'} for ${when}.` } }),
        this.prisma.feedback.update({ where: { id: b.feedbackId }, data: { lastAt: new Date() } }),
      ]).catch(() => undefined);
    }
    void this.tellTeam(b.id, `New booking: ${b.way === 'call' ? 'call' : 'video meeting'}, ${when}`, [
      `${b.userName} booked a ${b.way === 'call' ? `phone call (${b.phone})` : 'video meeting'} for ${when}.`, `The problem: ${b.problem}`,
      ...(b.way === 'video' ? ['Add the meeting link in Feedback > Bookings, so they can join.'] : []),
    ], '/platform/feedback?view=bookings');
    return b;
  }

  async cancel(id: string, user: any) {
    if (user.isImpersonating || user.impersonatorAdminId) throw new ForbiddenException('Only the person themself can cancel it.');
    const b = await this.prisma.supportBooking.findFirst({ where: { id, userId: user.id, tenantId: requireTenantId(user) } });
    if (!b) throw new NotFoundException('This booking was not found.');
    if (b.status !== 'booked') throw new BadRequestException('This booking is not open any more.');
    return this.prisma.supportBooking.update({ where: { id }, data: { status: 'cancelled', cancelledBy: 'customer' } });
  }

  // ─── The platform team ────────────────────────────────────────────────────

  async list(when: string) {
    const now = this.now();
    const soon = new Date(now.getTime() - 3600000); // a call that just started still counts as upcoming
    const where = when === 'past' ? { OR: [{ startsAt: { lt: soon } }, { status: { not: 'booked' } }] } : when === 'all' ? {} : { status: 'booked', startsAt: { gte: soon } };
    const items = await this.prisma.supportBooking.findMany({ where, orderBy: { startsAt: when === 'upcoming' || !when ? 'asc' : 'desc' }, take: 200, include: { tenant: { select: { id: true, name: true, code: true } } } });
    const upcoming = await this.prisma.supportBooking.count({ where: { status: 'booked', startsAt: { gte: soon } } });
    return { items, upcoming };
  }

  async change(id: string, dto: { status?: string; link?: string; teamNote?: string }) {
    const b = await this.prisma.supportBooking.findUnique({ where: { id } });
    if (!b) throw new NotFoundException('This booking was not found.');
    return this.prisma.supportBooking.update({
      where: { id },
      data: {
        ...(dto.status ? { status: dto.status, ...(dto.status === 'cancelled' ? { cancelledBy: 'team' } : {}) } : {}),
        ...(dto.link !== undefined ? { link: dto.link || null } : {}),
        ...(dto.teamNote !== undefined ? { teamNote: dto.teamNote || null } : {}),
      },
      include: { tenant: { select: { id: true, name: true, code: true } } },
    });
  }

  when(d: Date) {
    return d.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
  }

  /** An email to the platform team (owners and support), never waited for */
  async tellTeam(key: string, subject: string, lines: string[], path: string) {
    try {
      const people = await this.automations.team(['owner', 'support']);
      const base = this.automations.base();
      for (const p of people) {
        if (!p.email) continue;
        await this.automations.send({ dedupe: `support_notice:${key}:${p.id}`, to: p.email, subject, ...this.automations.letter(subject, [`Hello ${p.name},`, ...lines], base ? { url: `${base}${path}`, label: 'Open' } : undefined) } );
      }
    } catch { /* email never stops the booking or the chat */ }
  }
}
