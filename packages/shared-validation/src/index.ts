/* --- CRM SHARED VALIDATION MODULE ---
 * Pure TypeScript functions, regexes, and normalization utilities.
 * Shared directly across Frontend (apps/web) and Backend (apps/api).
 * Zero runtime dependencies.
 * ------------------------------------ */

// 1. Text & HTML Sanitization
export const stripHtml = (val: string): string => {
  if (!val) return '';
  return val
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&[a-z0-9#]+;/gi, ' ')
    .trim();
};

export const removeControlCharacters = (val: string): string => {
  if (!val) return '';
  // Strip non-printable ASCII control characters (0x00-0x1F, 0x7F) except newline and tab
  return val.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '');
};

export const sanitizeText = (val: string): string => {
  if (typeof val !== 'string') return '';
  return removeControlCharacters(stripHtml(val)).trim();
};

// 2. Person & Company Name Rules
// Required, trim, 2-100 chars, letters of any language, digits, space, and . , & - ' ( ) / # only, at least one letter
// \u200C and \u200D join letters inside Kannada, Hindi and other Indian words
export const NAME_REGEX = /^[\p{L}\p{M}\u200C\u200D\p{N}\s.,&\-'()\/#]+$/u;
export const COMPANY_NAME_REGEX = /^[\p{L}\p{M}\u200C\u200D\p{N}\s.,&\-'()\/#]+$/u;
export const HAS_LETTER_REGEX = /[\p{L}\p{M}]/u;
export const TEXT_ONLY_NAME_REGEX = /^[\p{L}\p{M}\u200C\u200D\s.,&\-'()\/]+$/u;

// Filter text-only inputs (strips digits and disallowed symbols)
export const filterTextOnly = (val: string): string => {
  if (typeof val !== 'string') return '';
  return val.replace(/[0-9]/g, '').replace(/[^\p{L}\p{M}\s.,&'\-()\/]/gu, '');
};

export const validatePersonOrCompanyName = (raw: string): { valid: boolean; error?: string; value: string } => {
  if (typeof raw !== 'string') return { valid: false, error: 'Name is required.', value: '' };
  if (/[\x00-\x1F\x7F]/.test(raw)) {
    return { valid: false, error: 'Control characters are not allowed.', value: '' };
  }
  const value = sanitizeText(raw);
  if (!value) {
    return { valid: false, error: 'Name is required.', value };
  }
  if (value.length < 2) {
    return { valid: false, error: 'Name must be at least 2 characters.', value };
  }
  if (value.length > 100) {
    return { valid: false, error: 'Name cannot exceed 100 characters.', value };
  }
  if (!HAS_LETTER_REGEX.test(value)) {
    return { valid: false, error: 'Name must contain at least one letter.', value };
  }
  if (!NAME_REGEX.test(value)) {
    return {
      valid: false,
      error: 'Name may only contain letters, digits, spaces, and . , & - \' ( ) / #',
      value,
    };
  }
  return { valid: true, value };
};

export const validateCompanyName = validatePersonOrCompanyName;

export const validateTextOnlyName = (raw: string): { valid: boolean; error?: string; value: string } => {
  const base = validatePersonOrCompanyName(raw);
  if (!base.valid) return base;
  if (/[0-9\p{N}]/u.test(base.value)) {
    return { valid: false, error: 'Name must contain letters only (no numbers allowed).', value: base.value };
  }
  return base;
};

// NameField validation: letters AND combining marks of all scripts (\p{L}\p{M}), spaces, dot, hyphen, apostrophe; max 60 characters with counter; trims; plain message "Use letters only".
export const NAME_FIELD_REGEX = /^[\p{L}\p{M}\u200C\u200D\s.\-']+$/u;

export const filterNameInput = (val: string, max = 60): string => {
  if (typeof val !== 'string') return '';
  const filtered = val.replace(/[^\p{L}\p{M}\u200C\u200D\s.\-']/gu, '');
  return max > 0 ? filtered.slice(0, max) : filtered;
};

export const validateNameField = (
  raw?: string,
  required = true,
  max = 60
): { valid: boolean; error?: string; value: string } => {
  if (typeof raw !== 'string') {
    return { valid: !required, error: required ? 'Name is required.' : undefined, value: '' };
  }
  const value = raw.trim();
  if (!value) {
    return { valid: !required, error: required ? 'Name is required.' : undefined, value: '' };
  }
  if (value.length < 2) {
    return { valid: false, error: 'Name must be at least 2 characters.', value };
  }
  if (value.length > max) {
    return { valid: false, error: `Name cannot exceed ${max} characters.`, value };
  }
  if (!NAME_FIELD_REGEX.test(value)) {
    return { valid: false, error: 'Use letters only.', value };
  }
  return { valid: true, value };
};

// Narration & Note Validation: Require meaningful text (5+ chars, non-gibberish)
export const validateMeaningfulNarration = (
  raw: string,
  fieldName = 'Narration'
): { valid: boolean; error?: string; value: string } => {
  if (typeof raw !== 'string') {
    return { valid: false, error: `${fieldName} is required.`, value: '' };
  }
  const value = sanitizeText(raw);
  if (!value || value.length < 5) {
    return { valid: false, error: `${fieldName} must be at least 5 characters.`, value };
  }
  if (value.length > 500) {
    return { valid: false, error: `${fieldName} cannot exceed 500 characters.`, value };
  }

  // Reject repeated characters like "aaaaa", "11111", "-----"
  if (/^(.)\1+$/.test(value) || new Set(value.toLowerCase().replace(/\s/g, '')).size < 3) {
    return { valid: false, error: `${fieldName} contains repeated characters. Please enter a meaningful note.`, value };
  }

  // Check for vowels or common financial abbreviations (chq, neft, rtgs, imps, upi, inv, bill, etc.)
  const hasVowels = /[aeiouAEIOU]/i.test(value);
  const financialTerms = /\b(chq|neft|rtgs|imps|upi|dd|inv|cr|dr|adj|tax|tds|gst|po|so|bill|rcpt|rev|ref)\b/i;

  // Words with >= 5 consonants in a row without vowels, or keyboard smashing like "tyhhsdh", "asdfgh"
  const words = value.split(/\s+/).filter(Boolean);
  const hasGibberishWord = words.some((w) => {
    const lettersOnly = w.replace(/[^a-zA-Z]/g, '');
    if (lettersOnly.length >= 5 && !/[aeiou]/i.test(lettersOnly) && !financialTerms.test(w)) {
      return true; // e.g. "tyhhsdh"
    }
    if (/^[asdfghjkl]+$/i.test(lettersOnly) && lettersOnly.length >= 6) return true;
    if (/^[qwertyuiop]+$/i.test(lettersOnly) && lettersOnly.length >= 6) return true;
    if (/^[zxcvbnm]+$/i.test(lettersOnly) && lettersOnly.length >= 6) return true;
    return false;
  });

  if (hasGibberishWord || (!hasVowels && !financialTerms.test(value))) {
    return {
      valid: false,
      error: `${fieldName} must contain meaningful words, not random letters or gibberish.`,
      value,
    };
  }

  return { valid: true, value };
};

// 3. Mobile & Landline Phone Rules
// Clean +91, leading 0, spaces, dashes.
// Indian mobile: 10 digits starting 6-9.
// Indian landline: STD code (2-4 digits) + subscriber number (6-8 digits) = 10 digits total without leading 0.
// Other countries: 8-15 digits with leading + and country code.
export const cleanPhone = (raw: string): string => {
  if (!raw) return '';
  return raw.replace(/[\s\-\(\)\.]/g, '').trim();
};

export const cleanPhoneInput = (val: string): string => {
  if (typeof val !== 'string') return '';
  let cleaned = val.replace(/[\s\-\(\)\.]/g, '').trim();
  if (cleaned.startsWith('+91')) {
    cleaned = cleaned.substring(3);
  } else if (cleaned.startsWith('91') && cleaned.length > 10) {
    cleaned = cleaned.substring(2);
  }
  cleaned = cleaned.replace(/^0+/, '');
  return cleaned.replace(/\D/g, '').slice(0, 10);
};

export const normalizePhoneNumber = (raw: string): string => {
  let cleaned = cleanPhone(raw);
  // Handle Indian phone variations: +91, 0, or 91
  if (cleaned.startsWith('+91')) {
    cleaned = cleaned.substring(3);
  } else if (cleaned.startsWith('0') && cleaned.length === 11) {
    cleaned = cleaned.substring(1);
  } else if (cleaned.startsWith('91') && cleaned.length === 12) {
    cleaned = cleaned.substring(2);
  }
  return cleaned;
};

// Check if a normalized 10-digit number is an Indian landline (starts with 0 STD or 10 digits with STD 1-8, or 8 digits local)
export const isIndianLandline = (raw: string): boolean => {
  const cleaned = cleanPhone(raw);
  if (!cleaned) return false;
  if (cleaned.startsWith('0') && cleaned.length >= 9 && cleaned.length <= 11) {
    return true;
  }
  const norm = normalizePhoneNumber(raw);
  return /^[1-8]\d{7,9}$/.test(norm) && (norm.length === 10 || norm.length === 8);
};

export const normalizeToE164 = (phone?: string, defaultCountry = '+91'): string => {
  if (!phone) return '';
  const cleaned = cleanPhone(phone);
  if (!cleaned) return '';

  if (cleaned.startsWith('+')) {
    const digitsOnly = cleaned.slice(1).replace(/\D/g, '');
    if (cleaned.startsWith('+91')) {
      const national = cleaned.slice(3).replace(/\D/g, '');
      return `+91${national.replace(/^0+/, '')}`;
    }
    return `+${digitsOnly}`;
  }

  const digits = cleaned.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    return `+${digits}`;
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    return `${defaultCountry}${digits.slice(1)}`;
  }
  if (digits.length === 10) {
    return `${defaultCountry}${digits}`;
  }
  if (digits.length >= 6 && digits.length <= 12) {
    const trimmed = digits.replace(/^0+/, '');
    return `${defaultCountry}${trimmed}`;
  }
  if (digits.length > 10 && (defaultCountry === '+91' || defaultCountry === '91')) {
    return `${defaultCountry.startsWith('+') ? defaultCountry : `+${defaultCountry}`}${digits.slice(-10)}`;
  }
  const prefix = defaultCountry.startsWith('+') ? defaultCountry : `+${defaultCountry}`;
  return `${prefix}${digits}`;
};

export const comparePhoneNumbers = (a?: string, b?: string): boolean => {
  if (!a || !b) return false;
  const e164A = normalizeToE164(a);
  const e164B = normalizeToE164(b);
  if (e164A && e164B && e164A === e164B) return true;

  // Compare trailing digits for Indian numbers or landline exact match
  const digA = a.replace(/\D/g, '').replace(/^0+/, '');
  const digB = b.replace(/\D/g, '').replace(/^0+/, '');
  if (digA && digB && digA === digB) return true;
  if (digA.length >= 10 && digB.length >= 10 && digA.slice(-10) === digB.slice(-10)) return true;
  return false;
};

export const validatePhone = (
  raw: string,
  type: 'mobile' | 'landline' | 'any' = 'any'
): { valid: boolean; error?: string; value: string; isLandline?: boolean } => {
  const cleaned = cleanPhone(raw);
  if (!cleaned) {
    return { valid: false, error: 'Phone number is required.', value: '' };
  }

  // Check if international format with leading + (non-Indian)
  if (cleaned.startsWith('+') && !cleaned.startsWith('+91')) {
    const intlDigits = cleaned.substring(1);
    if (!/^\d+$/.test(intlDigits)) {
      return { valid: false, error: 'Phone number may only contain digits.', value: cleaned };
    }
    if (intlDigits.length < 8 || intlDigits.length > 15) {
      return { valid: false, error: 'International phone numbers must be between 8 and 15 digits.', value: cleaned };
    }
    return { valid: true, value: cleaned };
  }

  // If explicitly requested landline OR type is 'any' and starts with 0 (STD code landline)
  if (type === 'landline' || (type === 'any' && cleaned.startsWith('0'))) {
    const digitsOnly = cleaned.replace(/\D/g, '');
    if (digitsOnly.length >= 8 && digitsOnly.length <= 12 && digitsOnly.startsWith('0')) {
      return { valid: true, value: digitsOnly, isLandline: true };
    }
    if (type === 'landline' && digitsOnly.length >= 6 && digitsOnly.length <= 12) {
      return { valid: true, value: digitsOnly, isLandline: true };
    }
  }

  const indianNormalized = normalizePhoneNumber(cleaned);

  // If Indian mobile number (10 digits starting 6-9)
  if (/^[6-9]\d{9}$/.test(indianNormalized)) {
    return { valid: true, value: indianNormalized, isLandline: false };
  }

  return {
    valid: false,
    error: 'Enter a valid 10-digit mobile number starting with 6-9.',
    value: indianNormalized,
  };
};

export const checkPhonePaste = (
  val: string,
  countryCode = '+91',
  phoneType: 'mobile' | 'landline' = 'mobile'
): { valid: boolean; digits: string; error?: string } => {
  if (!val) return { valid: true, digits: '' };
  let cleaned = val.replace(/[\s\-\(\)\.]/g, '').trim();
  if (cleaned.startsWith('+91')) {
    cleaned = cleaned.substring(3);
  } else if (cleaned.startsWith('91') && cleaned.length > 10) {
    cleaned = cleaned.substring(2);
  } else if (cleaned.startsWith('0') && cleaned.length === 11) {
    cleaned = cleaned.substring(1);
  }
  const digits = cleaned.replace(/\D/g, '');
  if (countryCode === '+91' || countryCode === '91') {
    const maxDigits = phoneType === 'landline' ? 12 : 10;
    if (digits.length > maxDigits) {
      return {
        valid: false,
        digits,
        error: phoneType === 'landline'
          ? 'Pasted number has too many digits. Landline / other allows 6 to 12 digits.'
          : 'Pasted number has too many digits. Please enter a 10-digit number.',
      };
    }
  } else if (digits.length > 15) {
    return {
      valid: false,
      digits,
      error: 'Pasted number has too many digits for selected country.',
    };
  }
  return { valid: true, digits };
};

export const cleanPhonePaste = (val: string, countryCode = '+91'): string => {
  if (!val) return '';
  let cleaned = val.replace(/[\s\-\(\)\.]/g, '').trim();
  if (cleaned.startsWith('+91')) {
    cleaned = cleaned.substring(3);
  } else if (cleaned.startsWith('91') && cleaned.length > 10) {
    cleaned = cleaned.substring(2);
  } else if (cleaned.startsWith('0') && cleaned.length === 11) {
    cleaned = cleaned.substring(1);
  }
  return cleaned.replace(/\D/g, '');
};

export const formatToE164 = (nationalNumber: string, countryCode = '+91'): string => {
  const cleanDigits = nationalNumber.replace(/\D/g, '');
  if (!cleanDigits) return '';
  const code = countryCode.startsWith('+') ? countryCode : `+${countryCode}`;
  return `${code}${cleanDigits}`;
};

export const validatePhoneField = (
  nationalNumber: string,
  countryCode = '+91',
  phoneType: 'mobile' | 'landline' = 'mobile'
): { valid: boolean; error?: string; value: string; e164: string } => {
  const cleanDigits = nationalNumber.replace(/\D/g, '');
  if (!cleanDigits) {
    return {
      valid: false,
      error: phoneType === 'landline' ? 'Enter a valid landline number (STD code + number).' : 'Enter a 10-digit mobile number.',
      value: '',
      e164: '',
    };
  }

  if (countryCode === '+91' || countryCode === '91') {
    if (phoneType === 'landline') {
      if (cleanDigits.length < 6 || cleanDigits.length > 12) {
        return {
          valid: false,
          error: 'Enter a valid landline or phone number (6 to 12 digits, optional STD code).',
          value: cleanDigits,
          e164: `+91${cleanDigits.replace(/^0+/, '')}`,
        };
      }
      return {
        valid: true,
        value: cleanDigits,
        e164: `+91${cleanDigits.replace(/^0+/, '')}`,
      };
    }

    if (cleanDigits.length !== 10 || !/^[6-9]/.test(cleanDigits)) {
      return {
        valid: false,
        error: 'Enter a 10-digit mobile number.',
        value: cleanDigits,
        e164: `+91${cleanDigits}`,
      };
    }
    return {
      valid: true,
      value: cleanDigits,
      e164: `+91${cleanDigits}`,
    };
  }

  if (cleanDigits.length < 8 || cleanDigits.length > 15) {
    return {
      valid: false,
      error: 'Enter a valid phone number for selected country.',
      value: cleanDigits,
      e164: `${countryCode}${cleanDigits}`,
    };
  }
  return {
    valid: true,
    value: cleanDigits,
    e164: `${countryCode}${cleanDigits}`,
  };
};

// 4. Email Rules
// Trim, lowercase, max 254, valid domain with a dot
export const EMAIL_REGEX = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;

export const validateEmail = (raw?: string, required = false): { valid: boolean; error?: string; value: string } => {
  const value = (raw || '').trim().toLowerCase();
  if (!value) {
    if (required) {
      return { valid: false, error: 'Email address is required.', value: '' };
    }
    return { valid: true, value: '' };
  }
  if (value.length > 254) {
    return { valid: false, error: 'Email address cannot exceed 254 characters.', value };
  }
  if (!EMAIL_REGEX.test(value)) {
    return { valid: false, error: 'Please enter a valid email address with a valid domain.', value };
  }
  const parts = value.split('@');
  if (parts.length !== 2 || !parts[1].includes('.')) {
    return { valid: false, error: 'Email domain must contain a dot, for example domain.com.', value };
  }
  const tld = parts[1].split('.').pop();
  if (!tld || tld.length < 2) {
    return { valid: false, error: 'Email top-level domain must be at least 2 letters.', value };
  }
  return { valid: true, value };
};

// 5. Product Name Rules
// 2-150 chars, no control characters, no spam repetition (>= 15 identical consecutive chars)
export const validateProductName = (raw: string): { valid: boolean; error?: string; value: string } => {
  if (typeof raw !== 'string') return { valid: false, error: 'Product name is required.', value: '' };
  if (/[\x00-\x1F\x7F]/.test(raw)) {
    return { valid: false, error: 'Control characters are not allowed in product name.', value: '' };
  }
  const value = sanitizeText(raw);
  if (!value) {
    return { valid: false, error: 'Product name is required.', value: '' };
  }
  if (value.length < 2) {
    return { valid: false, error: 'Product name must be at least 2 characters.', value };
  }
  if (value.length > 150) {
    return { valid: false, error: 'Product name cannot exceed 150 characters.', value };
  }
  // Check for abnormal character repetition (e.g. "aaaaa" or excessive repeating patterns)
  if (/^(.)\1{3,}$/.test(value) || /(.)\1{7,}/.test(value) || /^(.{2,4})\1{3,}$/.test(value)) {
    return { valid: false, error: 'Product name contains excessive repeated characters.', value };
  }
  return { valid: true, value };
};

// 6. SKU Rules
// Letters, digits, - _ . / (2-50 chars)
export const SKU_REGEX = /^[a-zA-Z0-9\-_.\\/]{2,50}$/;

export const cleanSku = (val: string): string => {
  if (typeof val !== 'string') return '';
  const trimmed = val.trim();
  const cleaned = trimmed.toUpperCase().replace(/[^0-9A-Z\-_.\\/]/g, '').slice(0, 50);
  if (!cleaned && trimmed.length > 0) {
    return trimmed.slice(0, 50);
  }
  return cleaned;
};

export const validateSku = (raw?: string, required = false): { valid: boolean; error?: string; value: string } => {
  const value = (raw || '').trim();
  if (!value) {
    if (required) return { valid: false, error: 'SKU is required.', value: '' };
    return { valid: true, value: '' };
  }
  if (!SKU_REGEX.test(value)) {
    return {
      valid: false,
      error: 'SKU must be 2-50 characters containing letters, digits, -, _, ., or / only.',
      value,
    };
  }
  return { valid: true, value };
};

// 7. Quantity Rules
// Greater than 0, max 100,000, integer unless unit allows decimals (up to 3 decimal places)
export const validateQuantity = (
  raw: number | string,
  allowDecimals = false
): { valid: boolean; error?: string; value: number } => {
  const str = String(raw).trim();
  if (!str) {
    return { valid: false, error: 'Quantity is required.', value: 0 };
  }
  // No exponent, no minus sign
  if (/[eE\-]/.test(str)) {
    return { valid: false, error: 'Exponents and negative quantities are not allowed.', value: 0 };
  }
  const num = Number(str);
  if (isNaN(num) || !isFinite(num)) {
    return { valid: false, error: 'Quantity must be a valid number.', value: 0 };
  }
  if (num <= 0) {
    return { valid: false, error: 'Quantity must be greater than 0.', value: num };
  }
  if (num > 100000) {
    return { valid: false, error: 'Quantity cannot exceed 100,000.', value: num };
  }
  if (!allowDecimals) {
    if (!Number.isInteger(num)) {
      return { valid: false, error: 'Quantity must be a whole number for this item.', value: num };
    }
  } else {
    // Check up to 3 decimal places
    const decimalParts = str.split('.');
    if (decimalParts[1] && decimalParts[1].length > 3) {
      return { valid: false, error: 'Quantity can have at most 3 decimal places.', value: num };
    }
  }
  return { valid: true, value: num };
};

// 8. Unit Rate Rules
// Greater than 0, max 100,000,000 (10 crore), at most 2 decimals, no leading zeros ('02' invalid, '0.5' ok, '2' ok, '0' invalid), no exponent ('1e5' invalid), no minus ('-5' invalid)
export const UNIT_RATE_REGEX = /^(?:0\.\d{1,2}|[1-9]\d*(?:\.\d{1,2})?)$/;

export const cleanAmountInput = (val: string | number): string => {
  if (val === null || val === undefined || val === '') return '';
  const str = String(val).replace(/,/g, '').trim();
  const clean = str.replace(/[^0-9.]/g, '');
  if (!clean) return '';
  const parts = clean.split('.');
  let integerPart = parts[0] || (parts.length > 1 ? '0' : '');
  if (integerPart.length > 1) {
    integerPart = integerPart.replace(/^0+(?=\d)/, '');
  }
  if (parts.length > 1) {
    return integerPart + '.' + parts.slice(1).join('').slice(0, 2);
  }
  return integerPart;
};

export const validateUnitRate = (raw: number | string): { valid: boolean; error?: string; value: number } => {
  const str = String(raw).trim();
  if (!str) {
    return { valid: false, error: 'Unit rate is required.', value: 0 };
  }
  // Disallow scientific notation, minus, or negative values
  if (/[eE\-]/.test(str)) {
    return { valid: false, error: 'Exponents and negative rates are not allowed.', value: 0 };
  }
  if (!UNIT_RATE_REGEX.test(str)) {
    if (/^0[0-9]/.test(str)) {
      return { valid: false, error: 'Leading zeros are not allowed, for example enter 2 instead of 02.', value: 0 };
    }
    return { valid: false, error: 'Rate must be positive with at most 2 decimal places.', value: 0 };
  }
  const num = parseFloat(str);
  if (isNaN(num) || !isFinite(num) || num <= 0) {
    return { valid: false, error: 'Unit rate must be greater than 0.', value: 0 };
  }
  if (num > 100000000) {
    return { valid: false, error: 'Unit rate cannot exceed ₹10,00,00,000 (10 Crore).', value: num };
  }
  return { valid: true, value: num };
};

export const MAX_DOCUMENT_AMOUNT = 100_000_000; // 10 Crore (₹10,00,00,000)
export const MAX_MONEY_AMOUNT = MAX_DOCUMENT_AMOUNT;

export const validateMoneyAmount = (
  raw: any,
  fieldName = 'Amount',
  maxLimit = MAX_DOCUMENT_AMOUNT
): { valid: boolean; error?: string; value: number } => {
  if (raw === null || raw === undefined || raw === '') {
    return { valid: false, error: `${fieldName} is required.`, value: 0 };
  }
  const str = String(raw).trim();
  // Disallow scientific notation / exponents
  if (/[eE]/.test(str)) {
    return { valid: false, error: `${fieldName} cannot contain scientific notation or exponents (e.g. 1e9).`, value: 0 };
  }
  // Disallow negative
  if (str.startsWith('-') || Number(str) < 0) {
    return { valid: false, error: `${fieldName} cannot be negative.`, value: 0 };
  }
  // Check for comma-separated or clean amount
  const cleanedStr = str.replace(/,/g, '');
  const num = Number(cleanedStr);
  if (isNaN(num) || !isFinite(num)) {
    return { valid: false, error: `${fieldName} must be a valid number.`, value: 0 };
  }
  if (num === 0) {
    return { valid: false, error: `${fieldName} must be greater than zero.`, value: 0 };
  }
  // Max 2 decimal places check
  const decimalParts = cleanedStr.split('.');
  if (decimalParts[1] && decimalParts[1].length > 2) {
    return { valid: false, error: `${fieldName} can have at most 2 decimal places.`, value: num };
  }
  // Leading zeros check (e.g. "02")
  if (decimalParts[0].length > 1 && /^0\d+/.test(decimalParts[0])) {
    return { valid: false, error: `Leading zeros are not allowed, for example enter 2 instead of 02.`, value: num };
  }
  // Max limit check (default 10 crore = 100,000,000)
  if (num > maxLimit) {
    return {
      valid: false,
      error: `${fieldName} of ₹${Math.round(num).toLocaleString('en-IN')} exceeds the maximum allowed limit of ₹${maxLimit.toLocaleString('en-IN')} (10 Crore).`,
      value: num,
    };
  }
  return { valid: true, value: num };
};

// 9. GST Rate Rules
export const ALLOWED_GST_RATES = [0, 5, 12, 18, 28] as const;
export type GstRate = (typeof ALLOWED_GST_RATES)[number];

export const validateGstRate = (raw: number | string): { valid: boolean; error?: string; value: GstRate } => {
  const num = Number(raw);
  if (ALLOWED_GST_RATES.includes(num as GstRate)) {
    return { valid: true, value: num as GstRate };
  }
  return {
    valid: false,
    error: `GST rate must be one of: ${ALLOWED_GST_RATES.join('%, ')}%`,
    value: 18,
  };
};

// 10. Address Rules
// Max 300 characters
export const validateAddress = (raw?: string, required = false): { valid: boolean; error?: string; value: string } => {
  const value = sanitizeText(raw || '');
  if (!value) {
    if (required) return { valid: false, error: 'Address is required.', value: '' };
    return { valid: true, value: '' };
  }
  if (value.length > 300) {
    return { valid: false, error: 'Address cannot exceed 300 characters.', value };
  }
  return { valid: true, value };
};

// 11. Notes Rules
// Max 1000 characters, HTML stripped
export const validateNotes = (raw?: string): { valid: boolean; error?: string; value: string } => {
  const value = sanitizeText(raw || '');
  if (value.length > 1000) {
    return { valid: false, error: 'Notes cannot exceed 1000 characters.', value: value.slice(0, 1000) };
  }
  return { valid: true, value };
};

// 12. Postal PIN Code Rules
// 6 digits (Indian PIN, not starting with 0)
export const PIN_REGEX = /^[1-9][0-9]{5}$/;

export const validatePostalPin = (raw?: string, required = false): { valid: boolean; error?: string; value: string } => {
  const value = (raw || '').trim();
  if (!value) {
    if (required) return { valid: false, error: 'PIN code is required.', value: '' };
    return { valid: true, value: '' };
  }
  if (!PIN_REGEX.test(value)) {
    return { valid: false, error: 'PIN code must be exactly 6 digits starting with 1-9.', value };
  }
  return { valid: true, value };
};

// 13. GSTIN Rules
// 15 characters, valid checksum
export const VALID_GST_STATE_CODES = new Set([
  '01', '02', '03', '04', '05', '06', '07', '08', '09', '10',
  '11', '12', '13', '14', '15', '16', '17', '18', '19', '20',
  '21', '22', '23', '24', '25', '26', '27', '28', '29', '30',
  '31', '32', '33', '34', '35', '36', '37', '38', '97', '99',
]);

export const GSTIN_FORMAT_REGEX = /^(?:[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}|[0-9]{2}[A-Z]{4}[0-9]{5}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}|99[A-Z0-9]{10}[1-9A-Z]{1}[A-Z0-9]{1}[0-9A-Z]{1})$/;
const GSTIN_CHAR_SET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

export const cleanGstin = (val: string): string => {
  if (typeof val !== 'string') return '';
  return val.toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 15);
};

export const verifyGstinChecksum = (gstin: string): boolean => {
  if (gstin.length !== 15) return false;
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const val = GSTIN_CHAR_SET.indexOf(gstin[i]);
    if (val === -1) return false;
    const weight = (i % 2) + 1;
    const factor = val * weight;
    sum += Math.floor(factor / 36) + (factor % 36);
  }
  const checkCode = (36 - (sum % 36)) % 36;
  return gstin[14] === GSTIN_CHAR_SET[checkCode];
};

export const validateGstin = (raw?: string, required = false, expectedPan?: string): { valid: boolean; error?: string; value: string } => {
  const value = (raw || '').trim().toUpperCase();
  if (!value) {
    if (required) return { valid: false, error: 'GSTIN is required.', value: '' };
    return { valid: true, value: '' };
  }
  if (!GSTIN_FORMAT_REGEX.test(value)) {
    return { valid: false, error: 'Invalid GSTIN format. Enter 15 letters and digits, for example 29AAAAA0000A1ZY', value };
  }
  const stateCode = value.slice(0, 2);
  if (!VALID_GST_STATE_CODES.has(stateCode)) {
    return { valid: false, error: 'Invalid GSTIN state code. Must start with a valid 2-digit Indian state code (01-38, 97, 99).', value };
  }
  if (expectedPan && expectedPan.trim()) {
    const cleanedExpectedPan = cleanPan(expectedPan);
    const isPanBased = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}/.test(value);
    if (isPanBased && cleanedExpectedPan.length === 10) {
      const embeddedPan = value.slice(2, 12);
      if (embeddedPan !== cleanedExpectedPan) {
        return { valid: false, error: 'GSTIN does not match the provided PAN number.', value };
      }
    }
  }
  if (!verifyGstinChecksum(value)) {
    return { valid: false, error: 'This GSTIN has a typing mistake. Please check every letter and number against the GST certificate.', value };
  }
  return { valid: true, value };
};

// 14. PAN Rules
// 10 chars: 5 letters, 4 digits, 1 letter
export const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]{1}$/;

export const cleanPan = (val: string): string => {
  if (typeof val !== 'string') return '';
  return val.toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 10);
};

export const validatePan = (raw?: string, required = false): { valid: boolean; error?: string; value: string } => {
  const value = (raw || '').trim().toUpperCase();
  if (!value) {
    if (required) return { valid: false, error: 'PAN is required.', value: '' };
    return { valid: true, value: '' };
  }
  if (!PAN_REGEX.test(value)) {
    return { valid: false, error: 'Invalid PAN format. Enter 10 letters and digits, for example AAAAA0000A', value };
  }
  return { valid: true, value };
};

// 15. IFSC Rules
// 11 chars: 4 letters, 0, 6 alphanum
export const IFSC_REGEX = /^[A-Z]{4}0[A-Z0-9]{6}$/;

export const cleanIfsc = (val: string): string => {
  if (typeof val !== 'string') return '';
  return val.toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 11);
};

