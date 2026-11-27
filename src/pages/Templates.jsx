import React, { useEffect, useState } from 'react';
import { Plus, Send, Edit3, Copy, Trash2, X, MessageSquareText } from 'lucide-react';
import { api } from '../api';

const CATEGORIES = [
  'All',
  'Reports',
  'Prep & Fasting',
  'Appointments',
  'Follow-ups',
  'Health Campaigns',
  'Billing',
  'Doctors',
  'Announcements',
  'Custom'
];

export default function Templates({ notify, onUseTemplate }) {
  const [templates, setTemplates] = useState([]);
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({
    name: '',
    category: 'Reports',
    body: '',
    meta_template_name: '',
    meta_language: 'en'
  });

  async function loadTemplates() {
    try {
      const res = await api.get('/api/templates');
      setTemplates(res.templates || []);
    } catch (err) {
      notify(err.message, 'error');
    }
  }

  useEffect(() => {
    loadTemplates();
  }, []);

  function openNew() {
    setEditing(null);
    setForm({
      name: '',
      category: 'Health Campaigns',
      body: 'Hello {{name}},\n\nGreetings from *{{lab_name}}*.\n',
      meta_template_name: '',
      meta_language: 'en'
    });
    setModalOpen(true);
  }

  function openEdit(tpl) {
    setEditing(tpl);
    setForm({
      name: tpl.name,
      category: tpl.category,
      body: tpl.body,
      meta_template_name: tpl.meta_template_name || '',
      meta_language: tpl.meta_language || 'en'
    });
    setModalOpen(true);
  }

  async function handleDuplicate(tpl) {
    try {
      await api.post('/api/templates', {
        name: `${tpl.name} (Copy)`,
        category: tpl.category,
        body: tpl.body,
        meta_template_name: tpl.meta_template_name,
        meta_language: tpl.meta_language
      });
      notify('Template duplicated');
      loadTemplates();
    } catch (err) {
      notify(err.message, 'error');
    }
  }

  async function handleSave(e) {
    e.preventDefault();
    try {
      if (editing) {
        await api.put(`/api/templates/${editing.id}`, form);
        notify('Template updated');
      } else {
        await api.post('/api/templates', form);
        notify('Template created');
      }
      setModalOpen(false);
      loadTemplates();
    } catch (err) {
      notify(err.message, 'error');
    }
  }

  async function handleDelete(id) {
    try {
      await api.del(`/api/templates/${id}`);
      notify('Template deleted');
      loadTemplates();
    } catch (err) {
      notify(err.message, 'error');
    }
  }

  const visible =
    categoryFilter === 'All'
      ? templates
      : templates.filter((t) => t.category === categoryFilter);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Path Lab Message Templates</h1>
          <p className="text-sm text-slate-500">
            Ready-to-send diagnostic templates with dynamic patient & test variables.
          </p>
        </div>
        <button type="button" onClick={openNew} className="btn-primary text-xs self-start">
          <Plus className="w-4 h-4" />
          New Template
        </button>
      </div>

      {/* Category Pills */}
      <div className="flex flex-wrap gap-1.5">
        {CATEGORIES.map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setCategoryFilter(cat)}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition ${
              categoryFilter === cat
                ? 'bg-clinical-600 text-white shadow-sm'
                : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {/* Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {visible.map((tpl) => (
          <div key={tpl.id} className="card p-5 flex flex-col justify-between gap-4">
            <div className="space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="inline-block px-2 py-0.5 rounded-md bg-clinical-50 text-clinical-700 text-[11px] font-semibold mb-1">
                    {tpl.category}
                  </span>
                  <h3 className="text-sm font-bold text-slate-900">{tpl.name}</h3>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => openEdit(tpl)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-clinical-700 hover:bg-clinical-50"
                    title="Edit"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDuplicate(tpl)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                    title="Duplicate"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(tpl.id)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                    title="Delete"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="rounded-xl bg-[#F2FBF8] border border-clinical-100 p-3 text-xs text-slate-700 whitespace-pre-wrap leading-relaxed max-h-40 overflow-y-auto">
                {tpl.body}
              </div>

              {tpl.variables?.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {tpl.variables.map((v) => (
                    <span
                      key={v}
                      className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-mono text-[10px]"
                    >
                      {`{{${v}}}`}
                    </span>
                  ))}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => onUseTemplate(tpl)}
              className="btn-primary w-full text-xs py-2"
            >
              <Send className="w-3.5 h-3.5" />
              Use in Bulk Messenger
            </button>
          </div>
        ))}
      </div>

      {visible.length === 0 && (
        <div className="card p-10 text-center text-sm text-slate-500">
          <MessageSquareText className="w-8 h-8 text-slate-300 mx-auto mb-2" />
          No templates in "{categoryFilter}". Click <strong>New Template</strong> to create one.
        </div>
      )}

      {/* Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-40 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4">
          <form onSubmit={handleSave} className="card w-full max-w-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900">
                {editing ? 'Edit Template' : 'Create New Template'}
              </h2>
              <button type="button" onClick={() => setModalOpen(false)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Template Name *</label>
                <input
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className="input-field"
                  placeholder="e.g. Monsoon Fever Offer"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Category</label>
                <select
                  value={form.category}
                  onChange={(e) => setForm({ ...form, category: e.target.value })}
                  className="input-field"
                >
                  {CATEGORIES.filter((c) => c !== 'All').map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Message Body * (supports {'{{name}}'}, {'{{test_name}}'}, {'{{sample_id}}'}, {'{{report_url}}'}, {'{{lab_name}}'}, {'{{lab_phone}}'})
              </label>
              <textarea
                rows={7}
                required
                value={form.body}
                onChange={(e) => setForm({ ...form, body: e.target.value })}
                className="input-field"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Meta Template Slug (optional)
                </label>
                <input
                  type="text"
                  value={form.meta_template_name}
                  onChange={(e) => setForm({ ...form, meta_template_name: e.target.value })}
                  className="input-field"
                  placeholder="lab_report_ready"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Meta Language Code
                </label>
                <input
                  type="text"
                  value={form.meta_language}
                  onChange={(e) => setForm({ ...form, meta_language: e.target.value })}
                  className="input-field"
                  placeholder="en"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setModalOpen(false)} className="btn-secondary">
                Cancel
              </button>
              <button type="submit" className="btn-primary">
                Save Template
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
