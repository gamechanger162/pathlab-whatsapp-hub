import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Send,
  Users,
  Upload,
  FileSpreadsheet,
  Sparkles,
  Paperclip,
  Clock,
  CheckCircle2,
  AlertTriangle,
  X,
  FlaskConical,
  Search
} from 'lucide-react';
import { api, PROVIDER_META } from '../api';
import WhatsAppPreview from '../components/WhatsAppPreview';

const VARIABLE_CHIPS = [
  { key: 'name', label: 'Patient Name' },
  { key: 'test_name', label: 'Test Name' },
  { key: 'sample_id', label: 'Sample ID' },
  { key: 'report_url', label: 'Report Link' },
  { key: 'doctor_name', label: 'Doctor' },
  { key: 'amount', label: 'Amount' },
  { key: 'lab_name', label: 'Lab Name' },
  { key: 'lab_phone', label: 'Lab Phone' }
];

export default function BulkMessenger({
  initialTemplate = null,
  initialTag = '',
  notify,
  onCampaignLaunched
}) {
  const [contacts, setContacts] = useState([]);
  const [tags, setTags] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [labProfile, setLabProfile] = useState({});
  const [whatsappConfig, setWhatsappConfig] = useState({ mode: 'simulator' });
  const [qrStatus, setQrStatus] = useState({ status: 'disconnected', phone: '' });

  // Audience state
  const [audienceType, setAudienceType] = useState(initialTag ? 'tags' : 'all');
  const [selectedTags, setSelectedTags] = useState(initialTag ? [initialTag] : []);
  const [selectedIds, setSelectedIds] = useState([]);
  const [contactSearch, setContactSearch] = useState('');
  const [manualText, setManualText] = useState('');
  const [csvRecipients, setCsvRecipients] = useState([]);
  const [csvMeta, setCsvMeta] = useState(null);
  const [alsoSaveCsvContacts, setAlsoSaveCsvContacts] = useState(false);

  // Composer state
  const [campaignName, setCampaignName] = useState(
    `Bulk Update — ${new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}`
  );
  const [selectedTemplateId, setSelectedTemplateId] = useState(initialTemplate?.id || '');
  const [messageTemplate, setMessageTemplate] = useState(
    initialTemplate?.body ||
      `Hello {{name}},\n\nGreetings from *{{lab_name}}*.\nYour diagnostic update for *{{test_name}}* is ready. Please call {{lab_phone}} for home collection or report queries.`
  );
  const [metaTemplateName, setMetaTemplateName] = useState(initialTemplate?.meta_template_name || '');
  const [metaLanguage, setMetaLanguage] = useState(initialTemplate?.meta_language || 'en');

  // Attachment state
  const [mediaUrl, setMediaUrl] = useState('');
  const [mediaType, setMediaType] = useState('');
  const [mediaFilename, setMediaFilename] = useState('');
  const [uploadingMedia, setUploadingMedia] = useState(false);

  // Delivery options
  const [delayMs, setDelayMs] = useState(350);
  const [appendOptOut, setAppendOptOut] = useState(true);
  const [isScheduled, setIsScheduled] = useState(false);
  const [scheduledAt, setScheduledAt] = useState('');

  // Preview & submit
  const [previewIndex, setPreviewIndex] = useState(0);
  const [sending, setSending] = useState(false);
  const [testingOne, setTestingOne] = useState(false);

  const textareaRef = useRef(null);

  useEffect(() => {
    Promise.all([
      api.get('/api/contacts'),
      api.get('/api/templates'),
      api.get('/api/settings')
    ])
      .then(([cData, tData, sData]) => {
        setContacts(cData.contacts || []);
        setTags(cData.tags || []);
        setTemplates(tData.templates || []);
        setLabProfile(sData.labProfile || {});
        const waCfg = sData.whatsappConfig || { mode: 'simulator' };
        setWhatsappConfig(waCfg);
        if (sData.qrStatus) setQrStatus(sData.qrStatus);
        if (waCfg.mode === 'whatsapp_qr') {
          setDelayMs(20000);
        }
      })
      .catch((err) => notify(err.message, 'error'));
  }, []);

  useEffect(() => {
    if (initialTag) {
      setAudienceType('tags');
      setSelectedTags([initialTag]);
    }
  }, [initialTag]);

  useEffect(() => {
    if (initialTemplate) {
      setSelectedTemplateId(initialTemplate.id || '');
      setMessageTemplate(initialTemplate.body || '');
      setMetaTemplateName(initialTemplate.meta_template_name || '');
      setMetaLanguage(initialTemplate.meta_language || 'en');
    }
  }, [initialTemplate]);

  // Parse manual text lines ("Name, 9810011223" or "9810011223")
  const parsedManualRecipients = useMemo(() => {
    const lines = manualText
      .split(/[\n;]+/)
      .map((l) => l.trim())
      .filter(Boolean);
    const out = [];
    for (const line of lines) {
      if (line.includes(',')) {
        const parts = line.split(',').map((p) => p.trim());
        const phoneCandidate = parts.find((p) => /\d{7,}/.test(p.replace(/\D/g, ''))) || parts[1] || '';
        const nameCandidate = parts.find((p) => p !== phoneCandidate) || 'Patient';
        if (phoneCandidate) out.push({ name: nameCandidate, phone: phoneCandidate });
      } else {
        // Also support multiple space/comma separated numbers on one line
        const tokens = line.split(/\s+/);
        if (tokens.length === 1) {
          out.push({ name: 'Patient', phone: tokens[0] });
        } else {
          const last = tokens[tokens.length - 1];
          if (/\d{7,}/.test(last.replace(/\D/g, ''))) {
            out.push({ name: tokens.slice(0, -1).join(' '), phone: last });
          } else {
            out.push({ name: 'Patient', phone: line });
          }
        }
      }
    }
    return out;
  }, [manualText]);

  // Compute resolved preview list
  const resolvedRecipients = useMemo(() => {
    if (audienceType === 'all') {
      return contacts.filter((c) => !c.opted_out);
    }
    if (audienceType === 'tags') {
      if (!selectedTags.length) return [];
      return contacts.filter(
        (c) => !c.opted_out && selectedTags.some((t) => c.tags.includes(t))
      );
    }
    if (audienceType === 'selected') {
      return contacts.filter((c) => !c.opted_out && selectedIds.includes(c.id));
    }
    if (audienceType === 'csv') {
      return csvRecipients;
    }
    if (audienceType === 'manual') {
      return parsedManualRecipients;
    }
    return [];
  }, [audienceType, contacts, selectedTags, selectedIds, csvRecipients, parsedManualRecipients]);

  const skippedOptedOutCount = useMemo(() => {
    if (audienceType === 'all') return contacts.filter((c) => c.opted_out).length;
    if (audienceType === 'tags') {
      return contacts.filter((c) => c.opted_out && selectedTags.some((t) => c.tags.includes(t))).length;
    }
    if (audienceType === 'selected') {
      return contacts.filter((c) => c.opted_out && selectedIds.includes(c.id)).length;
    }
    return 0;
  }, [audienceType, contacts, selectedTags, selectedIds]);

  useEffect(() => {
    if (previewIndex >= resolvedRecipients.length) {
      setPreviewIndex(0);
    }
  }, [resolvedRecipients.length, previewIndex]);

  function handleSelectTemplate(tplId) {
    setSelectedTemplateId(tplId);
    const found = templates.find((t) => String(t.id) === String(tplId));
    if (found) {
      setMessageTemplate(found.body);
      setMetaTemplateName(found.meta_template_name || '');
      setMetaLanguage(found.meta_language || 'en');
    }
  }

  function insertVariable(varKey) {
    const token = `{{${varKey}}}`;
    const el = textareaRef.current;
    if (!el) {
      setMessageTemplate((prev) => `${prev}${token}`);
      return;
    }
    const start = el.selectionStart || 0;
    const end = el.selectionEnd || 0;
    const next = messageTemplate.slice(0, start) + token + messageTemplate.slice(end);
    setMessageTemplate(next);
    setTimeout(() => {
      el.focus();
      el.setSelectionRange(start + token.length, start + token.length);
    }, 10);
  }

  async function handleCsvUpload(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    const fd = new FormData();
    fd.append('file', file);
    try {
      const res = await api.upload('/api/contacts/parse', fd);
      setCsvRecipients(res.rows || []);
      setCsvMeta({ filename: file.name, valid: res.rows.length, invalid: res.invalidCount });
      notify(`Loaded ${res.rows.length} valid recipients from ${file.name}`);
    } catch (err) {
      notify(err.message, 'error');
    }
    e.target.value = '';
  }

  async function handleMediaUpload(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingMedia(true);
    const fd = new FormData();
    fd.append('file', file);
    try {
      const mediaRes = await api.upload('/api/campaigns/upload-media', fd);
      setMediaUrl(mediaRes.mediaUrl);
      setMediaType(mediaRes.mediaType);
      setMediaFilename(mediaRes.mediaFilename);
      notify(`Attached ${mediaRes.mediaFilename}`);
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setUploadingMedia(false);
      e.target.value = '';
    }
  }

  async function handleSendTest() {
    const testPhone = labProfile?.testPhone;
    if (!testPhone) {
      notify('Set a Test Phone number in Settings first.', 'error');
      return;
    }
    setTestingOne(true);
    try {
      const sample = resolvedRecipients[previewIndex] || {};
      const rendered = messageTemplate
        .replace(/\{\{\s*name\s*\}\}/g, sample.name || 'Test Patient')
        .replace(/\{\{\s*lab_name\s*\}\}/g, labProfile?.labName || 'Path Lab')
        .replace(/\{\{\s*lab_phone\s*\}\}/g, labProfile?.labPhone || '');
      const res = await api.post('/api/settings/send-test', {
        phone: testPhone,
        message: rendered,
        mediaUrl,
        mediaType,
        mediaFilename,
        metaTemplateName,
        metaLanguage
      });
      if (res.ok) {
        if (res.webUrl) {
          window.open(res.webUrl, '_blank', 'noopener,noreferrer');
        }
        notify(`Test message dispatched to ${testPhone}`);
      } else {
        notify(res.error || 'Test send failed', 'error');
      }
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setTestingOne(false);
    }
  }

  async function handleLaunchCampaign(e) {
    e.preventDefault();
    if (resolvedRecipients.length === 0) {
      notify('Select or upload at least 1 valid recipient.', 'error');
      return;
    }
    if (!messageTemplate.trim()) {
      notify('Please write a WhatsApp message.', 'error');
      return;
    }
    if (isScheduled && !scheduledAt) {
      notify('Pick a date & time to schedule this campaign.', 'error');
      return;
    }

    setSending(true);
    try {
      if (audienceType === 'csv' && alsoSaveCsvContacts && csvRecipients.length > 0) {
        await api.post('/api/contacts/import', { rows: csvRecipients });
      }

      const payload = {
        name: campaignName.trim() || `Campaign ${new Date().toLocaleString()}`,
        templateId: selectedTemplateId || null,
        messageTemplate,
        mediaUrl,
        mediaType,
        mediaFilename,
        metaTemplateName,
        metaLanguage,
        delayMs: Number(delayMs),
        appendOptOut,
        scheduledAt: isScheduled ? new Date(scheduledAt).toISOString() : null,
        audienceType,
        tags: selectedTags,
        contactIds: selectedIds,
        customRecipients:
          audienceType === 'csv'
            ? csvRecipients
            : audienceType === 'manual'
            ? parsedManualRecipients
            : []
      };

      const res = await api.post('/api/campaigns', payload);
      notify(
        isScheduled
          ? `Campaign scheduled for ${new Date(scheduledAt).toLocaleString()}`
          : `Bulk campaign started for ${res.campaign.total_count} recipients!`
      );
      onCampaignLaunched?.(res.campaign.id);
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setSending(false);
    }
  }

  const provider = PROVIDER_META[whatsappConfig?.mode || 'simulator'] || PROVIDER_META.simulator;

  const filteredPickerContacts = contacts.filter((c) => {
    const q = contactSearch.trim().toLowerCase();
    if (!q) return true;
    return `${c.name} ${c.phone} ${c.patient_id} ${c.last_test}`.toLowerCase().includes(q);
  });

  return (
    <form onSubmit={handleLaunchCampaign} className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Send Bulk WhatsApp Campaign</h1>
          <p className="text-sm text-slate-500">
            Simple 3-step broadcast to patients, health checkup leads, or referring doctors.
          </p>
        </div>
        <span className={`self-start inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border ${provider.badgeClass}`}>
          {provider.label}
        </span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Composer Column */}
        <div className="lg:col-span-7 space-y-5">
          {/* STEP 1: Audience */}
          <div className="card p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <span className="w-7 h-7 rounded-full bg-clinical-600 text-white text-xs font-bold flex items-center justify-center">
                  1
                </span>
                <h2 className="text-base font-bold text-slate-900">Choose Recipients</h2>
              </div>
              <span className="text-xs font-semibold text-clinical-700 bg-clinical-50 px-2.5 py-1 rounded-full">
                {resolvedRecipients.length} ready to send
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              {[
                { id: 'all', label: 'All Patients' },
                { id: 'tags', label: 'By Group/Tag' },
                { id: 'selected', label: 'Pick People' },
                { id: 'csv', label: 'Excel / CSV' },
                { id: 'manual', label: 'Paste Numbers' }
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setAudienceType(tab.id)}
                  className={`px-3 py-2 rounded-xl text-xs font-semibold border transition ${
                    audienceType === tab.id
                      ? 'bg-clinical-600 text-white border-clinical-600 shadow-sm'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {audienceType === 'all' && (
              <div className="rounded-xl bg-slate-50 p-3.5 text-sm text-slate-700 flex items-center justify-between">
                <span>
                  Targeting <strong>{resolvedRecipients.length}</strong> active patients in your directory.
                </span>
                {skippedOptedOutCount > 0 && (
                  <span className="text-xs text-amber-700 font-medium">
                    {skippedOptedOutCount} DND/opted-out excluded
                  </span>
                )}
              </div>
            )}

            {audienceType === 'tags' && (
              <div className="space-y-2">
                <p className="text-xs text-slate-500">Select one or more patient tags:</p>
                <div className="flex flex-wrap gap-2">
                  {tags.map((t) => {
                    const active = selectedTags.includes(t.name);
                    return (
                      <button
                        key={t.name}
                        type="button"
                        onClick={() =>
                          setSelectedTags((prev) =>
                            prev.includes(t.name) ? prev.filter((x) => x !== t.name) : [...prev, t.name]
                          )
                        }
                        className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition ${
                          active
                            ? 'bg-clinical-600 text-white border-clinical-600'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {t.name} ({t.count})
                      </button>
                    );
                  })}
                  {tags.length === 0 && (
                    <p className="text-xs text-slate-400">No tags found yet. Add tags in Patient Directory.</p>
                  )}
                </div>
              </div>
            )}

            {audienceType === 'selected' && (
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={contactSearch}
                      onChange={(e) => setContactSearch(e.target.value)}
                      placeholder="Search patient name, phone, test..."
                      className="input-field pl-9 py-2 text-xs"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedIds(filteredPickerContacts.filter((c) => !c.opted_out).map((c) => c.id))}
                    className="btn-secondary text-xs py-2 px-3"
                  >
                    Select All
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedIds([])}
                    className="btn-secondary text-xs py-2 px-3"
                  >
                    Clear
                  </button>
                </div>
                <div className="max-h-48 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100">
                  {filteredPickerContacts.map((c) => {
                    const checked = selectedIds.includes(c.id);
                    return (
                      <label
                        key={c.id}
                        className={`flex items-center justify-between px-3 py-2 text-xs cursor-pointer hover:bg-slate-50 ${
                          c.opted_out ? 'opacity-50' : ''
                        }`}
                      >
                        <div className="flex items-center gap-2.5">
                          <input
                            type="checkbox"
                            disabled={c.opted_out}
                            checked={checked}
                            onChange={() =>
                              setSelectedIds((prev) =>
                                prev.includes(c.id) ? prev.filter((id) => id !== c.id) : [...prev, c.id]
                              )
                            }
                            className="rounded border-slate-300 text-clinical-600 focus:ring-clinical-500"
                          />
                          <div>
                            <span className="font-semibold text-slate-800">{c.name}</span>
                            <span className="text-slate-500 ml-2">{c.phone}</span>
                          </div>
                        </div>
                        <span className="text-slate-400 truncate max-w-[140px]">
                          {c.opted_out ? 'Opted Out' : c.last_test}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}

            {audienceType === 'csv' && (
              <div className="space-y-3">
                <label className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-clinical-300 bg-clinical-50/40 p-5 cursor-pointer hover:bg-clinical-50 transition">
                  <FileSpreadsheet className="w-7 h-7 text-clinical-600 mb-1.5" />
                  <span className="text-sm font-semibold text-slate-800">
                    Click to upload Excel (.xlsx/.xls) or CSV file
                  </span>
                  <span className="text-xs text-slate-500 mt-0.5">
                    Auto-reads columns: name, phone, test_name, sample_id, report_url, amount
                  </span>
                  <input type="file" accept=".csv,.xlsx,.xls" onChange={handleCsvUpload} className="hidden" />
                </label>

                {csvMeta && (
                  <div className="flex flex-wrap items-center justify-between gap-2 bg-emerald-50 border border-emerald-200 rounded-xl px-3.5 py-2.5 text-xs">
                    <span className="font-semibold text-emerald-900">
                      {csvMeta.filename}: {csvMeta.valid} valid numbers ({csvMeta.invalid} invalid skipped)
                    </span>
                    <label className="flex items-center gap-1.5 text-emerald-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={alsoSaveCsvContacts}
                        onChange={(e) => setAlsoSaveCsvContacts(e.target.checked)}
                        className="rounded border-emerald-400 text-clinical-600"
                      />
                      Save contacts to directory
                    </label>
                  </div>
                )}
              </div>
            )}

            {audienceType === 'manual' && (
              <div className="space-y-2">
                <textarea
                  rows={4}
                  value={manualText}
                  onChange={(e) => setManualText(e.target.value)}
                  placeholder={`Paste phone numbers (one per line or Name, Number):\nRajesh Sharma, 9810011223\nPriya Nair, +919810011224\n9810011225`}
                  className="input-field font-mono text-xs"
                />
                <p className="text-xs text-slate-500">
                  Detected <strong>{parsedManualRecipients.length}</strong> recipient(s). 10-digit numbers automatically get country code {labProfile.defaultCountryCode || '+91'}.
                </p>
              </div>
            )}
          </div>

          {/* STEP 2: Message Composer */}
          <div className="card p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <span className="w-7 h-7 rounded-full bg-clinical-600 text-white text-xs font-bold flex items-center justify-center">
                  2
                </span>
                <h2 className="text-base font-bold text-slate-900">Write or Pick Template</h2>
              </div>

              <select
                value={selectedTemplateId}
                onChange={(e) => handleSelectTemplate(e.target.value)}
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 focus:outline-none focus:border-clinical-500 max-w-[230px]"
              >
                <option value="">-- Load Path Lab Template --</option>
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    [{t.category}] {t.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <textarea
                ref={textareaRef}
                rows={7}
                value={messageTemplate}
                onChange={(e) => setMessageTemplate(e.target.value)}
                placeholder="Write your WhatsApp message here... Use *bold* and _italics_."
                className="input-field leading-relaxed"
              />
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-semibold text-slate-500 mr-1 inline-flex items-center gap-1">
                  <Sparkles className="w-3 h-3 text-clinical-600" /> Insert Variable:
                </span>
                {VARIABLE_CHIPS.map((v) => (
                  <button
                    key={v.key}
                    type="button"
                    onClick={() => insertVariable(v.key)}
                    className="px-2 py-1 rounded-lg bg-clinical-50 text-clinical-800 border border-clinical-200/70 text-[11px] font-semibold hover:bg-clinical-100 transition"
                  >
                    + {v.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Optional Attachment */}
            <div className="pt-2 border-t border-slate-100 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5">
                  <Paperclip className="w-3.5 h-3.5 text-slate-500" />
                  Optional PDF / Brochure Image Attachment
                </span>
                <label className="btn-secondary text-xs py-1.5 px-3 cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  {uploadingMedia ? 'Uploading...' : 'Attach File'}
                  <input
                    type="file"
                    accept=".pdf,.png,.jpg,.jpeg,.webp"
                    onChange={handleMediaUpload}
                    className="hidden"
                  />
                </label>
              </div>
              {mediaUrl && (
                <div className="flex items-center justify-between bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs">
                  <span className="truncate font-medium text-slate-700">
                    Attached ({mediaType}): {mediaFilename || mediaUrl}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setMediaUrl('');
                      setMediaType('');
                      setMediaFilename('');
                    }}
                    className="text-slate-400 hover:text-rose-600 ml-2"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>

            {whatsappConfig?.mode === 'meta_cloud' && (
              <div className="rounded-xl bg-emerald-50/70 border border-emerald-200 p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-emerald-900 mb-1">
                    Meta Approved Template Name (for business-initiated bulk)
                  </label>
                  <input
                    type="text"
                    value={metaTemplateName}
                    onChange={(e) => setMetaTemplateName(e.target.value)}
                    placeholder="e.g. lab_report_ready"
                    className="input-field py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-emerald-900 mb-1">
                    Template Language Code
                  </label>
                  <input
                    type="text"
                    value={metaLanguage}
                    onChange={(e) => setMetaLanguage(e.target.value)}
                    placeholder="en or en_US"
                    className="input-field py-1.5 text-xs"
                  />
                </div>
              </div>
            )}
          </div>

          {/* STEP 3: Delivery Options */}
          <div className="card p-5 space-y-4">
            <div className="flex items-center gap-2.5">
              <span className="w-7 h-7 rounded-full bg-clinical-600 text-white text-xs font-bold flex items-center justify-center">
                3
              </span>
              <h2 className="text-base font-bold text-slate-900">Campaign Name & Safety Pace</h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Campaign Title</label>
                <input
                  type="text"
                  value={campaignName}
                  onChange={(e) => setCampaignName(e.target.value)}
                  className="input-field"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Sending Speed (Anti-Spam Delay)
                </label>
                <select
                  value={delayMs}
                  onChange={(e) => setDelayMs(Number(e.target.value))}
                  className="input-field"
                >
                  <option value={200}>Fast (~5 msgs/sec • API/Simulator)</option>
                  <option value={1000}>Balanced (1 sec gap • API)</option>
                  <option value={3000}>Safe API Pace (3 sec gap)</option>
                  <option value={6000}>Gentle API Pace (6 sec gap)</option>
                  <option value={15000}>QR Safe Slow (15 sec ± jitter)</option>
                  <option value={20000}>QR Recommended (20 sec ± jitter • ~16–24s)</option>
                  <option value={30000}>QR Extra Safe (30 sec ± jitter • ~24–36s)</option>
                </select>
                {whatsappConfig?.mode === 'whatsapp_qr' && delayMs < 15000 && (
                  <p className="text-[11px] text-amber-700 mt-1 font-medium">
                    Recommended: use 15–30s delay for QR-linked numbers to reduce ban risk.
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={appendOptOut}
                  onChange={(e) => setAppendOptOut(e.target.checked)}
                  className="rounded border-slate-300 text-clinical-600"
                />
                Include opt-out line ("{labProfile?.optOutFooter || 'Reply STOP to opt out'}")
              </label>

              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isScheduled}
                  onChange={(e) => setIsScheduled(e.target.checked)}
                  className="rounded border-slate-300 text-clinical-600"
                />
                <Clock className="w-3.5 h-3.5 text-slate-500" />
                Schedule for later
              </label>
            </div>

            {isScheduled && (
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Schedule Date & Time
                </label>
                <input
                  type="datetime-local"
                  value={scheduledAt}
                  onChange={(e) => setScheduledAt(e.target.value)}
                  className="input-field max-w-xs"
                />
              </div>
            )}
          </div>
        </div>

        {/* Sticky Preview & Send Column */}
        <div className="lg:col-span-5 lg:sticky lg:top-6 space-y-4">
          <WhatsAppPreview
            labProfile={labProfile}
            messageTemplate={messageTemplate}
            recipients={resolvedRecipients}
            previewIndex={previewIndex}
            onChangeIndex={setPreviewIndex}
            mediaUrl={mediaUrl}
            mediaType={mediaType}
            mediaFilename={mediaFilename}
            appendOptOut={appendOptOut}
          />

          <div className="card p-5 space-y-3">
            <div className="flex items-center justify-between text-xs text-slate-600">
              <span>Recipients in Queue</span>
              <span className="font-bold text-slate-900">{resolvedRecipients.length}</span>
            </div>
            <div className="flex items-center justify-between text-xs text-slate-600">
              <span>Sending Engine</span>
              <span className="font-semibold text-slate-900">{provider.label}</span>
            </div>

            {whatsappConfig?.mode === 'simulator' && (
              <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-[11px] text-amber-800 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                <span>
                  Running in <strong>Safe Simulator</strong> mode. Switch to WhatsApp QR Login, Meta Cloud API, or BSP Gateway in Settings when ready to message real patients.
                </span>
              </div>
            )}

            {whatsappConfig?.mode === 'whatsapp_qr' && (
              <div
                className={`rounded-xl border px-3 py-2 text-[11px] flex items-start gap-2 ${
                  qrStatus.status === 'connected'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-rose-50 border-rose-200 text-rose-900'
                }`}
              >
                {qrStatus.status === 'connected' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                )}
                <span>
                  {qrStatus.status === 'connected' ? (
                    <>
                      Linked as <strong>{qrStatus.phone || 'Active WhatsApp'}</strong>. Messages will auto-send at ~{Math.round(delayMs / 1000)}s safe pace.
                    </>
                  ) : (
                    <>
                      WhatsApp QR device is <strong>not connected</strong> yet. Open <strong>Settings → WhatsApp QR Login</strong> and scan the QR code first.
                    </>
                  )}
                </span>
              </div>
            )}

            <div className="pt-1 flex flex-col gap-2.5">
              <button
                type="submit"
                disabled={sending || resolvedRecipients.length === 0}
                className="btn-whatsapp w-full py-3.5 text-sm"
              >
                <Send className="w-4 h-4" />
                {sending
                  ? 'Launching Campaign...'
                  : isScheduled
                  ? `Schedule Campaign (${resolvedRecipients.length})`
                  : `Send Bulk WhatsApp (${resolvedRecipients.length})`}
              </button>

              <button
                type="button"
                onClick={handleSendTest}
                disabled={testingOne}
                className="btn-secondary w-full text-xs"
              >
                <FlaskConical className="w-3.5 h-3.5 text-clinical-600" />
                {testingOne
                  ? 'Sending Test...'
                  : `Send 1 Test Message to ${labProfile?.testPhone || 'My Phone'}`}
              </button>
            </div>
          </div>
        </div>
      </div>
    </form>
  );
}
