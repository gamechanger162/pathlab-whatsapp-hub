import React, { useCallback, useState } from 'react';
import {
  LayoutDashboard,
  Send,
  FileText,
  Users,
  MessageSquareText,
  History,
  Settings as SettingsIcon,
  Menu,
  X,
  Microscope
} from 'lucide-react';
import Dashboard from './pages/Dashboard';
import BulkMessenger from './pages/BulkMessenger';
import ReportDispatch from './pages/ReportDispatch';
import Contacts from './pages/Contacts';
import Templates from './pages/Templates';
import Campaigns from './pages/Campaigns';
import Settings from './pages/Settings';
import ToastContainer from './components/Toast';

const NAV_ITEMS = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'bulk', label: 'Bulk Send', icon: Send },
  { id: 'reports', label: 'PDF Reports', icon: FileText },
  { id: 'contacts', label: 'Patients', icon: Users },
  { id: 'templates', label: 'Templates', icon: MessageSquareText },
  { id: 'campaigns', label: 'Campaigns', icon: History },
  { id: 'settings', label: 'Settings', icon: SettingsIcon }
];

export default function App() {
  const [activePage, setActivePage] = useState('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [toasts, setToasts] = useState([]);

  // Cross-page navigation context
  const [bulkTemplate, setBulkTemplate] = useState(null);
  const [bulkTag, setBulkTag] = useState('');
  const [selectedCampaignId, setSelectedCampaignId] = useState(null);

  const notify = useCallback((message, type = 'success') => {
    const id = `${Date.now()}_${Math.random()}`;
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  }, []);

  function navigateTo(page) {
    setActivePage(page);
    setMobileMenuOpen(false);
  }

  function handleQuickSegment(tag) {
    setBulkTag(tag);
    setBulkTemplate(null);
    navigateTo('bulk');
  }

  function handleUseTemplate(tpl) {
    setBulkTemplate(tpl);
    setBulkTag('');
    navigateTo('bulk');
  }

  function handleCampaignLaunched(campaignId) {
    setSelectedCampaignId(campaignId);
    navigateTo('campaigns');
  }

  return (
    <div className="min-h-screen flex flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-white border-r border-slate-200/80 z-30">
        <div className="px-5 py-5 border-b border-slate-100 flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-clinical-600 to-emerald-600 text-white flex items-center justify-center shadow-sm">
            <Microscope className="w-5 h-5" />
          </div>
          <div>
            <p className="text-sm font-bold text-slate-900 leading-tight">PathLab Hub</p>
            <p className="text-[11px] font-medium text-clinical-700">WhatsApp Bulk Desk</p>
          </div>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activePage === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateTo(item.id)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold transition ${
                  active
                    ? 'bg-clinical-50 text-clinical-800 border border-clinical-200/80'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                <Icon className={`w-4 h-4 ${active ? 'text-clinical-600' : 'text-slate-400'}`} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 m-3 rounded-2xl bg-slate-50 border border-slate-200/70 text-xs text-slate-600 space-y-2">
          <p className="font-bold text-slate-800">Quick Send Shortcut</p>
          <p className="text-[11px] leading-relaxed">
            Upload a patient Excel sheet or batch of PDF reports and message everyone in seconds.
          </p>
          <button
            type="button"
            onClick={() => {
              setBulkTag('');
              setBulkTemplate(null);
              navigateTo('bulk');
            }}
            className="btn-whatsapp w-full py-2 text-xs"
          >
            <Send className="w-3.5 h-3.5" /> Bulk Blast
          </button>
        </div>
      </aside>

      {/* Mobile Top Bar */}
      <header className="lg:hidden sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200 px-4 py-3 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-clinical-600 text-white flex items-center justify-center">
            <Microscope className="w-4 h-4" />
          </div>
          <span className="font-bold text-sm text-slate-900">PathLab WhatsApp Hub</span>
        </div>
        <button
          type="button"
          onClick={() => setMobileMenuOpen((v) => !v)}
          className="p-2 rounded-xl border border-slate-200 text-slate-700"
        >
          {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
      </header>

      {mobileMenuOpen && (
        <div className="lg:hidden bg-white border-b border-slate-200 px-4 py-3 grid grid-cols-2 gap-2">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activePage === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateTo(item.id)}
                className={`flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold ${
                  active ? 'bg-clinical-600 text-white' : 'bg-slate-50 text-slate-700'
                }`}
              >
                <Icon className="w-4 h-4" />
                {item.label}
              </button>
            );
          })}
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 lg:pl-64">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
          {activePage === 'dashboard' && (
            <Dashboard
              onNavigate={navigateTo}
              onQuickSegment={handleQuickSegment}
              onOpenCampaign={handleCampaignLaunched}
            />
          )}
          {activePage === 'bulk' && (
            <BulkMessenger
              initialTemplate={bulkTemplate}
              initialTag={bulkTag}
              notify={notify}
              onCampaignLaunched={handleCampaignLaunched}
            />
          )}
          {activePage === 'reports' && (
            <ReportDispatch notify={notify} onCampaignLaunched={handleCampaignLaunched} />
          )}
          {activePage === 'contacts' && <Contacts notify={notify} />}
          {activePage === 'templates' && (
            <Templates notify={notify} onUseTemplate={handleUseTemplate} />
          )}
          {activePage === 'campaigns' && (
            <Campaigns
              selectedCampaignId={selectedCampaignId}
              onSelectCampaign={setSelectedCampaignId}
              notify={notify}
            />
          )}
          {activePage === 'settings' && <Settings notify={notify} />}
        </div>
      </main>

      <ToastContainer
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
    </div>
  );
}
