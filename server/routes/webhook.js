import express from 'express';
import db, { getSetting, logActivity } from '../db.js';
import { normalizePhone } from '../utils/phone.js';
import { syncCampaignCounts } from '../services/campaignRunner.js';

const router = express.Router();

// Meta Cloud API webhook verification handshake
router.get('/whatsapp', (req, res) => {
  const config = getSetting('whatsapp_config');
  const expectedToken = config?.meta?.verifyToken || 'pathlab_verify_2026';

  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  if (mode === 'subscribe' && token === expectedToken) {
    return res.status(200).send(challenge);
  }
  return res.sendStatus(403);
});

// Meta Cloud API delivery status + inbound STOP opt-out webhook
router.post('/whatsapp', (req, res) => {
  try {
    const entries = req.body?.entry || [];
    const labProfile = getSetting('lab_profile');
    const cc = labProfile?.defaultCountryCode || '+91';

    for (const entry of entries) {
      for (const change of entry.changes || []) {
        const value = change.value || {};

        // 1. Delivery / read status updates
        for (const st of value.statuses || []) {
          const extId = st.id;
          const nextStatus = st.status; // sent | delivered | read | failed
          if (!extId || !nextStatus) continue;

          const msg = db.prepare('SELECT id, campaign_id FROM campaign_messages WHERE external_message_id = ?').get(extId);
          if (!msg) continue;

          const errMsg = st.errors?.[0]?.title || st.errors?.[0]?.message || '';
          const now = new Date().toISOString();
          db.prepare(`
            UPDATE campaign_messages
            SET status = ?, error_message = CASE WHEN ? != '' THEN ? ELSE error_message END,
                delivered_at = CASE WHEN ? IN ('delivered', 'read') THEN COALESCE(delivered_at, ?) ELSE delivered_at END
            WHERE id = ?
          `).run(nextStatus, errMsg, errMsg, nextStatus, now, msg.id);

          syncCampaignCounts(msg.campaign_id);
        }

        // 2. Inbound patient replies (auto-handle STOP / UNSUBSCRIBE)
        for (const incoming of value.messages || []) {
          const fromPhone = normalizePhone(incoming.from, cc);
          const textBody = String(incoming.text?.body || incoming.button?.text || '').trim().toUpperCase();
          if (fromPhone && ['STOP', 'UNSUBSCRIBE', 'OPT OUT', 'OPTOUT', 'CANCEL'].includes(textBody)) {
            const info = db.prepare('UPDATE contacts SET opted_out = 1, updated_at = ? WHERE phone = ?')
              .run(new Date().toISOString(), fromPhone);
            if (info.changes > 0) {
              logActivity('optout', `Auto opted-out ${fromPhone}`, 'Patient replied STOP via WhatsApp');
            }
          }
        }
      }
    }
  } catch (err) {
    console.error('Webhook processing error:', err);
  }

  res.sendStatus(200);
});

export default router;
