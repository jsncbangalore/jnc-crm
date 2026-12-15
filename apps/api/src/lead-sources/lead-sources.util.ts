/** The names leads are stored under, and the names their deliveries are logged under, for each page in Settings */
export const SOURCES = {
  indiamart: { leads: ['indiamart'], logs: ['INDIAMART'] },
  whatsapp: { leads: ['whatsapp'], logs: ['WHATSAPP'] },
  meta: { leads: ['meta', 'facebook_lead_ads', 'instagram_lead_ads'], logs: ['META', 'FACEBOOK_LEAD_ADS', 'INSTAGRAM_LEAD_ADS'] },
  website: { leads: ['web', 'website_demo', 'public_contact_form'], logs: ['WEB', 'WEBSITE'] },
} as const;
export type SourceKey = keyof typeof SOURCES;
export const SOURCE_KEYS = Object.keys(SOURCES) as SourceKey[];

/** 'other': added by hand, imported, or from a source without a page of its own */
export const sourceKeyOf = (source: string): SourceKey | 'other' => SOURCE_KEYS.find((k) => (SOURCES[k].leads as readonly string[]).includes(source)) || 'other';
export const ALL_SOURCE_NAMES: string[] = SOURCE_KEYS.flatMap((k) => [...SOURCES[k].leads]);

export const pageOf = (value?: string) => Math.min(10_000, Math.max(1, Math.floor(Number(value)) || 1));

/** Midnight in India for today and for the first of this month; the server itself runs on UTC */
export function indiaStarts(now = new Date()) {
  const day = new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 10);
  return { today: new Date(`${day}T00:00:00+05:30`), month: new Date(`${day.slice(0, 7)}-01T00:00:00+05:30`) };
}

/** ravi.kumar@mail.in -> r•••@mail.in */
export const maskEmail = (email: string) => email.replace(/^(.).*(@.*)$/, '$1•••$2');
