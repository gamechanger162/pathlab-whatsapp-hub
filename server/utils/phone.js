/**
 * Normalize a phone number into E.164 format (e.g. "+919876543210").
 * Handles 10-digit local numbers using defaultCountryCode (e.g. "+91"),
 * leading 0, "00" international prefix, spaces, dashes, and parentheses.
 */
export function normalizePhone(rawPhone, defaultCountryCode = '+91') {
  if (rawPhone === null || rawPhone === undefined) return null;
  let str = String(rawPhone).trim();
  if (!str) return null;

  // Handle scientific notation exported by Excel (e.g. 9.87654E+09)
  if (/^\d+(\.\d+)?[eE][+-]?\d+$/.test(str)) {
    const num = Number(str);
    if (!Number.isNaN(num)) {
      str = Math.round(num).toString();
    }
  }

  // Strip everything except digits and leading +
  const hasPlus = str.startsWith('+');
  let digits = str.replace(/\D/g, '');
  if (!digits) return null;

  // Convert 00 prefix to international
  if (!hasPlus && digits.startsWith('00') && digits.length > 10) {
    digits = digits.slice(2);
    return digits.length >= 10 && digits.length <= 15 ? `+${digits}` : null;
  }

  const ccDigits = String(defaultCountryCode || '+91').replace(/\D/g, '') || '91';

  if (hasPlus) {
    return digits.length >= 10 && digits.length <= 15 ? `+${digits}` : null;
  }

  // Strip single leading zero on 11-digit local numbers like 09876543210
  if (digits.length === 11 && digits.startsWith('0')) {
    digits = digits.slice(1);
  }

  // 10-digit local mobile number -> attach country code
  if (digits.length === 10) {
    return `+${ccDigits}${digits}`;
  }

  // Already includes country code (e.g. 919876543210 -> 12 digits)
  if (digits.length >= 11 && digits.length <= 15) {
    return `+${digits}`;
  }

  return null;
}

/**
 * Format phone for WhatsApp APIs (digits only without "+").
 */
export function toWhatsAppDigits(e164Phone) {
  return String(e164Phone || '').replace(/\D/g, '');
}

/**
 * Try extracting a 10-digit or 12-digit phone number from a PDF filename.
 * Example: "9876543210_CBC_Report.pdf" -> "+919876543210"
 */
export function extractPhoneFromFilename(filename, defaultCountryCode = '+91') {
  if (!filename) return null;
  const matches = filename.match(/(?:\+?\d[\d\s-]{8,14}\d)/g);
  if (!matches) return null;
  for (const candidate of matches) {
    const normalized = normalizePhone(candidate, defaultCountryCode);
    if (normalized) return normalized;
  }
  return null;
}