export const validateIfsc = (raw?: string, required = false): { valid: boolean; error?: string; value: string } => {
  const value = (raw || '').trim().toUpperCase();
  if (!value) {
    if (required) return { valid: false, error: 'IFSC code is required.', value: '' };
    return { valid: true, value: '' };
  }
  if (!IFSC_REGEX.test(value)) {
    return { valid: false, error: 'Invalid IFSC code. Enter 11 letters and digits, for example HDFC0001234', value };
  }
  return { valid: true, value };
};

// 16. Bank Account Rules
// 9-18 digits
export const BANK_ACCOUNT_REGEX = /^[0-9]{9,18}$/;

export const validateBankAccount = (raw?: string, required = false): { valid: boolean; error?: string; value: string } => {
  const value = (raw || '').trim();
  if (!value) {
    if (required) return { valid: false, error: 'Bank account number is required.', value: '' };
    return { valid: true, value: '' };
  }
  if (!BANK_ACCOUNT_REGEX.test(value)) {
    return { valid: false, error: 'Bank account must be between 9 and 18 digits.', value };
  }
  return { valid: true, value };
};

// 17. Date Rules
// Not before 2000-01-01, not more than 10 years ahead
export const validateDate = (raw?: string | Date, required = false): { valid: boolean; error?: string; value: string } => {
  if (!raw) {
    if (required) return { valid: false, error: 'Date is required.', value: '' };
    return { valid: true, value: '' };
  }
  const date = typeof raw === 'string' ? new Date(raw) : raw;
  if (isNaN(date.getTime())) {
    return { valid: false, error: 'Invalid date.', value: '' };
  }
  const year = date.getFullYear();
  const currentYear = new Date().getFullYear();
  if (year < 2000) {
    return { valid: false, error: 'Date cannot be before year 2000.', value: date.toISOString() };
  }
  if (year > currentYear + 10) {
    return { valid: false, error: `Date cannot be more than 10 years in the future (max ${currentYear + 10}).`, value: date.toISOString() };
  }
  return { valid: true, value: date.toISOString() };
};

