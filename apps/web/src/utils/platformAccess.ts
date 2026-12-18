/**
 * The four kinds of people in the platform team, and what each may do.
 * The same list is in apps/api/src/platform/platform-owner.guard.ts: the server decides, this only hides buttons and pages.
 */
export type PlatformAccess = 'owner' | 'support' | 'sales' | 'technical';
export type PlatformCan = 'notes' | 'feedback' | 'errors' | 'signups' | 'trial' | 'impersonate' | 'reset_password';

export const ACCESS: { key: PlatformAccess; label: string; text: string }[] = [
  { key: 'owner', label: 'Owner', text: 'Everything: companies, the platform team, the audit log' },
  { key: 'support', label: 'Support', text: 'Feedback, errors, Login As and customer passwords, call notes' },
  { key: 'sales', label: 'Sales', text: 'Sign-ups, demo requests, call notes, trials and full accounts' },
  { key: 'technical', label: 'Technical', text: 'Errors, and reading companies; changes nothing' },
];

const CAN: Record<Exclude<PlatformAccess, 'owner'>, PlatformCan[]> = {
  support: ['notes', 'feedback', 'errors', 'impersonate', 'reset_password'],
  sales: ['notes', 'signups', 'trial'],
  technical: ['errors'],
};

export const accessOf = (user?: { platformAccess?: string } | null): PlatformAccess =>
  (ACCESS.some((a) => a.key === user?.platformAccess) ? user!.platformAccess : 'owner') as PlatformAccess;

export const platformCan = (user: { platformAccess?: string } | null | undefined, what: PlatformCan | 'owner'): boolean => {
  const a = accessOf(user);
  return a === 'owner' || (what !== 'owner' && CAN[a].includes(what));
};

/** What each platform page needs; a page that is not here is for everyone in the platform team */
export const PAGE_NEEDS: Record<string, PlatformCan | 'owner'> = {
  platform_checks: 'owner',
  platform_admins: 'owner',
  platform_audit_logs: 'owner',
  platform_automations: 'owner',
  platform_signups: 'signups',
  platform_feedback: 'feedback',
  platform_errors: 'errors',
};
