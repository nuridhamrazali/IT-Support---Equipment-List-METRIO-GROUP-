import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { CheckCircle2, X, XCircle } from 'lucide-react';
import { AppShell, type PortalTab } from './components/AppShell.tsx';
import { AuditLogsView } from './components/AuditLogsView.tsx';
import { DashboardView } from './components/DashboardView.tsx';
import { EquipmentFormView } from './components/EquipmentFormView.tsx';
import {
  EquipmentListView,
  type EquipmentFilterState,
} from './components/EquipmentListView.tsx';
import { LoginPage } from './components/LoginPage.tsx';
import { ReportsView } from './components/ReportsView.tsx';
import { SettingsView } from './components/SettingsView.tsx';
import { UsersView } from './components/UsersView.tsx';
import { WarrantyMaintenanceView } from './components/WarrantyMaintenanceView.tsx';
import { WorkspaceConnectView } from './components/WorkspaceConnectView.tsx';
import { api, clearApiCredentials, setApiCredentials } from './lib/api.ts';
import { isSafeLogoDataUrl } from './lib/format.ts';
import type {
  AuditLogEntry,
  AuthBootstrapStatus,
  AuthSession,
  EquipmentRecord,
  LookupItem,
  MaintenanceLogEntry,
  PortalSettings,
  PortalUser,
} from './types/portal.ts';

const DEFAULT_SETTINGS: PortalSettings = {
  companyName: 'METRIO GROUP',
  appTitle: 'IT EQUIPMENT MASTER LIST',
  appSubtitle: 'Internal IT Asset Management Portal',
  logoDataUrl: '',
  itSupportCanExport: true,
  runningNoPrefix: 'MG-IT-',
};

interface ToastState {
  type: 'success' | 'error';
  message: string;
}

