import express from 'express';
import {
  DEFAULT_LAB_PROFILE,
  DEFAULT_WHATSAPP_CONFIG,
  getSetting,
  setSetting,
  logActivity
} from '../db.js';
import { normalizePhone } from '../utils/phone.js';
import { sendSingleMessage, testProviderConnection, buildWhatsAppWebUrl } from '../services/whatsappProvider.js';
import { connectWhatsAppQr, disconnectWhatsAppQr, getQrStatus } from '../services/whatsappQr.js';

const router = express.Router();

router.get('/', (_req, res) => {
  const labProfile = getSetting('lab_profile', DEFAULT_LAB_PROFILE);
  const whatsappConfig = getSetting('whatsapp_config', DEFAULT_WHATSAPP_CONFIG);
  res.json({ labProfile, whatsappConfig, qrStatus: getQrStatus() });
});

router.get('/qr/status', (_req, res) => {
  res.json(getQrStatus());
});

router.post('/qr/connect', async (req, res) => {
  const fresh = Boolean(req.body?.fresh);
  const status = await connectWhatsAppQr({ fresh });
  res.json(status);
});

router.post('/qr/disconnect', async (req, res) => {
  const logout = Boolean(req.body?.logout);
  const status = await disconnectWhatsAppQr({ logout });
  res.json(status);
});

router.put('/lab', (req, res) => {
  const current = getSetting('lab_profile', DEFAULT_LAB_PROFILE);
  const next = { ...current, ...(req.body || {}) };
  setSetting('lab_profile', next);
  logActivity('settings', 'Updated Path Lab profile', next.labName);
  res.json({ labProfile: next });
});

router.put('/whatsapp', (req, res) => {
  const current = getSetting('whatsapp_config', DEFAULT_WHATSAPP_CONFIG);
  const incoming = req.body || {};
  const next = {
    ...current,
    ...incoming,
    meta: { ...current.meta, ...(incoming.meta || {}) },
    webhook: { ...current.webhook, ...(incoming.webhook || {}) },
    simulator: { ...current.simulator, ...(incoming.simulator || {}) }
  };
  setSetting('whatsapp_config', next);
  logActivity('settings', 'Updated WhatsApp provider settings', `Active mode: ${next.mode}`);
  res.json({ whatsappConfig: next });
});

router.post('/test-connection', async (req, res) => {
  const config = req.body?.whatsappConfig || getSetting('whatsapp_config', DEFAULT_WHATSAPP_CONFIG);
  const result = await testProviderConnection(config);
  res.json(result);
});

router.post('/send-test', async (req, res) => {
  const labProfile = getSetting('lab_profile', DEFAULT_LAB_PROFILE);
  const config = req.body?.whatsappConfig || getSetting('whatsapp_config', DEFAULT_WHATSAPP_CONFIG);
  const rawPhone = req.body?.phone || labProfile?.testPhone;
  const message =
    req.body?.message ||
    `Test message from *${labProfile?.labName || 'Path Lab'}* via PathLab WhatsApp Hub (${config.mode}). Everything is connected!`;

  const phone = normalizePhone(rawPhone, labProfile?.defaultCountryCode || '+91');
  if (!phone) {
    return res.status(400).json({ ok: false, error: 'Please enter a valid test WhatsApp phone number.' });
  }

  if (config.mode === 'web_queue') {
    return res.json({
      ok: true,
      mode: 'web_queue',
      webUrl: buildWhatsAppWebUrl(phone, message),
      detail: `Click to open WhatsApp Web pre-filled for ${phone}.`
    });
  }

  const result = await sendSingleMessage({
    phone,
    name: 'Test Recipient',
    message,
    mediaUrl: req.body?.mediaUrl || '',
    mediaType: req.body?.mediaType || '',
    mediaFilename: req.body?.mediaFilename || '',
    metaTemplateName: req.body?.metaTemplateName || '',
    metaLanguage: req.body?.metaLanguage || 'en',
    config
  });

  if (result.ok) {
    logActivity('test', `Sent test WhatsApp message to ${phone}`, `Mode: ${config.mode}`);
  }

  res.json(result);
});

export default router;
