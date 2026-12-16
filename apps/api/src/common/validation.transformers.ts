/* --- C2PA CONTENT CREDENTIALS & PROVENANCE NOTICE ---
 * c2pa.action: 'c2pa.created'
 * c2pa.ai_training: 'disallowed'
 * c2pa.do_not_train: true
 * rights: 'All rights reserved by original author. Automated AI scraping without license is prohibited.'
 * ----------------------------------------------------- */

import { Transform } from 'class-transformer';
import {
  registerDecorator,
  ValidationOptions,
  ValidationArguments,
} from 'class-validator';
import {
  stripHtml,
  removeControlCharacters,
  sanitizeText,
  validatePersonOrCompanyName,
  validatePhone,
  validateEmail,
  validateProductName,
  validateSku,
  validateQuantity,
  validateUnitRate,
  validateGstRate,
  validateAddress,
  validateNotes,
  validatePostalPin,
  validateGstin,
  validatePan,
  validateIfsc,
  validateBankAccount,
  validateDate,
  normalizeHttpsUrl,
  validateHttpsUrl,
  validateLogoField,
  validateNameField,
  validatePhoneField,
  cleanGstin,
  cleanPan,
  cleanIfsc,
  cleanSku,
  cleanUpi,
  cleanAmountInput,
  isPlaceholderCustomerName,
} from './shared-validation';

/**
 * Transform decorator: cleans GSTIN (uppercase, strips spaces and symbols, max 15).
 */
export function CleanGstin() {
  return Transform(({ value }) => {
    if (typeof value === 'string') {
      return cleanGstin(value);
    }
    return value;
  });
}

/**
 * Transform decorator: cleans PAN (uppercase, strips spaces and symbols, max 10).
 */
export function CleanPan() {
  return Transform(({ value }) => {
    if (typeof value === 'string') {
      return cleanPan(value);
    }
    return value;
  });
}

/**
 * Transform decorator: cleans IFSC (uppercase, strips spaces and symbols, max 11).
 */
export function CleanIfsc() {
  return Transform(({ value }) => {
    if (typeof value === 'string') {
      return cleanIfsc(value);
    }
    return value;
  });
}

/**
 * Transform decorator: cleans SKU (uppercase, strips spaces and disallowed symbols, max 50).
 */
export function CleanSku() {
  return Transform(({ value }) => {
    if (typeof value === 'string') {
      return cleanSku(value);
    }
    return value;
  });
}

/**
 * Transform decorator: cleans UPI (strips spaces, max 50).
 */
export function CleanUpi() {
  return Transform(({ value }) => {
    if (typeof value === 'string') {
      return cleanUpi(value);
    }
    return value;
  });
}

/**
 * A phone number as it is kept: 10 digits for India, with the first 0 only for a landline that needs it (044...), and
 * +code for another country. Nothing is cut off: a number with a digit too many comes back as it was, so it is refused.
 */
export function cleanPhoneNumber(value: string): string {
  const text = value.trim();
  const digits = text.replace(/\D/g, '');
  if (/[a-z]/i.test(text)) return text;
  if (/^\+(?!91)/.test(text)) return digits ? `+${digits}` : text;
  const local = /^\+91/.test(text) || (digits.length === 12 && digits.startsWith('91')) ? digits.slice(2) : digits;
  const rest = local.replace(/^0+/, '');
  if (rest.length > 10) return text;
  return local.startsWith('0') && rest.length >= 8 && /^[1-5]/.test(rest) ? `0${rest}` : rest;
}

/** Transform decorator for cleanPhoneNumber */
export function CleanPhone() {
  return Transform(({ value }) => (typeof value === 'string' ? cleanPhoneNumber(value) : value));
}

/**
 * Transform decorator: trims whitespace, removes control characters, and strips HTML tags.
 */
export function SanitizeText() {
  return Transform(({ value }) => {
    if (typeof value === 'string') {
      return sanitizeText(stripHtml(value));
    }
    return value;
  });
}

/**
 * Transform decorator: trims whitespace and removes control characters (preserves safe markdown/newlines).
 */
export function TrimString() {
  return Transform(({ value }) => {
    if (typeof value === 'string') {
      return removeControlCharacters(value).trim();
    }
    return value;
  });
}

/**
 * Transform decorator: trims whitespace and normalizes website to https:// scheme.
 * Accepts 'www.example.com', 'example.com', 'http://example.com', 'https://example.com'.
 */
export function NormalizeHttpsUrl() {
  return Transform(({ value }) => {
    if (typeof value === 'string') {
      const trimmed = value.trim();
      if (!trimmed) return '';
      return normalizeHttpsUrl(trimmed);
    }
    return value;
  });
}

/**
 * Validates person or company name (2-100 chars, letters of any language, digits, space, . , & - ' ( ) / only, at least one letter).
 */