export default function App() {
  const prefersReducedMotion = useReducedMotion();
  const [bootstrap, setBootstrap] = useState<AuthBootstrapStatus | null>(null);
  const [session, setSession] = useState<AuthSession | null>(null);
  const [activeTab, setActiveTab] = useState<PortalTab>('dashboard');
  const [editingRecord, setEditingRecord] = useState<EquipmentRecord | null>(null);

  const [needsSpreadsheet, setNeedsSpreadsheet] = useState(false);
  const [needsServiceAccount, setNeedsServiceAccount] = useState(false);
  const [spreadsheetId, setSpreadsheetId] = useState<string | null>(null);
  const [spreadsheetUrl, setSpreadsheetUrl] = useState<string | null>(null);

  const [equipment, setEquipment] = useState<EquipmentRecord[]>([]);
  const [locations, setLocations] = useState<LookupItem[]>([]);
  const [departments, setDepartments] = useState<LookupItem[]>([]);
  const [settings, setSettings] = useState<PortalSettings>(DEFAULT_SETTINGS);
  const [users, setUsers] = useState<PortalUser[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [maintenanceLogs, setMaintenanceLogs] = useState<MaintenanceLogEntry[]>([]);

  const [loadingData, setLoadingData] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);

  const showToast = useCallback((type: 'success' | 'error', message: string) => {
    setToast({ type, message });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(timer);
  }, [toast]);

  const activeLogoDataUrl = settings.logoDataUrl || bootstrap?.logoDataUrl || '';

  useEffect(() => {
    const applyFaviconHref = (href: string) => {
      const links = document.querySelectorAll<HTMLLinkElement>(
        "link[rel='icon'], link[rel='shortcut icon'], link[rel='apple-touch-icon']"
      );
      links.forEach((link) => {
        if (link.rel === 'icon' && link.sizes.value === '32x32' && href === '/favicon.png') {
          link.href = '/favicon-32x32.png';
        } else if (link.rel === 'apple-touch-icon' && href === '/favicon.png') {
          link.href = '/apple-touch-icon.png';
        } else {
          link.href = href;
        }
      });
    };

    if (!activeLogoDataUrl || !isSafeLogoDataUrl(activeLogoDataUrl)) {
      applyFaviconHref('/favicon.png');
      return;
    }

    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      const size = 128;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        applyFaviconHref(activeLogoDataUrl);
        return;
      }

      const r = 24;
      const inset = 4;
      const w = size - inset * 2;
      ctx.beginPath();
      ctx.roundRect(inset, inset, w, w, r);
      ctx.fillStyle = '#F7F8F5';
      ctx.fill();
      ctx.lineWidth = 5;
      ctx.strokeStyle = '#9E8356';
      ctx.stroke();

      const maxInner = size - 28;
      const scale = Math.min(maxInner / (img.naturalWidth || maxInner), maxInner / (img.naturalHeight || maxInner));
      const drawW = (img.naturalWidth || maxInner) * scale;
      const drawH = (img.naturalHeight || maxInner) * scale;
      ctx.drawImage(img, (size - drawW) / 2, (size - drawH) / 2, drawW, drawH);

      applyFaviconHref(canvas.toDataURL('image/png'));
    };
    img.onerror = () => {
      if (!cancelled) applyFaviconHref('/favicon.png');
    };
    img.src = activeLogoDataUrl;

    return () => {
      cancelled = true;
    };
  }, [activeLogoDataUrl]);

  const loadBootstrapStatus = useCallback(async () => {
    try {
      const status = await api.getAuthBootstrap();
      setBootstrap(status);
    } catch {
      setBootstrap({
        needsFirstRunAdmin: true,
        hasServiceAccount: false,
        hasLinkedSpreadsheet: false,
        spreadsheetId: null,
        companyName: 'METRIO GROUP',
        appTitle: 'IT EQUIPMENT MASTER LIST',
        appSubtitle: 'Internal IT Asset Management Portal',
        logoDataUrl: '',
      });
    }
  }, []);

  useEffect(() => {
    loadBootstrapStatus();
  }, [loadBootstrapStatus]);

  const loadPortalData = useCallback(async (forceSchemaSync = false) => {
    setLoadingData(true);
    try {
      const data = await api.getPortalBootstrap(forceSchemaSync);
      setNeedsSpreadsheet(data.needsSpreadsheet);
      setNeedsServiceAccount(data.needsServiceAccount);

      if (!data.needsSpreadsheet && !data.needsServiceAccount) {
        if (data.workspace) {
          setSpreadsheetId(data.workspace.spreadsheetId);
          setSpreadsheetUrl(data.workspace.spreadsheetUrl);
        }
        setEquipment(data.equipment || []);
        setLocations(data.locations || []);
        setDepartments(data.departments || []);
        if (data.settings) setSettings(data.settings);
        setUsers(data.users || []);
        setAuditLogs(data.auditLogs || []);
        setMaintenanceLogs(data.maintenanceLogs || []);
      }
    } catch (err) {
      const e = err as Error & { code?: string; status?: number };
      if (e.code === 'GOOGLE_SERVICE_ACCOUNT_REQUIRED') {
        setNeedsServiceAccount(true);
      } else if (e.status === 401) {
        clearApiCredentials();
        setSession(null);
      } else {
        showToast('error', e.message || 'Failed to sync with Google Sheets.');
      }
    } finally {
      setLoadingData(false);
    }
  }, [showToast]);

  const handleAuthenticated = async (authSession: AuthSession) => {
    setApiCredentials({
      sessionToken: authSession.token,
      spreadsheetId: authSession.spreadsheetId ?? null,
    });
    setSession(authSession);
    setSpreadsheetId(authSession.spreadsheetId);
    setSpreadsheetUrl(authSession.spreadsheetUrl);
    setActiveTab('dashboard');
    await loadPortalData();
  };

  const handleSignOut = async () => {
    clearApiCredentials();
    setSession(null);
    setEquipment([]);
    setUsers([]);
    setAuditLogs([]);
    setMaintenanceLogs([]);
    setNeedsSpreadsheet(false);
    setNeedsServiceAccount(false);
    await loadBootstrapStatus();
  };

  const handleDeleteEquipment = async (id: string) => {
    try {
      await api.deleteEquipment(id);
      showToast('success', 'Equipment record deleted from Google Sheets.');
      await loadPortalData();
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to delete record.');
    }
  };

  const handleExportFiltered = async (filters: EquipmentFilterState) => {
    try {
      const filename = await api.downloadReport({
        format: 'xlsx',
        scope: 'filtered',
        filters: {
          search: filters.search,
          loc: filters.loc,
          dept: filters.dept,
          pcNotebook: filters.pcNotebook,
          cpu: filters.cpu,
          ram: filters.ram,
          storage: filters.storage,
          dateFrom: filters.dateFrom,
          dateTo: filters.dateTo,
        },
      });
      showToast('success', `Downloaded ${filename}`);
      if (session?.user.role === 'ADMIN') {
        await loadPortalData();
      }
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to export report.');
    }
  };

  const canExport = session ? session.user.role === 'ADMIN' || settings.itSupportCanExport : false;
  const pendingUsersCount = users.filter((u) => u.status === 'PENDING').length;

  const activeContentKey =
    needsServiceAccount || needsSpreadsheet
      ? 'workspace-connect'
      : activeTab === 'edit-equipment'
      ? `edit-equipment-${editingRecord?.id || 'current'}`
      : activeTab;

  return (
    <>
      <AnimatePresence mode="wait">
        {!bootstrap ? (
          <motion.div
            key="loading"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="min-h-screen bg-[#082F12] flex items-center justify-center text-white text-sm"
          >
            Loading METRIO GROUP IT Equipment Master List...
          </motion.div>
        ) : !session ? (
          <motion.div
            key="login"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, scale: 0.965, y: -10 }
            }
            transition={{ duration: 0.26, ease: [0.16, 1, 0.3, 1] }}
          >
            <LoginPage bootstrap={bootstrap} onAuthenticated={handleAuthenticated} />
          </motion.div>
        ) : (
          <motion.div
            key="portal"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
          >
            <AppShell
              activeTab={activeTab}
              onSelectTab={(tab) => {
                if (tab !== 'edit-equipment') setEditingRecord(null);
                setActiveTab(tab);
              }}
              user={session.user}
              settings={settings}
              spreadsheetUrl={spreadsheetUrl}
              pendingUsersCount={pendingUsersCount}
              syncing={loadingData}
              onSync={() => loadPortalData(true)}
              onSignOut={handleSignOut}
            >
              <AnimatePresence mode="wait">
                <motion.div
                  key={activeContentKey}
                  initial={
                    prefersReducedMotion
                      ? { opacity: 0 }
                      : { opacity: 0, scale: 0.965, y: 12 }
                  }
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={
                    prefersReducedMotion
                      ? { opacity: 0 }
                      : { opacity: 0, scale: 0.97, y: -8 }
                  }
                  transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
                >
                  {needsServiceAccount || needsSpreadsheet ? (
                    <WorkspaceConnectView
                      needsServiceAccount={needsServiceAccount}
                      needsSpreadsheet={needsSpreadsheet}
                      userRole={session.user.role}
                      onConnected={async (newSheetId) => {
                        if (newSheetId) {
                          setSpreadsheetId(newSheetId);
                        }
                        await loadPortalData();
                      }}
                    />
                  ) : (
                    <>
                      {activeTab === 'dashboard' && (
                        <DashboardView
                          equipment={equipment}
                          userName={session.user.name}
                          onAddEquipment={() => setActiveTab('add-equipment')}
                          onViewList={() => setActiveTab('equipment')}
                        />
                      )}

            {activeTab === 'equipment' && (
              <EquipmentListView
                equipment={equipment}
                locations={locations}
                departments={departments}
                userRole={session.user.role}
                canExport={canExport}
                onAddNew={() => setActiveTab('add-equipment')}
                onEdit={(record) => {
                  setEditingRecord(record);
                  setActiveTab('edit-equipment');
                }}
                onDelete={handleDeleteEquipment}
                onExportFiltered={handleExportFiltered}
              />
            )}

            {(activeTab === 'add-equipment' || activeTab === 'edit-equipment') && (
              <EquipmentFormView
                mode={activeTab === 'edit-equipment' ? 'edit' : 'add'}
                initialRecord={activeTab === 'edit-equipment' ? editingRecord : null}
                existingEquipment={equipment}
                locations={locations}
                departments={departments}
                onSaved={async (saved, isEdit) => {
                  showToast(
                    'success',
                    isEdit
                      ? `Updated "${saved.runningNo}" in Google Sheets.`
                      : `Added "${saved.runningNo}" to Google Sheets.`
                  );
                  setEditingRecord(null);
                  setActiveTab('equipment');
                  await loadPortalData();
                }}
                onCancel={() => {
                  setEditingRecord(null);
                  setActiveTab('equipment');
                }}
              />
            )}

            {activeTab === 'warranty-maintenance' && (
              <WarrantyMaintenanceView
                equipment={equipment}
                maintenanceLogs={maintenanceLogs}
                currentUserName={session.user.name}
                onRefresh={async () => {
                  await loadPortalData(true);
                }}
                onDataChanged={loadPortalData}
                onSuccess={(msg) => showToast('success', msg)}
                onError={(msg) => showToast('error', msg)}
              />
            )}

            {activeTab === 'reports' && (
              <ReportsView
                equipment={equipment}
                locations={locations}
                departments={departments}
                canExport={canExport}
                onSuccess={(msg) => showToast('success', msg)}
                onError={(msg) => showToast('error', msg)}
              />
            )}

            {activeTab === 'users' && session.user.role === 'ADMIN' && (
              <UsersView
                users={users}
                currentUserEmail={session.user.email}
                onUserChanged={loadPortalData}
                onSuccess={(msg) => showToast('success', msg)}
                onError={(msg) => showToast('error', msg)}
              />
            )}

            {activeTab === 'audit-logs' && session.user.role === 'ADMIN' && (
              <AuditLogsView
                equipment={equipment}
                maintenanceLogs={maintenanceLogs}
                onRefresh={async () => {
                  await loadPortalData(true);
                }}
              />
            )}

            {activeTab === 'settings' && session.user.role === 'ADMIN' && (
              <SettingsView
                settings={settings}
                locations={locations}
                departments={departments}
                spreadsheetUrl={spreadsheetUrl}
                spreadsheetId={spreadsheetId}
                onUpdated={loadPortalData}
                onSuccess={(msg) => showToast('success', msg)}
                onError={(msg) => showToast('error', msg)}
              />
            )}
                    </>
                  )}
                </motion.div>
              </AnimatePresence>
            </AppShell>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Global Toast Notification */}
      <AnimatePresence>
        {toast && (
          <motion.div
            key={toast.message}
            role="status"
            initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 10, scale: 0.96 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className={`fixed bottom-5 right-5 z-50 max-w-md rounded-xl px-4 py-3 shadow-xl border flex items-center gap-3 text-sm ${
              toast.type === 'success'
                ? 'bg-[#082F12] text-white border-[#9E8356]/60'
                : 'bg-red-800 text-white border-red-400/40'
            }`}
          >
            {toast.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 text-[#9E8356] shrink-0" />
            ) : (
              <XCircle className="h-4 w-4 text-red-200 shrink-0" />
            )}
            <span className="flex-1">{toast.message}</span>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="p-1 rounded hover:bg-white/10"
              aria-label="Dismiss notification"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
