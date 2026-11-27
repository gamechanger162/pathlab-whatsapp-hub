import React from 'react';
import { CheckCheck, ChevronLeft, ChevronRight, FileText, Image as ImageIcon, ShieldCheck } from 'lucide-react';
import { renderClientTemplate } from '../api';

function formatWhatsAppText(text) {
  const lines = String(text || '').split('\n');
  return lines.map((line, lineIdx) => {
    // Simple formatting for *bold*, _italic_, and URLs
    const tokens = line.split(/(\*[^*]+\*|_[^_]+_|https?:\/\/[^\s]+)/g);
    return (
      <React.Fragment key={lineIdx}>
        {tokens.map((tok, i) => {
          if (tok.startsWith('*') && tok.endsWith('*') && tok.length > 2) {
            return (
              <strong key={i} className="font-semibold text-slate-900">
                {tok.slice(1, -1)}
              </strong>
            );
          }
          if (tok.startsWith('_') && tok.endsWith('_') && tok.length > 2) {
            return (
              <em key={i} className="italic text-slate-600">
                {tok.slice(1, -1)}
              </em>
            );
          }
          if (/^https?:\/\//.test(tok)) {
            return (
              <span key={i} className="text-sky-600 underline break-all">
                {tok}
              </span>
            );
          }
          return <React.Fragment key={i}>{tok}</React.Fragment>;
        })}
        {lineIdx < lines.length - 1 && <br />}
      </React.Fragment>
    );
  });
}

export default function WhatsAppPreview({
  labProfile,
  messageTemplate,
  recipients = [],
  previewIndex = 0,
  onChangeIndex,
  mediaUrl = '',
  mediaType = '',
  mediaFilename = '',
  appendOptOut = false
}) {
  const activeRecipient = recipients[previewIndex] || {
    name: 'Rajesh Sharma',
    phone: '+919810000001',
    patient_id: 'LAB-1041',
    last_test: 'HbA1c & Fasting Sugar',
    doctor_name: 'Dr. Verma',
    report_url: `${labProfile?.publicBaseUrl || 'http://localhost:3000'}/reports/sample.pdf`,
    amount: '650'
  };

  let body = renderClientTemplate(messageTemplate || 'Type a message on the left to preview how your patient will see it on WhatsApp...', {
    name: activeRecipient.name,
    patient_name: activeRecipient.name,
    phone: activeRecipient.phone,
    sample_id: activeRecipient.patient_id || activeRecipient.sample_id || 'LAB-1041',
    test_name: activeRecipient.last_test || activeRecipient.test_name || 'Diagnostic Test',
    doctor_name: activeRecipient.doctor_name || 'Consulting Doctor',
    report_url: activeRecipient.report_url || `${labProfile?.publicBaseUrl || 'http://localhost:3000'}/reports/sample.pdf`,
    amount: activeRecipient.amount || '650',
    lab_name: labProfile?.labName || 'Aarogya Diagnostics & Path Lab',
    lab_phone: labProfile?.labPhone || '+91 98110 55440',
    lab_address: labProfile?.labAddress || '',
    lab_timings: labProfile?.labTimings || 'Mon–Sun: 7:00 AM – 9:00 PM'
  });

  if (appendOptOut && labProfile?.optOutFooter && messageTemplate?.trim()) {
    body = `${body.trim()}\n\n_${labProfile.optOutFooter}_`;
  }

  const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  return (
    <div className="rounded-2xl border border-slate-200 overflow-hidden bg-white shadow-sm">
      <div className="flex items-center justify-between px-3.5 py-2.5 bg-slate-50 border-b border-slate-200">
        <span className="text-xs font-semibold text-slate-600 uppercase tracking-wider">Live Patient Preview</span>
        {recipients.length > 0 && (
          <div className="flex items-center gap-1.5 text-xs text-slate-600">
            <button
              type="button"
              onClick={() => onChangeIndex?.(Math.max(0, previewIndex - 1))}
              disabled={previewIndex <= 0}
              className="p-1 rounded-lg hover:bg-slate-200/70 disabled:opacity-30"
              title="Previous recipient"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <span className="font-medium tabular-nums">
              {previewIndex + 1} / {recipients.length}
            </span>
            <button
              type="button"
              onClick={() => onChangeIndex?.(Math.min(recipients.length - 1, previewIndex + 1))}
              disabled={previewIndex >= recipients.length - 1}
              className="p-1 rounded-lg hover:bg-slate-200/70 disabled:opacity-30"
              title="Next recipient"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Phone header */}
      <div className="bg-[#075E54] text-white px-4 py-3 flex items-center gap-3">
        <div className="w-9 h-9 rounded-full bg-white/15 flex items-center justify-center font-bold text-sm shrink-0">
          {(labProfile?.labName || 'PL').slice(0, 2).toUpperCase()}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <p className="text-sm font-semibold truncate">{labProfile?.labName || 'Path Lab'}</p>
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
          </div>
          <p className="text-[11px] text-emerald-100/90 truncate">
            To: {activeRecipient.name} ({activeRecipient.phone})
          </p>
        </div>
      </div>

      {/* Chat bubble area */}
      <div className="wa-chat-bg p-4 min-h-[250px] max-h-[380px] overflow-y-auto flex flex-col justify-end">
        <div className="ml-auto max-w-[92%] rounded-2xl rounded-tr-sm bg-[#E7FED6] px-3.5 py-2.5 shadow-sm border border-emerald-900/5">
          {mediaUrl && (
            <div className="mb-2 rounded-xl overflow-hidden bg-white/80 border border-emerald-900/10">
              {mediaType === 'image' ? (
                <div className="p-2 flex items-center gap-2 text-xs text-slate-700">
                  <ImageIcon className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span className="truncate font-medium">{mediaFilename || 'Attached Image'}</span>
                </div>
              ) : (
                <div className="p-2.5 flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                    <FileText className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-800 truncate">{mediaFilename || 'Lab_Report.pdf'}</p>
                    <p className="text-[10px] text-slate-500">PDF Document Attachment</p>
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="text-[13px] leading-relaxed text-slate-800 break-words">
            {formatWhatsAppText(body)}
          </div>

          <div className="mt-1 flex items-center justify-end gap-1 text-[10px] text-slate-500">
            <span>{timeStr}</span>
            <CheckCheck className="w-3.5 h-3.5 text-sky-500" />
          </div>
        </div>
      </div>
    </div>
  );
}
