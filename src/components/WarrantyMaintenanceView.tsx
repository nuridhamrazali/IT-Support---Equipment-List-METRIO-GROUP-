import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Laptop,
  Monitor,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Wrench,
} from 'lucide-react';
import { api } from '../lib/api.ts';
import {
  computeWarrantyExpiryIso,
  formatDateDmy,
  formatDateTimeReadable,
  formatRm,
  getWarrantyStatus,
  type WarrantyHealthStatus,
} from '../lib/format.ts';
import {
  MAINTENANCE_CATEGORIES,
  type EquipmentRecord,
  type MaintenanceLogEntry,
} from '../types/portal.ts';

interface WarrantyMaintenanceViewProps {
  equipment: EquipmentRecord[];
  maintenanceLogs: MaintenanceLogEntry[];
  currentUserName: string;
  onRefresh: () => Promise<void>;
  onDataChanged: () => Promise<void>;
  onSuccess: (msg: string) => void;
  onError: (msg: string) => void;
}

const WARRANTY_PRESETS = [
  '1 Year',
  '2 Years',
  '3 Years',
  '4 Years',
  '5 Years',
  '6 Months',
  'No Warranty',
  'Custom',
] as const;

function getTodayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

function inferWarrantyStartIso(
  endIsoOrDmy: string,
  periodLabel: string,
  fallbackStartIso?: string
): string {
  if (fallbackStartIso && /^\d{4}-\d{2}-\d{2}$/.test(fallbackStartIso.trim())) {
    return fallbackStartIso.trim();
  }
  const endDmyMatch = (endIsoOrDmy || '').trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  const endIso = endDmyMatch
    ? `${endDmyMatch[3]}-${endDmyMatch[2]}-${endDmyMatch[1]}`
    : (endIsoOrDmy || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(endIso)) return '';

  const norm = (periodLabel || '').trim().toLowerCase();
  const yearMatch = norm.match(/(\d+)\s*(?:year|yr|y)\b/);
  const monthMatch = norm.match(/(\d+)\s*(?:month|mth|mo|m)\b/);
  const base = new Date(`${endIso}T00:00:00Z`);
  if (Number.isNaN(base.getTime())) return '';

  if (yearMatch) {
    base.setUTCFullYear(base.getUTCFullYear() - Number.parseInt(yearMatch[1], 10));
    return base.toISOString().slice(0, 10);
  }
  if (monthMatch) {
    base.setUTCMonth(base.getUTCMonth() - Number.parseInt(monthMatch[1], 10));
    return base.toISOString().slice(0, 10);
  }
  return '';
}

function formatWarrantyDateRange(
  startDateIso: string | undefined,
  periodLabel: string,
  expiryIso: string
): string {
  if (!expiryIso) return '';
  const startIso = inferWarrantyStartIso(expiryIso, periodLabel, startDateIso);
  if (startIso) {
    return `From ${formatDateDmy(startIso)} to ${formatDateDmy(expiryIso)}`;
  }
  return `Until ${formatDateDmy(expiryIso)}`;
}

function matchMaintenanceForDevice(
  device: EquipmentRecord,
  allLogs: MaintenanceLogEntry[]
): MaintenanceLogEntry[] {
  const id = device.id.trim().toLowerCase();
  const tag = device.serviceTagNo.trim().toLowerCase();
  const run = device.runningNo.trim().toLowerCase();

  return allLogs.filter((m) => {
    if (id && m.equipmentId.trim().toLowerCase() === id) return true;
    if (tag && m.serviceTagNo.trim().toLowerCase() === tag) return true;
    if (run && m.runningNo.trim().toLowerCase() === run) return true;
    return false;
  });
}

function WarrantyBadge({
  status,
  daysRemaining,
  expiryIso,
}: {
  status: WarrantyHealthStatus;
  daysRemaining: number | null;
  expiryIso: string;
}) {
  if (status === 'EXPIRED') {
    const overdueDays = daysRemaining !== null ? Math.abs(daysRemaining) : 0;
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-red-100 text-red-800 border border-red-200 text-xs font-semibold whitespace-nowrap">
        <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
        Expired{overdueDays > 0 ? ` (${overdueDays}d ago)` : ''}
      </span>
    );
  }
  if (status === 'EXPIRING_SOON') {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-amber-100 text-amber-800 border border-amber-200 text-xs font-semibold whitespace-nowrap">
        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
        Expiring in {daysRemaining}d
      </span>
    );
  }
  if (status === 'ACTIVE') {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-semibold whitespace-nowrap">
        <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
        Active · {formatDateDmy(expiryIso)}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-slate-100 text-slate-600 border border-slate-200 text-xs font-medium whitespace-nowrap">
      <Clock className="h-3.5 w-3.5 shrink-0" />
      Not Set
    </span>
  );
}

