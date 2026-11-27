import express from 'express';
import multer from 'multer';
import crypto from 'crypto';
import path from 'path';
import db, { MEDIA_DIR, getSetting, logActivity } from '../db.js';
import { normalizePhone } from '../utils/phone.js';
import { renderTemplate, extractVariables } from '../utils/template.js';
import { toCsv } from '../utils/parser.js';
import { buildWhatsAppWebUrl } from '../services/whatsappProvider.js';
import {
  startCampaign,
  pauseCampaign,
  cancelCampaign,
  retryFailedMessages,
  syncCampaignCounts
} from '../services/campaignRunner.js';

const router = express.Router();

const mediaStorage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, MEDIA_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '') || '.bin';
    cb(null, `${Date.now()}_${crypto.randomBytes(5).toString('hex')}${ext}`);
  }
});
const uploadMedia = multer({ storage: mediaStorage, limits: { fileSize: 20 * 1024 * 1024 } });

router.post('/upload-media', uploadMedia.single('file'), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'No media file uploaded.' });
  }
  const labProfile = getSetting('lab_profile');
  const base = String(labProfile?.publicBaseUrl || 'http://localhost:3000').replace(/\/$/, '');
  const mime = req.file.mimetype || '';
  const mediaType = mime.startsWith('image/') ? 'image' : 'document';

  res.status(201).json({
    mediaUrl: `${base}/uploads/media/${req.file.filename}`,
    relativeUrl: `/uploads/media/${req.file.filename}`,
    mediaType,
    mediaFilename: req.file.originalname
  });
});

router.get('/', (_req, res) => {
  const campaigns = db.prepare('SELECT * FROM campaigns ORDER BY id DESC').all();
  res.json({ campaigns });
});

router.get('/:id', (req, res) => {
  const id = Number(req.params.id);
  const campaign = db.prepare('SELECT * FROM campaigns WHERE id = ?').get(id);
  if (!campaign) {
    return res.status(404).json({ error: 'Campaign not found.' });
  }

  const messages = db.prepare(`
    SELECT * FROM campaign_messages
    WHERE campaign_id = ?
    ORDER BY id ASC
  `).all(id).map((m) => ({
    ...m,
    webWhatsappUrl: buildWhatsAppWebUrl(m.recipient_phone, m.rendered_message)
  }));

  res.json({ campaign, messages });
});

