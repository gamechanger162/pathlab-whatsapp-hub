import db, { getSetting, logActivity } from '../db.js';
import { sendSingleMessage } from './whatsappProvider.js';

const activeRunners = new Map(); // campaignId -> { paused: boolean, cancelled: boolean }

// Recover interrupted campaigns on server boot
db.prepare(`UPDATE campaigns SET status = 'paused' WHERE status = 'running'`).run();

export function syncCampaignCounts(campaignId) {
  const stats = db.prepare(`
    SELECT
      COUNT(*) AS total,
      SUM(CASE WHEN status IN ('sent', 'delivered', 'read') THEN 1 ELSE 0 END) AS sent_count,
      SUM(CASE WHEN status IN ('delivered', 'read') THEN 1 ELSE 0 END) AS delivered_count,
      SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed_count,
      SUM(CASE WHEN status = 'skipped' THEN 1 ELSE 0 END) AS skipped_count,
      SUM(CASE WHEN status IN ('pending', 'sending') THEN 1 ELSE 0 END) AS pending_count
    FROM campaign_messages
    WHERE campaign_id = ?
  `).get(campaignId);

  db.prepare(`
    UPDATE campaigns
    SET total_count = ?, sent_count = ?, delivered_count = ?, failed_count = ?, skipped_count = ?
    WHERE id = ?
  `).run(
    stats.total || 0,
    stats.sent_count || 0,
    stats.delivered_count || 0,
    stats.failed_count || 0,
    stats.skipped_count || 0,
    campaignId
  );

  return stats;
}

async function sleepWithJitter(baseDelayMs, addJitter, state) {
  let targetMs = Math.max(50, Number(baseDelayMs || 350));
  if (addJitter && targetMs >= 5000) {
    // +/- 20% human-like pacing jitter (e.g., 20s -> 16s..24s)
    const jitter = targetMs * 0.2;
    targetMs = Math.round(targetMs - jitter + Math.random() * jitter * 2);
  }
  const endAt = Date.now() + targetMs;
  while (Date.now() < endAt && !state.paused && !state.cancelled) {
    await new Promise((r) => setTimeout(r, Math.min(500, Math.max(50, endAt - Date.now()))));
  }
}

