import { describe, expect, it } from 'vitest';
import { cleanPhoneNumber } from '../../apps/api/src/common/validation.transformers';
import { normalizeToE164, validatePhone } from '../../packages/shared-validation/src/index';

const kept = (raw: string) => {
  const phone = cleanPhoneNumber(raw);
  return validatePhone(phone).valid ? normalizeToE164(phone) : 'refused';
};
describe('a phone number that comes in', () => {
  it.each([
    ['9876543210', '+919876543210'], ['+91 98765 43210', '+919876543210'], ['919876543210', '+919876543210'], ['09876543210', '+919876543210'], ['+9109876543210', '+919876543210'],
    ['+9108025537205', '+918025537205'], ['080-25537205', '+918025537205'], ['+9104423456789', '+914423456789'], ['022 2345 6789', '+912223456789'], ['+14155552671', '+14155552671'],
  ])('%s is kept as %s', (raw, want) => expect(kept(raw)).toBe(want));
  it.each(['98765432101', '+9198765432101', '987654321012345', '987654321', '0000000000', 'abcdefghij', '98765abcde', '!@#$%^&*()', ''])('%s is refused, not changed', (raw) => expect(kept(raw)).toBe('refused'));
});
