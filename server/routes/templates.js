import express from 'express';
import db from '../db.js';
import { extractVariables } from '../utils/template.js';

const router = express.Router();

function serializeTemplate(row) {
  let variables = [];
  try {
    variables = JSON.parse(row.variables || '[]');
  } catch {
    variables = [];
  }
  return { ...row, variables, is_default: Boolean(row.is_default) };
}

router.get('/', (_req, res) => {
  const rows = db.prepare('SELECT * FROM templates ORDER BY is_default DESC, updated_at DESC').all();
  res.json({ templates: rows.map(serializeTemplate) });
});

router.post('/', (req, res) => {
  const { name, category = 'Custom', body, meta_template_name = '', meta_language = 'en' } = req.body || {};
  if (!String(name || '').trim() || !String(body || '').trim()) {
    return res.status(400).json({ error: 'Template name and message body are required.' });
  }
  const vars = extractVariables(body);
  const now = new Date().toISOString();

  const resInsert = db.prepare(`
    INSERT INTO templates (name, category, body, meta_template_name, meta_language, variables, is_default, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)
  `).run(
    String(name).trim(),
    String(category).trim(),
    String(body),
    String(meta_template_name).trim(),
    String(meta_language || 'en').trim(),
    JSON.stringify(vars),
    now,
    now
  );

  const created = db.prepare('SELECT * FROM templates WHERE id = ?').get(resInsert.lastInsertRowid);
  res.status(201).json(serializeTemplate(created));
});

router.put('/:id', (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM templates WHERE id = ?').get(id);
  if (!existing) {
    return res.status(404).json({ error: 'Template not found.' });
  }
  const body = req.body || {};
  const nextBody = body.body !== undefined ? String(body.body) : existing.body;
  const vars = extractVariables(nextBody);
  const now = new Date().toISOString();

  db.prepare(`
    UPDATE templates
    SET name = ?, category = ?, body = ?, meta_template_name = ?, meta_language = ?, variables = ?, updated_at = ?
    WHERE id = ?
  `).run(
    body.name !== undefined ? String(body.name).trim() : existing.name,
    body.category !== undefined ? String(body.category).trim() : existing.category,
    nextBody,
    body.meta_template_name !== undefined ? String(body.meta_template_name).trim() : existing.meta_template_name,
    body.meta_language !== undefined ? String(body.meta_language).trim() : existing.meta_language,
    JSON.stringify(vars),
    now,
    id
  );

  const updated = db.prepare('SELECT * FROM templates WHERE id = ?').get(id);
  res.json(serializeTemplate(updated));
});

router.delete('/:id', (req, res) => {
  const id = Number(req.params.id);
  const info = db.prepare('DELETE FROM templates WHERE id = ?').run(id);
  if (!info.changes) {
    return res.status(404).json({ error: 'Template not found.' });
  }
  res.json({ ok: true });
});

export default router;