// 18. URL Rules
// https:// only, max 500 characters
export const URL_REGEX = /^https:\/\/[^\s$.?#].[^\s]*$/i;

/**
 * Normalizes a website URL by trimming and ensuring https:// protocol.
 * Accepts 'www.example.com', 'example.com', 'http://example.com', 'https://example.com'.
 * Keeps other schemes (e.g. ftp://) untouched so validators can reject them.
 */
export const normalizeHttpsUrl = (raw?: string): string => {
  if (!raw) return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^https:\/\//i.test(trimmed)) {
    return trimmed;
  }
  if (/^http:\/\//i.test(trimmed)) {
    return trimmed.replace(/^http:\/\//i, 'https://');
  }
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//i.test(trimmed)) {
    return trimmed;
  }
  return `https://${trimmed}`;
};

export const validateHttpsUrl = (raw?: string, required = false): { valid: boolean; error?: string; value: string } => {
  const value = (raw || '').trim();
  if (!value) {
    if (required) return { valid: false, error: 'URL is required.', value: '' };
    return { valid: true, value: '' };
  }
  if (value.length > 500) {
    return { valid: false, error: 'URL cannot exceed 500 characters.', value };
  }
  if (!URL_REGEX.test(value)) {
    return { valid: false, error: 'URL must start with https:// and be a valid web address.', value };
  }
  return { valid: true, value };
};

