import { useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  FileSpreadsheet,
  KeyRound,
  Link2,
  PlusCircle,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import { api, setApiCredentials } from '../lib/api.ts';
import type { UserRole } from '../types/portal.ts';

interface WorkspaceConnectViewProps {
  needsServiceAccount: boolean;
  needsSpreadsheet: boolean;
  userRole: UserRole;
  onConnected: (spreadsheetId?: string | null) => Promise<void> | void;
}

export function WorkspaceConnectView({
  needsServiceAccount,
  needsSpreadsheet,
  userRole,
  onConnected,
}: WorkspaceConnectViewProps) {
  const [sheetTitle, setSheetTitle] = useState('METRIO GROUP – IT Equipment Master List');
  const [existingUrl, setExistingUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [busyAction, setBusyAction] = useState<'check' | 'create' | 'link' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleRecheck = async () => {
    setError(null);
    setBusy(true);
    setBusyAction('check');
    try {
      await onConnected();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to connect to Google Sheets.');
    } finally {
      setBusy(false);
      setBusyAction(null);
    }
  };

  const handleCreateSheet = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    setBusyAction('create');
    try {
      const meta = await api.createMasterSheet(sheetTitle.trim());
      setApiCredentials({ spreadsheetId: meta.spreadsheetId });
      await onConnected(meta.spreadsheetId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create Google Spreadsheet.');
    } finally {
      setBusy(false);
      setBusyAction(null);
    }
  };

  const handleLinkSheet = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    setBusyAction('link');
    try {
      const meta = await api.linkMasterSheet(existingUrl.trim());
      setApiCredentials({ spreadsheetId: meta.spreadsheetId });
      await onConnected(meta.spreadsheetId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to link Google Spreadsheet.');
    } finally {
      setBusy(false);
      setBusyAction(null);
    }
  };

  return (
    <div className="max-w-3xl mx-auto py-8">
      <div className="forest-glass-light rounded-2xl p-6 sm:p-8">
        <div className="flex items-start gap-4 pb-6 border-b border-[#0C4319]/10">
          <div className="h-12 w-12 rounded-xl bg-[#EDF2EC] border border-[#0C4319]/15 flex items-center justify-center text-[#0C4319] shrink-0">
            <FileSpreadsheet className="h-6 w-6" />
          </div>
          <div>
            <h2 className="font-display text-xl font-bold text-[#082F12]">
              Google Sheets Master Database
            </h2>
            <p className="mt-1 text-sm text-[#082F12]/70 leading-relaxed">
              Metrio Group stores all IT Equipment, Users, Locations, Departments, Audit Logs, and
              Settings directly in Google Sheets—no Firebase or browser sign-in popups required.
            </p>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-5 rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-800"
          >
            {error}
          </div>
        )}

        {needsServiceAccount ? (
          <div className="mt-6 space-y-5">
            <div className="rounded-xl bg-[#EDF2EC] border border-[#0C4319]/20 p-5 space-y-3">
              <div className="flex items-center gap-2.5 text-sm font-bold text-[#082F12]">
                <KeyRound className="h-4 w-4 text-[#0C4319]" />
                Server Google Sheets Credentials Required
              </div>
              <p className="text-sm text-[#082F12]/80 leading-relaxed">
                To read and save IT Equipment records directly to your Google Sheet without user
                OAuth popups, configure a Google Cloud Service Account in your project environment
                secrets:
              </p>
              <ol className="list-decimal list-inside space-y-1.5 text-xs sm:text-sm text-[#082F12]/85">
                <li>
                  Enable <strong>Google Sheets API</strong> in Google Cloud Console and create a
                  Service Account JSON key.
                </li>
                <li>
                  Share your target Google Sheet as <strong>Editor</strong> with the Service Account
                  email address.
                </li>
                <li>
                  Add <code className="font-mono font-semibold">GOOGLE_SERVICE_ACCOUNT_EMAIL</code>,{' '}
                  <code className="font-mono font-semibold">GOOGLE_PRIVATE_KEY</code>, and{' '}
                  <code className="font-mono font-semibold">GOOGLE_SPREADSHEET_ID</code> to
                  environment secrets, then refresh.
                </li>
              </ol>
            </div>

            <button
              type="button"
              onClick={handleRecheck}
              disabled={busy}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0C4319] hover:bg-[#082F12] text-white text-sm font-semibold transition-colors disabled:opacity-60"
            >
              <RefreshCw className={`h-4 w-4 ${busyAction === 'check' ? 'animate-spin' : ''}`} />
              {busyAction === 'check' ? 'Checking Connection...' : 'Check Google Sheets Connection'}
            </button>
          </div>
        ) : needsSpreadsheet ? (
          userRole !== 'ADMIN' ? (
            <div className="mt-6 rounded-xl bg-[#EDF2EC] border border-[#0C4319]/15 p-5 flex items-start gap-3">
              <ShieldAlert className="h-5 w-5 text-[#9E8356] mt-0.5 shrink-0" />
              <div className="text-sm text-[#082F12]/80">
                Service Account connected, but no Master Google Sheet has been linked yet. Please ask
                a Metrio Group Administrator to create or link the Master Google Sheet first.
              </div>
            </div>
          ) : (
            <div className="mt-6 space-y-5">
              <div className="rounded-xl bg-[#EDF2EC] border border-[#0C4319]/20 px-4 py-3 flex items-center gap-3 text-sm text-[#082F12]">
                <CheckCircle2 className="h-5 w-5 text-[#0C4319] shrink-0" />
                <span>
                  <strong>Google Service Account connected!</strong> Create a new Master Google
                  Sheet or paste an existing Google Sheet URL below to open the Dashboard.
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <form
                  onSubmit={handleCreateSheet}
                  className="rounded-xl bg-[#F7F8F5] border border-[#0C4319]/15 p-5 flex flex-col justify-between"
                >
                  <div>
                    <div className="flex items-center gap-2 text-sm font-semibold text-[#082F12]">
                      <PlusCircle className="h-4 w-4 text-[#0C4319]" />
                      Create New Master Google Sheet
                    </div>
                    <p className="mt-2 text-xs text-[#082F12]/65 leading-relaxed">
                      Creates a new spreadsheet with all 6 required tabs (Equipment, Users,
                      Locations, Departments, Audit Logs, Settings) and 14 equipment headers.
                    </p>
                    <label className="block mt-4 text-xs font-semibold text-[#082F12]/80 mb-1.5">
                      Spreadsheet Name
                    </label>
                    <input
                      type="text"
                      required
                      value={sheetTitle}
                      onChange={(e) => setSheetTitle(e.target.value)}
                      className="w-full h-10 px-3 rounded-lg border border-[#0C4319]/20 bg-white text-sm text-[#082F12] focus:outline-none focus:border-[#0C4319]"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={busy}
                    className="mt-5 w-full h-10 rounded-lg bg-[#0C4319] hover:bg-[#082F12] text-white text-sm font-semibold transition-colors disabled:opacity-60"
                  >
                    {busyAction === 'create'
                      ? 'Creating & Loading Dashboard...'
                      : 'Create Sheet & Open Dashboard'}
                  </button>
                </form>

                <form
                  onSubmit={handleLinkSheet}
                  className="rounded-xl bg-[#F7F8F5] border border-[#0C4319]/15 p-5 flex flex-col justify-between"
                >
                  <div>
                    <div className="flex items-center gap-2 text-sm font-semibold text-[#082F12]">
                      <Link2 className="h-4 w-4 text-[#9E8356]" />
                      Link Existing Google Sheet
                    </div>
                    <p className="mt-2 text-xs text-[#082F12]/65 leading-relaxed">
                      Paste the Spreadsheet URL or ID (shared with your Service Account email).
                      Missing tabs and headers will be initialized without overwriting existing rows.
                    </p>
                    <label className="block mt-4 text-xs font-semibold text-[#082F12]/80 mb-1.5">
                      Google Sheet URL or ID
                    </label>
                    <input
                      type="text"
                      required
                      value={existingUrl}
                      onChange={(e) => setExistingUrl(e.target.value)}
                      placeholder="https://docs.google.com/spreadsheets/d/..."
                      className="w-full h-10 px-3 rounded-lg border border-[#0C4319]/20 bg-white text-sm text-[#082F12] focus:outline-none focus:border-[#0C4319]"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={busy}
                    className="mt-5 w-full h-10 rounded-lg border border-[#0C4319] text-[#0C4319] hover:bg-[#0C4319] hover:text-white text-sm font-semibold transition-colors disabled:opacity-60"
                  >
                    {busyAction === 'link'
                      ? 'Linking & Loading Dashboard...'
                      : 'Verify, Link & Open Dashboard'}
                  </button>
                </form>
              </div>
            </div>
          )
        ) : null}
      </div>
    </div>
  );
}
