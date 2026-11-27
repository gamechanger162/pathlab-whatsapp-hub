import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { extractVariables } from './utils/template.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const STORAGE_ROOT = process.env.STORAGE_DIR || ROOT_DIR;
export const DATA_DIR = process.env.DATA_DIR || path.join(STORAGE_ROOT, 'data');
export const UPLOADS_DIR = process.env.UPLOADS_DIR || path.join(STORAGE_ROOT, 'uploads');
export const REPORTS_DIR = path.join(UPLOADS_DIR, 'reports');
export const MEDIA_DIR = path.join(UPLOADS_DIR, 'media');

for (const dir of [DATA_DIR, UPLOADS_DIR, REPORTS_DIR, MEDIA_DIR]) {
  fs.mkdirSync(dir, { recursive: true });
}

const DB_PATH = process.env.DB_PATH || path.join(DATA_DIR, 'pathlab.db');
const db = new Database(DB_PATH);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS contacts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    phone TEXT UNIQUE NOT NULL,
    email TEXT DEFAULT '',
    tags TEXT DEFAULT '[]',
    patient_id TEXT DEFAULT '',
    last_test TEXT DEFAULT '',
    doctor_name TEXT DEFAULT '',
    notes TEXT DEFAULT '',
    opted_out INTEGER DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS templates (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    category TEXT NOT NULL,
    body TEXT NOT NULL,
    meta_template_name TEXT DEFAULT '',
    meta_language TEXT DEFAULT 'en',
    variables TEXT DEFAULT '[]',
    is_default INTEGER DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    token TEXT UNIQUE NOT NULL,
    original_name TEXT NOT NULL,
    stored_filename TEXT NOT NULL,
    file_size INTEGER DEFAULT 0,
    mime_type TEXT DEFAULT 'application/pdf',
    contact_id INTEGER,
    patient_name TEXT DEFAULT '',
    phone TEXT DEFAULT '',
    sample_id TEXT DEFAULT '',
    test_name TEXT DEFAULT '',
    dispatched_campaign_id INTEGER,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS campaigns (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    template_id INTEGER,
    message_template TEXT NOT NULL,
    media_url TEXT DEFAULT '',
    media_type TEXT DEFAULT '',
    media_filename TEXT DEFAULT '',
    provider_mode TEXT NOT NULL,
    meta_template_name TEXT DEFAULT '',
    meta_language TEXT DEFAULT 'en',
    delay_ms INTEGER DEFAULT 1000,
    append_optout INTEGER DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'draft',
    scheduled_at TEXT,
    total_count INTEGER DEFAULT 0,
    sent_count INTEGER DEFAULT 0,
    delivered_count INTEGER DEFAULT 0,
    failed_count INTEGER DEFAULT 0,
    skipped_count INTEGER DEFAULT 0,
    created_at TEXT NOT NULL,
    started_at TEXT,
    completed_at TEXT
  );

  CREATE TABLE IF NOT EXISTS campaign_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    campaign_id INTEGER NOT NULL,
    contact_id INTEGER,
    recipient_name TEXT DEFAULT '',
    recipient_phone TEXT NOT NULL,
    rendered_message TEXT NOT NULL,
    media_url TEXT DEFAULT '',
    variables_json TEXT DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'pending',
    external_message_id TEXT DEFAULT '',
    error_message TEXT DEFAULT '',
    attempts INTEGER DEFAULT 0,
    sent_at TEXT,
    delivered_at TEXT,
    FOREIGN KEY (campaign_id) REFERENCES campaigns(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS activity_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    type TEXT NOT NULL,
    title TEXT NOT NULL,
    detail TEXT DEFAULT '',
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_contacts_phone ON contacts(phone);
  CREATE INDEX IF NOT EXISTS idx_campaign_messages_campaign ON campaign_messages(campaign_id, status);
`);

export const DEFAULT_LAB_PROFILE = {
  labName: 'Aarogya Diagnostics & Path Lab',
  labPhone: '+91 98110 55440',
  labAddress: 'Shop 14, Ground Floor, Health Plaza, Sector 18',
  labTimings: 'Mon–Sun: 7:00 AM – 9:00 PM',
  defaultCountryCode: '+91',
  publicBaseUrl: process.env.PUBLIC_BASE_URL || process.env.RENDER_EXTERNAL_URL || 'http://localhost:3000',
  optOutFooter: 'Reply STOP to opt out of lab updates.',
  testPhone: '+919811055440'
};

export function getEffectivePublicBaseUrl(req) {
  const labProfile = getSetting('lab_profile', DEFAULT_LAB_PROFILE);
  const configured = String(labProfile?.publicBaseUrl || '').trim().replace(/\/$/, '');
  if (configured && configured !== 'http://localhost:3000') {
    return configured;
  }
  const envUrl = process.env.PUBLIC_BASE_URL || process.env.RENDER_EXTERNAL_URL;
  if (envUrl) return String(envUrl).trim().replace(/\/$/, '');
  if (req && req.get && req.get('host')) {
    return `${req.protocol}://${req.get('host')}`;
  }
  return configured || 'http://localhost:3000';
}