export const isValidHttpsUrl = (raw?: string, required = false): boolean => {
  return validateHttpsUrl(raw, required).valid;
};

/**
 * Validates binary magic signatures for image buffers.
 * Supported: PNG, JPEG, WebP. Strictly refuses SVG, GIF, BMP, plain text, etc.
 */
export function hasValidImageMagicSignature(buf: Buffer | Uint8Array): boolean {
  if (!buf || buf.length < 8) return false;

  const isPng =
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a;
  if (isPng) return true;

  const isJpeg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  if (isJpeg) return true;

  const isWebp =
    buf.length >= 12 &&
    buf[0] === 0x52 && // R
    buf[1] === 0x49 && // I
    buf[2] === 0x46 && // F
    buf[3] === 0x46 && // F
    buf[8] === 0x57 && // W
    buf[9] === 0x45 && // E
    buf[10] === 0x42 && // B
    buf[11] === 0x50; // P
  if (isWebp) return true;

  return false;
}

export const validateLogoField = (
  raw?: string | null,
  required = false
): { valid: boolean; error?: string; value: string | null } => {
  if (raw === null || raw === undefined || raw === '') {
    if (required) return { valid: false, error: 'Logo is required.', value: null };
    return { valid: true, value: null };
  }

  const value = String(raw).trim();
  if (!value) {
    if (required) return { valid: false, error: 'Logo is required.', value: null };
    return { valid: true, value: null };
  }

  // 1. Base64 Data URL
  if (value.startsWith('data:')) {
    // Strictly forbid SVG
    if (/data:image\/svg/i.test(value) || /<svg/i.test(value)) {
      return {
        valid: false,
        error: 'The logo must be a PNG, JPEG or WebP image.',
        value,
      };
    }

    const match = value.match(/^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/is);
    if (!match) {
      return {
        valid: false,
        error: 'The logo must be a PNG, JPEG or WebP image.',
        value,
      };
    }

    if (value.length > 3_000_000) {
      return {
        valid: false,
        error: 'The logo is too large. Maximum 2 MB.',
        value,
      };
    }

    const base64Data = match[2];
    let buf: Uint8Array | null = null;
    let byteLen = 0;

    try {
      if (typeof Buffer !== 'undefined') {
        buf = Buffer.from(base64Data, 'base64');
        byteLen = buf.length;
      } else if (typeof atob !== 'undefined') {
        const bin = atob(base64Data.replace(/[\r\n\s]/g, ''));
        byteLen = bin.length;
        const arr = new Uint8Array(Math.min(byteLen, 16));
        for (let i = 0; i < arr.length; i++) {
          arr[i] = bin.charCodeAt(i);
        }
        buf = arr;
      } else {
        const cleanBase64 = base64Data.replace(/[\r\n\s=]/g, '');
        byteLen = Math.floor((cleanBase64.length * 3) / 4);
      }

      const MAX_BYTES = 2 * 1024 * 1024; // 2 MB
      if (byteLen > MAX_BYTES) {
        return {
          valid: false,
          error: 'The logo is too large. Maximum 2 MB.',
          value,
        };
      }

      if (buf) {
        if (!hasValidImageMagicSignature(buf)) {
          return {
            valid: false,
            error: 'The logo must be a PNG, JPEG or WebP image.',
            value,
          };
        }
      }
    } catch {
      return {
        valid: false,
        error: 'The logo must be a PNG, JPEG or WebP image.',
        value,
      };
    }

    return { valid: true, value };
  }

  // 2. Short internal address, relative path, or external HTTPS URL
  if (value.startsWith('http://') || value.startsWith('https://') || value.startsWith('/')) {
    if (value.length > 500) {
      return {
        valid: false,
        error: 'The logo is too large. Maximum 2 MB.',
        value,
      };
    }
    if (
      value.startsWith('http://') &&
      !value.startsWith('http://localhost') &&
      !value.startsWith('http://127.0.0.1')
    ) {
      return {
        valid: false,
        error: 'External logo URL must use HTTPS.',
        value,
      };
    }
    return { valid: true, value };
  }

  return {
    valid: false,
    error: 'The logo must be a PNG, JPEG or WebP image.',
    value,
  };
};

