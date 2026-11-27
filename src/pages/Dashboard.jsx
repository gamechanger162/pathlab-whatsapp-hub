import React, { useEffect, useState } from 'react';
import {
  Send,
  FileText,
  Users,
  CheckCircle2,
  Activity,
  Upload,
  ArrowRight,
  Clock,
  Tag,
  Settings as SettingsIcon
} from 'lucide-react';
import { api, PROVIDER_META } from '../api';

export default function Dashboard({ onNavigate, onQuickSegment, onOpenCampaign }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .get('/api/dashboard')
      .then(setData)
      .catch(console.error)
      .finally(() => setLoading(false));
  }, []);

  if (loading || !data) {
    return (
      <div className="space-y-4 animate-pulse">
        <div className="h-28 bg-white rounded-2xl border border-slate-200" />
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 bg-white rounded-2xl border border-slate-200" />
          ))}
        </div>
      </div>
    );
  }

  const provider = PROVIDER_META[data.providerMode] || PROVIDER_META.simulator;
  const deliveryRate =
    data.campaigns.totalSent > 0
      ? Math.round((data.campaigns.totalDelivered / data.campaigns.totalSent) * 100)
      : 100;

  return (
    <div className="space-y-6">
      {/* Hero Banner + Primary Quick Actions */}
      <div className="card p-6 bg-gradient-to-br from-white via-white to-clinical-50/60">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2.5 mb-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-clinical-100 text-clinical-800">
                <Activity className="w-3.5 h-3.5" />
                {data.labProfile?.labName || 'Pathology Lab'}
              </span>
              <button
                type="button"
                onClick={() => onNavigate('settings')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border ${provider.badgeClass} hover:opacity-85 transition`}
              >
                <SettingsIcon className="w-3 h-3" />
                Engine: {provider.label}
              </button>
            </div>
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
              Bulk WhatsApp & Lab Report Desk
            </h1>
            <p className="text-sm text-slate-600 mt-1">
              Send personalized bulk updates, health checkup offers, fasting alerts, or PDF lab reports to hundreds of patients in a few clicks.
            </p>
          </div>

          <div className="flex flex-wrap gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('reports')}
              className="btn-secondary"
            >
              <FileText className="w-4 h-4 text-clinical-600" />
              Dispatch PDF Reports
            </button>
            <button
              type="button"
              onClick={() => onNavigate('bulk')}
              className="btn-whatsapp"
            >
              <Send className="w-4 h-4" />
              New Bulk Message
            </button>
          </div>
        </div>
      </div>

      {/* 4 Key Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="card p-5">
          <div className="flex items-center justify-between text-slate-500 text-xs font-semibold uppercase tracking-wider">
            <span>Active Patients</span>
            <Users className="w-4 h-4 text-clinical-600" />
          </div>
          <p className="text-3xl font-bold text-slate-900 mt-2 tabular-nums">{data.contacts.active}</p>
          <p className="text-xs text-slate-500 mt-1">
            {data.contacts.optedOut} opted-out (auto-skipped)
          </p>
        </div>

        <div className="card p-5">
          <div className="flex items-center justify-between text-slate-500 text-xs font-semibold uppercase tracking-wider">
            <span>Messages Sent</span>
            <Send className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="text-3xl font-bold text-slate-900 mt-2 tabular-nums">{data.campaigns.totalSent}</p>
          <p className="text-xs text-slate-500 mt-1">
            {data.campaigns.sentToday} sent today
          </p>
        </div>

        <div className="card p-5">
          <div className="flex items-center justify-between text-slate-500 text-xs font-semibold uppercase tracking-wider">
            <span>Delivery Rate</span>
            <CheckCircle2 className="w-4 h-4 text-sky-600" />
          </div>
          <p className="text-3xl font-bold text-slate-900 mt-2 tabular-nums">{deliveryRate}%</p>
          <p className="text-xs text-slate-500 mt-1">
            {data.campaigns.totalDelivered} delivered • {data.campaigns.totalFailed} failed
          </p>
        </div>

        <div className="card p-5">
          <div className="flex items-center justify-between text-slate-500 text-xs font-semibold uppercase tracking-wider">
            <span>Templates & Reports</span>
            <FileText className="w-4 h-4 text-amber-600" />
          </div>
          <p className="text-3xl font-bold text-slate-900 mt-2 tabular-nums">{data.templatesCount}</p>
          <p className="text-xs text-slate-500 mt-1">
            {data.reportsCount} uploaded PDF reports
          </p>
        </div>
      </div>

      {/* Quick Workflows + Segments */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Recent Campaigns */}
        <div className="card p-5 lg:col-span-2">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-bold text-slate-900">Recent Bulk Campaigns</h2>
            <button
              type="button"
              onClick={() => onNavigate('campaigns')}
              className="text-xs font-semibold text-clinical-700 hover:text-clinical-800 inline-flex items-center gap-1"
            >
              View all <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {data.recentCampaigns.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-500">
              No bulk campaigns yet. Click <strong>New Bulk Message</strong> to start your first blast!
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {data.recentCampaigns.map((c) => {
                const processed = (c.sent_count || 0) + (c.failed_count || 0) + (c.skipped_count || 0);
                const pct = c.total_count > 0 ? Math.round((processed / c.total_count) * 100) : 0;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => onOpenCampaign(c.id)}
                    className="w-full py-3 flex items-center justify-between gap-4 text-left hover:bg-slate-50/80 px-2 -mx-2 rounded-xl transition"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-slate-800 truncate">{c.name}</p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {c.sent_count}/{c.total_count} sent • {c.failed_count} failed • {c.skipped_count} skipped
                      </p>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <div className="w-24 hidden sm:block">
                        <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
                          <div className="h-full bg-clinical-600 rounded-full" style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                      <span
                        className={`px-2.5 py-1 rounded-full text-[11px] font-semibold capitalize ${
                          c.status === 'completed'
                            ? 'bg-emerald-50 text-emerald-700'
                            : c.status === 'running'
                            ? 'bg-amber-50 text-amber-700'
                            : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {c.status.replace(/_/g, ' ')}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Column: Quick Segments & Activity */}
        <div className="space-y-6">
          <div className="card p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-base font-bold text-slate-900">1-Click Group Blast</h2>
              <Tag className="w-4 h-4 text-clinical-600" />
            </div>
            <p className="text-xs text-slate-500 mb-3">
              Click any patient group to start a targeted bulk WhatsApp campaign:
            </p>
            <div className="flex flex-wrap gap-2">
              {Object.entries(data.tagCounts || {}).map(([tag, count]) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => onQuickSegment(tag)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-clinical-50 text-clinical-800 border border-clinical-200/80 hover:bg-clinical-100 transition"
                >
                  <span>{tag}</span>
                  <span className="px-1.5 py-0.5 rounded-md bg-white text-clinical-700 text-[10px]">{count}</span>
                </button>
              ))}
              {Object.keys(data.tagCounts || {}).length === 0 && (
                <p className="text-xs text-slate-400">Import patients with tags to see segments here.</p>
              )}
            </div>

            <div className="mt-4 pt-4 border-t border-slate-100">
              <button
                type="button"
                onClick={() => onNavigate('contacts')}
                className="w-full btn-secondary text-xs py-2"
              >
                <Upload className="w-3.5 h-3.5" />
                Import Excel / CSV Patient List
              </button>
            </div>
          </div>

          <div className="card p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-base font-bold text-slate-900">Recent Activity</h2>
              <Clock className="w-4 h-4 text-slate-400" />
            </div>
            <div className="space-y-2.5 max-h-56 overflow-y-auto">
              {data.recentActivity.map((act) => (
                <div key={act.id} className="text-xs border-l-2 border-clinical-500 pl-3 py-0.5">
                  <p className="font-semibold text-slate-800">{act.title}</p>
                  {act.detail && <p className="text-slate-500">{act.detail}</p>}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