router.post('/', (req, res) => {
  const {
    name,
    templateId = null,
    messageTemplate,
    mediaUrl = '',
    mediaType = '',
    mediaFilename = '',
    metaTemplateName = '',
    metaLanguage = 'en',
    delayMs = 350,
    appendOptOut = false,
    scheduledAt = null,
    audienceType = 'all', // 'all' | 'tags' | 'selected' | 'manual' | 'csv'
    tags = [],
    contactIds = [],
    customRecipients = []
  } = req.body || {};

  if (!String(name || '').trim()) {
    return res.status(400).json({ error: 'Campaign name is required.' });
  }
  if (!String(messageTemplate || '').trim()) {
    return res.status(400).json({ error: 'Message content cannot be empty.' });
  }

  const labProfile = getSetting('lab_profile');
  const whatsappConfig = getSetting('whatsapp_config');
  const cc = labProfile?.defaultCountryCode || '+91';
  const providerMode = whatsappConfig?.mode || 'simulator';

  // Resolve target recipients
  let rawTargets = [];

  if (audienceType === 'all') {
    rawTargets = db.prepare('SELECT * FROM contacts').all();
  } else if (audienceType === 'tags') {
    const allContacts = db.prepare('SELECT * FROM contacts').all();
    rawTargets = allContacts.filter((c) => {
      try {
        const cTags = JSON.parse(c.tags || '[]');
        return tags.some((t) => cTags.includes(t));
      } catch {
        return false;
      }
    });
  } else if (audienceType === 'selected' && Array.isArray(contactIds) && contactIds.length > 0) {
    const placeholders = contactIds.map(() => '?').join(',');
    rawTargets = db.prepare(`SELECT * FROM contacts WHERE id IN (${placeholders})`).all(...contactIds);
  } else if (audienceType === 'manual' || audienceType === 'csv') {
    rawTargets = Array.isArray(customRecipients) ? customRecipients : [];
  }

  // Deduplicate by normalized phone and look up existing contact opt-out status
  const byPhone = new Map();
  let invalidCount = 0;
  let duplicateCount = 0;
  const contactLookup = db.prepare('SELECT * FROM contacts WHERE phone = ?');

  for (const item of rawTargets) {
    const phone = normalizePhone(item.phone, cc);
    if (!phone) {
      invalidCount += 1;
      continue;
    }
    if (byPhone.has(phone)) {
      duplicateCount += 1;
      continue;
    }
    const dbContact = item.id ? item : contactLookup.get(phone);
    byPhone.set(phone, {
      contact_id: dbContact?.id || null,
      name: item.name || dbContact?.name || 'Valued Patient',
      phone,
      patient_id: item.patient_id || dbContact?.patient_id || '',
      last_test: item.last_test || item.test_name || dbContact?.last_test || '',
      doctor_name: item.doctor_name || dbContact?.doctor_name || '',
      report_url: item.report_url || '',
      amount: item.amount || '',
      opted_out: Boolean(dbContact?.opted_out)
    });
  }

  const recipients = Array.from(byPhone.values());
  if (recipients.length === 0) {
    return res.status(400).json({ error: 'No valid recipients found for this campaign.' });
  }

  let finalTemplate = String(messageTemplate);
  if (appendOptOut && labProfile?.optOutFooter) {
    finalTemplate = `${finalTemplate.trim()}\n\n_${labProfile.optOutFooter}_`;
  }

  const isScheduled = Boolean(scheduledAt && new Date(scheduledAt).getTime() > Date.now() + 5000);
  const initialStatus = isScheduled ? 'scheduled' : 'draft';
  const now = new Date().toISOString();

  const insertCamp = db.prepare(`
    INSERT INTO campaigns (
      name, template_id, message_template, media_url, media_type, media_filename,
      provider_mode, meta_template_name, meta_language, delay_ms, append_optout,
      status, scheduled_at, total_count, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    String(name).trim(),
    templateId ? Number(templateId) : null,
    finalTemplate,
    String(mediaUrl || ''),
    String(mediaType || ''),
    String(mediaFilename || ''),
    providerMode,
    String(metaTemplateName || '').trim(),
    String(metaLanguage || 'en').trim(),
    Number(delayMs || 350),
    appendOptOut ? 1 : 0,
    initialStatus,
    isScheduled ? new Date(scheduledAt).toISOString() : null,
    recipients.length,
    now
  );

  const campaignId = insertCamp.lastInsertRowid;
  const varKeys = extractVariables(finalTemplate);

  const insertMsg = db.prepare(`
    INSERT INTO campaign_messages (
      campaign_id, contact_id, recipient_name, recipient_phone, rendered_message,
      media_url, variables_json, status, error_message
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const tx = db.transaction(() => {
    for (const r of recipients) {
      const context = {
        name: r.name,
        patient_name: r.name,
        phone: r.phone,
        sample_id: r.patient_id || 'LAB-REF',
        test_name: r.last_test || 'Diagnostic Test',
        doctor_name: r.doctor_name || 'Consulting Doctor',
        report_url: r.report_url || '',
        amount: r.amount || '0',
        lab_name: labProfile?.labName || 'Path Lab',
        lab_phone: labProfile?.labPhone || '',
        lab_address: labProfile?.labAddress || '',
        lab_timings: labProfile?.labTimings || '',
        date: new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
      };
      context._ordered_params = varKeys.map((k) => String(context[k] ?? ''));

      const rendered = renderTemplate(finalTemplate, context);
      insertMsg.run(
        campaignId,
        r.contact_id,
        r.name,
        r.phone,
        rendered,
        String(mediaUrl || ''),
        JSON.stringify(context),
        r.opted_out ? 'skipped' : 'pending',
        r.opted_out ? 'Recipient opted out (DND)' : ''
      );
    }
  });

  tx();
  syncCampaignCounts(campaignId);

  if (!isScheduled) {
    startCampaign(campaignId);
    logActivity('campaign', `Started bulk campaign: ${name}`, `${recipients.length} recipients via ${providerMode}`);
  } else {
    logActivity('campaign', `Scheduled campaign: ${name}`, `Scheduled for ${new Date(scheduledAt).toLocaleString()}`);
  }

  const campaign = db.prepare('SELECT * FROM campaigns WHERE id = ?').get(campaignId);
  res.status(201).json({
    campaign,
    deduped: duplicateCount,
    invalidSkipped: invalidCount
  });
});

router.post('/:id/pause', (req, res) => {
  const id = Number(req.params.id);
  pauseCampaign(id);
  res.json({ ok: true });
});

router.post('/:id/resume', (req, res) => {
  const id = Number(req.params.id);
  startCampaign(id);
  res.json({ ok: true });
});

router.post('/:id/cancel', (req, res) => {
  const id = Number(req.params.id);
  cancelCampaign(id);
  res.json({ ok: true });
});

router.post('/:id/retry-failed', (req, res) => {
  const id = Number(req.params.id);
  const retried = retryFailedMessages(id);
  res.json({ ok: true, retried });
});

router.post('/:id/messages/:msgId/mark', (req, res) => {
  const campaignId = Number(req.params.id);
  const msgId = Number(req.params.msgId);
  const { status = 'sent', error = '' } = req.body || {};

  if (!['sent', 'delivered', 'failed', 'skipped'].includes(status)) {
    return res.status(400).json({ error: 'Invalid status value.' });
  }

  const now = new Date().toISOString();
  db.prepare(`
    UPDATE campaign_messages
    SET status = ?, error_message = ?, sent_at = CASE WHEN ? IN ('sent', 'delivered') THEN ? ELSE sent_at END,
        delivered_at = CASE WHEN ? = 'delivered' THEN ? ELSE delivered_at END
    WHERE id = ? AND campaign_id = ?
  `).run(status, error, status, now, status, now, msgId, campaignId);

  const stats = syncCampaignCounts(campaignId);
  if (stats.pending_count === 0) {
    db.prepare(`UPDATE campaigns SET status = 'completed', completed_at = ? WHERE id = ?`).run(now, campaignId);
  }
  res.json({ ok: true, stats });
});

router.get('/:id/export', (req, res) => {
  const id = Number(req.params.id);
  const campaign = db.prepare('SELECT * FROM campaigns WHERE id = ?').get(id);
  if (!campaign) return res.status(404).json({ error: 'Campaign not found.' });

  const rows = db.prepare('SELECT * FROM campaign_messages WHERE campaign_id = ? ORDER BY id ASC').all(id);
  const flat = rows.map((r) => ({
    recipient_name: r.recipient_name,
    recipient_phone: r.recipient_phone,
    status: r.status,
    sent_at: r.sent_at || '',
    delivered_at: r.delivered_at || '',
    external_message_id: r.external_message_id || '',
    error_message: r.error_message || '',
    rendered_message: r.rendered_message
  }));

  const csv = toCsv(flat, [
    'recipient_name',
    'recipient_phone',
    'status',
    'sent_at',
    'delivered_at',
    'external_message_id',
    'error_message',
    'rendered_message'
  ]);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="campaign_${id}_report.csv"`);
  res.send(csv);
});

router.delete('/:id', (req, res) => {
  const id = Number(req.params.id);
  cancelCampaign(id);
  const info = db.prepare('DELETE FROM campaigns WHERE id = ?').run(id);
  if (!info.changes) return res.status(404).json({ error: 'Campaign not found.' });
  res.json({ ok: true });
});

export default router;
