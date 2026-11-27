import React, { useEffect, useState } from 'react';
import {
  Upload,
  FileText,
  Send,
  Trash2,
  ExternalLink,
  CheckCircle2,
  AlertCircle,
  Sparkles
} from 'lucide-react';
import { api } from '../api';

export default function ReportDispatch({ notify, onCampaignLaunched }) {
  const [reports, setReports] = useState([]);
  const [contacts, setContacts] = useState([]);
  const [selectedIds, setSelectedIds] = useState([]);
  const [uploading, setUploading] = useState(false);
  const [dispatching, setDispatching] = useState(false);

  const [campaignName, setCampaignName] = useState(
    `Daily Report Dispatch — ${new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}`
  );
  const [attachPdfDirectly, setAttachPdfDirectly] = useState(true);
  const [delayMs, setDelayMs] = useState(500);
  const [providerMode, setProviderMode] = useState('simulator');
  const [messageTemplate, setMessageTemplate] = useState(
    `Hello {{name}},\n\nYour *{{test_name}}* report (Sample ID: *{{sample_id}}*) at *{{lab_name}}* is now ready! 📄\n\nDownload / View Report:\n{{report_url}}\n\nFor queries, call {{lab_phone}}.`
  );

  async function loadData() {
    try {
      const [repRes, conRes, tplRes, setRes] = await Promise.all([
        api.get('/api/reports'),
        api.get('/api/contacts'),
        api.get('/api/templates'),
        api.get('/api/settings')
      ]);
      const list = repRes.reports || [];
      setReports(list);
      setContacts(conRes.contacts || []);
      setSelectedIds(list.filter((r) => r.phone && !r.dispatched_campaign_id).map((r) => r.id));

      const mode = setRes?.whatsappConfig?.mode || 'simulator';
      setProviderMode(mode);
      if (mode === 'whatsapp_qr') setDelayMs(20000);

      const reportTpl = (tplRes.templates || []).find((t) => t.category === 'Reports');
      if (reportTpl) setMessageTemplate(reportTpl.body);
    } catch (err) {
      notify(err.message, 'error');
    }
  }

  useEffect(() => {
    loadData();
  }, []);

  async function handleUploadFiles(e) {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    setUploading(true);
    const fd = new FormData();
    for (const f of files) {
      fd.append('files', f);
    }
    try {
      const res = await api.upload('/api/reports/upload', fd);
      const uploaded = res.reports || [];
      setReports((prev) => [...uploaded, ...prev]);
      const matchedIds = uploaded.filter((r) => r.phone).map((r) => r.id);
      setSelectedIds((prev) => Array.from(new Set([...prev, ...matchedIds])));
      notify(
        `Uploaded ${uploaded.length} report(s). ${matchedIds.length} auto-matched to patient WhatsApp numbers!`
      );
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  }

  async function handleUpdateReport(id, patch) {
    try {
      const updated = await api.put(`/api/reports/${id}`, patch);
      setReports((prev) => prev.map((r) => (r.id === id ? updated : r)));
      if (updated.phone && !selectedIds.includes(id)) {
        setSelectedIds((prev) => [...prev, id]);
      }
    } catch (err) {
      notify(err.message, 'error');
    }
  }

  function handleSelectContactForReport(reportId, contactId) {
    const c = contacts.find((x) => String(x.id) === String(contactId));
    if (!c) return;
    handleUpdateReport(reportId, {
      contact_id: c.id,
      patient_name: c.name,
      phone: c.phone,
      sample_id: c.patient_id || undefined,
      test_name: c.last_test || undefined
    });
  }

  async function handleDeleteReport(id) {
    try {
      await api.del(`/api/reports/${id}`);
      setReports((prev) => prev.filter((r) => r.id !== id));
      setSelectedIds((prev) => prev.filter((x) => x !== id));
      notify('Report removed');
    } catch (err) {
      notify(err.message, 'error');
    }
  }

  async function handleDispatch() {
    const validSelected = reports
      .filter((r) => selectedIds.includes(r.id) && r.phone)
      .map((r) => r.id);

    if (!validSelected.length) {
      notify('Select at least one report that has a patient phone number.', 'error');
      return;
    }
    setDispatching(true);
    try {
      const res = await api.post('/api/reports/dispatch', {
        campaignName,
        reportIds: validSelected,
        messageTemplate,
        attachPdfDirectly,
        delayMs: Number(delayMs)
      });
      notify(`Dispatched ${res.count} lab report(s) on WhatsApp!`);
      onCampaignLaunched?.(res.campaignId);
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setDispatching(false);
    }
  }

  const readySelectedCount = reports.filter((r) => selectedIds.includes(r.id) && r.phone).length;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">PDF Report Dispatch Center</h1>
        <p className="text-sm text-slate-500">
          Upload multiple patient lab reports at once, auto-match by phone number or Sample ID, and send each patient their private report on WhatsApp.
        </p>
      </div>

      {/* Multi-PDF Dropzone */}
      <label className="card p-7 border-2 border-dashed border-clinical-300 bg-clinical-50/40 hover:bg-clinical-50 transition flex flex-col items-center justify-center text-center cursor-pointer">
        <div className="w-12 h-12 rounded-2xl bg-clinical-100 text-clinical-700 flex items-center justify-center mb-3">
          <Upload className="w-6 h-6" />
        </div>
        <p className="text-base font-bold text-slate-900">
          {uploading ? 'Uploading & matching reports...' : 'Upload Patient Lab Reports (PDF / Image)'}
        </p>
        <p className="text-xs text-slate-500 mt-1 max-w-lg">
          Pro Tip: Name files like <code className="bg-white px-1.5 py-0.5 rounded border">9810000001_CBC.pdf</code> or{' '}
          <code className="bg-white px-1.5 py-0.5 rounded border">LAB-1042_Thyroid.pdf</code> so the system matches each patient automatically!
        </p>
        <input
          type="file"
          multiple
          accept=".pdf,.png,.jpg,.jpeg"
          onChange={handleUploadFiles}
          className="hidden"
        />
      </label>

      {/* Reports Mapping Table */}
      <div className="card overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">Uploaded Reports ({reports.length})</h2>
            <p className="text-xs text-slate-500">
              {readySelectedCount} matched & selected for WhatsApp delivery
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSelectedIds(reports.filter((r) => r.phone).map((r) => r.id))}
              className="btn-secondary text-xs py-1.5 px-3"
            >
              Select All Matched
            </button>
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="btn-secondary text-xs py-1.5 px-3"
            >
              Deselect All
            </button>
          </div>
        </div>

        {reports.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            No lab reports uploaded yet. Drag or select PDF files above to get started.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 uppercase tracking-wider border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3 w-10">Send</th>
                  <th className="px-4 py-3">PDF File</th>
                  <th className="px-4 py-3">Assign Patient</th>
                  <th className="px-4 py-3">WhatsApp Number</th>
                  <th className="px-4 py-3">Test & Sample ID</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {reports.map((r) => {
                  const checked = selectedIds.includes(r.id);
                  return (
                    <tr key={r.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3">
                        <input
                          type="checkbox"
                          disabled={!r.phone}
                          checked={checked && Boolean(r.phone)}
                          onChange={() =>
                            setSelectedIds((prev) =>
                              prev.includes(r.id) ? prev.filter((x) => x !== r.id) : [...prev, r.id]
                            )
                          }
                          className="rounded border-slate-300 text-clinical-600"
                        />
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <FileText className="w-4 h-4 text-rose-500 shrink-0" />
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-800 truncate max-w-[180px]" title={r.original_name}>
                              {r.original_name}
                            </p>
                            <a
                              href={r.url}
                              target="_blank"
                              rel="noreferrer"
                              className="text-[11px] text-clinical-700 hover:underline inline-flex items-center gap-0.5"
                            >
                              Preview PDF <ExternalLink className="w-2.5 h-2.5" />
                            </a>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 space-y-1">
                        <select
                          value={r.contact_id || ''}
                          onChange={(e) => handleSelectContactForReport(r.id, e.target.value)}
                          className="rounded-lg border border-slate-200 px-2 py-1 text-xs w-44 bg-white"
                        >
                          <option value="">Quick pick patient...</option>
                          {contacts.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name} ({c.phone})
                            </option>
                          ))}
                        </select>
                        <input
                          type="text"
                          defaultValue={r.patient_name}
                          onBlur={(e) => {
                            if (e.target.value !== r.patient_name) {
                              handleUpdateReport(r.id, { patient_name: e.target.value });
                            }
                          }}
                          placeholder="Patient name"
                          className="block rounded-lg border border-slate-200 px-2 py-1 text-xs w-44"
                        />
                      </td>
                      <td className="px-4 py-3">
                        <input
                          type="text"
                          defaultValue={r.phone}
                          onBlur={(e) => {
                            if (e.target.value !== r.phone) {
                              handleUpdateReport(r.id, { phone: e.target.value });
                            }
                          }}
                          placeholder="+91..."
                          className={`rounded-lg border px-2.5 py-1.5 text-xs w-36 font-mono ${
                            r.phone ? 'border-slate-200' : 'border-amber-300 bg-amber-50'
                          }`}
                        />
                      </td>
                      <td className="px-4 py-3 space-y-1">
                        <input
                          type="text"
                          defaultValue={r.test_name}
                          onBlur={(e) => {
                            if (e.target.value !== r.test_name) {
                              handleUpdateReport(r.id, { test_name: e.target.value });
                            }
                          }}
                          placeholder="Test Name"
                          className="block rounded-lg border border-slate-200 px-2 py-1 text-xs w-40"
                        />
                        <input
                          type="text"
                          defaultValue={r.sample_id}
                          onBlur={(e) => {
                            if (e.target.value !== r.sample_id) {
                              handleUpdateReport(r.id, { sample_id: e.target.value });
                            }
                          }}
                          placeholder="Sample ID"
                          className="block rounded-lg border border-slate-200 px-2 py-1 text-xs w-40"
                        />
                      </td>
                      <td className="px-4 py-3">
                        {r.dispatched_campaign_id ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                            <CheckCircle2 className="w-3.5 h-3.5" /> Sent
                          </span>
                        ) : r.phone ? (
                          <span className="inline-flex items-center gap-1 text-clinical-700 font-semibold">
                            <Sparkles className="w-3.5 h-3.5" /> Ready
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-amber-700 font-semibold">
                            <AlertCircle className="w-3.5 h-3.5" /> Needs Phone
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => handleDeleteReport(r.id)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                          title="Delete report"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Dispatch Message Config */}
      {reports.length > 0 && (
        <div className="card p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <h2 className="text-base font-bold text-slate-900">Report WhatsApp Message</h2>
            <input
              type="text"
              value={campaignName}
              onChange={(e) => setCampaignName(e.target.value)}
              className="input-field sm:w-80 py-1.5 text-xs"
              placeholder="Dispatch batch title"
            />
          </div>

          <textarea
            rows={5}
            value={messageTemplate}
            onChange={(e) => setMessageTemplate(e.target.value)}
            className="input-field"
          />

          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-2">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={attachPdfDirectly}
                  onChange={(e) => setAttachPdfDirectly(e.target.checked)}
                  className="rounded border-slate-300 text-clinical-600"
                />
                Send PDF directly as WhatsApp Document attachment (supported in QR Login & Meta API)
              </label>

              <div className="flex items-center gap-2 text-xs">
                <span className="font-semibold text-slate-600">Sending Pace:</span>
                <select
                  value={delayMs}
                  onChange={(e) => setDelayMs(Number(e.target.value))}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs"
                >
                  <option value={500}>Fast (0.5s • API/Simulator)</option>
                  <option value={3000}>Safe API Pace (3s)</option>
                  <option value={15000}>QR Safe Slow (15s ± jitter)</option>
                  <option value={20000}>QR Recommended (20s ± jitter)</option>
                  <option value={30000}>QR Extra Safe (30s ± jitter)</option>
                </select>
                {providerMode === 'whatsapp_qr' && (
                  <span className="text-[11px] text-emerald-700 font-medium">QR Auto-Send Ready</span>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={handleDispatch}
              disabled={dispatching || readySelectedCount === 0}
              className="btn-whatsapp"
            >
              <Send className="w-4 h-4" />
              {dispatching ? 'Dispatching...' : `Send ${readySelectedCount} Report(s) on WhatsApp`}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
