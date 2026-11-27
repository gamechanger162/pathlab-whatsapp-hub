import express from 'express';
import multer from 'multer';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import db, { REPORTS_DIR, getEffectivePublicBaseUrl, getSetting, logActivity } from '../db.js';
import { extractPhoneFromFilename, normalizePhone } from '../utils/phone.js';
import { renderTemplate, extractVariables } from '../utils/template.js';
import { startCampaign, syncCampaignCounts } from '../services/campaignRunner.js';

const router = express.Router();

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, REPORTS_DIR),
  filename: (_req, file, cb) => {
    const safeExt = path.extname(file.originalname || '.pdf') || '.pdf';
    const uid = `${Date.now()}_${crypto.randomBytes(5).toString('hex')}`;
    cb(null, `${uid}${safeExt}`);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 25 * 1024 * 1024 }
});

function buildReportUrl(report, baseUrl) {
  const base = String(baseUrl || 'http://localhost:3000').replace(/\/$/, '');
  const safeName = encodeURIComponent(report.original_name || 'Lab_Report.pdf');
  return `${base}/reports/${report.token}/${safeName}`;
}

function guessTestAndSampleFromFilename(filename) {
  const stem = path.basename(filename, path.extname(filename));
  const sampleMatch = stem.match(/\b(LAB[-_]?\d+|SMP[-_]?\d+|ID[-_]?\d+)\b/i);
  const sampleId = sampleMatch ? sampleMatch[1].toUpperCase() : '';

  const testKeywords = ['CBC', 'Lipid', 'Thyroid', 'TSH', 'HbA1c', 'KFT', 'LFT', 'Vitamin', 'Dengue', 'Typhoid', 'Urine', 'Sugar', 'FBS', 'Full Body', 'CRP', 'ESR'];
  const foundTests = testKeywords.filter((kw) => new RegExp(`\\b${kw}\\b`, 'i').test(stem));
  const testName = foundTests.length ? foundTests.join(', ') : 'Diagnostic Lab Report';

  return { sampleId, testName };
}

router.get('/', (req, res) => {
  const baseUrl = getEffectivePublicBaseUrl(req);
  const rows = db.prepare('SELECT * FROM reports ORDER BY id DESC').all();
  const reports = rows.map((r) => ({
    ...r,
    url: buildReportUrl(r, baseUrl)
  }));
  res.json({ reports });
});

