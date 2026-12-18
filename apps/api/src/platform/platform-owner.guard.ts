import { CanActivate, ExecutionContext, ForbiddenException, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';

/**
 * What each kind of platform team member may do. Owner may do everything.
 * Keep the same list in apps/web/src/utils/platformAccess.ts (it only hides buttons; this one decides).
 */
export const PLATFORM_ACCESS = ['owner', 'support', 'sales', 'technical'] as const;
export type PlatformAccess = (typeof PLATFORM_ACCESS)[number];
export type PlatformCan = 'notes' | 'feedback' | 'errors' | 'signups' | 'trial' | 'impersonate' | 'reset_password';
const CAN: Record<Exclude<PlatformAccess, 'owner'>, PlatformCan[]> = {
  support: ['notes', 'feedback', 'errors', 'impersonate', 'reset_password'],
  sales: ['notes', 'signups', 'trial'],
  technical: ['errors'],
};

const isPlatformUser = (user: any) => user?.role === 'platform_super_admin' && !user?.tenantId;
export const accessOf = (user: any): PlatformAccess => (PLATFORM_ACCESS as readonly string[]).includes(user?.platformAccess) ? user.platformAccess : 'owner';

/** True for everyone who is not in the platform team: the other guards decide for them */
export function platformMay(user: any, what: PlatformCan | 'owner'): boolean {
  if (!isPlatformUser(user)) return true;
  const access = accessOf(user);
  if (access === 'owner') return true;
  return what !== 'owner' && CAN[access].includes(what);
}

export function mustBeAllowed(user: any, what: PlatformCan | 'owner') {
  if (!platformMay(user, what)) {
    throw new ForbiddenException({ statusCode: 403, code: 'OWNER_ONLY', message: 'Your access in the platform team does not include this. Ask an owner of the platform team.' });
  }
}

/**
 * What a route needs. `reads: true` lets every platform team member read (GET) and keeps the rest for `what`.
 * 'update' means: only changing the trial needs 'trial'; any other change needs an owner.
 */
interface Needs { what: PlatformCan | 'owner' | 'update'; reads?: boolean }
export const PLATFORM_NEEDS_KEY = 'platform_needs';
export const PlatformNeeds = (what: Needs['what'], opts: { reads?: boolean } = {}) => SetMetadata(PLATFORM_NEEDS_KEY, { what, ...opts } as Needs);

@Injectable()
export class PlatformOwnerGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const needs = this.reflector.getAllAndOverride<Needs | undefined>(PLATFORM_NEEDS_KEY, [context.getHandler(), context.getClass()]);
    if (!needs) return true;
    const req = context.switchToHttp().getRequest();
    if (needs.reads && req.method === 'GET') return true;
    let what = needs.what;
    if (what === 'update') {
      const keys = Object.keys(req.body || {}).filter((k) => k !== 'stepUpToken');
      what = keys.length > 0 && keys.every((k) => k === 'trialEndsAt') ? 'trial' : 'owner';
    }
    mustBeAllowed(req.user, what);
    return true;
  }
}
