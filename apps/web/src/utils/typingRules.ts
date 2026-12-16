/**
 * The same typing rules for every box in the CRM, so no page has to think of them:
 * - no space before the text
 * - a number box takes only a number: no letters, and a 0 that is already there goes away when you type
 * - a phone box takes no letters
 * - turning the mouse wheel over a number box does not change the number
 * Passwords are left alone. A box with data-raw keeps everything that is typed.
 */
const TEXT = ['text', 'search', 'email', 'url', 'tel', 'number'];

/** What to do with typed text. null = let it in, '' = keep it out, other text = put this in instead. */
export function typed(box: { type: string; value: string; start: number | null; min: string; multiline: boolean }, data: string, pasted = false): string | null {
  // A phone keyboard can put in a whole word at once: then only the wrong letters are taken out
  const many = pasted || data.length > 1;
  const atStart = box.start === 0 || (box.start === null && box.value === '');
  if (box.type === 'number') {
    if (many) {
      // "₹ 1,25,000" from a bill or a sheet
      const clean = data.replace(/^\s*Rs\.?/i, '').replace(/[^\d.-]/g, '');
      return clean === data ? null : clean;
    }
    if (/[^\d.-]/.test(data)) return '';
    return data === '-' && box.min !== '' && Number(box.min) >= 0 ? '' : null;
  }
  if (box.type === 'tel' && /\p{L}/u.test(data)) return many ? data.replace(/\p{L}/gu, '').trim() : '';
  if (box.type === 'email' && /\s/.test(data)) return data.replace(/\s/g, '');
  // Rows pasted into a large box can begin with an empty cell: leave those
  if (atStart && /^\s/.test(data) && !(box.multiline && (pasted || data !== ' '))) return data.trimStart();
  return null;
}

export function listenToTyping() {
  document.addEventListener(
    'beforeinput',
    (e) => {
      const el = e.target;
      const isInput = el instanceof HTMLInputElement;
      if (!(isInput || el instanceof HTMLTextAreaElement) || e.isComposing || el.closest('[data-raw]')) return;
      if (isInput && !TEXT.includes(el.type)) return;
      const pasted = e.inputType === 'insertFromPaste' || e.inputType === 'insertFromDrop';
      if (!pasted && e.inputType !== 'insertText') return;
      const data = e.data ?? e.dataTransfer?.getData('text/plain') ?? '';
      if (!data) return;
      let start: number | null = null;
      try {
        start = el.selectionStart;
      } catch {
        // number and email boxes do not tell where the cursor is
      }
      const put = typed({ type: isInput ? el.type : 'text', value: el.value, start, min: isInput ? el.min : '', multiline: !isInput }, data, pasted);
      if (put !== null) {
        e.preventDefault();
        if (put) document.execCommand('insertText', false, put);
        return;
      }
      if (isInput && el.type === 'number' && el.value === '0' && /^\d$/.test(data)) el.select();
    },
    true,
  );
  document.addEventListener(
    'wheel',
    (e) => {
      const el = document.activeElement;
      if (el instanceof HTMLInputElement && el.type === 'number' && el === e.target) el.blur();
    },
    { passive: true, capture: true },
  );
}