router.post('/upload', upload.array('files', 50), (req, res) => {
  if (!req.files || req.files.length === 0) {
    return res.status(400).json({ error: 'Please select one or more PDF/image lab report files.' });
  }

  const labProfile = getSetting('lab_profile');
  const cc = labProfile?.defaultCountryCode || '+91';
  const contacts = db.prepare('SELECT * FROM contacts').all();

  const createdReports = [];
  const now = new Date().toISOString();

  const insertReport = db.prepare(`
    INSERT INTO reports (
      token, original_name, stored_filename, file_size, mime_type,
      contact_id, patient_name, phone, sample_id, test_name, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  for (const file of req.files) {
    const token = crypto.randomBytes(10).toString('hex');
    const extractedPhone = extractPhoneFromFilename(file.originalname, cc);
    const { sampleId, testName } = guessTestAndSampleFromFilename(file.originalname);

    let matchedContact = null;
    if (extractedPhone) {
      matchedContact = contacts.find((c) => c.phone === extractedPhone) || null;
    }
    if (!matchedContact && sampleId) {
      matchedContact = contacts.find((c) => c.patient_id && c.patient_id.toUpperCase() === sampleId) || null;
    }
    if (!matchedContact) {
      const lowerFile = file.originalname.toLowerCase();
      matchedContact = contacts.find((c) => {
        const cleanName = c.name.toLowerCase().trim();
        return cleanName.length > 3 && (lowerFile.includes(cleanName.replace(/\s+/g, '_')) || lowerFile.includes(cleanName));
      }) || null;
    }

    const phone = matchedContact?.phone || extractedPhone || '';
    const patientName = matchedContact?.name || '';
    const finalSampleId = sampleId || matchedContact?.patient_id || `LAB-${Math.floor(1000 + Math.random() * 9000)}`;
    const finalTestName = matchedContact?.last_test || testName;

    const result = insertReport.run(
      token,
      file.originalname,
      file.filename,
      file.size,
      file.mimetype || 'application/pdf',
      matchedContact?.id || null,
      patientName,
      phone,
      finalSampleId,
      finalTestName,
      now
    );

    const row = db.prepare('SELECT * FROM reports WHERE id = ?').get(result.lastInsertRowid);
    createdReports.push({
      ...row,
      matched: Boolean(phone),
      url: buildReportUrl(row, getEffectivePublicBaseUrl(req))
    });
  }

  logActivity('reports', `Uploaded ${createdReports.length} lab report(s)`, `${createdReports.filter((r) => r.phone).length} auto-matched to patients`);
  res.status(201).json({ reports: createdReports });
});

router.put('/:id', (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM reports WHERE id = ?').get(id);
  if (!existing) {
    return res.status(404).json({ error: 'Report not found.' });
  }

  const labProfile = getSetting('lab_profile');
  const cc = labProfile?.defaultCountryCode || '+91';
  const body = req.body || {};

  let normalizedPhone = existing.phone;
  if (body.phone !== undefined) {
    if (String(body.phone).trim() === '') {
      normalizedPhone = '';
    } else {
      const parsed = normalizePhone(body.phone, cc);
      if (!parsed) return res.status(400).json({ error: 'Invalid phone number format.' });
      normalizedPhone = parsed;
    }
  }

  let contactId = body.contact_id !== undefined ? body.contact_id : existing.contact_id;
  if (normalizedPhone && !contactId) {
    const matched = db.prepare('SELECT id FROM contacts WHERE phone = ?').get(normalizedPhone);
    if (matched) contactId = matched.id;
  }

  db.prepare(`
    UPDATE reports
    SET contact_id = ?, patient_name = ?, phone = ?, sample_id = ?, test_name = ?
    WHERE id = ?
  `).run(
    contactId || null,
    body.patient_name !== undefined ? String(body.patient_name).trim() : existing.patient_name,
    normalizedPhone,
    body.sample_id !== undefined ? String(body.sample_id).trim() : existing.sample_id,
    body.test_name !== undefined ? String(body.test_name).trim() : existing.test_name,
    id
  );

  const updated = db.prepare('SELECT * FROM reports WHERE id = ?').get(id);
  res.json({
    ...updated,
    url: buildReportUrl(updated, getEffectivePublicBaseUrl(req))
  });
});

router.delete('/:id', (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM reports WHERE id = ?').get(id);
  if (!existing) {
    return res.status(404).json({ error: 'Report not found.' });
  }
  const filePath = path.join(REPORTS_DIR, existing.stored_filename);
  if (fs.existsSync(filePath)) {
    fs.unlinkSync(filePath);
  }
  db.prepare('DELETE FROM reports WHERE id = ?').run(id);
  res.json({ ok: true });
});

router.post('/dispatch', (req, res) => {
  const {
    campaignName = `Report Dispatch (${new Date().toLocaleDateString('en-IN')})`,
    reportIds = [],
    messageTemplate,
    attachPdfDirectly = true,
    delayMs,
    metaTemplateName = '',
    metaLanguage = 'en'
  } = req.body || {};

  if (!Array.isArray(reportIds) || reportIds.length === 0) {
    return res.status(400).json({ error: 'Select at least one matched report to dispatch.' });
  }
  if (!String(messageTemplate || '').trim()) {
    return res.status(400).json({ error: 'Message template cannot be empty.' });
  }

  const labProfile = getSetting('lab_profile');
  const whatsappConfig = getSetting('whatsapp_config');
  const providerMode = whatsappConfig?.mode || 'simulator';
  const effectiveDelayMs =
    delayMs !== undefined ? Number(delayMs) : providerMode === 'whatsapp_qr' ? 20000 : 500;

  const placeholders = reportIds.map(() => '?').join(',');
  const reports = db.prepare(`SELECT * FROM reports WHERE id IN (${placeholders})`).all(...reportIds);

  const sendable = reports.filter((r) => Boolean(r.phone));
  if (sendable.length === 0) {
    return res.status(400).json({ error: 'None of the selected reports have a valid patient phone number assigned.' });
  }

  const now = new Date().toISOString();
  const campResult = db.prepare(`
    INSERT INTO campaigns (
      name, message_template, media_type, provider_mode, meta_template_name, meta_language,
      delay_ms, status, total_count, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?)
  `).run(
    String(campaignName).trim(),
    String(messageTemplate),
    attachPdfDirectly ? 'document' : '',
    providerMode,
    String(metaTemplateName).trim(),
    String(metaLanguage || 'en').trim(),
    Number(effectiveDelayMs),
    sendable.length,
    now
  );

  const campaignId = campResult.lastInsertRowid;
  const varKeys = extractVariables(messageTemplate);

  const insertMsg = db.prepare(`
    INSERT INTO campaign_messages (
      campaign_id, contact_id, recipient_name, recipient_phone, rendered_message,
      media_url, variables_json, status, error_message
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const markReportDispatched = db.prepare('UPDATE reports SET dispatched_campaign_id = ? WHERE id = ?');
  const checkContact = db.prepare('SELECT id, opted_out FROM contacts WHERE phone = ?');

  const baseUrl = getEffectivePublicBaseUrl(req);
  const tx = db.transaction(() => {
    for (const r of sendable) {
      const reportUrl = buildReportUrl(r, baseUrl);
      const contact = r.contact_id
        ? db.prepare('SELECT id, opted_out FROM contacts WHERE id = ?').get(r.contact_id)
        : checkContact.get(r.phone);

      const context = {
        name: r.patient_name || 'Valued Patient',
        patient_name: r.patient_name || 'Valued Patient',
        phone: r.phone,
        test_name: r.test_name || 'Diagnostic Report',
        sample_id: r.sample_id || 'LAB-REF',
        report_url: reportUrl,
        lab_name: labProfile?.labName || 'Path Lab',
        lab_phone: labProfile?.labPhone || '',
        lab_timings: labProfile?.labTimings || '',
        date: new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
      };
      context._ordered_params = varKeys.map((k) => String(context[k] ?? ''));

      const rendered = renderTemplate(messageTemplate, context);
      const optedOut = Boolean(contact?.opted_out);

      insertMsg.run(
        campaignId,
        contact?.id || null,
        context.name,
        r.phone,
        rendered,
        attachPdfDirectly ? reportUrl : '',
        JSON.stringify(context),
        optedOut ? 'skipped' : 'pending',
        optedOut ? 'Recipient opted out (DND)' : ''
      );
      markReportDispatched.run(campaignId, r.id);
    }
  });

  tx();
  syncCampaignCounts(campaignId);
  startCampaign(campaignId);

  logActivity('reports', `Dispatched ${sendable.length} lab report(s)`, `Campaign #${campaignId}`);
  res.status(201).json({ campaignId, count: sendable.length });
});

export default router;
