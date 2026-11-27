import React, { useEffect, useState } from 'react';
import {
  Search,
  UserPlus,
  Upload,
  Download,
  Tag,
  Trash2,
  Edit3,
  Ban,
  CheckCircle2,
  X
} from 'lucide-react';
import { api } from '../api';

export default function Contacts({ notify }) {
  const [contacts, setContacts] = useState([]);
  const [tags, setTags] = useState([]);
  const [summary, setSummary] = useState({ total: 0, active: 0, optedOut: 0 });
  const [search, setSearch] = useState('');
  const [activeTag, setActiveTag] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [selectedIds, setSelectedIds] = useState([]);

  // Modals
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingContact, setEditingContact] = useState(null);
  const [showImportModal, setShowImportModal] = useState(false);
  const [importPreview, setImportPreview] = useState(null);
  const [importDefaultTag, setImportDefaultTag] = useState('');
  const [bulkTagName, setBulkTagName] = useState('');

  const [form, setForm] = useState({
    name: '',
    phone: '',
    patient_id: '',
    last_test: '',
    doctor_name: '',
    tags: '',
    notes: ''
  });

  async function loadContacts() {
    try {
      const qs = new URLSearchParams({ search, tag: activeTag, status: statusFilter });
      const res = await api.get(`/api/contacts?${qs.toString()}`);
      setContacts(res.contacts || []);
      setTags(res.tags || []);
      setSummary(res.summary || { total: 0, active: 0, optedOut: 0 });
    } catch (err) {
      notify(err.message, 'error');
    }
  }

  useEffect(() => {
    loadContacts();
  }, [search, activeTag, statusFilter]);

  function openNewModal() {
    setEditingContact(null);
    setForm({ name: '', phone: '', patient_id: '', last_test: '', doctor_name: '', tags: '', notes: '' });
    setShowAddModal(true);
  }

  function openEditModal(c) {
    setEditingContact(c);
    setForm({
      name: c.name,
      phone: c.phone,
      patient_id: c.patient_id || '',
      last_test: c.last_test || '',
      doctor_name: c.doctor_name || '',
      tags: (c.tags || []).join(', '),
      notes: c.notes || ''
    });
    setShowAddModal(true);
  }

  async function handleSaveContact(e) {
    e.preventDefault();
    try {
      if (editingContact) {
        await api.put(`/api/contacts/${editingContact.id}`, form);
        notify('Patient updated');
      } else {
        await api.post('/api/contacts', form);
        notify('Patient added to directory');
      }
      setShowAddModal(false);
      loadContacts();
    } catch (err) {
      notify(err.message, 'error');
    }
  }

  async function handleToggleOptOut(c) {
    try {
      await api.put(`/api/contacts/${c.id}`, { opted_out: !c.opted_out });
      notify(c.opted_out ? `${c.name} re-enabled for WhatsApp` : `${c.name} marked as DND / Opted-out`);
      loadContacts();
    } catch (err) {
      notify(err.message, 'error');
    }
  }

  async function handleDelete(id) {
    try {
      await api.del(`/api/contacts/${id}`);
      notify('Patient deleted');
      setSelectedIds((prev) => prev.filter((x) => x !== id));
      loadContacts();
    } catch (err) {
      notify(err.message, 'error');
    }
  }

  async function handleParseImportFile(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    const fd = new FormData();
    fd.append('file', file);
    try {
      const parsed = await api.upload('/api/contacts/parse', fd);
      setImportPreview({ filename: file.name, ...parsed });
    } catch (err) {
      notify(err.message, 'error');
    }
    e.target.value = '';
  }

  async function handleConfirmImport() {
    if (!importPreview?.rows?.length) return;
    try {
      const res = await api.post('/api/contacts/import', {
        rows: importPreview.rows,
        defaultTag: importDefaultTag
      });
      notify(`Imported! ${res.inserted} new, ${res.updated} updated.`);
      setShowImportModal(false);
      setImportPreview(null);
      setImportDefaultTag('');
      loadContacts();
    } catch (err) {
      notify(err.message, 'error');
    }
  }

  async function handleBulkTag() {
    if (!bulkTagName.trim() || !selectedIds.length) return;
    try {
      await api.post('/api/contacts/bulk-tag', {
        ids: selectedIds,
        tag: bulkTagName.trim(),
        action: 'add'
      });
      notify(`Added tag "${bulkTagName.trim()}" to ${selectedIds.length} contacts`);
      setBulkTagName('');
      loadContacts();
    } catch (err) {
      notify(err.message, 'error');
    }
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Patients & Groups Directory</h1>
          <p className="text-sm text-slate-500">
            {summary.total} total contacts • {summary.active} active • {summary.optedOut} opted-out (DND)
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a href="/api/contacts/export" className="btn-secondary text-xs">
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </a>
          <button
            type="button"
            onClick={() => {
              setImportPreview(null);
              setShowImportModal(true);
            }}
            className="btn-secondary text-xs"
          >
            <Upload className="w-3.5 h-3.5 text-clinical-600" />
            Import Excel / CSV
          </button>
          <button type="button" onClick={openNewModal} className="btn-primary text-xs">
            <UserPlus className="w-3.5 h-3.5" />
            Add Patient
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="card p-4 space-y-3">
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by patient name, phone, sample ID, test, or doctor..."
              className="input-field pl-9"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="input-field sm:w-44"
          >
            <option value="all">All Statuses</option>
            <option value="active">Active Only</option>
            <option value="opted_out">Opted-Out (DND)</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setActiveTag('')}
            className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition ${
              activeTag === '' ? 'bg-clinical-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            All Groups
          </button>
          {tags.map((t) => (
            <button
              key={t.name}
              type="button"
              onClick={() => setActiveTag(activeTag === t.name ? '' : t.name)}
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition ${
                activeTag === t.name
                  ? 'bg-clinical-600 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {t.name} ({t.count})
            </button>
          ))}
        </div>

        {selectedIds.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 bg-clinical-50 border border-clinical-200 rounded-xl px-3.5 py-2.5">
            <span className="text-xs font-semibold text-clinical-900">
              {selectedIds.length} patient(s) selected
            </span>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={bulkTagName}
                onChange={(e) => setBulkTagName(e.target.value)}
                placeholder="Tag name (e.g. Health Camp)"
                className="rounded-lg border border-clinical-200 bg-white px-2.5 py-1 text-xs"
              />
              <button type="button" onClick={handleBulkTag} className="btn-primary py-1 px-3 text-xs">
                <Tag className="w-3 h-3" /> Add Tag
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Contacts Table */}
      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-500 uppercase tracking-wider border-b border-slate-200">
              <tr>
                <th className="px-4 py-3 w-8">
                  <input
                    type="checkbox"
                    checked={contacts.length > 0 && selectedIds.length === contacts.length}
                    onChange={(e) =>
                      setSelectedIds(e.target.checked ? contacts.map((c) => c.id) : [])
                    }
                    className="rounded border-slate-300 text-clinical-600"
                  />
                </th>
                <th className="px-4 py-3">Patient / Contact</th>
                <th className="px-4 py-3">WhatsApp</th>
                <th className="px-4 py-3">Last Test / Sample ID</th>
                <th className="px-4 py-3">Groups / Tags</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {contacts.map((c) => (
                <tr key={c.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3">
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(c.id)}
                      onChange={() =>
                        setSelectedIds((prev) =>
                          prev.includes(c.id) ? prev.filter((x) => x !== c.id) : [...prev, c.id]
                        )
                      }
                      className="rounded border-slate-300 text-clinical-600"
                    />
                  </td>
                  <td className="px-4 py-3">
                    <p className="font-semibold text-slate-900">{c.name}</p>
                    {c.doctor_name && <p className="text-[11px] text-slate-500">Ref: {c.doctor_name}</p>}
                  </td>
                  <td className="px-4 py-3 font-mono text-slate-700">{c.phone}</td>
                  <td className="px-4 py-3">
                    <p className="text-slate-800">{c.last_test || '—'}</p>
                    {c.patient_id && <p className="text-[11px] text-slate-400">{c.patient_id}</p>}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1">
                      {(c.tags || []).map((t) => (
                        <span
                          key={t}
                          className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[11px] font-medium"
                        >
                          {t}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    {c.opted_out ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 font-semibold">
                        <Ban className="w-3 h-3" /> DND
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-semibold">
                        <CheckCircle2 className="w-3 h-3" /> Active
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap space-x-1">
                    <button
                      type="button"
                      onClick={() => handleToggleOptOut(c)}
                      className="px-2 py-1 rounded-lg text-[11px] font-semibold text-slate-600 hover:bg-slate-100"
                      title={c.opted_out ? 'Re-enable WhatsApp' : 'Mark Opted-Out (DND)'}
                    >
                      {c.opted_out ? 'Allow' : 'DND'}
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditModal(c)}
                      className="p-1.5 rounded-lg text-slate-500 hover:text-clinical-700 hover:bg-clinical-50"
                      title="Edit"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(c.id)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                      title="Delete"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
              {contacts.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                    No matching contacts found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit Contact Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-40 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4">
          <form onSubmit={handleSaveContact} className="card w-full max-w-lg p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900">
                {editingContact ? 'Edit Patient Contact' : 'Add New Patient'}
              </h2>
              <button type="button" onClick={() => setShowAddModal(false)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Full Name *</label>
                <input
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className="input-field"
                  placeholder="Rajesh Sharma"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">WhatsApp Phone *</label>
                <input
                  type="text"
                  required
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  className="input-field"
                  placeholder="9810011223 or +91..."
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Patient / Sample ID</label>
                <input
                  type="text"
                  value={form.patient_id}
                  onChange={(e) => setForm({ ...form, patient_id: e.target.value })}
                  className="input-field"
                  placeholder="LAB-1048"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Last / Current Test</label>
                <input
                  type="text"
                  value={form.last_test}
                  onChange={(e) => setForm({ ...form, last_test: e.target.value })}
                  className="input-field"
                  placeholder="CBC, Thyroid, HbA1c..."
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Referring Doctor</label>
                <input
                  type="text"
                  value={form.doctor_name}
                  onChange={(e) => setForm({ ...form, doctor_name: e.target.value })}
                  className="input-field"
                  placeholder="Dr. Verma"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Tags (comma separated)</label>
                <input
                  type="text"
                  value={form.tags}
                  onChange={(e) => setForm({ ...form, tags: e.target.value })}
                  className="input-field"
                  placeholder="Diabetes, VIP, Report Ready"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Notes</label>
              <input
                type="text"
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                className="input-field"
                placeholder="Optional note..."
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowAddModal(false)} className="btn-secondary">
                Cancel
              </button>
              <button type="submit" className="btn-primary">
                {editingContact ? 'Save Changes' : 'Add Patient'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Import Modal */}
      {showImportModal && (
        <div className="fixed inset-0 z-40 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="card w-full max-w-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-bold text-slate-900">Import Patients from Excel / CSV</h2>
                <p className="text-xs text-slate-500">
                  Existing numbers are updated & merged automatically without creating duplicates.
                </p>
              </div>
              <button type="button" onClick={() => setShowImportModal(false)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex items-center justify-between bg-slate-50 rounded-xl p-3 text-xs">
              <span className="text-slate-600">Need a clean starting spreadsheet?</span>
              <a href="/api/contacts/sample-csv" className="font-semibold text-clinical-700 hover:underline inline-flex items-center gap-1">
                <Download className="w-3.5 h-3.5" /> Download Sample CSV
              </a>
            </div>

            <label className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-clinical-300 bg-clinical-50/40 p-6 cursor-pointer hover:bg-clinical-50 transition">
              <Upload className="w-7 h-7 text-clinical-600 mb-2" />
              <span className="text-sm font-semibold text-slate-800">Choose .xlsx, .xls, or .csv file</span>
              <input type="file" accept=".csv,.xlsx,.xls" onChange={handleParseImportFile} className="hidden" />
            </label>

            {importPreview && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-emerald-700">
                    {importPreview.filename}: {importPreview.rows.length} valid • {importPreview.invalidCount} invalid skipped
                  </span>
                  <input
                    type="text"
                    value={importDefaultTag}
                    onChange={(e) => setImportDefaultTag(e.target.value)}
                    placeholder="Optional tag for all imported rows"
                    className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs w-60"
                  />
                </div>
                <div className="max-h-48 overflow-y-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-500">
                      <tr>
                        <th className="px-3 py-2">Name</th>
                        <th className="px-3 py-2">Normalized Phone</th>
                        <th className="px-3 py-2">Test</th>
                        <th className="px-3 py-2">Tags</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {importPreview.rows.slice(0, 20).map((r, i) => (
                        <tr key={i}>
                          <td className="px-3 py-1.5 font-medium">{r.name}</td>
                          <td className="px-3 py-1.5 font-mono">{r.phone}</td>
                          <td className="px-3 py-1.5">{r.last_test || '—'}</td>
                          <td className="px-3 py-1.5">{(r.tags || []).join(', ')}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowImportModal(false)} className="btn-secondary">
                Cancel
              </button>
              <button
                type="button"
                disabled={!importPreview?.rows?.length}
                onClick={handleConfirmImport}
                className="btn-primary"
              >
                Import {importPreview?.rows?.length || 0} Patients
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
