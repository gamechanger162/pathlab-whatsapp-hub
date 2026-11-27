async function request(url, options = {}) {
  const isFormData = options.body instanceof FormData;
  const headers = isFormData
    ? options.headers || {}
    : { 'Content-Type': 'application/json', ...(options.headers || {}) };

  const res = await fetch(url, { ...options, headers });
  const text = await res.text();
  let data = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text };
  }

  if (!res.ok) {
    throw new Error(data?.error || data?.message || `Request failed (${res.status})`);
  }
  return data;
}

export const api = {
  get: (url) => request(url),
  post: (url, body) => request(url, { method: 'POST', body: JSON.stringify(body) }),
  put: (url, body) => request(url, { method: 'PUT', body: JSON.stringify(body) }),
  del: (url) => request(url, { method: 'DELETE' }),
  upload: (url, formData) => request(url, { method: 'POST', body: formData })
};

export function renderClientTemplate(body = '', ctx = {}) {
  return String(body).replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_, key) => {
    const val = ctx[key];
    if (val !== undefined && val !== null && String(val).trim() !== '') {
      return String(val);
    }
    const fallbacks = {
      name: 'Rajesh Sharma',
      patient_name: 'Rajesh Sharma',
      test_name: 'CBC & Thyroid Profile',
      sample_id: 'LAB-1041',
      doctor_name: 'Dr. Verma',
      report_url: 'http://localhost:3000/reports/sample-link.pdf',
      amount: '450',
      lab_name: ctx.lab_name || 'Aarogya Diagnostics & Path Lab',
      lab_phone: ctx.lab_phone || '+91 98110 55440',
      lab_timings: ctx.lab_timings || 'Mon–Sun: 7:00 AM – 9:00 PM',
      date: new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
    };
    return fallbacks[key] !== undefined ? fallbacks[key] : `{{${key}}}`;
  });
}

export const PROVIDER_META = {
  simulator: {
    label: 'Safe Simulator',
    short: 'Simulator',
    badgeClass: 'bg-amber-50 text-amber-700 border-amber-200',
    description: 'Dry-run mode — test everything safely without external messages.'
  },
  meta_cloud: {
    label: 'Meta Cloud API',
    short: 'Meta API',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    description: 'Official WhatsApp Business API via Meta Graph.'
  },
  custom_webhook: {
    label: 'BSP / Custom Gateway',
    short: 'Custom API',
    badgeClass: 'bg-sky-50 text-sky-700 border-sky-200',
    description: 'Twilio, AiSensy, WATI, Interakt or custom REST endpoint.'
  },
  web_queue: {
    label: 'WhatsApp Web Queue',
    short: 'WA Web Queue',
    badgeClass: 'bg-teal-50 text-teal-700 border-teal-200',
    description: 'Zero-API rapid click-to-send queue using WhatsApp Web/Desktop.'
  },
  whatsapp_qr: {
    label: 'WhatsApp QR Login',
    short: 'WA QR Auto',
    badgeClass: 'bg-green-50 text-green-700 border-green-200',
    description: 'Scan QR once with your phone to auto-send in the background.'
  }
};
