import React, { useEffect, useState } from 'react';
import {
  Play,
  Pause,
  Square,
  RotateCcw,
  Download,
  Trash2,
  ExternalLink,
  CheckCircle2,
  XCircle,
  Clock,
  SkipForward,
  Send
} from 'lucide-react';
import { api, PROVIDER_META } from '../api';

function StatusBadge({ status }) {
  const styles = {
    completed: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    delivered: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    read: 'bg-sky-50 text-sky-700 border-sky-200',
    sent: 'bg-teal-50 text-teal-700 border-teal-200',
    running: 'bg-amber-50 text-amber-700 border-amber-200',
    web_queue_active: 'bg-teal-50 text-teal-700 border-teal-200',
    sending: 'bg-amber-50 text-amber-700 border-amber-200',
    scheduled: 'bg-indigo-50 text-indigo-700 border-indigo-200',
    paused: 'bg-slate-100 text-slate-700 border-slate-200',
    failed: 'bg-rose-50 text-rose-700 border-rose-200',
    cancelled: 'bg-slate-100 text-slate-600 border-slate-200',
    skipped: 'bg-slate-100 text-slate-500 border-slate-200',
    pending: 'bg-slate-50 text-slate-500 border-slate-200'
  };
  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold border capitalize ${
        styles[status] || styles.pending
      }`}
    >
      {String(status || 'pending').replace(/_/g, ' ')}
    </span>
  );
}

export default function Campaigns({ selectedCampaignId, onSelectCampaign, notify }) {
  const [campaigns, setCampaigns] = useState([]);
  const [detail, setDetail] = useState(null);
  const [msgFilter, setMsgFilter] = useState('all');

  async function loadCampaigns(keepSelection = true) {
    try {
      const res = await api.get('/api/campaigns');
      const list = res.campaigns || [];
      setCampaigns(list);
      const targetId = selectedCampaignId || (keepSelection && detail?.campaign?.id) || list[0]?.id;
      if (targetId && list.some((c) => c.id === targetId)) {
        const det = await api.get(`/api/campaigns/${targetId}`);
        setDetail(det);
      } else if (list.length > 0 && !targetId) {
        const det = await api.get(`/api/campaigns/${list[0].id}`);
        setDetail(det);
      } else if (list.length === 0) {
        setDetail(null);
      }
    } catch (err) {
      notify(err.message, 'error');
    }
  }

  useEffect(() => {
    loadCampaigns();
  }, [selectedCampaignId]);

  // Poll live while any campaign is running or scheduled
  useEffect(() => {
    const needsPoll =
      campaigns.some((c) => ['running', 'scheduled'].includes(c.status)) ||
      ['running', 'scheduled'].includes(detail?.campaign?.status);
    if (!needsPoll) return;
    const timer = setInterval(() => {
      loadCampaigns(true);
    }, 1500);
    return () => clearInterval(timer);
  }, [campaigns, detail?.campaign?.status, detail?.campaign?.id]);

  async function handleAction(id, action) {
    try {
      await api.post(`/api/campaigns/${id}/${action}`, {});
      notify(`Campaign ${action.replace('-', ' ')} triggered`);
      loadCampaigns(true);
    } catch (err) {
      notify(err.message, 'error');
    }
  }

  async function handleDelete(id) {
    try {
      await api.del(`/api/campaigns/${id}`);
      notify('Campaign deleted');
      if (detail?.campaign?.id === id) {
        setDetail(null);
        onSelectCampaign?.(null);
      }
      loadCampaigns(false);
    } catch (err) {
      notify(err.message, 'error');
    }
  }

  async function handleMarkWebQueue(campaignId, msgId, status) {
    try {
      await api.post(`/api/campaigns/${campaignId}/messages/${msgId}/mark`, { status });
      loadCampaigns(true);
    } catch (err) {
      notify(err.message, 'error');
    }
  }

  const activeCamp = detail?.campaign;
  const messages = detail?.messages || [];
  const filteredMessages =
    msgFilter === 'all' ? messages : messages.filter((m) => m.status === msgFilter);

  const nextWebQueueMsg =
    activeCamp?.provider_mode === 'web_queue'
      ? messages.find((m) => m.status === 'pending')
      : null;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Campaigns & Delivery Logs</h1>
        <p className="text-sm text-slate-500">
          Monitor live bulk sends, pause or retry failed numbers, and export patient delivery reports.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left List */}
        <div className="lg:col-span-4 space-y-2.5">
          {campaigns.map((c) => {
            const selected = activeCamp?.id === c.id;
            const processed = (c.sent_count || 0) + (c.failed_count || 0) + (c.skipped_count || 0);
            const pct = c.total_count > 0 ? Math.round((processed / c.total_count) * 100) : 0;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => onSelectCampaign?.(c.id)}
                className={`w-full text-left card p-4 transition border ${
                  selected ? 'border-clinical-600 ring-2 ring-clinical-500/20' : 'hover:border-slate-300'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="text-sm font-bold text-slate-900 line-clamp-1">{c.name}</p>
                  <StatusBadge status={c.status} />
                </div>
                <p className="text-[11px] text-slate-500 mt-1">
                  {(PROVIDER_META[c.provider_mode]?.short || c.provider_mode)} •{' '}
                  {new Date(c.created_at).toLocaleString()}
                </p>
                <div className="mt-2.5">
                  <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                    <div className="h-full bg-clinical-600 transition-all" style={{ width: `${pct}%` }} />
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-500 mt-1">
                    <span>{c.sent_count}/{c.total_count} sent</span>
                    <span>{c.failed_count} failed • {c.skipped_count} skipped</span>
                  </div>
                </div>
              </button>
            );
          })}

          {campaigns.length === 0 && (
            <div className="card p-8 text-center text-sm text-slate-500">
              No campaigns launched yet.
            </div>
          )}
        </div>

        {/* Right Detail Panel */}
        <div className="lg:col-span-8">
          {!activeCamp ? (
            <div className="card p-10 text-center text-sm text-slate-500">
              Select a campaign on the left to view live progress and recipient logs.
            </div>
          ) : (
            <div className="space-y-4">
              {/* Summary Header */}
              <div className="card p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <h2 className="text-lg font-bold text-slate-900">{activeCamp.name}</h2>
                      <StatusBadge status={activeCamp.status} />
                    </div>
                    <p className="text-xs text-slate-500 mt-1">
                      Engine: <strong>{PROVIDER_META[activeCamp.provider_mode]?.label || activeCamp.provider_mode}</strong>
                      {activeCamp.scheduled_at && activeCamp.status === 'scheduled' && (
                        <> • Scheduled for {new Date(activeCamp.scheduled_at).toLocaleString()}</>
                      )}
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {activeCamp.status === 'running' && (
                      <button
                        type="button"
                        onClick={() => handleAction(activeCamp.id, 'pause')}
                        className="btn-secondary text-xs py-1.5 px-3"
                      >
                        <Pause className="w-3.5 h-3.5" /> Pause
                      </button>
                    )}
                    {activeCamp.status === 'paused' && (
                      <button
                        type="button"
                        onClick={() => handleAction(activeCamp.id, 'resume')}
                        className="btn-primary text-xs py-1.5 px-3"
                      >
                        <Play className="w-3.5 h-3.5" /> Resume
                      </button>
                    )}
                    {['running', 'paused', 'scheduled', 'web_queue_active'].includes(activeCamp.status) && (
                      <button
                        type="button"
                        onClick={() => handleAction(activeCamp.id, 'cancel')}
                        className="btn-secondary text-xs py-1.5 px-3"
                      >
                        <Square className="w-3.5 h-3.5" /> Cancel
                      </button>
                    )}
                    {activeCamp.failed_count > 0 && (
                      <button
                        type="button"
                        onClick={() => handleAction(activeCamp.id, 'retry-failed')}
                        className="btn-secondary text-xs py-1.5 px-3 text-amber-700 border-amber-200 bg-amber-50"
                      >
                        <RotateCcw className="w-3.5 h-3.5" /> Retry Failed ({activeCamp.failed_count})
                      </button>
                    )}
                    <a
                      href={`/api/campaigns/${activeCamp.id}/export`}
                      className="btn-secondary text-xs py-1.5 px-3"
                    >
                      <Download className="w-3.5 h-3.5" /> Export CSV
                    </a>
                    <button
                      type="button"
                      onClick={() => handleDelete(activeCamp.id)}
                      className="p-2 rounded-xl border border-slate-200 text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                      title="Delete campaign"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Stat Tiles */}
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-center">
                  <div className="rounded-xl bg-slate-50 p-2.5">
                    <p className="text-[11px] text-slate-500">Total</p>
                    <p className="text-lg font-bold text-slate-900">{activeCamp.total_count}</p>
                  </div>
                  <div className="rounded-xl bg-teal-50 p-2.5">
                    <p className="text-[11px] text-teal-700">Sent</p>
                    <p className="text-lg font-bold text-teal-800">{activeCamp.sent_count}</p>
                  </div>
                  <div className="rounded-xl bg-emerald-50 p-2.5">
                    <p className="text-[11px] text-emerald-700">Delivered</p>
                    <p className="text-lg font-bold text-emerald-800">{activeCamp.delivered_count}</p>
                  </div>
                  <div className="rounded-xl bg-rose-50 p-2.5">
                    <p className="text-[11px] text-rose-700">Failed</p>
                    <p className="text-lg font-bold text-rose-800">{activeCamp.failed_count}</p>
                  </div>
                  <div className="rounded-xl bg-slate-100 p-2.5">
                    <p className="text-[11px] text-slate-600">Skipped (DND)</p>
                    <p className="text-lg font-bold text-slate-700">{activeCamp.skipped_count}</p>
                  </div>
                </div>
              </div>

              {/* Interactive WhatsApp Web Assisted Queue Card */}
              {nextWebQueueMsg && (
                <div className="card p-5 border-2 border-teal-400 bg-teal-50/40 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider text-teal-800">
                      WhatsApp Web Assisted Sender — Next Patient
                    </span>
                    <span className="text-xs font-semibold text-teal-700">
                      {messages.filter((m) => m.status === 'pending').length} left in queue
                    </span>
                  </div>

                  <div className="bg-white rounded-xl border border-teal-100 p-3.5 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-slate-900">{nextWebQueueMsg.recipient_name}</span>
                      <span className="font-mono text-slate-600">{nextWebQueueMsg.recipient_phone}</span>
                    </div>
                    <p className="text-xs text-slate-700 whitespace-pre-wrap bg-slate-50 p-2.5 rounded-lg">
                      {nextWebQueueMsg.rendered_message}
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <a
                      href={nextWebQueueMsg.webWhatsappUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="btn-whatsapp text-xs py-2"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      1. Open in WhatsApp Web
                    </a>
                    <button
                      type="button"
                      onClick={() => handleMarkWebQueue(activeCamp.id, nextWebQueueMsg.id, 'delivered')}
                      className="btn-primary text-xs py-2"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      2. Mark Sent & Next
                    </button>
                    <button
                      type="button"
                      onClick={() => handleMarkWebQueue(activeCamp.id, nextWebQueueMsg.id, 'skipped')}
                      className="btn-secondary text-xs py-2"
                    >
                      <SkipForward className="w-3.5 h-3.5" />
                      Skip
                    </button>
                  </div>
                </div>
              )}

              {/* Recipient Log Table */}
              <div className="card overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-slate-900">Recipient Logs</h3>
                  <div className="flex flex-wrap gap-1">
                    {['all', 'delivered', 'sent', 'pending', 'failed', 'skipped'].map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setMsgFilter(st)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold capitalize ${
                          msgFilter === st
                            ? 'bg-clinical-600 text-white'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        {st}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="overflow-x-auto max-h-[460px] overflow-y-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-500 uppercase tracking-wider sticky top-0 border-b border-slate-200">
                      <tr>
                        <th className="px-4 py-2.5">Recipient</th>
                        <th className="px-4 py-2.5">Message Preview</th>
                        <th className="px-4 py-2.5">Status</th>
                        <th className="px-4 py-2.5">Time / Error</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredMessages.map((m) => (
                        <tr key={m.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-2.5 whitespace-nowrap">
                            <p className="font-semibold text-slate-900">{m.recipient_name}</p>
                            <p className="font-mono text-[11px] text-slate-500">{m.recipient_phone}</p>
                          </td>
                          <td className="px-4 py-2.5 max-w-xs">
                            <p className="text-slate-700 line-clamp-2" title={m.rendered_message}>
                              {m.rendered_message}
                            </p>
                          </td>
                          <td className="px-4 py-2.5 whitespace-nowrap">
                            <StatusBadge status={m.status} />
                          </td>
                          <td className="px-4 py-2.5 text-[11px] text-slate-500">
                            {m.error_message ? (
                              <span className="text-rose-600 font-medium">{m.error_message}</span>
                            ) : m.sent_at ? (
                              new Date(m.sent_at).toLocaleTimeString()
                            ) : (
                              'Queued'
                            )}
                            {activeCamp.provider_mode === 'web_queue' && m.status === 'pending' && (
                              <a
                                href={m.webWhatsappUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="ml-2 text-clinical-700 font-semibold hover:underline inline-flex items-center gap-0.5"
                              >
                                Send <Send className="w-2.5 h-2.5" />
                              </a>
                            )}
                          </td>
                        </tr>
                      ))}
                      {filteredMessages.length === 0 && (
                        <tr>
                          <td colSpan={4} className="px-4 py-8 text-center text-slate-400">
                            No messages with status "{msgFilter}".
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
