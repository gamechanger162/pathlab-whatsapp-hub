import React, { useEffect, useState } from 'react';
import {
  Save,
  CheckCircle2,
  AlertCircle,
  FlaskConical,
  PlugZap,
  Building2,
  Send,
  QrCode,
  RefreshCw,
  LogOut,
  Smartphone,
  ShieldAlert
} from 'lucide-react';
import { api } from '../api';

const WEBHOOK_PRESETS = {
  aisensy: {
    label: 'AiSensy',
    url: 'https://backend.aisensy.com/campaign/t1/api/v2',
    headersJson: '{\n  "Content-Type": "application/json"\n}',
    payloadTemplateJson:
      '{\n  "apiKey": "YOUR_AISENSY_API_KEY",\n  "campaignName": "{{meta_template_name}}",\n  "destination": "{{phone_digits}}",\n  "userName": "{{name}}",\n  "templateParams": ["{{name}}"]\n}'
  },
  wati: {
    label: 'WATI',
    url: 'https://live-server-XXXX.wati.io/api/v1/sendSessionMessage/{{phone_digits}}',
    headersJson: '{\n  "Authorization": "Bearer YOUR_WATI_TOKEN"\n}',
    payloadTemplateJson: '{\n  "messageText": "{{message}}"\n}'
  },
  interakt: {
    label: 'Interakt',
    url: 'https://api.interakt.ai/v1/public/message/',
    headersJson: '{\n  "Authorization": "Basic YOUR_INTERAKT_BASE64_KEY",\n  "Content-Type": "application/json"\n}',
    payloadTemplateJson:
      '{\n  "fullPhoneNumber": "{{phone}}",\n  "type": "Text",\n  "data": {\n    "message": "{{message}}"\n  }\n}'
  },
  twilio: {
    label: 'Twilio WhatsApp',
    url: 'https://api.twilio.com/2010-04-01/Accounts/YOUR_SID/Messages.json',
    headersJson: '{\n  "Authorization": "Basic YOUR_BASE64_SID_AUTH"\n}',
    payloadTemplateJson:
      '{\n  "From": "whatsapp:+14155238886",\n  "To": "whatsapp:{{phone}}",\n  "Body": "{{message}}"\n}'
  },
  custom: {
    label: 'Custom HTTP POST',
    url: '',
    headersJson: '{\n  "Content-Type": "application/json",\n  "Authorization": "Bearer YOUR_API_KEY"\n}',
    payloadTemplateJson:
      '{\n  "to": "{{phone_digits}}",\n  "name": "{{name}}",\n  "message": "{{message}}",\n  "mediaUrl": "{{media_url}}"\n}'
  }
};

