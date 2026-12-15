/** The rules of WhatsApp sending that need no database and no internet, so each can be tested on its own. */
import { BadRequestException } from '@nestjs/common';

/** +91 98450 12345 -> 919845012345; null when it cannot be a WhatsApp number */
export function waNumber(phone?: string | null): string | null {
  let digits = (phone || '').replace(/\D/g, '').replace(/^0+/, '');
  if (digits.length === 10) digits = `91${digits}`;
  return digits.length >= 11 && digits.length <= 15 ? digits : null;
}
export const hideNumber = (phone: string) => `•••• ${phone.slice(-4)}`;

const STOP = ['stop', 'stop all', 'stop messages', 'stop promotions', 'unsubscribe', 'opt out', 'बंद', 'बंद करो', 'ನಿಲ್ಲಿಸಿ'];
const word = (text: string) => text.trim().toLowerCase().replace(/[.!\s]+$/, '');
export const saysStop = (text: string) => STOP.includes(word(text));
export const saysStart = (text: string) => ['start', 'unstop'].includes(word(text));

/** What the customer wrote, or what they sent when it is not text. null: nothing to show (a reaction, a system note) */
export function messageText(m: any): string | null {
  switch (m?.type) {
    case 'text': return String(m.text?.body || '').slice(0, 4000) || null;
    case 'button': return String(m.button?.text || '').slice(0, 500) || null;
    case 'interactive': return String(m.interactive?.button_reply?.title || m.interactive?.list_reply?.title || 'Answered a form').slice(0, 500);
    case 'image': return m.image?.caption ? `[Picture] ${String(m.image.caption).slice(0, 2000)}` : '[Picture]';
    case 'video': return m.video?.caption ? `[Video] ${String(m.video.caption).slice(0, 2000)}` : '[Video]';
    case 'document': return `[File] ${String(m.document?.filename || '').slice(0, 200)}`.trim();
    case 'audio': return '[Voice message]';
    case 'location': return '[Location]';
    case 'contacts': return '[Contact]';
    case 'order': return '[Order from your WhatsApp catalogue]';
    default: return null;
  }
}

/** Every change in a delivery from Meta that is about WhatsApp */
export const waChanges = (payload: any): any[] =>
  (Array.isArray(payload?.entry) ? payload.entry : []).flatMap((e: any) => (Array.isArray(e?.changes) ? e.changes : [])).map((c: any) => c?.value).filter((v: any) => v && (v.messaging_product === 'whatsapp' || Array.isArray(v.statuses)));

export interface Template {
  name: string;
  language: string;
  category: string;
  body: string; // with {{1}}, {{2}} or {{first_name}}
  fields: string[]; // what stands between the brackets, in order
  named: boolean;
}

const FIELD = /\{\{\s*([\w]+)\s*\}\}/g;
/** Only approved texts the CRM can fill in by itself: no picture on top and no changing part in the title or the buttons */
export function readTemplate(t: any): Template | null {
  if (t?.status !== 'APPROVED' || t.category === 'AUTHENTICATION' || !Array.isArray(t.components)) return null;
  let body = '';
  for (const c of t.components) {
    if (c.type === 'BODY') body = String(c.text || '');
    else if (c.type === 'HEADER' && (c.format !== 'TEXT' || /\{\{/.test(c.text || ''))) return null;
    else if (c.type === 'BUTTONS' && (c.buttons || []).some((b: any) => /\{\{/.test(b.url || '') || !['QUICK_REPLY', 'URL', 'PHONE_NUMBER'].includes(b.type))) return null;
    else if (!['BODY', 'HEADER', 'FOOTER', 'BUTTONS'].includes(c.type)) return null;
  }
  if (!body) return null;
  const fields = [...new Set([...body.matchAll(FIELD)].map((m) => m[1]))];
  const named = fields.some((f) => !/^\d+$/.test(f));
  if (!named) fields.sort((a, b) => Number(a) - Number(b));
  return { name: String(t.name), language: String(t.language), category: String(t.category || ''), body, fields, named };
}

/** Meta refuses empty values, line breaks, tabs and more than 4 spaces */
export const cleanValue = (v: unknown) => String(v ?? '').replace(/[\r\n\t]+/g, ' ').replace(/ {2,}/g, ' ').trim().slice(0, 300) || '-';
export const fillTemplate = (t: Pick<Template, 'body' | 'fields'>, values: string[]) => t.body.replace(FIELD, (_, f: string) => cleanValue(values[t.fields.indexOf(f)]));

export function templateMessage(to: string, t: Pick<Template, 'name' | 'language' | 'fields' | 'named'>, values: string[]) {
  return {
    messaging_product: 'whatsapp', recipient_type: 'individual', to, type: 'template',
    template: {
      name: t.name, language: { code: t.language },
      ...(t.fields.length ? { components: [{ type: 'body', parameters: t.fields.map((f, i) => ({ type: 'text', ...(t.named ? { parameter_name: f } : {}), text: cleanValue(values[i]) })) }] } : {}),
    },
  };
}

/** What went wrong at Meta, in plain words */
export function plainError(error: any): string {
  const code = Number(error?.code);
  const known: Record<number, string> = {
    190: 'The token is not valid any more. Make a new one at Meta and connect WhatsApp again.',
    10: 'The token may not do this. It needs whatsapp_business_messaging and whatsapp_business_management.',
    200: 'The token may not do this. It needs whatsapp_business_messaging and whatsapp_business_management.',
    100: 'Meta did not accept the IDs or the message. Check the phone number ID and the account ID.',
    130429: 'Too many messages at once. Meta asks to wait.',
    131026: 'This number cannot get the message. It may not be on WhatsApp.',
    131031: 'Meta has locked this WhatsApp account. Open WhatsApp Manager to see why.',
    131042: 'Meta needs a payment method. Add one in WhatsApp Manager.',
    131047: 'The customer last wrote more than 24 hours ago. Use an approved text.',
    131049: 'Meta did not deliver it, to keep the number of advertising messages low for this customer.',
    131050: 'The customer stopped advertising messages from you.',
    131056: 'Too many messages to this customer in a short time.',
    132000: 'The approved text needs another number of details. Open the step and choose the text again.',
    132001: 'This approved text does not exist any more, or not in this language.',
    132015: 'Meta paused this approved text, because customers did not like it.',
    132016: 'Meta turned this approved text off.',
    133010: 'This number is not registered for sending yet. Connect again and type a PIN.',
  };
  return known[code] || String(error?.error_data?.details || error?.message || error?.title || 'Meta did not accept it.').slice(0, 300);
}

export const digitsOnly = (value: unknown, what: string) => {
  const text = String(value ?? '').trim();
  if (!/^\d{6,25}$/.test(text)) throw new BadRequestException(`${what} has only digits. Copy it again from Meta.`);
  return text;
};
