import { describe, expect, it } from 'vitest';
import { cleanValue, fillTemplate, messageText, plainError, readTemplate, saysStart, saysStop, templateMessage, waChanges, waNumber } from '../../apps/api/src/whatsapp/whatsapp.util';

describe('WhatsApp rules', () => {
  it('reads phone numbers the way people write them', () => {
    expect(waNumber('+91 98450 12345')).toBe('919845012345');
    expect(waNumber('098450-12345')).toBe('919845012345');
    expect(waNumber('12345')).toBeNull();
    expect(waNumber(null)).toBeNull();
  });
  it('takes only approved texts it can fill', () => {
    const t = (more = {}, text = 'Hi {{2}} and {{1}}') => readTemplate({ name: 'a', language: 'en', status: 'APPROVED', category: 'UTILITY', components: [{ type: 'BODY', text }], ...more });
    expect(t()?.fields).toEqual(['1', '2']);
    expect(t({ status: 'PAUSED' })).toBeNull();
    expect(t({ components: [{ type: 'HEADER', format: 'TEXT', text: 'For {{1}}' }, { type: 'BODY', text: 'x' }] })).toBeNull();
    expect(t({ components: [{ type: 'BODY', text: 'x' }, { type: 'BUTTONS', buttons: [{ type: 'URL', url: 'https://a.in/{{1}}' }] }] })).toBeNull();
    const made = t()!;
    expect(fillTemplate(made, ['one', 'two'])).toBe('Hi two and one');
    expect((templateMessage('91', made, ['one', '']) as any).template.components[0].parameters).toEqual([{ type: 'text', text: 'one' }, { type: 'text', text: '-' }]);
    expect((templateMessage('91', t({}, 'Hi {{first}}')!, ['Ravi']) as any).template.components[0].parameters[0].parameter_name).toBe('first');
  });
  it('never sends what Meta refuses in a detail', () => expect(cleanValue('a\n\tb      c')).toBe('a b c'));
  it('knows STOP, but not a sentence with stop in it', () => {
    expect(['STOP', ' stop. ', 'Unsubscribe'].every(saysStop)).toBe(true);
    expect(saysStop('Where does the bus stop')).toBe(false);
    expect(saysStart('Start')).toBe(true);
  });
  it('shows what was sent, also when it is not text', () => {
    expect(messageText({ type: 'image', image: { caption: 'Site' } })).toBe('[Picture] Site');
    expect(messageText({ type: 'reaction' })).toBeNull();
  });
  it('finds WhatsApp parts in a delivery, and leaves lead forms alone', () => {
    expect(waChanges({ entry: [{ changes: [{ value: { messaging_product: 'whatsapp' } }, { field: 'leadgen', value: { leadgen_id: '1' } }] }] })).toHaveLength(1);
    expect(waChanges(null)).toEqual([]);
  });
  it('explains problems', () => {
    expect(plainError({ code: 131026 })).toMatch(/not be on WhatsApp/);
    expect(plainError({ message: 'Other' })).toBe('Other');
  });
});
