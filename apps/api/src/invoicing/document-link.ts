/**
 * A link a supplier can open without signing in: the PDF of one purchase order, for 30 days.
 * The link carries the document, the company and the end date, signed with the server's secret,
 * so it cannot be changed to open another document. Nothing is stored.
 */
import * as crypto from 'crypto';

const DAYS = 30;
const key = () => {
  const s = process.env.DOCUMENT_LINK_SECRET || process.env.JWT_SECRET;
  if (!s) throw new Error('No secret for document links');
  return `document-link:${s}`;
};
const b64 = (b: Buffer | string) => Buffer.from(b).toString('base64url');
const sign = (body: string) => crypto.createHmac('sha256', key()).update(body).digest('base64url');

export function makeDocumentLink(invoiceId: string, tenantId: string, now = Date.now()) {
  const expires = now + DAYS * 86_400_000;
  const body = b64(JSON.stringify({ i: invoiceId, t: tenantId, e: expires }));
  return { token: `${body}.${sign(body)}`, expiresAt: new Date(expires) };
}

/** The document and company of a link, or null when it was changed or its time is up */
export function readDocumentLink(token: string, now = Date.now()): { invoiceId: string; tenantId: string } | null {
  const [body, sig] = String(token || '').split('.');
  if (!body || !sig || body.length > 400) return null;
  const want = sign(body);
  if (want.length !== sig.length || !crypto.timingSafeEqual(Buffer.from(want), Buffer.from(sig))) return null;
  try {
    const x = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (typeof x.i !== 'string' || typeof x.t !== 'string' || typeof x.e !== 'number' || x.e < now) return null;
    return { invoiceId: x.i, tenantId: x.t };
  } catch {
    return null;
  }
}
