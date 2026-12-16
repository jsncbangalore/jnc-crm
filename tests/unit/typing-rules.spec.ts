import { describe, expect, it } from 'vitest';
import { typed } from '../../apps/web/src/utils/typingRules';

const box = (type: string, value = '', start: number | null = value.length, more = {}) => ({ type, value, start, min: '', multiline: false, ...more });
describe('typing rules for every box', () => {
  it('no space before the text, but spaces inside', () => {
    expect(typed(box('text'), ' ')).toBe('');
    expect(typed(box('text', 'Ravi'), ' ')).toBeNull();
    expect(typed(box('text', 'Ravi', 0), ' ')).toBe('');
    expect(typed(box('text'), '  Ravi Kumar', true)).toBe('Ravi Kumar');
  });
  it('large boxes: no space first, but pasted rows and empty lines stay', () => {
    expect(typed(box('text', '', 0, { multiline: true }), ' ')).toBe('');
    expect(typed(box('text', '', 0, { multiline: true }), '\tDIODE\t4007', true)).toBeNull();
  });
  it('a number box takes numbers only', () => {
    for (const bad of ['e', 'E', '+', 'a', ' ']) expect(typed(box('number', '5', null), bad)).toBe('');
    for (const good of ['5', '.']) expect(typed(box('number', '5', null), good)).toBeNull();
    expect(typed(box('number', '', null, { min: '0' }), '-')).toBe('');
    expect(typed(box('number', '', null), '-')).toBeNull(); // a round-off can be less than zero
    expect(typed(box('number', '', null), '₹ 1,25,000.50', true)).toBe('125000.50');
    expect(typed(box('number', '', null), '12a')).toBe('12'); // a phone keyboard puts in a word at once
  });
  it('a phone box takes no letters, an email no spaces', () => {
    expect(typed(box('tel', '98'), 'a')).toBe('');
    expect(typed(box('tel'), '+91 98220 11223', true)).toBeNull();
    expect(typed(box('email', 'a', null), ' ')).toBe('');
  });
});