export const DEFAULT_WHATSAPP_CONFIG = {
  mode: 'simulator', // 'simulator' | 'meta_cloud' | 'custom_webhook' | 'web_queue'
  meta: {
    phoneNumberId: '',
    wabaId: '',
    accessToken: '',
    apiVersion: 'v21.0',
    verifyToken: 'pathlab_verify_2026'
  },
  webhook: {
    preset: 'custom', // 'custom' | 'twilio' | 'aisensy' | 'wati' | 'interakt'
    url: '',
    method: 'POST',
    headersJson: '{\n  "Content-Type": "application/json",\n  "Authorization": "Bearer YOUR_API_KEY"\n}',
    payloadTemplateJson: '{\n  "to": "{{phone_digits}}",\n  "name": "{{name}}",\n  "message": "{{message}}",\n  "mediaUrl": "{{media_url}}"\n}'
  },
  simulator: {
    simulateFailureRate: 0,
    defaultDelayMs: 350
  }
};

export function getSetting(key, fallback = null) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  if (!row) return fallback;
  try {
    return JSON.parse(row.value);
  } catch {
    return row.value;
  }
}

export function setSetting(key, value) {
  const serialized = typeof value === 'string' ? value : JSON.stringify(value);
  db.prepare(`
    INSERT INTO settings (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `).run(key, serialized);
}

export function logActivity(type, title, detail = '') {
  db.prepare(
    'INSERT INTO activity_logs (type, title, detail, created_at) VALUES (?, ?, ?, ?)'
  ).run(type, title, detail, new Date().toISOString());
}