// 19. Currency & Total Recalculation Engine
export interface OrderCalculationLine {
  quantity: number;
  unitPrice: number;
  discount?: number;
}

export interface CalculatedTotals {
  lineTotals: number[];
  taxableSubtotal: number;
  gstAmount: number;
  grandTotal: number;
}

export const roundCurrency = (amount: number): number => {
  return Math.round((Number(amount) || 0) * 100) / 100;
};

export const calculateLineTotal = (quantity: number, unitPrice: number, discount = 0): number => {
  const qty = Number(quantity) || 0;
  const price = Number(unitPrice) || 0;
  const disc = Number(discount) || 0;
  return Math.max(0, roundCurrency(qty * price - disc));
};

export const calculateDocumentTotals = (
  lines: OrderCalculationLine[],
  gstRatePercent = 18
): CalculatedTotals => {
  const lineTotals = lines.map((l) => calculateLineTotal(l.quantity, l.unitPrice, l.discount));
  const taxableSubtotal = roundCurrency(lineTotals.reduce((sum, lt) => sum + lt, 0));
  const rate = ALLOWED_GST_RATES.includes(gstRatePercent as GstRate) ? gstRatePercent : 18;
  const gstAmount = roundCurrency(taxableSubtotal * (rate / 100));
  const grandTotal = roundCurrency(taxableSubtotal + gstAmount);

  return {
    lineTotals,
    taxableSubtotal,
    gstAmount,
    grandTotal,
  };
};

