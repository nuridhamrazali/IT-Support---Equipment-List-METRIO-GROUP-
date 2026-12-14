import { useState, type ChangeEvent, type FormEvent } from 'react';
import { ExternalLink, Link2, Plus, Save, Trash2, Upload } from 'lucide-react';
import { api, setApiCredentials } from '../lib/api.ts';
import { processLogoFile } from '../lib/format.ts';
import type { LookupItem, PortalSettings } from '../types/portal.ts';
import { BrandMark } from './BrandMark.tsx';
import { ConfirmModal } from './ConfirmModal.tsx';

interface SettingsViewProps {
  settings: PortalSettings;
  locations: LookupItem[];
  departments: LookupItem[];
  spreadsheetUrl: string | null;
  spreadsheetId: string | null;
  onUpdated: () => void;
  onSuccess: (message: string) => void;
  onError: (message: string) => void;
}

export function SettingsView({
  settings,
  locations,
  departments,
  spreadsheetUrl,
  spreadsheetId,
  onUpdated,
  onSuccess,
  onError,
}: SettingsViewProps) {
  const [companyName, setCompanyName] = useState(settings.companyName);
  const [appTitle, setAppTitle] = useState(settings.appTitle);
  const [appSubtitle, setAppSubtitle] = useState(settings.appSubtitle);
  const [logoDataUrl, setLogoDataUrl] = useState(settings.logoDataUrl);
  const [itSupportCanExport, setItSupportCanExport] = useState(settings.itSupportCanExport);
  const [runningNoPrefix, setRunningNoPrefix] = useState(settings.runningNoPrefix);

  const [newLocCode, setNewLocCode] = useState('');
  const [newLocName, setNewLocName] = useState('');
  const [newDeptCode, setNewDeptCode] = useState('');
  const [newDeptName, setNewDeptName] = useState('');
  const [newSheetInput, setNewSheetInput] = useState('');

  const [confirmSaveOpen, setConfirmSaveOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const handleLogoUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const processed = await processLogoFile(file);
      setLogoDataUrl(processed);
      onSuccess('Logo preview ready. Click "Save Settings" to persist to Google Sheets.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to process logo file.');
    } finally {
      e.target.value = '';
    }
  };

  const handleConfirmSaveSettings = async () => {
    setBusy(true);
    try {
      await api.updateSettings({
        companyName: companyName.trim() || 'METRIO GROUP',
        appTitle: appTitle.trim() || 'IT EQUIPMENT MASTER LIST',
        appSubtitle: appSubtitle.trim(),
        logoDataUrl,
        itSupportCanExport,
        runningNoPrefix: runningNoPrefix.trim() || 'MG-IT-',
      });
      setConfirmSaveOpen(false);
      onSuccess('Portal settings updated in Google Sheets.');
      onUpdated();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to save settings.');
    } finally {
      setBusy(false);
    }
  };

  const handleAddLocation = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.addLocation(newLocCode, newLocName);
      setNewLocCode('');
      setNewLocName('');
      onSuccess('Location added.');
      onUpdated();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to add location.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleLocation = async (item: LookupItem) => {
    setBusy(true);
    try {
      await api.toggleLocation(item.id, item.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE');
      onUpdated();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to update location.');
    } finally {
      setBusy(false);
    }
  };

  const handleAddDepartment = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.addDepartment(newDeptCode, newDeptName);
      setNewDeptCode('');
      setNewDeptName('');
      onSuccess('Department added.');
      onUpdated();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to add department.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleDepartment = async (item: LookupItem) => {
    setBusy(true);
    try {
      await api.toggleDepartment(item.id, item.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE');
      onUpdated();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to update department.');
    } finally {
      setBusy(false);
    }
  };

  const handleSwitchSheet = async (e: FormEvent) => {
    e.preventDefault();
    if (!newSheetInput.trim()) return;
    setBusy(true);
    try {
      const meta = await api.linkMasterSheet(newSheetInput.trim());
      setApiCredentials({ spreadsheetId: meta.spreadsheetId });
      setNewSheetInput('');
      onSuccess(`Connected to Google Sheet "${meta.spreadsheetTitle}".`);
      onUpdated();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to switch Google Sheet.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto space-y-8">
      <div className="pt-1">
        <h2 className="font-display text-2xl font-bold text-white">Settings</h2>
        <p className="mt-1 text-sm text-white/75">
          Configure corporate branding, logo assets, locations, departments, and permissions.
        </p>
      </div>

      {/* Company Branding & Permissions Form */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setConfirmSaveOpen(true);
        }}
        className="forest-glass-light rounded-2xl overflow-hidden"
      >
        <div className="p-6 sm:p-8 space-y-6">
          <h3 className="font-display text-base font-bold text-[#082F12] pb-3 border-b border-[#0C4319]/10">
            Company Branding &amp; Portal Configuration
          </h3>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
            {/* Logo Upload */}
            <div className="md:col-span-4 space-y-3">
              <label className="block text-xs font-semibold text-[#082F12]/80">
                Corporate Logo (PNG, JPG, JPEG, SVG)
              </label>
              <div className="flex items-center gap-4">
                <BrandMark
                  logoDataUrl={logoDataUrl}
                  companyName={companyName}
                  size="lg"
                  variant="dark"
                />
                <div className="flex flex-col gap-2">
                  <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-[#0C4319]/25 bg-[#F7F8F5] hover:bg-[#EDF2EC] text-xs font-semibold text-[#082F12] cursor-pointer transition-colors">
                    <Upload className="h-3.5 w-3.5 text-[#0C4319]" />
                    Upload Logo
                    <input
                      type="file"
                      accept=".png,.jpg,.jpeg,.svg,image/png,image/jpeg,image/svg+xml"
                      onChange={handleLogoUpload}
                      className="sr-only"
                    />
                  </label>
                  {logoDataUrl && (
                    <button
                      type="button"
                      onClick={() => setLogoDataUrl('')}
                      className="inline-flex items-center gap-1.5 text-xs text-red-700 hover:underline"
                    >
                      <Trash2 className="h-3 w-3" />
                      Remove Custom Logo
                    </button>
                  )}
                </div>
              </div>
              <p className="text-[11px] text-[#082F12]/55">
                Aspect ratio is automatically preserved inside the brand container.
              </p>
            </div>

            {/* Text Fields */}
            <div className="md:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#082F12]/80 mb-1.5">
                  Company Name
                </label>
                <input
                  type="text"
                  required
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-[#0C4319]/20 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#082F12]/80 mb-1.5">
                  Running No. Prefix
                </label>
                <input
                  type="text"
                  required
                  value={runningNoPrefix}
                  onChange={(e) => setRunningNoPrefix(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-[#0C4319]/20 font-mono text-sm"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-[#082F12]/80 mb-1.5">
                  Application Title
                </label>
                <input
                  type="text"
                  required
                  value={appTitle}
                  onChange={(e) => setAppTitle(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-[#0C4319]/20 text-sm"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-[#082F12]/80 mb-1.5">
                  Subtitle
                </label>
                <input
                  type="text"
                  value={appSubtitle}
                  onChange={(e) => setAppSubtitle(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-[#0C4319]/20 text-sm"
                />
              </div>
            </div>
          </div>

          {/* Role Permissions */}
          <div className="pt-4 border-t border-[#0C4319]/10">
            <h4 className="text-sm font-semibold text-[#082F12]">User Role Permissions</h4>
            <label className="mt-3 flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={itSupportCanExport}
                onChange={(e) => setItSupportCanExport(e.target.checked)}
                className="mt-1 h-4 w-4 accent-[#0C4319] rounded"
              />
              <div>
                <span className="text-sm font-medium text-[#082F12]">
                  Allow IT Support role to export Excel (.xlsx) and CSV reports
                </span>
                <p className="text-xs text-[#082F12]/60">
                  When disabled, only Administrators can download reports.
                </p>
              </div>
            </label>
          </div>
        </div>

        <div className="px-6 sm:px-8 py-4 bg-[#F7F8F5] border-t border-[#0C4319]/10 flex justify-end">
          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-[#0C4319] hover:bg-[#082F12] text-white text-sm font-semibold transition-colors"
          >
            <Save className="h-4 w-4" />
            Save Settings
          </button>
        </div>
      </form>

      {/* Locations & Departments Management */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Locations */}
        <div className="forest-glass-light rounded-2xl p-6 space-y-4">
          <h3 className="font-display text-base font-bold text-[#082F12]">
            Location Management
          </h3>
          <form onSubmit={handleAddLocation} className="flex flex-wrap gap-2">
            <input
              type="text"
              required
              value={newLocCode}
              onChange={(e) => setNewLocCode(e.target.value)}
              placeholder="Code (e.g. HQ)"
              className="w-28 h-9 px-3 rounded-lg border border-[#0C4319]/20 text-xs font-mono uppercase"
            />
            <input
              type="text"
              required
              value={newLocName}
              onChange={(e) => setNewLocName(e.target.value)}
              placeholder="Location Name"
              className="flex-1 min-w-[140px] h-9 px-3 rounded-lg border border-[#0C4319]/20 text-xs"
            />
            <button
              type="submit"
              disabled={busy}
              className="h-9 px-3 rounded-lg bg-[#0C4319] text-white text-xs font-semibold inline-flex items-center gap-1"
            >
              <Plus className="h-3.5 w-3.5" />
              Add
            </button>
          </form>

          <div className="divide-y divide-[#0C4319]/8 border-t border-[#0C4319]/10">
            {locations.map((loc) => (
              <div key={loc.id} className="py-2.5 flex items-center justify-between text-xs">
                <div>
                  <span className="font-mono font-bold text-[#0C4319]">{loc.code}</span>
                  <span className="mx-2 text-[#082F12]/35">·</span>
                  <span className="text-[#082F12]">{loc.name}</span>
                </div>
                <button
                  type="button"
                  onClick={() => handleToggleLocation(loc)}
                  className={`font-semibold ${
                    loc.status === 'ACTIVE' ? 'text-[#0C4319]' : 'text-[#082F12]/45'
                  }`}
                >
                  {loc.status === 'ACTIVE' ? 'Active' : 'Inactive'}
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* Departments */}
        <div className="forest-glass-light rounded-2xl p-6 space-y-4">
          <h3 className="font-display text-base font-bold text-[#082F12]">
            Department Management
          </h3>
          <form onSubmit={handleAddDepartment} className="flex flex-wrap gap-2">
            <input
              type="text"
              required
              value={newDeptCode}
              onChange={(e) => setNewDeptCode(e.target.value)}
              placeholder="Code (e.g. IT)"
              className="w-28 h-9 px-3 rounded-lg border border-[#0C4319]/20 text-xs font-mono uppercase"
            />
            <input
              type="text"
              required
              value={newDeptName}
              onChange={(e) => setNewDeptName(e.target.value)}
              placeholder="Department Name"
              className="flex-1 min-w-[140px] h-9 px-3 rounded-lg border border-[#0C4319]/20 text-xs"
            />
            <button
              type="submit"
              disabled={busy}
              className="h-9 px-3 rounded-lg bg-[#0C4319] text-white text-xs font-semibold inline-flex items-center gap-1"
            >
              <Plus className="h-3.5 w-3.5" />
              Add
            </button>
          </form>

          <div className="divide-y divide-[#0C4319]/8 border-t border-[#0C4319]/10">
            {departments.map((dept) => (
              <div key={dept.id} className="py-2.5 flex items-center justify-between text-xs">
                <div>
                  <span className="font-mono font-bold text-[#0C4319]">{dept.code}</span>
                  <span className="mx-2 text-[#082F12]/35">·</span>
                  <span className="text-[#082F12]">{dept.name}</span>
                </div>
                <button
                  type="button"
                  onClick={() => handleToggleDepartment(dept)}
                  className={`font-semibold ${
                    dept.status === 'ACTIVE' ? 'text-[#0C4319]' : 'text-[#082F12]/45'
                  }`}
                >
                  {dept.status === 'ACTIVE' ? 'Active' : 'Inactive'}
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Connected Google Sheet Reference */}
      <div className="forest-glass-light rounded-2xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-bold text-[#082F12]">
              Google Sheets Database Connection
            </h3>
            <p className="text-xs text-[#082F12]/65 font-mono mt-0.5">
              Active Spreadsheet ID: {spreadsheetId || 'Not Linked'}
            </p>
          </div>
          {spreadsheetUrl && (
            <a
              href={spreadsheetUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#0C4319]/20 text-xs font-semibold text-[#0C4319] hover:bg-[#EDF2EC]"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Open in Google Sheets
            </a>
          )}
        </div>

        <form onSubmit={handleSwitchSheet} className="flex flex-wrap gap-3 pt-2">
          <input
            type="text"
            value={newSheetInput}
            onChange={(e) => setNewSheetInput(e.target.value)}
            placeholder="Switch to another Google Spreadsheet URL or ID..."
            className="flex-1 min-w-[240px] h-10 px-3 rounded-xl border border-[#0C4319]/20 text-sm"
          />
          <button
            type="submit"
            disabled={busy || !newSheetInput.trim()}
            className="inline-flex items-center gap-2 px-4 h-10 rounded-xl border border-[#0C4319] text-[#0C4319] hover:bg-[#0C4319] hover:text-white text-sm font-semibold transition-colors disabled:opacity-50"
          >
            <Link2 className="h-4 w-4" />
            Link Sheet
          </button>
        </form>
      </div>

      <ConfirmModal
        open={confirmSaveOpen}
        title="Save Portal Settings"
        description="Update corporate branding, logo, running number prefix, and user permissions in the Google Sheets Settings tab?"
        confirmLabel="Save Settings"
        busy={busy}
        onConfirm={handleConfirmSaveSettings}
        onCancel={() => setConfirmSaveOpen(false)}
      />
    </div>
  );
}
