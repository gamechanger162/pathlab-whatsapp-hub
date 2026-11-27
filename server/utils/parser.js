import XLSX from 'xlsx';
import { normalizePhone } from './phone.js';

const HEADER_ALIASES = {
  name: ['name', 'patient', 'patient_name', 'full_name', 'customer', 'client'],
  phone: ['phone', 'mobile', 'whatsapp', 'whatsapp_no', 'mobile_no', 'phone_number', 'contact', 'number', 'tel'],
  email: ['email', 'mail', 'email_id'],
  patient_id: ['patient_id', 'uhid', 'lab_id', 'sample_id', 'id', 'reg_no'],
  last_test: ['last_test', 'test', 'test_name', 'tests', 'panel', 'package'],
  doctor_name: ['doctor', 'doctor_name', 'ref_by', 'referred_by', 'dr'],
  tags: ['tags', 'tag', 'group', 'groups', 'category', 'segment'],
  report_url: ['report_url', 'report_link', 'link', 'url', 'pdf_url'],
  amount: ['amount', 'due', 'bill', 'balance', 'price'],
  notes: ['notes', 'note', 'remark', 'remarks']
};

function matchAlias(header) {
  const clean = String(header || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
  for (const [canonical, aliases] of Object.entries(HEADER_ALIASES)) {
    if (aliases.includes(clean)) return canonical;
  }
  return clean;
}

/**
 * Parse a CSV or Excel buffer into normalized recipient/contact rows plus detected columns.
 */
export function parseSpreadsheetBuffer(buffer, defaultCountryCode = '+91') {
  const workbook = XLSX.read(buffer, { type: 'buffer', raw: false });
  const sheetName = workbook.SheetNames[0];
  if (!sheetName) {
    return { rows: [], columns: [], invalidCount: 0 };
  }
  const sheet = workbook.Sheets[sheetName];
  const rawRows = XLSX.utils.sheet_to_json(sheet, { defval: '' });
  if (!rawRows.length) {
    return { rows: [], columns: [], invalidCount: 0 };
  }

  const rawHeaders = Object.keys(rawRows[0]);
  const headerMap = {};
  for (const h of rawHeaders) {
    headerMap[h] = matchAlias(h);
  }

  const validRows = [];
  let invalidCount = 0;

  for (const raw of rawRows) {
    const mapped = {};
    const extra = {};
    for (const [origKey, val] of Object.entries(raw)) {
      const canonical = headerMap[origKey];
      const strVal = String(val ?? '').trim();
      if (['name', 'phone', 'email', 'patient_id', 'last_test', 'doctor_name', 'tags', 'report_url', 'amount', 'notes'].includes(canonical)) {
        if (!mapped[canonical] && strVal) mapped[canonical] = strVal;
      } else if (canonical) {
        extra[canonical] = strVal;
      }
    }

    const normalizedPhone = normalizePhone(mapped.phone, defaultCountryCode);
    if (!normalizedPhone) {
      invalidCount += 1;
      continue;
    }

    const tags = mapped.tags
      ? mapped.tags
          .split(/[,;|]/)
          .map((t) => t.trim())
          .filter(Boolean)
      : [];

    validRows.push({
      name: mapped.name || 'Patient',
      phone: normalizedPhone,
      email: mapped.email || '',
      patient_id: mapped.patient_id || '',
      last_test: mapped.last_test || '',
      doctor_name: mapped.doctor_name || '',
      report_url: mapped.report_url || '',
      amount: mapped.amount || '',
      notes: mapped.notes || '',
      tags,
      extra
    });
  }

  return {
    rows: validRows,
    columns: Object.values(headerMap),
    invalidCount
  };
}

/**
 * Convert an array of flat objects into RFC-4180 CSV text.
 */
export function toCsv(rows, headers) {
  const escape = (val) => {
    const s = val === null || val === undefined ? '' : String(val);
    if (/[",\n\r]/.test(s)) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };

  const cols = headers || (rows.length ? Object.keys(rows[0]) : []);
  const lines = [cols.map(escape).join(',')];
  for (const row of rows) {
    lines.push(cols.map((c) => escape(row[c])).join(','));
  }
  return lines.join('\r\n');
}