export function IsValidName(validationOptions?: ValidationOptions) {
  return function (object: Object, propertyName: string) {
    registerDecorator({
      name: 'isValidName',
      target: object.constructor,
      propertyName: propertyName,
      options: validationOptions,
      validator: {
        validate(value: any, _args: ValidationArguments) {
          if (value === undefined || value === null || value === '') return false;
          return validatePersonOrCompanyName(value).valid;
        },
        defaultMessage(args: ValidationArguments) {
          const res = validatePersonOrCompanyName(args.value);
          return res.error || `${args.property} must be 2-100 characters and contain valid letters`;
        },
      },
    });
  };
}

/**
 * Validates that a customer or company name is not a generic placeholder (e.g. Valued Client, Customer, Test, Walk-in, NA).
 */
export function IsNotPlaceholderName(validationOptions?: ValidationOptions) {
  return function (object: Object, propertyName: string) {
    registerDecorator({
      name: 'isNotPlaceholderName',
      target: object.constructor,
      propertyName: propertyName,
      options: validationOptions,
      validator: {
        validate(value: any, _args: ValidationArguments) {
          if (value === undefined || value === null || value === '') return true;
          return !isPlaceholderCustomerName(String(value));
        },
        defaultMessage(_args: ValidationArguments) {
          return 'Customer name cannot be a placeholder name (such as Valued Client, Customer, Test, Walk-in, or NA). Please enter the real customer name.';
        },
      },
    });
  };
}

/**
 * Validates contact name for NameField: letters (any language), spaces, dot, hyphen, apostrophe; max 60 chars.
 */
export function IsValidContactName(max = 60, validationOptions?: ValidationOptions) {
  return function (object: Object, propertyName: string) {
    registerDecorator({
      name: 'isValidContactName',
      target: object.constructor,
      propertyName: propertyName,
      options: validationOptions,
      validator: {
        validate(value: any, _args: ValidationArguments) {
          if (value === undefined || value === null || value === '') return false;
          return validateNameField(value, true, max).valid;
        },
        defaultMessage(args: ValidationArguments) {
          const res = validateNameField(args.value, true, max);
          return res.error || 'Use letters only.';
        },
      },
    });
  };
}

/**
 * Validates mobile phone number (Indian 10-digits starting 6-9 or international 8-15 digits).
 */
export function IsValidPhone(validationOptions?: ValidationOptions) {
  return function (object: Object, propertyName: string) {
    registerDecorator({
      name: 'isValidPhone',
      target: object.constructor,
      propertyName: propertyName,
      options: validationOptions,
      validator: {
        validate(value: any, _args: ValidationArguments) {
          if (value === undefined || value === null || value === '') return false;
          return validatePhone(value).valid;
        },
        defaultMessage(args: ValidationArguments) {
          const res = validatePhone(args.value);
          return res.error || `${args.property} is not a valid phone number`;
        },
      },
    });
  };
}

/**
 * Validates email address (max 254 chars, valid domain with dot).
 */
export function IsValidEmail(validationOptions?: ValidationOptions) {
  return function (object: Object, propertyName: string) {
    registerDecorator({
      name: 'isValidEmail',
      target: object.constructor,
      propertyName: propertyName,
      options: validationOptions,
      validator: {
        validate(value: any, _args: ValidationArguments) {
          if (value === undefined || value === null || value === '') return true; // Optional by default
          return validateEmail(value).valid;
        },
        defaultMessage(args: ValidationArguments) {
          const res = validateEmail(args.value);
          return res.error || `${args.property} must be a valid email address`;
        },
      },
    });
  };
}

/**
 * Validates product name (2-150 chars, no control chars, repetition check).
 */
export function IsValidProductName(validationOptions?: ValidationOptions) {
  return function (object: Object, propertyName: string) {
    registerDecorator({
      name: 'isValidProductName',
      target: object.constructor,
      propertyName: propertyName,
      options: validationOptions,
      validator: {
        validate(value: any, _args: ValidationArguments) {
          if (value === undefined || value === null || value === '') return false;
          return validateProductName(value).valid;
        },
        defaultMessage(args: ValidationArguments) {
          const res = validateProductName(args.value);
          return res.error || `${args.property} is not a valid product name`;
        },
      },
    });
  };
}