function seedInitialData() {
  if (!getSetting('lab_profile')) {
    setSetting('lab_profile', DEFAULT_LAB_PROFILE);
  }
  if (!getSetting('whatsapp_config')) {
    setSetting('whatsapp_config', DEFAULT_WHATSAPP_CONFIG);
  }

  const templateCount = db.prepare('SELECT COUNT(*) AS count FROM templates').get().count;
  if (templateCount === 0) {
    const now = new Date().toISOString();
    const seedTemplates = [
      {
        name: 'Lab Report Ready (with Link)',
        category: 'Reports',
        meta_template_name: 'lab_report_ready',
        body: `Hello {{name}},\n\nYour *{{test_name}}* report (Sample ID: *{{sample_id}}*) at *{{lab_name}}* is now ready! 📄\n\nDownload / View Report:\n{{report_url}}\n\nFor assistance or doctor consultation, call {{lab_phone}}.`
      },
      {
        name: 'Fasting Instructions Reminder',
        category: 'Prep & Fasting',
        meta_template_name: 'fasting_prep_reminder',
        body: `Dear {{name}},\n\nReminder for your *{{test_name}}* sample collection tomorrow at *{{lab_name}}*.\n\n⏳ *Important Preparation:*\n• Please fast for 10–12 hours overnight (plain water is allowed).\n• Avoid tea, coffee, milk, or juice before sample collection.\n\nQuestions? Call us on {{lab_phone}}.`
      },
      {
        name: 'Home Sample Collection Confirmed',
        category: 'Appointments',
        meta_template_name: 'home_collection_confirmed',
        body: `Namaste {{name}},\n\nYour home blood sample collection for *{{test_name}}* is confirmed with *{{lab_name}}*.\n\nRef ID: {{sample_id}}\nPlease keep your previous prescription handy. Our phlebotomist will call before arriving.\n\nSupport: {{lab_phone}}`
      },
      {
        name: '3-Month Follow-Up Checkup',
        category: 'Follow-ups',
        meta_template_name: 'followup_test_reminder',
        body: `Hello {{name}},\n\nIt has been 3 months since your last *{{test_name}}* at *{{lab_name}}*. Regular monitoring helps stay on top of your health.\n\nBook a quick lab visit or FREE home sample collection today!\n📞 Call/WhatsApp: {{lab_phone}}`
      },
      {
        name: 'Preventive Full Body Checkup Offer',
        category: 'Health Campaigns',
        meta_template_name: 'full_body_checkup_offer',
        body: `Hello {{name}},\n\n🏥 *Complete Wellness Health Package* at *{{lab_name}}*\nIncludes 72+ parameters (CBC, Liver, Kidney, Lipid, Thyroid, HbA1c & Vitamin D/B12).\n\n✅ Free Home Sample Collection\n✅ Same-Day Digital WhatsApp Reports\n\nCall {{lab_phone}} to book your slot!`
      },
      {
        name: 'Bill / Payment Due Reminder',
        category: 'Billing',
        meta_template_name: 'payment_reminder',
        body: `Dear {{name}},\n\nYour diagnostic bill for *{{test_name}}* (Sample ID: {{sample_id}}) at *{{lab_name}}* has an outstanding balance of *₹{{amount}}*.\n\nPlease clear the payment at reception or via UPI to unlock instant report download. Call {{lab_phone}} for help.`
      },
      {
        name: 'Doctor / Clinic Referral Update',
        category: 'Doctors',
        meta_template_name: 'doctor_partner_update',
        body: `Respected Dr. {{name}},\n\nGreetings from *{{lab_name}}*.\nOur updated NABL test menu & urgent STAT turnaround timings are now live with priority sample pickup from your clinic.\n\nDedicated Doctor Desk: {{lab_phone}}`
      },
      {
        name: 'Lab Holiday / Timing Notice',
        category: 'Announcements',
        meta_template_name: 'lab_timing_notice',
        body: `Dear {{name}},\n\nPlease note our updated lab schedule at *{{lab_name}}*: {{lab_timings}}.\nHome sample collection remains available by prior booking.\n\nThank you for trusting us with your care!`
      }
    ];

    const insertTpl = db.prepare(`
      INSERT INTO templates (name, category, body, meta_template_name, meta_language, variables, is_default, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'en', ?, 1, ?, ?)
    `);

    for (const tpl of seedTemplates) {
      const vars = extractVariables(tpl.body);
      insertTpl.run(tpl.name, tpl.category, tpl.body, tpl.meta_template_name, JSON.stringify(vars), now, now);
    }
  }

  const contactCount = db.prepare('SELECT COUNT(*) AS count FROM contacts').get().count;
  if (contactCount === 0) {
    const now = new Date().toISOString();
    const seedContacts = [
      {
        name: 'Rajesh Sharma',
        phone: '+919810000001',
        patient_id: 'LAB-1041',
        last_test: 'HbA1c & Fasting Sugar',
        doctor_name: 'Dr. Verma',
        tags: ['Diabetes', 'Regular'],
        notes: 'Prefers morning home collection at 7:30 AM',
        opted_out: 0
      },
      {
        name: 'Priya Nair',
        phone: '+919810000002',
        patient_id: 'LAB-1042',
        last_test: 'Thyroid Profile (T3, T4, TSH)',
        doctor_name: 'Dr. Mehta',
        tags: ['Thyroid', 'Report Ready'],
        notes: '',
        opted_out: 0
      },
      {
        name: 'Amit Patel',
        phone: '+919810000003',
        patient_id: 'LAB-1043',
        last_test: 'Complete Blood Count (CBC)',
        doctor_name: 'Dr. Verma',
        tags: ['Pending Report', 'Fever Panel'],
        notes: '',
        opted_out: 0
      },
      {
        name: 'Sunita Devi',
        phone: '+919810000004',
        patient_id: 'LAB-1044',
        last_test: 'Full Body Health Package',
        doctor_name: 'Self',
        tags: ['Full Body Checkup', 'Senior Citizen'],
        notes: 'Annual checkup member',
        opted_out: 0
      },
      {
        name: 'Vikram Malhotra',
        phone: '+919810000005',
        patient_id: 'LAB-1045',
        last_test: 'Lipid Profile',
        doctor_name: 'Dr. Kapoor',
        tags: ['Diabetes', 'VIP'],
        notes: '',
        opted_out: 0
      },
      {
        name: 'Dr. Ananya Gupta',
        phone: '+919810000006',
        patient_id: 'DOC-201',
        last_test: 'Partner Clinic',
        doctor_name: 'City Care Clinic',
        tags: ['Referring Doctors'],
        notes: 'Sends 10+ samples weekly',
        opted_out: 0
      },
      {
        name: 'Neha Singh',
        phone: '+919810000007',
        patient_id: 'LAB-1046',
        last_test: 'Vitamin D & B12',
        doctor_name: 'Dr. Mehta',
        tags: ['Full Body Checkup', 'Report Ready'],
        notes: '',
        opted_out: 0
      },
      {
        name: 'Karan Khanna',
        phone: '+919810000008',
        patient_id: 'LAB-1047',
        last_test: 'KFT & LFT',
        doctor_name: 'Dr. Kapoor',
        tags: ['Regular'],
        notes: 'Opted out of promotional blasts',
        opted_out: 1
      }
    ];

    const insertContact = db.prepare(`
      INSERT INTO contacts (name, phone, email, tags, patient_id, last_test, doctor_name, notes, opted_out, created_at, updated_at)
      VALUES (?, ?, '', ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const c of seedContacts) {
      insertContact.run(
        c.name,
        c.phone,
        JSON.stringify(c.tags),
        c.patient_id,
        c.last_test,
        c.doctor_name,
        c.notes,
        c.opted_out,
        now,
        now
      );
    }
  }

  const campaignCount = db.prepare('SELECT COUNT(*) AS count FROM campaigns').get().count;
  if (campaignCount === 0) {
    const yesterday = new Date(Date.now() - 18 * 3600 * 1000).toISOString();
    const res = db.prepare(`
      INSERT INTO campaigns (
        name, template_id, message_template, provider_mode, delay_ms, status,
        total_count, sent_count, delivered_count, failed_count, skipped_count,
        created_at, started_at, completed_at
      ) VALUES (?, 1, ?, 'simulator', 350, 'completed', 4, 3, 3, 0, 1, ?, ?, ?)
    `).run(
      'Morning Lab Reports Batch (Sample)',
      'Hello {{name}},\n\nYour *{{test_name}}* report (Sample ID: *{{sample_id}}*) at *{{lab_name}}* is ready! Please collect or view digitally.',
      yesterday,
      yesterday,
      yesterday
    );

    const campId = res.lastInsertRowid;
    const sampleMsgs = [
      [campId, 2, 'Priya Nair', '+919810000002', 'Hello Priya Nair,\n\nYour *Thyroid Profile (T3, T4, TSH)* report (Sample ID: *LAB-1042*) at *Aarogya Diagnostics & Path Lab* is ready! Please collect or view digitally.', 'delivered', 'sim_1001', '', yesterday, yesterday],
      [campId, 7, 'Neha Singh', '+919810000007', 'Hello Neha Singh,\n\nYour *Vitamin D & B12* report (Sample ID: *LAB-1046*) at *Aarogya Diagnostics & Path Lab* is ready! Please collect or view digitally.', 'delivered', 'sim_1002', '', yesterday, yesterday],
      [campId, 1, 'Rajesh Sharma', '+919810000001', 'Hello Rajesh Sharma,\n\nYour *HbA1c & Fasting Sugar* report (Sample ID: *LAB-1041*) at *Aarogya Diagnostics & Path Lab* is ready! Please collect or view digitally.', 'delivered', 'sim_1003', '', yesterday, yesterday],
      [campId, 8, 'Karan Khanna', '+919810000008', 'Hello Karan Khanna,\n\nYour *KFT & LFT* report (Sample ID: *LAB-1047*) at *Aarogya Diagnostics & Path Lab* is ready! Please collect or view digitally.', 'skipped', '', 'Recipient opted out (DND)', null, null]
    ];

    const insMsg = db.prepare(`
      INSERT INTO campaign_messages (
        campaign_id, contact_id, recipient_name, recipient_phone, rendered_message,
        status, external_message_id, error_message, attempts, sent_at, delivered_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
    `);
    for (const m of sampleMsgs) {
      insMsg.run(...m);
    }

    logActivity('system', 'PathLab WhatsApp Hub initialized', 'Loaded 8 Path Lab templates and sample patient directory.');
  }
}

seedInitialData();

export default db;
