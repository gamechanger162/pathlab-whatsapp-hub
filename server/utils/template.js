/**
 * Extract all unique {{variable}} placeholders from a template string.
 */
export function extractVariables(templateBody = '') {
  const matches = templateBody.matchAll(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g);
  const seen = new Set();
  for (const m of matches) {
    seen.add(m[1]);
  }
  return Array.from(seen);
}

/**
 * Render a template string with context variables.
 * Preserves readable fallbacks if a specific optional field is empty.
 */
export function renderTemplate(templateBody = '', context = {}) {
  return String(templateBody).replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_, key) => {
    const val = context[key];
    if (val !== undefined && val !== null && String(val).trim() !== '') {
      return String(val);
    }
    const fallbacks = {
      name: 'Valued Patient',
      patient_name: 'Valued Patient',
      test_name: 'Lab Test',
      sample_id: 'LAB-REF',
      doctor_name: 'Consulting Doctor',
      lab_name: context.lab_name || 'Our Diagnostic Lab',
      date: new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
    };
    return fallbacks[key] !== undefined ? fallbacks[key] : '';
  });
}
