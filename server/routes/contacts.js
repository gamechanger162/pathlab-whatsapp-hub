import express from 'express';
import multer from 'multer';
import db, { getSetting, logActivity } from '../db.js';
import { normalizePhone } from '../utils/phone.js';
import { parseSpreadsheetBuffer, toCsv } from '../utils/parser.js';

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024 } });

function serializeContact(row) {
  let tags = [];
  try {
    tags = JSON.parse(row.tags || '[]');
  } catch {
    tags = [];
  }
  return { ...row, tags, opted_out: Boolean(row.opted_out) };
}

router.get('/', (req, res) => {
  const { search = '', tag = '', status = 'all' } = req.query;
  const rows = db.prepare('SELECT * FROM contacts ORDER BY updated_at DESC, id DESC').all();
  const parsed = rows.map(serializeContact);

  const tagMap = {};
  for (const c of parsed) {
    for (const t of c.tags) {
      tagMap[t] = (tagMap[t] || 0) + 1;
    }
  }

  const q = String(search).trim().toLowerCase();
  const filtered = parsed.filter((c) => {
    if (status === 'active' && c.opted_out) return false;
    if (status === 'opted_out' && !c.opted_out) return false;
    if (tag && !c.tags.includes(tag)) return false;
    if (q) {
      const hay = `${c.name} ${c.phone} ${c.patient_id} ${c.last_test} ${c.doctor_name} ${c.tags.join(' ')}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  res.json({
    contacts: filtered,
    tags: Object.entries(tagMap).map(([name, count]) => ({ name, count })),
    summary: {
      total: parsed.length,
      active: parsed.filter((c) => !c.opted_out).length,
      optedOut: parsed.filter((c) => c.opted_out).length
    }
  });
});

router.get('/sample-csv', (_req, res) => {
  const sample = [
    {
      name: 'Ramesh Verma',
      phone: '9810011223',
      patient_id: 'LAB-2001',
      last_test: 'Complete Blood Count (CBC)',
      doctor_name: 'Dr. Sharma',
      tags: 'Report Ready,Regular'
    },
    {
      name: 'Meena Kumari',
      phone: '+919810011224',
      patient_id: 'LAB-2002',
      last_test: 'HbA1c & Lipid Profile',
      doctor_name: 'Dr. Gupta',
      tags: 'Diabetes,VIP'
    }
  ];
  const csv = toCsv(sample, ['name', 'phone', 'patient_id', 'last_test', 'doctor_name', 'tags']);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="pathlab_sample_patients.csv"');
  res.send(csv);
});

router.get('/export', (req, res) => {
  const { tag = '', status = 'all' } = req.query;
  const rows = db.prepare('SELECT * FROM contacts ORDER BY id DESC').all().map(serializeContact);
  const filtered = rows.filter((c) => {
    if (status === 'active' && c.opted_out) return false;
    if (status === 'opted_out' && !c.opted_out) return false;
    if (tag && !c.tags.includes(tag)) return false;
    return true;
  });

  const flat = filtered.map((c) => ({
    name: c.name,
    phone: c.phone,
    patient_id: c.patient_id,
    last_test: c.last_test,
    doctor_name: c.doctor_name,
    tags: c.tags.join(', '),
    opted_out: c.opted_out ? 'Yes' : 'No',
    notes: c.notes
  }));

  const csv = toCsv(flat, ['name', 'phone', 'patient_id', 'last_test', 'doctor_name', 'tags', 'opted_out', 'notes']);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="pathlab_patients_export.csv"');
  res.send(csv);
});

router.post('/parse', upload.single('file'), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'Please attach a CSV or Excel (.xlsx/.xls) file.' });
  }
  try {
    const labProfile = getSetting('lab_profile');
    const result = parseSpreadsheetBuffer(req.file.buffer, labProfile?.defaultCountryCode || '+91');
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: `Could not parse spreadsheet: ${err.message}` });
  }
});

router.post('/import', upload.single('file'), (req, res) => {
  const labProfile = getSetting('lab_profile');
  const cc = labProfile?.defaultCountryCode || '+91';

  let rowsToImport = [];
  let invalidCount = 0;

  if (req.file) {
    const parsed = parseSpreadsheetBuffer(req.file.buffer, cc);
    rowsToImport = parsed.rows;
    invalidCount = parsed.invalidCount;
  } else if (Array.isArray(req.body?.rows)) {
    for (const r of req.body.rows) {
      const phone = normalizePhone(r.phone, cc);
      if (!phone) {
        invalidCount += 1;
        continue;
      }
      rowsToImport.push({
        name: String(r.name || 'Patient').trim(),
        phone,
        email: String(r.email || '').trim(),
        patient_id: String(r.patient_id || '').trim(),
        last_test: String(r.last_test || '').trim(),
        doctor_name: String(r.doctor_name || '').trim(),
        notes: String(r.notes || '').trim(),
        tags: Array.isArray(r.tags) ? r.tags : []
      });
    }
  } else {
    return res.status(400).json({ error: 'Provide a file or rows array to import.' });
  }

  const defaultTag = String(req.body?.defaultTag || '').trim();
  const now = new Date().toISOString();
  let inserted = 0;
  let updated = 0;

  const findByPhone = db.prepare('SELECT * FROM contacts WHERE phone = ?');
  const insertStmt = db.prepare(`
    INSERT INTO contacts (name, phone, email, tags, patient_id, last_test, doctor_name, notes, opted_out, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
  `);
  const updateStmt = db.prepare(`
    UPDATE contacts
    SET name = ?, email = ?, tags = ?, patient_id = ?, last_test = ?, doctor_name = ?, notes = ?, updated_at = ?
    WHERE id = ?
  `);

  const tx = db.transaction(() => {
    for (const item of rowsToImport) {
      const existing = findByPhone.get(item.phone);
      const incomingTags = [...(item.tags || [])];
      if (defaultTag && !incomingTags.includes(defaultTag)) {
        incomingTags.push(defaultTag);
      }

      if (existing) {
        let existingTags = [];
        try {
          existingTags = JSON.parse(existing.tags || '[]');
        } catch {
          existingTags = [];
        }
        const mergedTags = Array.from(new Set([...existingTags, ...incomingTags]));
        updateStmt.run(
          item.name && item.name !== 'Patient' ? item.name : existing.name,
          item.email || existing.email,
          JSON.stringify(mergedTags),
          item.patient_id || existing.patient_id,
          item.last_test || existing.last_test,
          item.doctor_name || existing.doctor_name,
          item.notes || existing.notes,
          now,
          existing.id
        );
        updated += 1;
      } else {
        insertStmt.run(
          item.name || 'Patient',
          item.phone,
          item.email || '',
          JSON.stringify(incomingTags),
          item.patient_id || '',
          item.last_test || '',
          item.doctor_name || '',
          item.notes || '',
          now,
          now
        );
        inserted += 1;
      }
    }
  });

  tx();
  logActivity('contacts', 'Imported patient spreadsheet', `${inserted} added, ${updated} updated, ${invalidCount} invalid skipped`);

  res.json({ inserted, updated, invalidCount, totalProcessed: rowsToImport.length });
});

router.post('/', (req, res) => {
  const labProfile = getSetting('lab_profile');
  const cc = labProfile?.defaultCountryCode || '+91';
  const { name, phone, email = '', tags = [], patient_id = '', last_test = '', doctor_name = '', notes = '', opted_out = false } = req.body || {};

  const normalized = normalizePhone(phone, cc);
  if (!normalized) {
    return res.status(400).json({ error: 'Please enter a valid 10-digit or international WhatsApp phone number.' });
  }
  if (!String(name || '').trim()) {
    return res.status(400).json({ error: 'Patient / Contact name is required.' });
  }

  const cleanTags = Array.isArray(tags)
    ? tags.map((t) => String(t).trim()).filter(Boolean)
    : String(tags || '')
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);

  const now = new Date().toISOString();
  const existing = db.prepare('SELECT id FROM contacts WHERE phone = ?').get(normalized);
  if (existing) {
    return res.status(409).json({ error: `A contact with number ${normalized} already exists.` });
  }

  const result = db.prepare(`
    INSERT INTO contacts (name, phone, email, tags, patient_id, last_test, doctor_name, notes, opted_out, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    String(name).trim(),
    normalized,
    String(email).trim(),
    JSON.stringify(cleanTags),
    String(patient_id).trim(),
    String(last_test).trim(),
    String(doctor_name).trim(),
    String(notes).trim(),
    opted_out ? 1 : 0,
    now,
    now
  );

  const created = db.prepare('SELECT * FROM contacts WHERE id = ?').get(result.lastInsertRowid);
  logActivity('contacts', `Added contact: ${created.name}`, created.phone);
  res.status(201).json(serializeContact(created));
});

router.put('/:id', (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM contacts WHERE id = ?').get(id);
  if (!existing) {
    return res.status(404).json({ error: 'Contact not found.' });
  }

  const labProfile = getSetting('lab_profile');
  const cc = labProfile?.defaultCountryCode || '+91';
  const body = req.body || {};

  const normalized = body.phone !== undefined ? normalizePhone(body.phone, cc) : existing.phone;
  if (!normalized) {
    return res.status(400).json({ error: 'Invalid phone number.' });
  }

  let cleanTags = existing.tags;
  if (body.tags !== undefined) {
    const arr = Array.isArray(body.tags)
      ? body.tags.map((t) => String(t).trim()).filter(Boolean)
      : String(body.tags || '')
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean);
    cleanTags = JSON.stringify(arr);
  }

  const now = new Date().toISOString();
  try {
    db.prepare(`
      UPDATE contacts
      SET name = ?, phone = ?, email = ?, tags = ?, patient_id = ?, last_test = ?, doctor_name = ?, notes = ?, opted_out = ?, updated_at = ?
      WHERE id = ?
    `).run(
      body.name !== undefined ? String(body.name).trim() : existing.name,
      normalized,
      body.email !== undefined ? String(body.email).trim() : existing.email,
      cleanTags,
      body.patient_id !== undefined ? String(body.patient_id).trim() : existing.patient_id,
      body.last_test !== undefined ? String(body.last_test).trim() : existing.last_test,
      body.doctor_name !== undefined ? String(body.doctor_name).trim() : existing.doctor_name,
      body.notes !== undefined ? String(body.notes).trim() : existing.notes,
      body.opted_out !== undefined ? (body.opted_out ? 1 : 0) : existing.opted_out,
      now,
      id
    );
  } catch (err) {
    return res.status(409).json({ error: err.message });
  }

  const updated = db.prepare('SELECT * FROM contacts WHERE id = ?').get(id);
  res.json(serializeContact(updated));
});

router.post('/bulk-tag', (req, res) => {
  const { ids = [], tag = '', action = 'add' } = req.body || {};
  const cleanTag = String(tag).trim();
  if (!cleanTag || !Array.isArray(ids) || !ids.length) {
    return res.status(400).json({ error: 'Provide contact IDs and a tag name.' });
  }

  const now = new Date().toISOString();
  const select = db.prepare('SELECT id, tags FROM contacts WHERE id = ?');
  const update = db.prepare('UPDATE contacts SET tags = ?, updated_at = ? WHERE id = ?');

  const tx = db.transaction(() => {
    for (const id of ids) {
      const row = select.get(Number(id));
      if (!row) continue;
      let tags = [];
      try {
        tags = JSON.parse(row.tags || '[]');
      } catch {
        tags = [];
      }
      if (action === 'remove') {
        tags = tags.filter((t) => t !== cleanTag);
      } else if (!tags.includes(cleanTag)) {
        tags.push(cleanTag);
      }
      update.run(JSON.stringify(tags), now, row.id);
    }
  });

  tx();
  res.json({ ok: true, count: ids.length });
});

router.delete('/:id', (req, res) => {
  const id = Number(req.params.id);
  const info = db.prepare('DELETE FROM contacts WHERE id = ?').run(id);
  if (!info.changes) {
    return res.status(404).json({ error: 'Contact not found.' });
  }
  res.json({ ok: true });
});

export default router;