export function WarrantyMaintenanceView({
  equipment,
  maintenanceLogs,
  currentUserName,
  onRefresh,
  onDataChanged,
  onSuccess,
  onError,
}: WarrantyMaintenanceViewProps) {
  const [refreshing, setRefreshing] = useState(false);

  // Device picker filters
  const [deviceSearch, setDeviceSearch] = useState('');
  const [deviceKindFilter, setDeviceKindFilter] = useState<'ALL' | 'Notebook' | 'PC'>('ALL');
  const [warrantyFilter, setWarrantyFilter] = useState<'ALL' | WarrantyHealthStatus>('ALL');
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');

  // Warranty coverage form state
  const [editWarrantyPeriod, setEditWarrantyPeriod] = useState<string>('');
  const [editWarrantyExpiry, setEditWarrantyExpiry] = useState<string>('');
  const [savingWarranty, setSavingWarranty] = useState(false);

  // Maintenance log form state
  const [showAddMaintenanceForm, setShowAddMaintenanceForm] = useState(true);
  const [maintCategory, setMaintCategory] = useState<string>(MAINTENANCE_CATEGORIES[0]);
  const [maintDate, setMaintDate] = useState<string>(getTodayIso());
  const [maintPerformedBy, setMaintPerformedBy] = useState<string>(currentUserName);
  const [maintCostRm, setMaintCostRm] = useState<string>('0.00');
  const [maintDescription, setMaintDescription] = useState<string>('');
  const [savingMaintenance, setSavingMaintenance] = useState(false);

  const enrichedDevices = useMemo(() => {
    return equipment
      .map((item) => {
        const deviceLogs = matchMaintenanceForDevice(item, maintenanceLogs);
        const warranty = getWarrantyStatus(item);
        const warrantyRange = formatWarrantyDateRange(
          item.requestDate,
          warranty.periodLabel,
          warranty.expiryIso
        );
        const deviceKind = item.pcNotebook === 'Notebook' ? 'Laptop' : 'Computer';
        const deviceName = item.computerName.trim() || item.model.trim() || item.runningNo;
        const specSummary = [item.cpu, item.ram, item.storage].filter(Boolean).join(' · ');
        const totalMaintCost = deviceLogs.reduce((acc, m) => acc + (m.costRm || 0), 0);
        return {
          record: item,
          deviceKind,
          deviceName,
          warranty,
          warrantyRange,
          specSummary,
          deviceLogs,
          totalMaintCost,
        };
      })
      .sort((a, b) =>
        a.deviceName.localeCompare(b.deviceName, undefined, {
          numeric: true,
          sensitivity: 'base',
        })
      );
  }, [equipment, maintenanceLogs]);

  const filteredDevices = useMemo(() => {
    const q = deviceSearch.trim().toLowerCase();
    return enrichedDevices.filter((d) => {
      if (deviceKindFilter !== 'ALL' && d.record.pcNotebook !== deviceKindFilter) return false;
      if (warrantyFilter !== 'ALL' && d.warranty.status !== warrantyFilter) return false;
      if (q) {
        const tokens = q.split(/\s+/).filter(Boolean);
        const typeAliases =
          d.record.pcNotebook === 'PC' ? 'pc computer desktop' : 'notebook laptop';
        const hay = [
          typeAliases,
          d.deviceKind,
          d.deviceName,
          d.record.computerName,
          d.record.runningNo,
          d.record.serviceTagNo,
          d.record.model,
          d.record.cpu || '',
          d.record.ram || '',
          d.record.storage || '',
          d.record.name,
          d.record.loc,
          d.record.dept,
          d.warranty.periodLabel,
          d.warrantyRange,
        ]
          .join(' ')
          .toLowerCase();
        if (!tokens.every((tok) => hay.includes(tok))) return false;
      }
      return true;
    });
  }, [enrichedDevices, deviceSearch, deviceKindFilter, warrantyFilter]);

  useEffect(() => {
    if (filteredDevices.length === 0) {
      setSelectedDeviceId('');
      return;
    }
    const stillExists = filteredDevices.some((d) => d.record.id === selectedDeviceId);
    if (!stillExists) {
      setSelectedDeviceId(filteredDevices[0].record.id);
    }
  }, [filteredDevices, selectedDeviceId]);

  const selectedDevice = useMemo(() => {
    if (!selectedDeviceId) return null;
    return filteredDevices.find((d) => d.record.id === selectedDeviceId) || null;
  }, [filteredDevices, selectedDeviceId]);

  const selectedIndex = useMemo(() => {
    if (!selectedDevice) return -1;
    return filteredDevices.findIndex((d) => d.record.id === selectedDevice.record.id);
  }, [filteredDevices, selectedDevice]);

  useEffect(() => {
    if (!selectedDevice) {
      setEditWarrantyPeriod('');
      setEditWarrantyExpiry('');
      return;
    }
    const period = selectedDevice.record.warrantyPeriod || '';
    const expiry =
      selectedDevice.record.warrantyExpiry ||
      (period && selectedDevice.record.requestDate
        ? computeWarrantyExpiryIso(selectedDevice.record.requestDate, period)
        : '');
    setEditWarrantyPeriod(period);
    setEditWarrantyExpiry(expiry);
  }, [
    selectedDevice?.record.id,
    selectedDevice?.record.warrantyPeriod,
    selectedDevice?.record.warrantyExpiry,
    selectedDevice?.record.requestDate,
  ]);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  };

  const handleSelectPrevDevice = () => {
    if (filteredDevices.length === 0 || selectedIndex <= 0) return;
    setSelectedDeviceId(filteredDevices[selectedIndex - 1].record.id);
  };

  const handleSelectNextDevice = () => {
    if (filteredDevices.length === 0 || selectedIndex < 0 || selectedIndex >= filteredDevices.length - 1) {
      return;
    }
    setSelectedDeviceId(filteredDevices[selectedIndex + 1].record.id);
  };

  const handleSaveWarranty = async () => {
    if (!selectedDevice) return;
    setSavingWarranty(true);
    try {
      await api.updateEquipmentWarranty(selectedDevice.record.id, {
        warrantyPeriod: editWarrantyPeriod.trim(),
        warrantyExpiry: editWarrantyPeriod === 'No Warranty' ? '' : editWarrantyExpiry.trim(),
      });
      onSuccess(
        `Warranty updated for ${selectedDevice.deviceName} (${selectedDevice.record.serviceTagNo}).`
      );
      await onDataChanged();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to update warranty.');
    } finally {
      setSavingWarranty(false);
    }
  };

  const handleCreateMaintenance = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedDevice) return;
    if (!maintDescription.trim()) {
      onError('Please enter maintenance / replacement details.');
      return;
    }

    setSavingMaintenance(true);
    try {
      await api.createMaintenanceLog({
        equipmentId: selectedDevice.record.id,
        runningNo: selectedDevice.record.runningNo,
        serviceTagNo: selectedDevice.record.serviceTagNo,
        maintenanceDate: maintDate || getTodayIso(),
        category: maintCategory,
        description: maintDescription.trim(),
        performedBy: maintPerformedBy.trim() || currentUserName,
        costRm: Number.parseFloat(maintCostRm || '0') || 0,
      });
      onSuccess(
        `Logged "${maintCategory}" maintenance for ${selectedDevice.record.serviceTagNo || selectedDevice.deviceName}.`
      );
      setMaintDescription('');
      setMaintCostRm('0.00');
      await onDataChanged();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to record maintenance log.');
    } finally {
      setSavingMaintenance(false);
    }
  };

  const resetFilters = () => {
    setDeviceSearch('');
    setDeviceKindFilter('ALL');
    setWarrantyFilter('ALL');
  };

  return (
    <div className="space-y-6">
      {/* Page Title */}
      <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
        <div>
          <h2 className="font-display text-2xl font-bold text-white">Warranty / Maintenance</h2>
          <p className="mt-1 text-sm text-white/75">
            Update device warranty coverage periods and record hardware repairs, servicing, or upgrades directly to Google Sheets.
          </p>
        </div>

        <button
          type="button"
          onClick={handleRefresh}
          disabled={refreshing}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-xl border border-white/22 bg-white/12 hover:bg-white/22 backdrop-blur-md text-white transition-colors whitespace-nowrap"
        >
          <RefreshCw className={`h-4 w-4 text-[#DFC48C] ${refreshing ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {/* Device Picker & Selected Device Summary */}
      <div className="forest-glass-light rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-bold text-[#0C4319]">
              Select Equipment Device
            </h3>
            <p className="text-xs text-[#082F12]/65">
              Search and pick any computer or laptop to manage its warranty expiry and maintenance history.
            </p>
          </div>
          <span className="text-xs font-semibold text-[#0C4319] bg-[#EDF2EC] border border-[#0C4319]/15 px-3 py-1 rounded-lg tabular-nums">
            {filteredDevices.length} of {enrichedDevices.length} devices
          </span>
        </div>

        {/* Search & Quick Filters */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-6 relative">
            <Search className="h-4 w-4 text-[#082F12]/45 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={deviceSearch}
              onChange={(e) => setDeviceSearch(e.target.value)}
              placeholder="Search Computer Name, Running No., Service Tag, User, Model, or Spec..."
              className="w-full h-10 pl-9 pr-3 rounded-xl border border-[#0C4319]/20 bg-white text-sm text-[#082F12] focus:outline-none focus:border-[#0C4319] focus:ring-2 focus:ring-[#9E8356]/30"
            />
          </div>

          <div className="md:col-span-2">
            <select
              value={deviceKindFilter}
              onChange={(e) => setDeviceKindFilter(e.target.value as 'ALL' | 'Notebook' | 'PC')}
              aria-label="Filter by Device Type"
              className="w-full h-10 px-3 rounded-xl border border-[#0C4319]/20 bg-white text-xs font-medium text-[#082F12]"
            >
              <option value="ALL">All Types</option>
              <option value="Notebook">Laptop Only</option>
              <option value="PC">Computer Only</option>
            </select>
          </div>

          <div className="md:col-span-3">
            <select
              value={warrantyFilter}
              onChange={(e) => setWarrantyFilter(e.target.value as 'ALL' | WarrantyHealthStatus)}
              aria-label="Filter by Warranty Status"
              className="w-full h-10 px-3 rounded-xl border border-[#0C4319]/20 bg-white text-xs font-medium text-[#082F12]"
            >
              <option value="ALL">All Warranty Status</option>
              <option value="ACTIVE">Active Warranty</option>
              <option value="EXPIRING_SOON">Expiring Soon (&le;60d)</option>
              <option value="EXPIRED">Expired</option>
              <option value="NOT_SET">Not Set</option>
            </select>
          </div>

          <div className="md:col-span-1 flex justify-end">
            <button
              type="button"
              onClick={resetFilters}
              title="Reset Filters"
              aria-label="Reset Filters"
              className="w-full h-10 px-3 rounded-xl border border-[#0C4319]/20 bg-white hover:bg-[#EDF2EC] text-[#082F12] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Device Select Dropdown + Prev/Next */}
        {filteredDevices.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#0C4319]/25 bg-white/60 p-6 text-center text-sm text-[#082F12]/65">
            No devices match your current search or filters.
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex-1 min-w-[260px]">
              <select
                value={selectedDeviceId}
                onChange={(e) => setSelectedDeviceId(e.target.value)}
                aria-label="Choose device"
                className="w-full h-10 px-3 rounded-xl border border-[#0C4319]/25 bg-white text-sm font-medium text-[#082F12] focus:outline-none focus:border-[#0C4319] focus:ring-2 focus:ring-[#9E8356]/30"
              >
                {filteredDevices.map((d) => (
                  <option key={d.record.id} value={d.record.id}>
                    {d.deviceName} · {d.record.runningNo} · {d.record.serviceTagNo} —{' '}
                    {d.record.name || 'Unassigned'} ({d.record.model})
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={handleSelectPrevDevice}
                disabled={selectedIndex <= 0}
                title="Previous device"
                aria-label="Previous device"
                className="h-10 w-10 rounded-xl border border-[#0C4319]/20 bg-white hover:bg-[#EDF2EC] disabled:opacity-40 flex items-center justify-center text-[#082F12] transition-colors"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={handleSelectNextDevice}
                disabled={selectedIndex < 0 || selectedIndex >= filteredDevices.length - 1}
                title="Next device"
                aria-label="Next device"
                className="h-10 w-10 rounded-xl border border-[#0C4319]/20 bg-white hover:bg-[#EDF2EC] disabled:opacity-40 flex items-center justify-center text-[#082F12] transition-colors"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        {/* Complete Device Details */}
        {selectedDevice && (
          <div className="rounded-xl border border-[#0C4319]/15 bg-[#F7F8F5] p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#0C4319]/10">
              <div className="flex items-center gap-2">
                <span className="h-7 w-7 rounded-lg bg-[#0C4319] text-[#DFC48C] flex items-center justify-center shrink-0">
                  {selectedDevice.record.pcNotebook === 'Notebook' ? (
                    <Laptop className="h-3.5 w-3.5" />
                  ) : (
                    <Monitor className="h-3.5 w-3.5" />
                  )}
                </span>
                <h4 className="font-display text-sm font-bold text-[#0C4319]">
                  Complete Device Details
                </h4>
                <span className="text-xs font-mono text-[#082F12]/60">
                  ({selectedDevice.record.runningNo})
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <WarrantyBadge
                  status={selectedDevice.warranty.status}
                  daysRemaining={selectedDevice.warranty.daysRemaining}
                  expiryIso={selectedDevice.warranty.expiryIso}
                />
                {selectedDevice.totalMaintCost > 0 && (
                  <span className="px-2.5 py-0.5 rounded-md bg-white border border-[#9E8356]/35 text-xs font-mono font-semibold text-[#0C4319]">
                    Total Repair Cost: {formatRm(selectedDevice.totalMaintCost)}
                  </span>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
              <div>
                <span className="text-[#082F12]/55">Computer Name</span>
                <p className="font-semibold text-[#082F12] font-mono mt-0.5">
                  {selectedDevice.record.computerName || selectedDevice.deviceName}
                </p>
              </div>
              <div>
                <span className="text-[#082F12]/55">User (Assigned Staff)</span>
                <p className="font-semibold text-[#082F12] mt-0.5">
                  {selectedDevice.record.name || '—'}
                </p>
              </div>
              <div>
                <span className="text-[#082F12]/55">Model</span>
                <p className="font-semibold text-[#082F12] mt-0.5">
                  {selectedDevice.record.model || '—'}
                </p>
              </div>
              <div>
                <span className="text-[#082F12]/55">Service Tag</span>
                <p className="font-mono font-semibold text-[#0C4319] mt-0.5">
                  {selectedDevice.record.serviceTagNo || '—'}
                </p>
              </div>
              <div>
                <span className="text-[#082F12]/55">Warranty</span>
                <p className="font-medium text-[#082F12] mt-0.5">
                  {selectedDevice.warranty.periodLabel}
                  {selectedDevice.warrantyRange ? ` (${selectedDevice.warrantyRange})` : ''}
                </p>
              </div>
              <div>
                <span className="text-[#082F12]/55">Location</span>
                <p className="font-medium text-[#082F12] mt-0.5">
                  {selectedDevice.record.loc || '—'}
                </p>
              </div>
              <div className="sm:col-span-2 lg:col-span-3">
                <span className="text-[#082F12]/55">Spec</span>
                <p className="font-medium text-[#082F12]/85 mt-0.5">
                  {selectedDevice.specSummary || 'CPU / RAM / Storage specs not set'}
                </p>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Selected Device Workspace: Warranty Coverage + Maintenance Logs */}
      {selectedDevice && (
        <div className="forest-glass-light rounded-2xl p-5 sm:p-6 space-y-6">
          {/* Warranty Period & Expiry Coverage */}
          <section className="rounded-xl border border-[#0C4319]/15 bg-[#F7F8F5] p-4 sm:p-5">
            <p className="text-xs font-semibold text-[#0C4319] mb-2.5">
              Warranty Period &amp; Expiry Coverage
            </p>
            <div className="flex flex-wrap items-end gap-3">
              <div className="min-w-[160px] flex-1">
                <label className="block text-[11px] font-medium text-[#082F12]/70 mb-1">
                  Warranty Period
                </label>
                <select
                  value={
                    WARRANTY_PRESETS.includes(
                      editWarrantyPeriod as (typeof WARRANTY_PRESETS)[number]
                    )
                      ? editWarrantyPeriod
                      : editWarrantyPeriod
                        ? 'Custom'
                        : ''
                  }
                  onChange={(e) => {
                    const selected = e.target.value;
                    if (!selected) {
                      setEditWarrantyPeriod('');
                      setEditWarrantyExpiry('');
                      return;
                    }
                    if (selected === 'No Warranty') {
                      setEditWarrantyPeriod('No Warranty');
                      setEditWarrantyExpiry('');
                      return;
                    }
                    setEditWarrantyPeriod(selected);
                    if (selected !== 'Custom' && selectedDevice.record.requestDate) {
                      const computed = computeWarrantyExpiryIso(
                        selectedDevice.record.requestDate,
                        selected
                      );
                      if (computed) setEditWarrantyExpiry(computed);
                    }
                  }}
                  className="w-full h-9 px-2.5 rounded-lg border border-[#0C4319]/20 bg-white text-xs text-[#082F12]"
                >
                  <option value="">Not Set</option>
                  {WARRANTY_PRESETS.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>

              <div className="min-w-[130px]">
                <label className="block text-[11px] font-medium text-[#082F12]/70 mb-1">
                  Start Date
                </label>
                <div className="h-9 px-2.5 rounded-lg border border-[#0C4319]/15 bg-[#EDF2EC]/70 text-xs font-mono text-[#082F12]/80 flex items-center">
                  {formatDateDmy(selectedDevice.record.requestDate)}
                </div>
              </div>

              <div className="min-w-[160px] flex-1">
                <label className="block text-[11px] font-medium text-[#082F12]/70 mb-1">
                  End Date
                </label>
                <input
                  type="date"
                  value={editWarrantyExpiry}
                  disabled={editWarrantyPeriod === 'No Warranty'}
                  onChange={(e) => {
                    setEditWarrantyExpiry(e.target.value);
                    if (!editWarrantyPeriod) setEditWarrantyPeriod('Custom');
                  }}
                  className="w-full h-9 px-2.5 rounded-lg border border-[#0C4319]/20 bg-white text-xs text-[#082F12] disabled:bg-slate-100"
                />
              </div>

              <button
                type="button"
                onClick={handleSaveWarranty}
                disabled={savingWarranty}
                className="h-9 px-3.5 rounded-lg bg-[#0C4319] hover:bg-[#082F12] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60 whitespace-nowrap transition-colors"
              >
                <CheckCircle2 className="h-3.5 w-3.5 text-[#DFC48C]" />
                {savingWarranty ? 'Saving...' : 'Update Warranty'}
              </button>
            </div>
          </section>

          {/* Maintenance Logs & Record New Form */}
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h4 className="font-display text-base font-bold text-[#0C4319] flex items-center gap-2">
                  <Wrench className="h-4 w-4 text-[#9E8356]" />
                  Maintenance Logs ({selectedDevice.deviceLogs.length}{' '}
                  {selectedDevice.deviceLogs.length === 1 ? 'time' : 'times'} serviced)
                </h4>
                <p className="text-xs text-[#082F12]/65">
                  Tracks how many times this device was repaired, serviced, or upgraded (screen, keyboard, RAM, SSD).
                </p>
              </div>

              <button
                type="button"
                onClick={() => setShowAddMaintenanceForm((prev) => !prev)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0C4319] hover:bg-[#082F12] text-white text-xs font-semibold transition-colors whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5 text-[#DFC48C]" />
                {showAddMaintenanceForm ? 'Hide Form' : 'Log Maintenance'}
              </button>
            </div>

            {showAddMaintenanceForm && (
              <form
                onSubmit={handleCreateMaintenance}
                className="rounded-xl border border-[#9E8356]/40 bg-[#FAF8F3] p-4 space-y-3"
              >
                <p className="text-xs font-bold text-[#0C4319]">
                  Record New Maintenance / Hardware Upgrade
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-[#082F12]/75 mb-1">
                      Maintenance Type <span className="text-red-700">*</span>
                    </label>
                    <select
                      required
                      value={maintCategory}
                      onChange={(e) => setMaintCategory(e.target.value)}
                      className="w-full h-9 px-2.5 rounded-lg border border-[#0C4319]/20 bg-white text-xs text-[#082F12]"
                    >
                      {MAINTENANCE_CATEGORIES.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-[#082F12]/75 mb-1">
                      Service Date <span className="text-red-700">*</span>
                    </label>
                    <input
                      type="date"
                      required
                      value={maintDate}
                      onChange={(e) => setMaintDate(e.target.value)}
                      className="w-full h-9 px-2.5 rounded-lg border border-[#0C4319]/20 bg-white text-xs text-[#082F12]"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-[#082F12]/75 mb-1">
                      Performed By / Vendor
                    </label>
                    <input
                      type="text"
                      value={maintPerformedBy}
                      onChange={(e) => setMaintPerformedBy(e.target.value)}
                      placeholder="Technician or vendor name"
                      className="w-full h-9 px-2.5 rounded-lg border border-[#0C4319]/20 bg-white text-xs text-[#082F12]"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-[#082F12]/75 mb-1">
                      Cost (RM)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={maintCostRm}
                      onChange={(e) => setMaintCostRm(e.target.value)}
                      placeholder="0.00"
                      className="w-full h-9 px-2.5 rounded-lg border border-[#0C4319]/20 bg-white font-mono text-xs text-[#082F12]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-[#082F12]/75 mb-1">
                    Parts Replaced / Work Details <span className="text-red-700">*</span>
                  </label>
                  <textarea
                    rows={2}
                    required
                    value={maintDescription}
                    onChange={(e) => setMaintDescription(e.target.value)}
                    placeholder="e.g., Upgraded RAM from 8GB to 16GB DDR4 and replaced 500GB HDD with 512GB Samsung SSD."
                    className="w-full p-2.5 rounded-lg border border-[#0C4319]/20 bg-white text-xs text-[#082F12]"
                  />
                </div>

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowAddMaintenanceForm(false)}
                    disabled={savingMaintenance}
                    className="px-3 py-1.5 rounded-lg border border-[#0C4319]/20 bg-white text-xs font-medium text-[#082F12]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingMaintenance}
                    className="px-4 py-1.5 rounded-lg bg-[#0C4319] hover:bg-[#082F12] text-white text-xs font-semibold disabled:opacity-60 transition-colors"
                  >
                    {savingMaintenance ? 'Saving to Sheet...' : 'Save Maintenance Log'}
                  </button>
                </div>
              </form>
            )}

            {/* Existing Maintenance History List for Selected Device */}
            {selectedDevice.deviceLogs.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#0C4319]/20 p-6 text-center text-xs text-[#082F12]/60">
                No maintenance, replacement, or upgrade logs recorded for this device yet.
              </div>
            ) : (
              <div className="space-y-3">
                {selectedDevice.deviceLogs.map((entry) => (
                  <div
                    key={entry.id}
                    className="rounded-xl border border-[#0C4319]/15 bg-white p-4 shadow-sm"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-[#0C4319]/10 text-[#0C4319] text-xs font-bold">
                          <Wrench className="h-3 w-3 text-[#9E8356]" />
                          {entry.category}
                        </span>
                        <span className="inline-flex items-center gap-1 text-xs font-mono text-[#082F12]/70">
                          <Calendar className="h-3 w-3" />
                          {formatDateDmy(entry.maintenanceDate)}
                        </span>
                      </div>
                      <span className="font-mono text-xs font-semibold text-[#0C4319]">
                        {formatRm(entry.costRm)}
                      </span>
                    </div>

                    <p className="mt-2 text-xs text-[#082F12] leading-relaxed">
                      {entry.description}
                    </p>

                    <div className="mt-2.5 pt-2 border-t border-[#0C4319]/8 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#082F12]/60">
                      <span>Performed By: {entry.performedBy || '—'}</span>
                      <span>
                        Logged By: {entry.createdBy || '—'} ·{' '}
                        {formatDateTimeReadable(entry.createdAt)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
