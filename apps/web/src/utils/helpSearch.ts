/**
 * The Help page's helper: finds the quick answers that fit a question, without any outside service.
 * Words are made simple (invoices -> invoice), common other words are understood (bill -> invoice),
 * and a word found in the question counts more than one found in the answer.
 */
import { HELP_ANSWERS, HelpAnswer } from '../config/helpContent';

const SAME: Record<string, string> = {
  bill: 'invoice', billing: 'invoice', quote: 'quotation', estimate: 'quotation', pwd: 'password', pass: 'password', passcode: 'password',
  login: 'sign', signin: 'sign', log: 'sign', staff: 'user', employee: 'user', member: 'user', person: 'user', people: 'user',
  enquiry: 'lead', inquiry: 'lead', prospect: 'lead', mobile: 'phone', android: 'phone', iphone: 'phone', tax: 'gst', cgst: 'gst', sgst: 'gst', igst: 'gst',
  broken: 'problem', error: 'problem', bug: 'problem', issue: 'problem', work: 'problem', seal: 'stamp', signature: 'stamp', upi: 'bank', ifsc: 'bank',
  history: 'log', audit: 'log', series: 'number', prefix: 'number', numbering: 'number', module: 'page', menu: 'page', otp: 'code', authenticator: 'code', '2fa': 'code',
};
const SKIP = new Set(['a', 'an', 'the', 'i', 'my', 'me', 'we', 'our', 'to', 'do', 'does', 'how', 'what', 'where', 'can', 'is', 'are', 'in', 'on', 'of', 'for', 'it', 'and', 'or', 'with', 'from', 'this', 'that', 'not', 'cant', 'cannot', 'want', 'need', 'please', 'make', 'get', 'when', 'why', 'which', 'you', 'your', 'be', 'at', 'there', 'some', 'any', 'help']);

export function words(text: string): string[] {
  return text.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((w) => w && !SKIP.has(w)).map((w) => {
    let x = w.length > 4 ? w.replace(/(ies)$/, 'y').replace(/(ing|ed|es|s)$/, '') : w;
    if (x.length < 2) x = w;
    return SAME[x] || SAME[w] || x;
  });
}

const index = HELP_ANSWERS.map((a) => ({ a, q: new Set(words(a.q)), more: new Set(words(`${a.words || ''} ${a.topic}`)), body: new Set(words(a.a)) }));
const has = (set: Set<string>, w: string) => set.has(w) || (w.length >= 4 && [...set].some((x) => x.length >= 4 && (x.startsWith(w) || w.startsWith(x))));

/** The best answers for a question, best first (at most `max`) */
export function findAnswers(question: string, max = 3): HelpAnswer[] {
  const ws = [...new Set(words(question))];
  if (!ws.length) return [];
  return index
    .map((x) => ({ a: x.a, score: ws.reduce((s, w) => s + (has(x.q, w) ? 3 : has(x.more, w) ? 2 : has(x.body, w) ? 1 : 0), 0) }))
    // one weak word is not enough for a longer question
    .filter((x) => x.score >= 3 || (ws.length <= 2 && x.score >= 2))
    .sort((a, b) => b.score - a.score)
    .slice(0, max)
    .map((x) => x.a);
}

/** Settings pages that fit the question, best first */
export function findPages<T extends { label: string; words: string }>(links: T[], question: string, max = 3): T[] {
  const ws = [...new Set(words(question))].filter((w) => w.length >= 3);
  if (!ws.length) return [];
  return links
    .map((l) => { const set = new Set(words(`${l.label} ${l.words}`)); return { l, score: ws.filter((w) => has(set, w)).length }; })
    .filter((x) => x.score >= Math.max(1, Math.ceil(ws.length / 3)))
    .sort((a, b) => b.score - a.score)
    .slice(0, max)
    .map((x) => x.l);
}