async function runCampaignLoop(campaignId) {
  const state = { paused: false, cancelled: false };
  activeRunners.set(campaignId, state);

  try {
    const campaign = db.prepare('SELECT * FROM campaigns WHERE id = ?').get(campaignId);
    if (!campaign) return;

    if (campaign.provider_mode === 'web_queue') {
      db.prepare(`UPDATE campaigns SET status = 'web_queue_active', started_at = COALESCE(started_at, ?) WHERE id = ?`)
        .run(new Date().toISOString(), campaignId);
      syncCampaignCounts(campaignId);
      return;
    }

    db.prepare(`UPDATE campaigns SET status = 'running', started_at = COALESCE(started_at, ?) WHERE id = ?`)
      .run(new Date().toISOString(), campaignId);

    const whatsappConfig = getSetting('whatsapp_config');
    // Allow running with the campaign's saved provider mode
    const effectiveConfig = { ...whatsappConfig, mode: campaign.provider_mode || whatsappConfig.mode };
    const delayMs = Math.max(50, Number(campaign.delay_ms ?? 350));

    while (!state.paused && !state.cancelled) {
      const nextMsg = db.prepare(`
        SELECT * FROM campaign_messages
        WHERE campaign_id = ? AND status = 'pending'
        ORDER BY id ASC
        LIMIT 1
      `).get(campaignId);

      if (!nextMsg) {
        break;
      }

      // Double check if recipient opted out after campaign creation
      if (nextMsg.contact_id) {
        const contact = db.prepare('SELECT opted_out FROM contacts WHERE id = ?').get(nextMsg.contact_id);
        if (contact?.opted_out) {
          db.prepare(`UPDATE campaign_messages SET status = 'skipped', error_message = 'Recipient opted out (DND)' WHERE id = ?`)
            .run(nextMsg.id);
          syncCampaignCounts(campaignId);
          continue;
        }
      }

      db.prepare(`UPDATE campaign_messages SET status = 'sending', attempts = attempts + 1 WHERE id = ?`)
        .run(nextMsg.id);

      let vars = {};
      try {
        vars = JSON.parse(nextMsg.variables_json || '{}');
      } catch {
        vars = {};
      }

      const templateParams = Array.isArray(vars._ordered_params) ? vars._ordered_params : [];

      const result = await sendSingleMessage({
        phone: nextMsg.recipient_phone,
        name: nextMsg.recipient_name,
        message: nextMsg.rendered_message,
        mediaUrl: nextMsg.media_url || campaign.media_url || '',
        mediaType: campaign.media_type || '',
        mediaFilename: campaign.media_filename || 'Lab_Report.pdf',
        metaTemplateName: campaign.meta_template_name || '',
        metaLanguage: campaign.meta_language || 'en',
        templateParams,
        config: effectiveConfig
      });

      const now = new Date().toISOString();
      if (result.ok) {
        const msgStatus = result.status || 'sent';
        db.prepare(`
          UPDATE campaign_messages
          SET status = ?, external_message_id = ?, error_message = '', sent_at = ?,
              delivered_at = CASE WHEN ? = 'delivered' THEN ? ELSE NULL END
          WHERE id = ?
        `).run(msgStatus, result.externalId || '', now, msgStatus, now, nextMsg.id);
      } else {
        db.prepare(`
          UPDATE campaign_messages
          SET status = 'failed', error_message = ?
          WHERE id = ?
        `).run(result.error || 'Send failed', nextMsg.id);
      }

      syncCampaignCounts(campaignId);

      const hasMorePending = db
        .prepare(`SELECT 1 FROM campaign_messages WHERE campaign_id = ? AND status = 'pending' LIMIT 1`)
        .get(campaignId);
      if (hasMorePending && !state.paused && !state.cancelled) {
        await sleepWithJitter(delayMs, campaign.provider_mode === 'whatsapp_qr', state);
      }
    }

    const finalStats = syncCampaignCounts(campaignId);
    if (state.cancelled) {
      db.prepare(`UPDATE campaigns SET status = 'cancelled' WHERE id = ?`).run(campaignId);
      logActivity('campaign', `Campaign cancelled: ${campaign.name}`, `Sent ${finalStats.sent_count} of ${finalStats.total}`);
    } else if (state.paused) {
      db.prepare(`UPDATE campaigns SET status = 'paused' WHERE id = ?`).run(campaignId);
      logActivity('campaign', `Campaign paused: ${campaign.name}`, `${finalStats.pending_count} remaining`);
    } else {
      db.prepare(`UPDATE campaigns SET status = 'completed', completed_at = ? WHERE id = ?`)
        .run(new Date().toISOString(), campaignId);
      logActivity(
        'campaign',
        `Campaign completed: ${campaign.name}`,
        `Delivered ${finalStats.delivered_count}/${finalStats.total}, Failed ${finalStats.failed_count}, Skipped ${finalStats.skipped_count}`
      );
    }
  } finally {
    activeRunners.delete(campaignId);
  }
}

export function startCampaign(campaignId) {
  const id = Number(campaignId);
  if (activeRunners.has(id)) return;
  runCampaignLoop(id).catch((err) => {
    console.error(`Campaign ${id} runner error:`, err);
    db.prepare(`UPDATE campaigns SET status = 'paused' WHERE id = ?`).run(id);
  });
}

export function pauseCampaign(campaignId) {
  const id = Number(campaignId);
  const runner = activeRunners.get(id);
  if (runner) {
    runner.paused = true;
  } else {
    db.prepare(`UPDATE campaigns SET status = 'paused' WHERE id = ? AND status = 'running'`).run(id);
  }
}

export function cancelCampaign(campaignId) {
  const id = Number(campaignId);
  const runner = activeRunners.get(id);
  if (runner) {
    runner.cancelled = true;
  }
  db.prepare(`UPDATE campaigns SET status = 'cancelled' WHERE id = ?`).run(id);
}

export function retryFailedMessages(campaignId) {
  const id = Number(campaignId);
  const updated = db.prepare(`
    UPDATE campaign_messages
    SET status = 'pending', error_message = ''
    WHERE campaign_id = ? AND status = 'failed'
  `).run(id);

  syncCampaignCounts(id);
  if (updated.changes > 0) {
    startCampaign(id);
  }
  return updated.changes;
}

// Background scheduler for scheduled campaigns
setInterval(() => {
  try {
    const now = new Date().toISOString();
    const due = db.prepare(`
      SELECT id FROM campaigns
      WHERE status = 'scheduled' AND scheduled_at IS NOT NULL AND scheduled_at <= ?
    `).all(now);
    for (const row of due) {
      startCampaign(row.id);
    }
  } catch (err) {
    console.error('Scheduler error:', err);
  }
}, 15000);
