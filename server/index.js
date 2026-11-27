import express from 'express';
import cors from 'cors';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

import db, { UPLOADS_DIR, REPORTS_DIR } from './db.js';
import dashboardRoutes from './routes/dashboard.js';
import contactsRoutes from './routes/contacts.js';
import templatesRoutes from './routes/templates.js';
import reportsRoutes from './routes/reports.js';
import campaignsRoutes from './routes/campaigns.js';
import settingsRoutes from './routes/settings.js';
import webhookRoutes from './routes/webhook.js';
import './services/campaignRunner.js';
import { initExistingQrSession } from './services/whatsappQr.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');

const app = express();
app.set('trust proxy', 1);
const PORT = process.env.PORT || (process.env.NODE_ENV === 'production' ? 3000 : 3001);

app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// Static hosted media attachments
app.use('/uploads', express.static(UPLOADS_DIR));

// Public shareable lab report download endpoint (/reports/:token or /reports/:token/:filename)
function servePublicReport(req, res) {
  const token = req.params.token;
  const report = db.prepare('SELECT * FROM reports WHERE token = ?').get(token);
  if (!report) {
    return res.status(404).send('Lab report link expired or not found.');
  }
  const filePath = path.join(REPORTS_DIR, report.stored_filename);
  if (!fs.existsSync(filePath)) {
    return res.status(404).send('Lab report file missing on server.');
  }
  res.setHeader('Content-Type', report.mime_type || 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${report.original_name.replace(/"/g, '')}"`);
  res.sendFile(filePath);
}

app.get('/reports/:token', servePublicReport);
app.get('/reports/:token/:filename', servePublicReport);

// API Routes
app.get('/api/health', (_req, res) => res.json({ ok: true, time: new Date().toISOString() }));
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/contacts', contactsRoutes);
app.use('/api/templates', templatesRoutes);
app.use('/api/reports', reportsRoutes);
app.use('/api/campaigns', campaignsRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/webhook', webhookRoutes);

// Serve built React frontend in production (or when dist/ exists)
if (fs.existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/uploads') || req.path.startsWith('/reports')) {
      return next();
    }
    res.sendFile(path.join(DIST_DIR, 'index.html'));
  });
}

// Global JSON error handler for API & upload errors
app.use((err, req, res, _next) => {
  console.error('Unhandled server error:', err);
  if (req.path.startsWith('/api')) {
    return res.status(err.status || 500).json({ error: err.message || 'Internal server error' });
  }
  res.status(err.status || 500).send(err.message || 'Internal server error');
});

app.listen(PORT, () => {
  console.log(`PathLab WhatsApp Hub running on http://localhost:${PORT}`);
  initExistingQrSession();
});