export default function Settings({ notify }) {
  const [labProfile, setLabProfile] = useState(null);
  const [whatsappConfig, setWhatsappConfig] = useState(null);
  const [savingLab, setSavingLab] = useState(false);
  const [savingWa, setSavingWa] = useState(false);
  const [testingConn, setTestingConn] = useState(false);
  const [testResult, setTestResult] = useState(null);
  const [sendingTestMsg, setSendingTestMsg] = useState(false);
  const [qrStatus, setQrStatus] = useState({ status: 'disconnected', qrDataUrl: '', phone: '', pushName: '' });
  const [qrBusy, setQrBusy] = useState(false);

  useEffect(() => {
    api
      .get('/api/settings')
      .then((res) => {
        setLabProfile(res.labProfile);
        setWhatsappConfig(res.whatsappConfig);
        if (res.qrStatus) setQrStatus(res.qrStatus);
      })
      .catch((err) => notify(err.message, 'error'));
  }, []);

  // Poll QR status while WhatsApp QR engine is selected or awaiting scan
  useEffect(() => {
    const active =
      whatsappConfig?.mode === 'whatsapp_qr' ||
      ['connecting', 'qr_ready'].includes(qrStatus.status);
    if (!active) return;

    const timer = setInterval(() => {
      api
        .get('/api/settings/qr/status')
        .then(setQrStatus)
        .catch(() => {});
    }, 2000);
    return () => clearInterval(timer);
  }, [whatsappConfig?.mode, qrStatus.status]);

  async function handleQrConnect(fresh = false) {
    setQrBusy(true);
    try {
      const nextCfg = { ...whatsappConfig, mode: 'whatsapp_qr' };
      setWhatsappConfig(nextCfg);
      await api.put('/api/settings/whatsapp', nextCfg);
      const st = await api.post('/api/settings/qr/connect', { fresh });
      setQrStatus(st);
      notify(fresh ? 'Generating fresh QR code...' : 'Starting WhatsApp QR connection...');
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setQrBusy(false);
    }
  }

  async function handleQrLogout() {
    setQrBusy(true);
    try {
      const st = await api.post('/api/settings/qr/disconnect', { logout: true });
      setQrStatus(st);
      notify('Logged out from WhatsApp QR session');
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setQrBusy(false);
    }
  }

  if (!labProfile || !whatsappConfig) {
    return <div className="card p-8 text-sm text-slate-500">Loading settings...</div>;
  }

  async function handleSaveLab(e) {
    e.preventDefault();
    setSavingLab(true);
    try {
      const res = await api.put('/api/settings/lab', labProfile);
      setLabProfile(res.labProfile);
      notify('Path Lab profile saved!');
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setSavingLab(false);
    }
  }

  async function handleSaveWhatsapp(e) {
    e.preventDefault();
    setSavingWa(true);
    try {
      const res = await api.put('/api/settings/whatsapp', whatsappConfig);
      setWhatsappConfig(res.whatsappConfig);
      notify(`Saved! Active sending engine: ${res.whatsappConfig.mode}`);
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setSavingWa(false);
    }
  }

  async function handleTestConnection() {
    setTestingConn(true);
    setTestResult(null);
    try {
      const res = await api.post('/api/settings/test-connection', { whatsappConfig });
      setTestResult(res);
    } catch (err) {
      setTestResult({ ok: false, error: err.message });
    } finally {
      setTestingConn(false);
    }
  }

  async function handleSendTestMessage() {
    setSendingTestMsg(true);
    try {
      const res = await api.post('/api/settings/send-test', {
        phone: labProfile.testPhone,
        whatsappConfig
      });
      if (res.ok) {
        if (res.webUrl) window.open(res.webUrl, '_blank', 'noopener,noreferrer');
        notify(`Test message sent to ${labProfile.testPhone}!`);
      } else {
        notify(res.error || 'Failed to send test message', 'error');
      }
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setSendingTestMsg(false);
    }
  }

  function applyWebhookPreset(presetKey) {
    const preset = WEBHOOK_PRESETS[presetKey];
    if (!preset) return;
    setWhatsappConfig((prev) => ({
      ...prev,
      webhook: {
        ...prev.webhook,
        preset: presetKey,
        url: preset.url || prev.webhook.url,
        headersJson: preset.headersJson,
        payloadTemplateJson: preset.payloadTemplateJson
      }
    }));
  }

  const modes = [
    {
      id: 'whatsapp_qr',
      title: 'WhatsApp QR Login (Auto)',
      desc: 'Scan QR once with your phone number & auto-send in background with 15–30s safe delays.'
    },
    {
      id: 'simulator',
      title: 'Safe Simulator (Demo Mode)',
      desc: 'Test bulk uploads, PDF matching & delivery logs safely with zero cost.'
    },
    {
      id: 'meta_cloud',
      title: 'Official Meta Cloud API',
      desc: 'Recommended for high-volume bulk. Official WhatsApp Business API with templates.'
    },
    {
      id: 'custom_webhook',
      title: 'BSP / Custom HTTP API',
      desc: 'Connect AiSensy, WATI, Interakt, Twilio, or any custom WhatsApp REST gateway.'
    },
    {
      id: 'web_queue',
      title: 'WhatsApp Web Queue (Manual)',
      desc: 'Opens personalized messages one by one in WhatsApp Web with 1-click send.'
    }
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Settings & WhatsApp Connection</h1>
        <p className="text-sm text-slate-500">
          Choose how your Path Lab sends bulk WhatsApp messages and customize your lab branding.
        </p>
      </div>

      {/* WhatsApp Provider Engine */}
      <form onSubmit={handleSaveWhatsapp} className="card p-6 space-y-5">
        <div className="flex items-center gap-2">
          <PlugZap className="w-5 h-5 text-clinical-600" />
          <h2 className="text-lg font-bold text-slate-900">1. WhatsApp Sending Engine</h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-3">
          {modes.map((m) => {
            const active = whatsappConfig.mode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => setWhatsappConfig({ ...whatsappConfig, mode: m.id })}
                className={`text-left rounded-2xl border p-4 transition ${
                  active
                    ? 'border-clinical-600 bg-clinical-50/70 ring-2 ring-clinical-500/20'
                    : 'border-slate-200 hover:border-slate-300 bg-white'
                }`}
              >
                <p className="text-sm font-bold text-slate-900">{m.title}</p>
                <p className="text-xs text-slate-500 mt-1 leading-relaxed">{m.desc}</p>
              </button>
            );
          })}
        </div>

        {/* Mode-specific config panels */}
        {whatsappConfig.mode === 'simulator' && (
          <div className="rounded-2xl bg-amber-50/70 border border-amber-200 p-4 space-y-3">
            <p className="text-xs font-semibold text-amber-900">
              Safe Simulator Settings
            </p>
            <div className="max-w-xs">
              <label className="block text-xs text-amber-800 mb-1">
                Simulated Random Failure Rate (%) — useful to test Retry Failed:
              </label>
              <input
                type="number"
                min={0}
                max={50}
                value={whatsappConfig.simulator?.simulateFailureRate || 0}
                onChange={(e) =>
                  setWhatsappConfig({
                    ...whatsappConfig,
                    simulator: { ...whatsappConfig.simulator, simulateFailureRate: Number(e.target.value) }
                  })
                }
                className="input-field bg-white"
              />
            </div>
          </div>
        )}

        {whatsappConfig.mode === 'meta_cloud' && (
          <div className="rounded-2xl bg-emerald-50/50 border border-emerald-200 p-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Phone Number ID *</label>
                <input
                  type="text"
                  value={whatsappConfig.meta?.phoneNumberId || ''}
                  onChange={(e) =>
                    setWhatsappConfig({
                      ...whatsappConfig,
                      meta: { ...whatsappConfig.meta, phoneNumberId: e.target.value }
                    })
                  }
                  placeholder="e.g. 482910384729102"
                  className="input-field bg-white font-mono text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  WhatsApp Business Account (WABA) ID
                </label>
                <input
                  type="text"
                  value={whatsappConfig.meta?.wabaId || ''}
                  onChange={(e) =>
                    setWhatsappConfig({
                      ...whatsappConfig,
                      meta: { ...whatsappConfig.meta, wabaId: e.target.value }
                    })
                  }
                  placeholder="Optional"
                  className="input-field bg-white font-mono text-xs"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Permanent System User Access Token *
                </label>
                <input
                  type="password"
                  value={whatsappConfig.meta?.accessToken || ''}
                  onChange={(e) =>
                    setWhatsappConfig({
                      ...whatsappConfig,
                      meta: { ...whatsappConfig.meta, accessToken: e.target.value }
                    })
                  }
                  placeholder="EAAG..."
                  className="input-field bg-white font-mono text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Graph API Version</label>
                <input
                  type="text"
                  value={whatsappConfig.meta?.apiVersion || 'v21.0'}
                  onChange={(e) =>
                    setWhatsappConfig({
                      ...whatsappConfig,
                      meta: { ...whatsappConfig.meta, apiVersion: e.target.value }
                    })
                  }
                  className="input-field bg-white font-mono text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Webhook Verify Token (for delivery & STOP opt-outs)
                </label>
                <input
                  type="text"
                  value={whatsappConfig.meta?.verifyToken || ''}
                  onChange={(e) =>
                    setWhatsappConfig({
                      ...whatsappConfig,
                      meta: { ...whatsappConfig.meta, verifyToken: e.target.value }
                    })
                  }
                  className="input-field bg-white font-mono text-xs"
                />
              </div>
            </div>
            <div className="text-xs text-emerald-900 bg-white/80 rounded-xl p-3 border border-emerald-200/70">
              <strong>Webhook Callback URL:</strong>{' '}
              <code>{`${labProfile.publicBaseUrl?.replace(/\/$/, '') || 'https://your-domain.com'}/api/webhook/whatsapp`}</code>
              <p className="text-[11px] text-slate-600 mt-1">
                Point Meta Webhooks here to receive live <em>Delivered / Read</em> ticks and automatically opt-out patients who reply <strong>STOP</strong>.
              </p>
            </div>
          </div>
        )}

        {whatsappConfig.mode === 'custom_webhook' && (
          <div className="rounded-2xl bg-sky-50/50 border border-sky-200 p-5 space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-slate-700">Quick Presets:</span>
              {Object.entries(WEBHOOK_PRESETS).map(([key, p]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => applyWebhookPreset(key)}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold border ${
                    whatsappConfig.webhook?.preset === key
                      ? 'bg-sky-600 text-white border-sky-600'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Gateway Endpoint URL *</label>
              <input
                type="url"
                value={whatsappConfig.webhook?.url || ''}
                onChange={(e) =>
                  setWhatsappConfig({
                    ...whatsappConfig,
                    webhook: { ...whatsappConfig.webhook, url: e.target.value }
                  })
                }
                placeholder="https://api.provider.com/v1/whatsapp/send"
                className="input-field bg-white font-mono text-xs"
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">HTTP Headers (JSON)</label>
                <textarea
                  rows={5}
                  value={whatsappConfig.webhook?.headersJson || ''}
                  onChange={(e) =>
                    setWhatsappConfig({
                      ...whatsappConfig,
                      webhook: { ...whatsappConfig.webhook, headersJson: e.target.value }
                    })
                  }
                  className="input-field bg-white font-mono text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  JSON Payload Template (placeholders: {'{{phone}}'}, {'{{phone_digits}}'}, {'{{name}}'}, {'{{message}}'}, {'{{media_url}}'})
                </label>
                <textarea
                  rows={5}
                  value={whatsappConfig.webhook?.payloadTemplateJson || ''}
                  onChange={(e) =>
                    setWhatsappConfig({
                      ...whatsappConfig,
                      webhook: { ...whatsappConfig.webhook, payloadTemplateJson: e.target.value }
                    })
                  }
                  className="input-field bg-white font-mono text-xs"
                />
              </div>
            </div>
          </div>
        )}

        {whatsappConfig.mode === 'web_queue' && (
          <div className="rounded-2xl bg-teal-50/60 border border-teal-200 p-4 text-xs text-teal-900">
            <strong>Zero-API Assisted Mode:</strong> No Business API or third-party fee needed. When you launch a bulk campaign, open the campaign log and click <strong>"Open in WhatsApp Web"</strong> for each patient with pre-filled personalized text, then click <strong>"Mark Sent & Next"</strong>.
          </div>
        )}

        {whatsappConfig.mode === 'whatsapp_qr' && (
          <div className="rounded-2xl bg-emerald-50/50 border border-emerald-200 p-5 space-y-4">
            <div className="flex flex-col md:flex-row gap-6 items-start">
              {/* QR Display Box */}
              <div className="w-full md:w-64 shrink-0 bg-white rounded-2xl border border-emerald-200 p-4 flex flex-col items-center justify-center text-center shadow-xs">
                {qrStatus.status === 'connected' ? (
                  <div className="py-6 space-y-2">
                    <div className="w-14 h-14 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto">
                      <Smartphone className="w-7 h-7" />
                    </div>
                    <p className="text-sm font-bold text-emerald-900">WhatsApp Linked!</p>
                    <p className="text-xs font-mono font-semibold text-slate-700">
                      {qrStatus.phone || 'Connected'}
                    </p>
                    {qrStatus.pushName && (
                      <p className="text-[11px] text-slate-500">{qrStatus.pushName}</p>
                    )}
                  </div>
                ) : qrStatus.qrDataUrl ? (
                  <div className="space-y-2">
                    <img
                      src={qrStatus.qrDataUrl}
                      alt="WhatsApp Login QR Code"
                      className="w-52 h-52 mx-auto rounded-xl border border-slate-100"
                    />
                    <p className="text-[11px] font-semibold text-emerald-800">
                      Scan now with WhatsApp on your phone
                    </p>
                  </div>
                ) : (
                  <div className="py-8 space-y-2 text-slate-500">
                    <QrCode className="w-12 h-12 mx-auto text-slate-300" />
                    <p className="text-xs font-medium">
                      {qrStatus.status === 'connecting'
                        ? 'Connecting to WhatsApp & generating QR...'
                        : 'No active QR session yet.'}
                    </p>
                  </div>
                )}
              </div>

              {/* Instructions & Controls */}
              <div className="flex-1 space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-bold text-slate-900">Link Your Lab WhatsApp Number</span>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold capitalize ${
                      qrStatus.status === 'connected'
                        ? 'bg-emerald-100 text-emerald-800'
                        : qrStatus.status === 'qr_ready'
                        ? 'bg-amber-100 text-amber-800'
                        : 'bg-slate-100 text-slate-700'
                    }`}
                  >
                    {qrStatus.status.replace(/_/g, ' ')}
                  </span>
                </div>

                <ol className="text-xs text-slate-700 space-y-1.5 list-decimal list-inside">
                  <li>Open <strong>WhatsApp</strong> on your phone.</li>
                  <li>Tap <strong>Menu (⋮) / Settings → Linked Devices → Link a Device</strong>.</li>
                  <li>Point your phone camera at the QR code on the left.</li>
                  <li>Once connected, go to <strong>Bulk Send</strong> or <strong>PDF Reports</strong>, import your Excel sheet, and send automatically!</li>
                </ol>

                {qrStatus.lastError && (
                  <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                    {qrStatus.lastError}
                  </p>
                )}

                <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2.5 text-[11px] text-amber-900 flex items-start gap-2">
                  <ShieldAlert className="w-4 h-4 shrink-0 text-amber-600 mt-0.5" />
                  <span>
                    <strong>Safety Tip for Personal / Lab Numbers:</strong> Always keep sending pace at <strong>15–30 seconds</strong> per message (set automatically in Bulk Send) and avoid spamming strangers so WhatsApp does not restrict your number.
                  </span>
                </div>

                <div className="flex flex-wrap gap-2 pt-1">
                  {qrStatus.status !== 'connected' ? (
                    <button
                      type="button"
                      disabled={qrBusy}
                      onClick={() => handleQrConnect(!qrStatus.hasSavedSession)}
                      className="btn-whatsapp py-2 px-4 text-xs"
                    >
                      <QrCode className="w-3.5 h-3.5" />
                      {qrStatus.qrDataUrl ? 'Refresh QR Code' : 'Generate QR Code'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={qrBusy}
                      onClick={() => handleQrConnect(true)}
                      className="btn-secondary py-2 px-3 text-xs"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Switch / Relink Number
                    </button>
                  )}

                  {(qrStatus.status === 'connected' || qrStatus.hasSavedSession) && (
                    <button
                      type="button"
                      disabled={qrBusy}
                      onClick={handleQrLogout}
                      className="btn-secondary py-2 px-3 text-xs text-rose-700 border-rose-200 hover:bg-rose-50"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      Logout Device
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {testResult && (
          <div
            className={`rounded-xl px-4 py-3 text-xs flex items-center gap-2 border ${
              testResult.ok
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-rose-50 border-rose-200 text-rose-900'
            }`}
          >
            {testResult.ok ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span>{testResult.ok ? testResult.detail : testResult.error}</span>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleTestConnection}
              disabled={testingConn}
              className="btn-secondary text-xs"
            >
              <FlaskConical className="w-3.5 h-3.5 text-clinical-600" />
              {testingConn ? 'Checking...' : 'Test Connection'}
            </button>
            <button
              type="button"
              onClick={handleSendTestMessage}
              disabled={sendingTestMsg}
              className="btn-secondary text-xs"
            >
              <Send className="w-3.5 h-3.5 text-emerald-600" />
              {sendingTestMsg ? 'Sending...' : `Send Test to ${labProfile.testPhone || 'Test Phone'}`}
            </button>
          </div>

          <button type="submit" disabled={savingWa} className="btn-primary">
            <Save className="w-4 h-4" />
            {savingWa ? 'Saving...' : 'Save WhatsApp Engine'}
          </button>
        </div>
      </form>

      {/* Lab Profile Settings */}
      <form onSubmit={handleSaveLab} className="card p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Building2 className="w-5 h-5 text-clinical-600" />
          <h2 className="text-lg font-bold text-slate-900">2. Path Lab Profile & Messaging Defaults</h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Pathology Lab Name</label>
            <input
              type="text"
              value={labProfile.labName || ''}
              onChange={(e) => setLabProfile({ ...labProfile, labName: e.target.value })}
              className="input-field"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Lab Helpline / Reception Phone</label>
            <input
              type="text"
              value={labProfile.labPhone || ''}
              onChange={(e) => setLabProfile({ ...labProfile, labPhone: e.target.value })}
              className="input-field"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Lab Address</label>
            <input
              type="text"
              value={labProfile.labAddress || ''}
              onChange={(e) => setLabProfile({ ...labProfile, labAddress: e.target.value })}
              className="input-field"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Lab Timings</label>
            <input
              type="text"
              value={labProfile.labTimings || ''}
              onChange={(e) => setLabProfile({ ...labProfile, labTimings: e.target.value })}
              className="input-field"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              Default Country Code (auto-added to 10-digit numbers)
            </label>
            <input
              type="text"
              value={labProfile.defaultCountryCode || '+91'}
              onChange={(e) => setLabProfile({ ...labProfile, defaultCountryCode: e.target.value })}
              className="input-field"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              Test WhatsApp Number (for 1-click self tests)
            </label>
            <input
              type="text"
              value={labProfile.testPhone || ''}
              onChange={(e) => setLabProfile({ ...labProfile, testPhone: e.target.value })}
              className="input-field"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              Public Server URL (used inside PDF Report links)
            </label>
            <input
              type="text"
              value={labProfile.publicBaseUrl || ''}
              onChange={(e) => setLabProfile({ ...labProfile, publicBaseUrl: e.target.value })}
              placeholder="https://reports.yourpathlab.com"
              className="input-field"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Opt-Out Footer Text</label>
            <input
              type="text"
              value={labProfile.optOutFooter || ''}
              onChange={(e) => setLabProfile({ ...labProfile, optOutFooter: e.target.value })}
              className="input-field"
            />
          </div>
        </div>

        <div className="flex justify-end">
          <button type="submit" disabled={savingLab} className="btn-primary">
            <Save className="w-4 h-4" />
            {savingLab ? 'Saving...' : 'Save Lab Profile'}
          </button>
        </div>
      </form>
    </div>
  );
}