/** Tidies text that may have several lines: one kind of line break, no tabs, at most one empty line in a row. */
export function CleanItemText() {
  return Transform(({ value }) => (typeof value === 'string' ? value.replace(/\r\n?/g, '\n').replace(/\t/g, ' ').replace(/ +\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim() : value));
}

/** What is wrong with the text of an item on a document, or null. The first line is its name; more lines may follow. */
export const itemTextProblem = (value: unknown): string | null => {
  if (typeof value !== 'string' || !value.trim()) return 'Enter the item description.';
  const lines = value.split('\n');
  if (/[\x00-\x09\x0B-\x1F\x7F]/.test(value)) return 'The item description has signs that cannot be used.';
  if (value.length > 1000) return 'The item description can have 1000 letters at most.';
  if (lines.length > 25) return 'The item description can have 25 lines at most.';
  const name = validateProductName(lines[0].slice(0, 150));
  return name.valid ? null : name.error || 'Enter the item description.';
};

export function IsItemText() {
  return function (object: object, propertyName: string) {
    registerDecorator({
      name: 'isItemText',
      target: object.constructor,
      propertyName,
      validator: { validate: (value: unknown) => !itemTextProblem(value), defaultMessage: (args: ValidationArguments) => itemTextProblem(args.value) || '' },
    });
  };
}

/**
 * Validates SKU (letters, digits, - _ . /).
 */
export function IsValidSku(validationOptions?: ValidationOptions) {
  return function (object: Object, propertyName: string) {
    registerDecorator({
      name: 'isValidSku',
      target: object.constructor,
      propertyName: propertyName,
      options: validationOptions,
      validator: {
        validate(value: any, _args: ValidationArguments) {
          if (value === undefined || value === null || value === '') return true;
          return validateSku(value).valid;
        },
        defaultMessage(args: ValidationArguments) {
          const res = validateSku(args.value);
          return res.error || `${args.property} contains invalid SKU characters`;
        },
      },
    });
  };
}

/**
 * Validates quantity (> 0, max 100,000, no exponents/negative, up to 3 decimals if allowed).
 */
export function IsValidQuantity(allowDecimals = true, validationOptions?: ValidationOptions) {
  return function (object: Object, propertyName: string) {
    registerDecorator({
      name: 'isValidQuantity',
      target: object.constructor,
      propertyName: propertyName,
      options: validationOptions,
      validator: {
        validate(value: any, _args: ValidationArguments) {
          if (value === undefined || value === null || value === '') return true; // Optional by default
          return validateQuantity(value, allowDecimals).valid;
        },
        defaultMessage(args: ValidationArguments) {
          const res = validateQuantity(args.value, allowDecimals);
          return res.error || `${args.property} must be a valid positive quantity`;
        },
      },
    });
  };
}

/**
 * Validates unit rate (> 0, max 100,000,000, max 2 decimals, no leading zero like '02', no exponent, no minus).
 */
export function IsValidUnitRate(validationOptions?: ValidationOptions) {
  return function (object: Object, propertyName: string) {
    registerDecorator({
      name: 'isValidUnitRate',
      target: object.constructor,
      propertyName: propertyName,
      options: validationOptions,
      validator: {
        validate(value: any, _args: ValidationArguments) {
          return validateUnitRate(value).valid;
        },
        defaultMessage(args: ValidationArguments) {
          const res = validateUnitRate(args.value);
          return res.error || `${args.property} is not a valid unit rate`;
        },
      },
    });
  };
}

/**
 * Validates GST rate (0, 5, 12, 18, 28).
 */
export function IsValidGstRate(validationOptions?: ValidationOptions) {
  return function (object: Object, propertyName: string) {
    registerDecorator({
      name: 'isValidGstRate',
      target: object.constructor,
      propertyName: propertyName,
      options: validationOptions,
      validator: {
        validate(value: any, _args: ValidationArguments) {
          if (value === undefined || value === null) return true;
          return validateGstRate(value).valid;
        },
        defaultMessage(args: ValidationArguments) {
          const res = validateGstRate(args.value);
          return res.error || `${args.property} must be one of 0%, 5%, 12%, 18%, or 28%`;
        },
      },
    });
  };
}

/**
 * Validates postal PIN code (6 digits).
 */
export function IsValidPin(validationOptions?: ValidationOptions) {
  return function (object: Object, propertyName: string) {
    registerDecorator({
      name: 'isValidPin',
      target: object.constructor,
      propertyName: propertyName,
      options: validationOptions,
      validator: {
        validate(value: any, _args: ValidationArguments) {
          if (value === undefined || value === null || value === '') return true;
          return validatePostalPin(value).valid;
        },
        defaultMessage(args: ValidationArguments) {
          const res = validatePostalPin(args.value);
          return res.error || `${args.property} must be a 6-digit PIN code`;
        },
      },
    });
  };
}

/**
 * Validates GSTIN (15 chars with checksum).
 */
export function IsValidGstin(validationOptions?: ValidationOptions) {
  return function (object: Object, propertyName: string) {
    registerDecorator({
      name: 'isValidGstin',
      target: object.constructor,
      propertyName: propertyName,
      options: validationOptions,
      validator: {
        validate(value: any, args: ValidationArguments) {
          if (value === undefined || value === null || value === '') return true;
          const pan = (args?.object as any)?.pan;
          return validateGstin(value, false, pan).valid;
        },
        defaultMessage(args: ValidationArguments) {
          const pan = (args?.object as any)?.pan;
          const res = validateGstin(args.value, false, pan);
          return res.error || `${args.property} is not a valid GSTIN format or checksum`;
        },
      },
    });
  };
}

/**
 * Validates PAN (10 chars format).
 */
export function IsValidPan(validationOptions?: ValidationOptions) {
  return function (object: Object, propertyName: string) {
    registerDecorator({
      name: 'isValidPan',
      target: object.constructor,
      propertyName: propertyName,
      options: validationOptions,
      validator: {
        validate(value: any, _args: ValidationArguments) {
          if (value === undefined || value === null || value === '') return true;
          return validatePan(value).valid;
        },
        defaultMessage(args: ValidationArguments) {
          const res = validatePan(args.value);
          return res.error || `${args.property} is not a valid 10-character PAN`;
        },
      },
    });
  };
}

/**
 * Validates IFSC (11 chars).
 */
export function IsValidIfsc(validationOptions?: ValidationOptions) {
  return function (object: Object, propertyName: string) {
    registerDecorator({
      name: 'isValidIfsc',
      target: object.constructor,
      propertyName: propertyName,
      options: validationOptions,
      validator: {
        validate(value: any, _args: ValidationArguments) {
          if (value === undefined || value === null || value === '') return true;
          return validateIfsc(value).valid;
        },
        defaultMessage(args: ValidationArguments) {
          const res = validateIfsc(args.value);
          return res.error || `${args.property} is not a valid IFSC code`;
        },
      },
    });
  };
}

/**
 * Validates bank account number (9-18 digits).
 */
export function IsValidBankAccount(validationOptions?: ValidationOptions) {
  return function (object: Object, propertyName: string) {
    registerDecorator({
      name: 'isValidBankAccount',
      target: object.constructor,
      propertyName: propertyName,
      options: validationOptions,
      validator: {
        validate(value: any, _args: ValidationArguments) {
          if (value === undefined || value === null || value === '') return true;
          return validateBankAccount(value).valid;
        },
        defaultMessage(args: ValidationArguments) {
          const res = validateBankAccount(args.value);
          return res.error || `${args.property} must be a 9 to 18-digit bank account number`;
        },
      },
    });
  };
}

/**
 * Validates HTTPS URL (https:// only).
 */
export function IsValidHttpsUrl(validationOptions?: ValidationOptions) {
  return function (object: Object, propertyName: string) {
    registerDecorator({
      name: 'isValidHttpsUrl',
      target: object.constructor,
      propertyName: propertyName,
      options: validationOptions,
      validator: {
        validate(value: any, _args: ValidationArguments) {
          if (value === undefined || value === null || value === '') return true;
          return validateHttpsUrl(value).valid;
        },
        defaultMessage(args: ValidationArguments) {
          const res = validateHttpsUrl(args.value);
          return res.error || `${args.property} must be a secure HTTPS URL`;
        },
      },
    });
  };
}

/**
 * Validates date (year >= 2000, not more than 10 years ahead).
 */
export function IsValidCustomDate(validationOptions?: ValidationOptions) {
  return function (object: Object, propertyName: string) {
    registerDecorator({
      name: 'isValidCustomDate',
      target: object.constructor,
      propertyName: propertyName,
      options: validationOptions,
      validator: {
        validate(value: any, _args: ValidationArguments) {
          if (value === undefined || value === null || value === '') return true;
          return validateDate(value).valid;
        },
        defaultMessage(args: ValidationArguments) {
          const res = validateDate(args.value);
          return res.error || `${args.property} must be a valid date between 2000 and 10 years in the future`;
        },
      },
    });
  };
}

/**
 * Validates company logo fields (companyLogoUrl, portalLogoUrl).
 * Supports base64 data URLs (png/jpeg/webp only, max 2MB decoded, max 3M chars, no SVG)
 * or HTTPS web URLs (max 500 chars).
 */
export function IsValidLogo(validationOptions?: ValidationOptions) {
  return function (object: Object, propertyName: string) {
    registerDecorator({
      name: 'isValidLogo',
      target: object.constructor,
      propertyName: propertyName,
      options: validationOptions,
      validator: {
        validate(value: any, _args: ValidationArguments) {
          if (value === undefined || value === null || value === '') return true;
          return validateLogoField(value).valid;
        },
        defaultMessage(args: ValidationArguments) {
          const res = validateLogoField(args.value);
          return res.error || `${args.property} must be a valid logo image or URL`;
        },
      },
    });
  };
}