export const formatIndianCurrency = (amount: number | string): string => {
  const num = typeof amount === 'number' ? amount : parseFloat(String(amount)) || 0;
  return `₹${num.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
};

// 20. UPI ID Rules
// Format: username@bank, for example company@okhdfcbank
export const UPI_ID_REGEX = /^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z0-9]{2,64}$/;

export const cleanUpi = (val: string): string => {
  if (typeof val !== 'string') return '';
  return val.replace(/\s+/g, '').replace(/[^a-zA-Z0-9.\-_@]/g, '').slice(0, 50);
};

export const validateUpiId = (
  raw?: string | null,
  required = false
): { valid: boolean; error?: string; value: string } => {
  const value = (raw || '').trim();
  if (!value) {
    if (required) return { valid: false, error: 'UPI ID is required.', value: '' };
    return { valid: true, value: '' };
  }
  if (!UPI_ID_REGEX.test(value)) {
    return { valid: false, error: 'Invalid UPI ID format. Enter valid UPI ID, for example name@bank or merchant@upi', value };
  }
  return { valid: true, value };
};

// 21. Payment Reference Validation Rules by Mode
// Modes:
// - UPI: exactly 12 digits
// - Cheque: exactly 6 digits
// - NEFT / RTGS / IMPS: 8-22 letters and digits
// - Cash: none (Cash payments do not require a reference)
export const UPI_REF_REGEX = /^\d{12}$/;
export const CHEQUE_REF_REGEX = /^\d{6}$/;
export const NEFT_RTGS_IMPS_REF_REGEX = /^[A-Za-z0-9]{8,22}$/;

export interface PaymentReferenceRule {
  hint: string;
  required: boolean;
}

export const getPaymentReferenceHint = (method: string): string => {
  const m = (method || '').toUpperCase();
  if (m === 'CASH') {
    return 'Cash payments do not require a reference number.';
  }
  if (m === 'CHEQUE') {
    return 'Cheque number must be exactly 6 digits.';
  }
  if (m === 'UPI') {
    return 'UPI reference must be a 12-digit transaction number (UTR).';
  }
  return 'NEFT/RTGS/IMPS reference must be 8 to 22 letters and digits.';
};

export const validatePaymentReference = (
  method: string,
  rawRef?: string | null
): { valid: boolean; error?: string; hint: string; value: string } => {
  const m = (method || '').toUpperCase();
  const value = (rawRef || '').trim();
  const hint = getPaymentReferenceHint(method);

  if (m === 'CASH') {
    if (value) {
      return { valid: false, error: 'Cash payments do not take a reference number.', hint, value: '' };
    }
    return { valid: true, hint, value: '' };
  }

  if (!value) {
    return { valid: false, error: 'Reference / UTR number is required.', hint, value: '' };
  }

  if (m === 'CHEQUE') {
    if (!CHEQUE_REF_REGEX.test(value)) {
      return { valid: false, error: 'Cheque number must be exactly 6 digits.', hint, value };
    }
    return { valid: true, hint, value };
  }

  if (m === 'UPI') {
    if (!UPI_REF_REGEX.test(value)) {
      return { valid: false, error: 'UPI reference must be a 12-digit transaction number (UTR).', hint, value };
    }
    return { valid: true, hint, value };
  }

  // Default: NEFT / RTGS / IMPS / Bank Transfer / Card
  if (!NEFT_RTGS_IMPS_REF_REGEX.test(value)) {
    return { valid: false, error: 'NEFT/RTGS/IMPS reference must be 8 to 22 letters and digits.', hint, value };
  }

  return { valid: true, hint, value };
};

// 22. Standard Display Date Formatter ('05 Nov 2026')
// Output format: '05 Nov 2026'
// Input: ISO string, Date object, or timestamp
const MONTH_ABBRS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const formatDisplayDate = (raw?: string | Date | null): string => {
  if (!raw) return '-';
  if (typeof raw === 'string') {
    const ymdMatch = raw.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (ymdMatch) {
      const year = parseInt(ymdMatch[1], 10);
      const monthIdx = parseInt(ymdMatch[2], 10) - 1;
      const day = ymdMatch[3];
      if (monthIdx >= 0 && monthIdx < 12) {
        return `${day} ${MONTH_ABBRS[monthIdx]} ${year}`;
      }
    }
  }
  const d = typeof raw === 'string' ? new Date(raw) : raw;
  if (isNaN(d.getTime())) return '-';
  const day = String(d.getDate()).padStart(2, '0');
  const month = MONTH_ABBRS[d.getMonth()];
  const year = d.getFullYear();
  return `${day} ${month} ${year}`;
};

// 23. Shared Friendly Error Layer
export const formatFriendlyErrorMessage = (error: any, fallback = 'An unexpected error occurred.'): string => {
  if (!error) return fallback;
  if (typeof error === 'string') return error;

  // Detect network offline / connection failure / timeout
  const code = error?.code || '';
  const msg = error?.message || '';
  if (
    code === 'ECONNABORTED' ||
    code === 'ERR_NETWORK' ||
    code === 'ETIMEDOUT' ||
    code === 'ECONNREFUSED' ||
    !error.response ||
    /Network Error|Failed to fetch|NetworkError/i.test(msg)
  ) {
    return 'Cannot reach the server. Your payment was not saved.';
  }

  const data = error.response?.data;
  if (data) {
    if (Array.isArray(data.message)) {
      return data.message.join('. ');
    }
    if (typeof data.message === 'string') {
      return data.message;
    }
    if (Array.isArray(data.errors)) {
      return data.errors.map((e: any) => e.message || String(e)).join('. ');
    }
    if (typeof data.error === 'string') {
      return data.error;
    }
  }

  if (typeof msg === 'string' && msg) {
    return msg;
  }

  return 'Failed to save changes. Please try again.';
};

/**
 * ONE canonical function that guarantees plain text string output from ANY error,
 * object, array of {field, message}, Error instance, or primitive.
 * Zero JSX-unrenderable objects or [object Object] leaks.
 */
export function toPlainText(val: any, fallback = ''): string {
  if (val === null || val === undefined) {
    return fallback;
  }
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return fallback;
    if (trimmed === '[object Object]') return fallback || 'An unexpected error occurred.';
    return trimmed;
  }
  if (typeof val === 'number' || typeof val === 'boolean' || typeof val === 'bigint') {
    return String(val);
  }
  if (val instanceof Error) {
    return toPlainText(val.message, fallback || 'An error occurred.');
  }

  // Handle Axios / API error structures
  if (typeof val === 'object') {
    // 1. Axios response object or error wrapper
    const data = val.response?.data || val.data;
    if (data && typeof data === 'object') {
      if (Array.isArray(data.fieldErrors) && data.fieldErrors.length > 0) {
        return toPlainText(data.fieldErrors, fallback);
      }
      if (data.fieldErrors && typeof data.fieldErrors === 'object') {
        return toPlainText(data.fieldErrors, fallback);
      }
      if (data.message) {
        return toPlainText(data.message, fallback);
      }
      if (data.error) {
        return toPlainText(data.error, fallback);
      }
    }

    // 2. Array of items (e.g. [{field, message}] or ['err1', 'err2'])
    if (Array.isArray(val)) {
      const parts = val
        .map((item) => {
          if (!item) return '';
          if (typeof item === 'string') return item.trim();
          if (typeof item === 'object') {
            if (item.message && typeof item.message === 'string') {
              return item.message.trim();
            }
            if (item.field && item.message) {
              return `${toPlainText(item.field)}: ${toPlainText(item.message)}`;
            }
            if (item.field) {
              return String(item.field);
            }
            return toPlainText(item);
          }
          return String(item);
        })
        .filter(Boolean);

      return parts.length > 0 ? parts.join(', ') : fallback;
    }

    // 3. Single field error object { field, message }
    if ('message' in val && typeof val.message === 'string') {
      return val.message.trim();
    }
    if ('error' in val && typeof val.error === 'string') {
      return val.error.trim();
    }
    if ('field' in val && 'message' in val) {
      return `${toPlainText(val.field)}: ${toPlainText(val.message)}`;
    }

    // 4. Record/Dictionary of field errors { phone: '...', gstin: '...' }
    const entries = Object.entries(val)
      .map(([k, v]) => {
        if (!v) return '';
        const msg = toPlainText(v);
        return msg ? (isNaN(Number(k)) ? `${k}: ${msg}` : msg) : '';
      })
      .filter(Boolean);

    if (entries.length > 0) {
      return entries.join(', ');
    }
  }

  try {
    const str = String(val);
    return str === '[object Object]' ? fallback : str;
  } catch {
    return fallback;
  }
}

export type DeductionType =
  | 'tds'
  | 'discount_allowed'
  | 'discount_received'
  | 'bank_charges'
  | 'rounding_off'
  | 'tds_deducted'
  | 'other';

export const DEDUCTION_TYPE_OPTIONS = [
  { value: 'tds', label: 'TDS (Tax Deducted at Source)', partyType: 'customer' },
  { value: 'discount_allowed', label: 'Discount Allowed', partyType: 'customer' },
  { value: 'bank_charges', label: 'Bank Charges / Fees', partyType: 'customer' },
  { value: 'rounding_off', label: 'Rounding Off', partyType: 'both' },
  { value: 'tds_deducted', label: 'TDS Deducted by Us', partyType: 'supplier' },
  { value: 'discount_received', label: 'Discount Received', partyType: 'supplier' },
  { value: 'other', label: 'Other Deduction', partyType: 'both' },
];

export function formatDeductionType(type: string): string {
  switch (type?.toLowerCase()) {
    case 'tds':
      return 'TDS';
    case 'discount_allowed':
      return 'Discount Allowed';
    case 'discount_received':
      return 'Discount Received';
    case 'bank_charges':
      return 'Bank Charges';
    case 'rounding_off':
      return 'Rounding Off';
    case 'tds_deducted':
      return 'TDS Deducted';
    case 'other':
    default:
      return 'Other Deduction';
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 21. DOCUMENT AMOUNT LIMITS & STATUTORY CEILINGS
// Default 10 Crore ceiling, 1 Crore warning confirmation threshold
// ─────────────────────────────────────────────────────────────────────────────
export const DEFAULT_MAX_DOCUMENT_AMOUNT = 100_000_000; // 10 Crore (₹10,00,00,000)
export const DEFAULT_WARNING_DOCUMENT_AMOUNT = 10_000_000; // 1 Crore (₹1,00,00,000)
export const DEFAULT_MAX_LINE_AMOUNT = 100_000_000; // 10 Crore per line

export interface AmountLimitValidationResult {
  valid: boolean;
  needsConfirmation: boolean;
  error?: string;
  warning?: string;
}

export function validateDocumentAmountLimits(params: {
  totalAmount: number;
  lines?: Array<{ lineTotal?: number; quantity?: number; unitPrice?: number; description?: string }>;
  maxDocumentAmount?: number;
  warningDocumentAmount?: number;
  maxLineAmount?: number;
  confirmedHighAmount?: boolean;
}): AmountLimitValidationResult {
  const maxDoc = params.maxDocumentAmount || DEFAULT_MAX_DOCUMENT_AMOUNT;
  const warnDoc = params.warningDocumentAmount || DEFAULT_WARNING_DOCUMENT_AMOUNT;
  const maxLine = params.maxLineAmount || DEFAULT_MAX_LINE_AMOUNT;

  if (params.lines && params.lines.length > 0) {
    for (let i = 0; i < params.lines.length; i++) {
      const l = params.lines[i];
      const lineAmt = l.lineTotal !== undefined ? l.lineTotal : (Number(l.quantity || 1) * Number(l.unitPrice || 0));
      if (lineAmt > maxLine) {
        return {
          valid: false,
          needsConfirmation: false,
          error: `Line ${i + 1} (${l.description || 'Item'}) amount of ₹${Math.round(lineAmt).toLocaleString('en-IN')} exceeds the maximum allowed limit of ₹${maxLine.toLocaleString('en-IN')} (10 Crore).`,
        };
      }
    }
  }

  if (params.totalAmount > maxDoc) {
    return {
      valid: false,
      needsConfirmation: false,
      error: `Document total of ₹${Math.round(params.totalAmount).toLocaleString('en-IN')} exceeds the maximum allowed limit of ₹${maxDoc.toLocaleString('en-IN')} (10 Crore). Please adjust quantities or unit prices.`,
    };
  }

  if (params.totalAmount > warnDoc && !params.confirmedHighAmount) {
    return {
      valid: true,
      needsConfirmation: true,
      warning: 'This document is above the high-value limit. Please confirm.',
    };
  }

  return { valid: true, needsConfirmation: false };
}

// ─────────────────────────────────────────────────────────────────────────────
// PLACEHOLDER CUSTOMER NAMES BLACKLIST & VALIDATION
// ─────────────────────────────────────────────────────────────────────────────

export const PLACEHOLDER_CUSTOMER_NAMES: readonly string[] = [
  'valued client',
  'valued customer',
  'customer',
  'client',
  'test',
  'test customer',
  'test client',
  'walk-in',
  'walk in',
  'walkin',
  'walk-in customer',
  'walk in customer',
  'na',
  'n/a',
  '-',
  '--',
  '---',
  'none',
  'unknown',
  'dummy',
  'sample',
  'general customer',
  'cash customer',
  'retail customer',
  'anonymous',
];

export function isPlaceholderCustomerName(name?: string | null): boolean {
  if (!name) return true;
  const trimmed = name.trim();
  if (!trimmed) return true;

  // Purely punctuation / symbols (e.g. "-", "--", "...", "#")
  if (/^[\p{P}\p{S}\s]+$/u.test(trimmed)) {
    return true;
  }

  const normalized = trimmed.toLowerCase().replace(/[\s\-_.]+/g, ' ').trim();
  if (!normalized) return true;

  const alphanumericOnly = normalized.replace(/[^a-z0-9]/g, '');
  if (['na', 'none', 'unknown', 'test', 'client', 'customer', 'walkin', 'dummy', 'sample'].includes(alphanumericOnly)) {
    return true;
  }

  for (const placeholder of PLACEHOLDER_CUSTOMER_NAMES) {
    const cleanP = placeholder.toLowerCase().replace(/[\s\-_.]+/g, ' ').trim();
    if (normalized === cleanP) {
      return true;
    }
  }

  return false;
}

export function validateCustomerName(raw: string): { valid: boolean; error?: string; value: string } {
  const base = validatePersonOrCompanyName(raw);
  if (!base.valid) {
    return base;
  }
  if (isPlaceholderCustomerName(base.value)) {
    return {
      valid: false,
      error: 'Customer name cannot be a placeholder name (such as Valued Client, Customer, Test, Walk-in, or NA). Please enter the real customer name.',
      value: base.value,
    };
  }
  return base;
}

export * from './roles-permissions';



