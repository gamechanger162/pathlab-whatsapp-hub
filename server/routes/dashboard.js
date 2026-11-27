import express from 'express';
import db, { getSetting } from '../db.js';

const router = express.Router();

router.get('/', (req, res) => {
  const contactsSummary = db.prepare(`
    SELECT
      COUNT(*) AS total,
      SUM(CASE WHEN opted_out = 0 THEN 1 ELSE 0 END) AS active,
      SUM(CASE WHEN opted_out = 1 THEN 1 ELSE 0 END) AS optedOut
    FROM contacts
  `).get();

  const templateCount = db.prepare('SELECT COUNT(*) AS count FROM templates').get().count;
  const reportCount = db.prepare('SELECT COUNT(*) AS count FROM reports').get().count;

  const campaignSummary = db.prepare(`
    SELECT
      COUNT(*) AS totalCampaigns,
      COALESCE(SUM(sent_count), 0) AS totalSent,
      COALESCE(SUM(delivered_count), 0) AS totalDelivered,
      COALESCE(SUM(failed_count), 0) AS totalFailed,
      COALESCE(SUM(skipped_count), 0) AS totalSkipped,
      SUM(CASE WHEN status IN ('running', 'web_queue_active', 'scheduled') THEN 1 ELSE 0 END) AS activeCampaigns
    FROM campaigns
  `).get();

  const todayPrefix = new Date().toISOString().slice(0, 10);
  const sentToday = db.prepare(`
    SELECT COUNT(*) AS count
    FROM campaign_messages
    WHERE status IN ('sent', 'delivered', 'read') AND sent_at LIKE ?
  `).get(`${todayPrefix}%`).count;

  const recentCampaigns = db.prepare(`
    SELECT * FROM campaigns
    ORDER BY created_at DESC
    LIMIT 6
  `).all();

  const recentActivity = db.prepare(`
    SELECT * FROM activity_logs
    ORDER BY id DESC
    LIMIT 10
  `).all();

  const allContactsTags = db.prepare('SELECT tags FROM contacts').all();
  const tagCounts = {};
  for (const row of allContactsTags) {
    try {
      const list = JSON.parse(row.tags || '[]');
      for (const t of list) {
        tagCounts[t] = (tagCounts[t] || 0) + 1;
      }
    } catch {
      // ignore malformed
    }
  }

  const labProfile = getSetting('lab_profile');
  const whatsappConfig = getSetting('whatsapp_config');

  res.json({
    contacts: {
      total: contactsSummary.total || 0,
      active: contactsSummary.active || 0,
      optedOut: contactsSummary.optedOut || 0
    },
    templatesCount: templateCount,
    reportsCount: reportCount,
    campaigns: {
      total: campaignSummary.totalCampaigns || 0,
      active: campaignSummary.activeCampaigns || 0,
      totalSent: campaignSummary.totalSent || 0,
      totalDelivered: campaignSummary.totalDelivered || 0,
      totalFailed: campaignSummary.totalFailed || 0,
      totalSkipped: campaignSummary.totalSkipped || 0,
      sentToday
    },
    tagCounts,
    recentCampaigns,
    recentActivity,
    providerMode: whatsappConfig?.mode || 'simulator',
    labProfile
  });
});

export default router;
