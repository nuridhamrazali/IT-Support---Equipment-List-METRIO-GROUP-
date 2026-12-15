import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownUp,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Clock,
  Laptop,
  Monitor,
  RefreshCw,
  RotateCcw,
  ScrollText,
  Search,
  ShieldAlert,
  ShieldCheck,
  Wrench,
  X,
} from 'lucide-react';
import {
  formatDateDmy,
  formatDateTimeReadable,
  formatRm,
  getWarrantyStatus,
  type WarrantyHealthStatus,
} from '../lib/format.ts';
import { matchesCpuFilter } from '../lib/specParser.ts';
import { useHorizontalDragScroll } from '../lib/useDragScroll.ts';
import {
  MAINTENANCE_CATEGORIES,
  type EquipmentRecord,
  type MaintenanceLogEntry,
} from '../types/portal.ts';

interface AuditLogsViewProps {
  equipment: EquipmentRecord[];
  maintenanceLogs: MaintenanceLogEntry[];
  onRefresh: () => Promise<void>;
}

type MaintenanceViewMode = 'devices' | 'timeline';
type DeviceSortKey =
  | 'pcNotebook'
  | 'runningNo'
  | 'computerName'
  | 'serviceTagNo'
  | 'model'
  | 'cpu'
  | 'ram'
  | 'storage'
  | 'lastRepair';

type TimelineSortKey =
  | 'date'
  | 'deviceName'
  | 'serviceTagNo'
  | 'category'
  | 'performedBy'
  | 'costRm';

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

function renderWarrantyBadge(
  status: WarrantyHealthStatus,
  daysRemaining: number | null,
  expiryIso: string
) {
  if (status === 'EXPIRED') {
    const overdueDays = daysRemaining !== null ? Math.abs(daysRemaining) : 0;
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-red-100 text-red-800 border border-red-200 text-[11px] font-semibold whitespace-nowrap">
        <ShieldAlert className="h-3 w-3 shrink-0" />
        Expired{overdueDays > 0 ? ` (${overdueDays}d ago)` : ''}
      </span>
    );
  }
  if (status === 'EXPIRING_SOON') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-100 text-amber-800 border border-amber-200 text-[11px] font-semibold whitespace-nowrap">
        <AlertTriangle className="h-3 w-3 shrink-0" />
        Expiring in {daysRemaining}d
      </span>
    );
  }
  if (status === 'ACTIVE') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 border border-emerald-200 text-[11px] font-semibold whitespace-nowrap">
        <ShieldCheck className="h-3 w-3 shrink-0" />
        Active · {formatDateDmy(expiryIso)}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 border border-slate-200 text-[11px] font-medium whitespace-nowrap">
      <Clock className="h-3 w-3 shrink-0" />
      Not Set
    </span>
  );
}

function getRelativeDaysLabel(isoDate: string): string {
  const trimmed = (isoDate || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return '';
  const now = new Date();
  const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const parts = trimmed.split('-').map((n) => Number.parseInt(n, 10));
  const targetUtc = Date.UTC(parts[0], parts[1] - 1, parts[2]);
  const diffDays = Math.round((todayUtc - targetUtc) / 86_400_000);
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  if (diffDays > 1) return `${diffDays}d ago`;
  return `In ${Math.abs(diffDays)}d`;
}

function matchEquipmentForLog(
  log: MaintenanceLogEntry,
  equipment: EquipmentRecord[]
): EquipmentRecord | undefined {
  const eqId = log.equipmentId.trim().toLowerCase();
  const tag = log.serviceTagNo.trim().toLowerCase();
  const run = log.runningNo.trim().toLowerCase();

  return equipment.find((item) => {
    if (eqId && item.id.trim().toLowerCase() === eqId) return true;
    if (tag && item.serviceTagNo.trim().toLowerCase() === tag) return true;
    if (run && item.runningNo.trim().toLowerCase() === run) return true;
    return false;
  });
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

function sortLogsNewestFirst(a: MaintenanceLogEntry, b: MaintenanceLogEntry): number {
  const dateCmp = (b.maintenanceDate || '').localeCompare(a.maintenanceDate || '');
  if (dateCmp !== 0) return dateCmp;
  return (b.createdAt || '').localeCompare(a.createdAt || '');
}

export function AuditLogsView({
  equipment,
  maintenanceLogs,
  onRefresh,
}: AuditLogsViewProps) {
  const [viewMode, setViewMode] = useState<MaintenanceViewMode>('devices');
  const [refreshing, setRefreshing] = useState(false);

  // Device table filters & sort
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'ALL' | 'Notebook' | 'PC'>('ALL');
  const [cpuFilter, setCpuFilter] = useState('');
  const [ramFilter, setRamFilter] = useState('');
  const [storageFilter, setStorageFilter] = useState('');
  const [repairStateFilter, setRepairStateFilter] = useState<'ALL' | 'WITH_LOGS' | 'NO_LOGS'>('ALL');
  const [deviceSortKey, setDeviceSortKey] = useState<DeviceSortKey>('runningNo');
  const [deviceSortDir, setDeviceSortDir] = useState<'asc' | 'desc'>('asc');

  // Timeline filters & sort
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [timelineSortKey, setTimelineSortKey] = useState<TimelineSortKey>('date');
  const [timelineSortDir, setTimelineSortDir] = useState<'asc' | 'desc'>('desc');

  // Selected device modal (read-only maintenance logs viewer)
  const [selectedDeviceKey, setSelectedDeviceKey] = useState<string | null>(null);

  const tableDrag = useHorizontalDragScroll();

  const categoryOptions = useMemo(() => {
    const set = new Set<string>(MAINTENANCE_CATEGORIES);
    maintenanceLogs.forEach((m) => {
      if (m.category.trim()) set.add(m.category.trim());
    });
    return Array.from(set);
  }, [maintenanceLogs]);

  const specFilterOptions = useMemo(() => {
    const cpus = new Set<string>();
    const rams = new Set<string>();
    const storages = new Set<string>();
    equipment.forEach((e) => {
      if (e.cpu?.trim()) cpus.add(e.cpu.trim());
      if (e.ram?.trim()) rams.add(e.ram.trim());
      if (e.storage?.trim()) storages.add(e.storage.trim());
    });
    const alpha = (a: string, b: string) =>
      a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
    return {
      cpus: Array.from(cpus).sort(alpha),
      rams: Array.from(rams).sort(alpha),
      storages: Array.from(storages).sort(alpha),
    };
  }, [equipment]);

  const enrichedDevices = useMemo(() => {
    return equipment.map((record) => {
      const deviceLogs = matchMaintenanceForDevice(record, maintenanceLogs).sort(sortLogsNewestFirst);
      const latestLog = deviceLogs[0] || null;
      const totalCost = deviceLogs.reduce((sum, m) => sum + (m.costRm || 0), 0);
      return {
        deviceKey: record.id,
        record,
        deviceLogs,
        latestLog,
        lastRelative: latestLog ? getRelativeDaysLabel(latestLog.maintenanceDate) : '',
        totalCost,
      };
    });
  }, [equipment, maintenanceLogs]);

  const filteredDevices = useMemo(() => {
    const q = search.trim().toLowerCase();
    const matched = enrichedDevices.filter((item) => {
      const r = item.record;
      if (typeFilter !== 'ALL' && r.pcNotebook !== typeFilter) return false;
      if (cpuFilter && !matchesCpuFilter(r.cpu, cpuFilter.toLowerCase())) return false;
      if (ramFilter && !(r.ram || '').toLowerCase().includes(ramFilter.toLowerCase())) return false;
      if (storageFilter && !(r.storage || '').toLowerCase().includes(storageFilter.toLowerCase())) {
        return false;
      }
      if (repairStateFilter === 'WITH_LOGS' && item.deviceLogs.length === 0) return false;
      if (repairStateFilter === 'NO_LOGS' && item.deviceLogs.length > 0) return false;

      if (q) {
        const tokens = q.split(/\s+/).filter(Boolean);
        const typeAliases = r.pcNotebook === 'PC' ? 'pc computer desktop' : 'notebook laptop';
        const maintHay = item.deviceLogs
          .map((m) => `${m.category} ${m.description} ${m.performedBy} ${formatDateDmy(m.maintenanceDate)}`)
          .join(' ');
        const hay = [
          typeAliases,
          r.pcNotebook,
          r.runningNo,
          r.computerName,
          r.serviceTagNo,
          r.model,
          r.cpu || '',
          r.ram || '',
          r.storage || '',
          r.name,
          r.loc,
          r.dept,
          maintHay,
        ]
          .join(' ')
          .toLowerCase();
        if (!tokens.every((tok) => hay.includes(tok))) return false;
      }
      return true;
    });

    return [...matched].sort((a, b) => {
      let cmp = 0;
      switch (deviceSortKey) {
        case 'pcNotebook':
          cmp = a.record.pcNotebook.localeCompare(b.record.pcNotebook);
          break;
        case 'runningNo':
          cmp = a.record.runningNo.localeCompare(b.record.runningNo, undefined, {
            numeric: true,
            sensitivity: 'base',
          });
          break;
        case 'computerName':
          cmp = (a.record.computerName || '').localeCompare(b.record.computerName || '', undefined, {
            numeric: true,
            sensitivity: 'base',
          });
          break;
        case 'serviceTagNo':
          cmp = a.record.serviceTagNo.localeCompare(b.record.serviceTagNo, undefined, {
            numeric: true,
            sensitivity: 'base',
          });
          break;
        case 'model':
          cmp = a.record.model.localeCompare(b.record.model, undefined, {
            numeric: true,
            sensitivity: 'base',
          });
          break;
        case 'cpu':
          cmp = (a.record.cpu || '').localeCompare(b.record.cpu || '', undefined, {
            numeric: true,
            sensitivity: 'base',
          });
          break;
        case 'ram':
          cmp = (a.record.ram || '').localeCompare(b.record.ram || '', undefined, {
            numeric: true,
            sensitivity: 'base',
          });
          break;
        case 'storage':
          cmp = (a.record.storage || '').localeCompare(b.record.storage || '', undefined, {
            numeric: true,
            sensitivity: 'base',
          });
          break;
        case 'lastRepair':
          cmp = (a.latestLog?.maintenanceDate || '').localeCompare(
            b.latestLog?.maintenanceDate || ''
          );
          break;
      }
      return deviceSortDir === 'asc' ? cmp : -cmp;
    });
  }, [
    enrichedDevices,
    search,
    typeFilter,
    cpuFilter,
    ramFilter,
    storageFilter,
    repairStateFilter,
    deviceSortKey,
    deviceSortDir,
  ]);

  const enrichedLogs = useMemo(() => {
    return [...maintenanceLogs]
      .sort(sortLogsNewestFirst)
      .map((log) => {
        const matched = matchEquipmentForLog(log, equipment);
        const deviceKind: 'Laptop' | 'Computer' =
          matched?.pcNotebook === 'Notebook' ? 'Laptop' : 'Computer';
        const deviceName =
          matched?.computerName.trim() ||
          matched?.model.trim() ||
          log.runningNo ||
          log.serviceTagNo ||
          'Unknown Device';
        const deviceKey = matched?.id || log.equipmentId || log.serviceTagNo || log.runningNo || log.id;
        return {
          log,
          matched,
          deviceKind,
          deviceName,
          deviceKey,
          relativeDate: getRelativeDaysLabel(log.maintenanceDate),
        };
      });
  }, [maintenanceLogs, equipment]);

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    const matched = enrichedLogs.filter((entry) => {
      if (typeFilter !== 'ALL' && entry.matched && entry.matched.pcNotebook !== typeFilter) {
        return false;
      }
      if (categoryFilter !== 'ALL' && entry.log.category !== categoryFilter) return false;
      if (dateFrom && entry.log.maintenanceDate < dateFrom) return false;
      if (dateTo && entry.log.maintenanceDate > dateTo) return false;

      if (q) {
        const tokens = q.split(/\s+/).filter(Boolean);
        const typeAliases = entry.matched
          ? entry.matched.pcNotebook === 'PC'
            ? 'pc computer desktop'
            : 'notebook laptop'
          : '';
        const hay = [
          typeAliases,
          entry.deviceKind,
          entry.deviceName,
          entry.log.runningNo,
          entry.log.serviceTagNo,
          entry.log.category,
          entry.log.description,
          entry.log.performedBy,
          entry.log.createdBy,
          entry.matched?.name || '',
          entry.matched?.model || '',
          entry.matched?.cpu || '',
          entry.matched?.ram || '',
          entry.matched?.storage || '',
          entry.matched?.loc || '',
          entry.matched?.dept || '',
          formatDateDmy(entry.log.maintenanceDate),
        ]
          .join(' ')
          .toLowerCase();
        if (!tokens.every((tok) => hay.includes(tok))) return false;
      }
      return true;
    });

    return [...matched].sort((a, b) => {
      let cmp = 0;
      switch (timelineSortKey) {
        case 'date':
          cmp = (a.log.maintenanceDate || '').localeCompare(b.log.maintenanceDate || '');
          if (cmp === 0) {
            cmp = (a.log.createdAt || '').localeCompare(b.log.createdAt || '');
          }
          break;
        case 'deviceName':
          cmp = a.deviceName.localeCompare(b.deviceName, undefined, {
            numeric: true,
            sensitivity: 'base',
          });
          break;
        case 'serviceTagNo':
          cmp = a.log.serviceTagNo.localeCompare(b.log.serviceTagNo, undefined, {
            numeric: true,
            sensitivity: 'base',
          });
          break;
        case 'category':
          cmp = a.log.category.localeCompare(b.log.category, undefined, { sensitivity: 'base' });
          break;
        case 'performedBy':
          cmp = a.log.performedBy.localeCompare(b.log.performedBy, undefined, {
            sensitivity: 'base',
          });
          break;
        case 'costRm':
          cmp = (a.log.costRm || 0) - (b.log.costRm || 0);
          break;
      }
      return timelineSortDir === 'asc' ? cmp : -cmp;
    });
  }, [
    enrichedLogs,
    search,
    typeFilter,
    categoryFilter,
    dateFrom,
    dateTo,
    timelineSortKey,
    timelineSortDir,
  ]);

  const kpis = useMemo(() => {
    const latestEntry = enrichedLogs[0] || null;
    const servicedCount = enrichedDevices.filter((d) => d.deviceLogs.length > 0).length;
    const totalCost = enrichedLogs.reduce((sum, e) => sum + (e.log.costRm || 0), 0);
    return {
      totalDevices: equipment.length,
      totalLogs: enrichedLogs.length,
      servicedDevicesCount: servicedCount,
      latestEntry,
      totalCost,
    };
  }, [equipment.length, enrichedDevices, enrichedLogs]);

  const selectedDeviceDetail = useMemo(() => {
    if (!selectedDeviceKey) return null;
    const matched = equipment.find((e) => e.id === selectedDeviceKey);
    const logsForDevice = matched
      ? matchMaintenanceForDevice(matched, maintenanceLogs).sort(sortLogsNewestFirst)
      : maintenanceLogs
          .filter(
            (m) =>
              m.equipmentId === selectedDeviceKey ||
              m.serviceTagNo === selectedDeviceKey ||
              m.runningNo === selectedDeviceKey ||
              m.id === selectedDeviceKey
          )
          .sort(sortLogsNewestFirst);

    if (logsForDevice.length === 0 && !matched) return null;
    const latest = logsForDevice[0] || null;
    const totalCost = logsForDevice.reduce((sum, m) => sum + (m.costRm || 0), 0);
    const deviceKind: 'Laptop' | 'Computer' =
      matched?.pcNotebook === 'Notebook' ? 'Laptop' : 'Computer';
    const deviceName =
      matched?.computerName.trim() ||
      matched?.model.trim() ||
      latest?.runningNo ||
      latest?.serviceTagNo ||
      'Device';

    const warranty = matched
      ? getWarrantyStatus(matched)
      : {
          status: 'NOT_SET' as WarrantyHealthStatus,
          expiryIso: '',
          daysRemaining: null,
          periodLabel: 'Not Set',
        };
    const warrantyRange = matched
      ? formatWarrantyDateRange(matched.requestDate, warranty.periodLabel, warranty.expiryIso)
      : '';
    const specSummary = matched
      ? [matched.cpu, matched.ram, matched.storage].filter(Boolean).join(' · ')
      : '';

    return {
      matched,
      deviceKind,
      deviceName,
      runningNo: matched?.runningNo || latest?.runningNo || '—',
      serviceTagNo: matched?.serviceTagNo || latest?.serviceTagNo || '—',
      warranty,
      warrantyRange,
      specSummary,
      logs: logsForDevice,
      latest,
      totalCost,
    };
  }, [selectedDeviceKey, equipment, maintenanceLogs]);

  const selectedDeviceIndex = useMemo(() => {
    if (!selectedDeviceKey || viewMode !== 'devices') return -1;
    return filteredDevices.findIndex((d) => d.deviceKey === selectedDeviceKey);
  }, [selectedDeviceKey, viewMode, filteredDevices]);

  const toggleDeviceSort = (key: DeviceSortKey) => {
    if (deviceSortKey === key) {
      setDeviceSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setDeviceSortKey(key);
      setDeviceSortDir(key === 'lastRepair' ? 'desc' : 'asc');
    }
  };

  const toggleTimelineSort = (key: TimelineSortKey) => {
    if (timelineSortKey === key) {
      setTimelineSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setTimelineSortKey(key);
      setTimelineSortDir(key === 'date' || key === 'costRm' ? 'desc' : 'asc');
    }
  };

  const resetFilters = () => {
    setSearch('');
    setTypeFilter('ALL');
    setCpuFilter('');
    setRamFilter('');
    setStorageFilter('');
    setRepairStateFilter('ALL');
    setCategoryFilter('ALL');
    setDateFrom('');
    setDateTo('');
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Page Title & View Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
        <div>
          <h2 className="font-display text-2xl font-bold text-white">Maintenance Logs</h2>
          <p className="mt-1 text-sm text-white/75">
            Click any device row to inspect its maintenance logs and when its last repair occurred.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex rounded-xl bg-white/10 border border-white/18 p-1 backdrop-blur-md">
            <button
              type="button"
              onClick={() => setViewMode('devices')}
              className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                viewMode === 'devices'
                  ? 'bg-[#DFC48C] text-[#082F12] shadow-sm'
                  : 'text-white/80 hover:text-white'
              }`}
            >
              <Wrench className="h-3.5 w-3.5" />
              Devices &amp; Last Repair
            </button>
            <button
              type="button"
              onClick={() => setViewMode('timeline')}
              className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                viewMode === 'timeline'
                  ? 'bg-[#DFC48C] text-[#082F12] shadow-sm'
                  : 'text-white/80 hover:text-white'
              }`}
            >
              <ScrollText className="h-3.5 w-3.5" />
              All Repair Logs
            </button>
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
      </div>

      {/* Maintenance KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="forest-glass-light rounded-2xl p-4">
          <p className="text-xs font-semibold text-[#082F12]/65">Tracked Devices</p>
          <p className="mt-1.5 font-display text-2xl font-bold text-[#0C4319] tabular-nums">
            {kpis.totalDevices}
          </p>
          <p className="mt-1 text-[11px] text-[#082F12]/60">Click any row to open logs</p>
        </div>

        <div className="forest-glass-light rounded-2xl p-4">
          <p className="text-xs font-semibold text-[#082F12]/65">Total Maintenance Logs</p>
          <p className="mt-1.5 font-display text-2xl font-bold text-[#0C4319] tabular-nums">
            {kpis.totalLogs}
          </p>
          <p className="mt-1 text-[11px] text-[#082F12]/60">
            Across {kpis.servicedDevicesCount} serviced devices
          </p>
        </div>

        <div className="forest-glass-light rounded-2xl p-4">
          <p className="text-xs font-semibold text-[#082F12]/65">Last Repair Recorded</p>
          <p className="mt-1.5 font-display text-xl font-bold text-[#0C4319] tabular-nums">
            {kpis.latestEntry ? formatDateDmy(kpis.latestEntry.log.maintenanceDate) : '—'}
          </p>
          <p className="mt-1 text-[11px] text-[#082F12]/65 truncate">
            {kpis.latestEntry
              ? `${kpis.latestEntry.relativeDate} · ${kpis.latestEntry.deviceName}`
              : 'No repairs logged yet'}
          </p>
        </div>

        <div className="forest-glass-light rounded-2xl p-4">
          <p className="text-xs font-semibold text-[#082F12]/65">Total Repair Spend</p>
          <p className="mt-1.5 font-display text-2xl font-bold text-[#9E8356] tabular-nums">
            {formatRm(kpis.totalCost)}
          </p>
          <p className="mt-1 text-[11px] text-[#082F12]/60">Cumulative logged cost</p>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="forest-glass-light rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[240px]">
            <Search className="h-4 w-4 text-[#0C4319]/50 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search Running No., Computer Name, Service Tag, Model, CPU, RAM, SSD/HDD, or repair..."
              className="w-full h-10 pl-10 pr-4 rounded-xl border border-[#0C4319]/20 bg-[#F7F8F5] text-sm text-[#082F12] focus:bg-white focus:outline-none focus:border-[#0C4319]"
            />
          </div>

          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as 'ALL' | 'Notebook' | 'PC')}
            aria-label="Filter by PC or Notebook"
            className="h-10 px-3 rounded-xl border border-[#0C4319]/20 bg-[#F7F8F5] text-xs font-medium text-[#082F12]"
          >
            <option value="ALL">All Types (PC &amp; Notebook)</option>
            <option value="Notebook">Notebook</option>
            <option value="PC">PC</option>
          </select>

          {viewMode === 'devices' ? (
            <select
              value={repairStateFilter}
              onChange={(e) =>
                setRepairStateFilter(e.target.value as 'ALL' | 'WITH_LOGS' | 'NO_LOGS')
              }
              aria-label="Filter by Repair Status"
              className="h-10 px-3 rounded-xl border border-[#0C4319]/20 bg-[#F7F8F5] text-xs font-medium text-[#082F12]"
            >
              <option value="ALL">All Devices</option>
              <option value="WITH_LOGS">Has Repairs</option>
              <option value="NO_LOGS">No Repairs Yet</option>
            </select>
          ) : (
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              aria-label="Filter by Maintenance Type"
              className="h-10 px-3 rounded-xl border border-[#0C4319]/20 bg-[#F7F8F5] text-xs font-medium text-[#082F12]"
            >
              <option value="ALL">All Maintenance Types</option>
              {categoryOptions.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            onClick={resetFilters}
            className="h-10 px-3.5 rounded-xl border border-[#0C4319]/20 bg-white hover:bg-[#EDF2EC] text-xs font-semibold text-[#082F12] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset
          </button>
        </div>

        {viewMode === 'devices' ? (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <select
              value={cpuFilter}
              onChange={(e) => setCpuFilter(e.target.value)}
              aria-label="Filter by CPU"
              className="h-9 px-2.5 rounded-xl border border-[#0C4319]/20 bg-[#F7F8F5] text-xs text-[#082F12]"
            >
              <option value="">All CPUs</option>
              <optgroup label="CPU Family">
                <option value="Intel">Intel (All)</option>
                <option value="Intel i3">Intel i3</option>
                <option value="Intel i5">Intel i5</option>
                <option value="Intel i7">Intel i7</option>
                <option value="Intel i9">Intel i9</option>
                <option value="Ryzen">AMD Ryzen (All)</option>
              </optgroup>
              {specFilterOptions.cpus.length > 0 && (
                <optgroup label="Exact CPU Models">
                  {specFilterOptions.cpus.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>

            <select
              value={ramFilter}
              onChange={(e) => setRamFilter(e.target.value)}
              aria-label="Filter by RAM"
              className="h-9 px-2.5 rounded-xl border border-[#0C4319]/20 bg-[#F7F8F5] text-xs text-[#082F12]"
            >
              <option value="">All RAM</option>
              <optgroup label="RAM Capacity">
                <option value="4GB">4GB</option>
                <option value="8GB">8GB</option>
                <option value="16GB">16GB</option>
                <option value="32GB">32GB</option>
                <option value="64GB">64GB</option>
              </optgroup>
              {specFilterOptions.rams.length > 0 && (
                <optgroup label="Exact RAM Specs">
                  {specFilterOptions.rams.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>

            <select
              value={storageFilter}
              onChange={(e) => setStorageFilter(e.target.value)}
              aria-label="Filter by SSD or HDD"
              className="h-9 px-2.5 rounded-xl border border-[#0C4319]/20 bg-[#F7F8F5] text-xs text-[#082F12]"
            >
              <option value="">All SSD / HDD</option>
              <optgroup label="Drive Type &amp; Capacity">
                <option value="SSD">SSD (All)</option>
                <option value="HDD">HDD (All)</option>
                <option value="256GB">256GB</option>
                <option value="512GB">512GB</option>
                <option value="1TB">1TB</option>
              </optgroup>
              {specFilterOptions.storages.length > 0 && (
                <optgroup label="Exact Storage Specs">
                  {specFilterOptions.storages.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <label className="flex items-center gap-2 text-[#082F12]/70">
              <span>Repair Date From</span>
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="h-8 px-2.5 rounded-lg border border-[#0C4319]/20 bg-[#F7F8F5] text-[#082F12]"
              />
            </label>
            <label className="flex items-center gap-2 text-[#082F12]/70">
              <span>To</span>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="h-8 px-2.5 rounded-lg border border-[#0C4319]/20 bg-[#F7F8F5] text-[#082F12]"
              />
            </label>
          </div>
        )}
      </div>

      {/* Main Content Table */}
      {viewMode === 'devices' ? (
        <div className="forest-glass-light rounded-2xl overflow-hidden">
          <div
            ref={tableDrag.scrollRef}
            {...tableDrag.dragHandlers}
            className={`overflow-x-auto max-h-[620px] forest-scroll ${
              tableDrag.isDragging ? 'cursor-grabbing select-none' : 'cursor-grab'
            }`}
          >
            <table className="w-full border-collapse text-left text-xs">
              <thead className="sticky top-0 z-10 bg-[#0C4319] text-white">
                <tr>
                  {[
                    { key: 'pcNotebook' as DeviceSortKey, label: 'PC / Notebook' },
                    { key: 'runningNo' as DeviceSortKey, label: 'Running No.' },
                    { key: 'computerName' as DeviceSortKey, label: 'Computer Name' },
                    { key: 'serviceTagNo' as DeviceSortKey, label: 'Service Tag No.' },
                    { key: 'model' as DeviceSortKey, label: 'Model' },
                    { key: 'cpu' as DeviceSortKey, label: 'CPU' },
                    { key: 'ram' as DeviceSortKey, label: 'RAM' },
                    { key: 'storage' as DeviceSortKey, label: 'SSD / HDD' },
                    { key: 'lastRepair' as DeviceSortKey, label: 'Last Repair' },
                  ].map((col) => (
                    <th
                      key={col.key}
                      className="px-4 py-3 font-semibold border-b-2 border-[#9E8356] whitespace-nowrap"
                    >
                      <button
                        type="button"
                        onClick={() => toggleDeviceSort(col.key)}
                        className="inline-flex items-center gap-1.5 hover:text-[#DFC48C] transition-colors"
                      >
                        <span>{col.label}</span>
                        <ArrowDownUp
                          className={`h-3 w-3 ${
                            deviceSortKey === col.key ? 'text-[#DFC48C]' : 'text-white/45'
                          }`}
                        />
                      </button>
                    </th>
                  ))}
                  <th className="px-4 py-3 font-semibold border-b-2 border-[#9E8356] text-right whitespace-nowrap">
                    Logs
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#0C4319]/8 text-[#082F12]">
                {filteredDevices.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="px-6 py-12 text-center text-sm text-[#082F12]/60">
                      {equipment.length === 0
                        ? 'No equipment records found yet.'
                        : 'No devices match your active search or filter criteria.'}
                    </td>
                  </tr>
                ) : (
                  filteredDevices.map((item) => {
                    const r = item.record;
                    return (
                      <tr
                        key={item.deviceKey}
                        onClick={() => setSelectedDeviceKey(item.deviceKey)}
                        className={`hover:bg-[#EDF2EC]/80 transition-colors group ${
                          tableDrag.isDragging ? 'cursor-grabbing' : 'cursor-pointer'
                        }`}
                      >
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                              r.pcNotebook === 'Notebook'
                                ? 'bg-[#0C4319]/10 text-[#0C4319]'
                                : 'bg-[#9E8356]/18 text-[#6B542D]'
                            }`}
                          >
                            {r.pcNotebook === 'Notebook' ? (
                              <Laptop className="h-3 w-3 shrink-0" />
                            ) : (
                              <Monitor className="h-3 w-3 shrink-0" />
                            )}
                            {r.pcNotebook}
                          </span>
                        </td>

                        <td className="px-4 py-3 font-mono font-semibold text-[#0C4319] whitespace-nowrap">
                          {r.runningNo || '—'}
                        </td>

                        <td className="px-4 py-3 whitespace-nowrap">
                          <div className="font-mono font-semibold text-[#082F12]">
                            {r.computerName || '—'}
                          </div>
                          {r.name && (
                            <div className="text-[11px] text-[#082F12]/55 truncate max-w-[180px]">
                              {r.name}
                            </div>
                          )}
                        </td>

                        <td className="px-4 py-3 font-mono font-medium text-[#082F12] whitespace-nowrap">
                          {r.serviceTagNo || '—'}
                        </td>

                        <td className="px-4 py-3 whitespace-nowrap font-medium text-[#082F12]">
                          {r.model || '—'}
                        </td>

                        <td className="px-4 py-3 whitespace-nowrap text-[#082F12]/85">
                          {r.cpu || '—'}
                        </td>

                        <td className="px-4 py-3 whitespace-nowrap text-[#082F12]/85">
                          {r.ram || '—'}
                        </td>

                        <td className="px-4 py-3 whitespace-nowrap text-[#082F12]/85">
                          {r.storage || '—'}
                        </td>

                        <td className="px-4 py-3 whitespace-nowrap">
                          {item.latestLog ? (
                            <div>
                              <div className="font-mono font-semibold text-[#0C4319] flex items-center gap-1">
                                <Calendar className="h-3 w-3 text-[#9E8356] shrink-0" />
                                {formatDateDmy(item.latestLog.maintenanceDate)}
                                {item.lastRelative && (
                                  <span className="ml-1 px-1.5 py-0.5 rounded bg-[#EDF2EC] text-[#0C4319] text-[10px] font-sans font-semibold">
                                    {item.lastRelative}
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-[#082F12]/65 truncate max-w-[190px]">
                                {item.latestLog.category}
                              </div>
                            </div>
                          ) : (
                            <span className="text-[#082F12]/45">No repairs yet</span>
                          )}
                        </td>

                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#0C4319]/8 group-hover:bg-[#0C4319] text-[#0C4319] group-hover:text-white font-semibold transition-colors">
                            <Wrench className="h-3 w-3" />
                            {item.deviceLogs.length > 0
                              ? `View (${item.deviceLogs.length})`
                              : 'Open'}
                            <ChevronRight className="h-3.5 w-3.5" />
                          </span>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-[#F7F8F5] border-t border-[#0C4319]/10 text-xs text-[#082F12]/70 tabular-nums">
            <span>
              Showing {filteredDevices.length} of {equipment.length} devices
            </span>
            <span>Click any row to view that device&apos;s maintenance logs one by one</span>
          </div>
        </div>
      ) : (
        /* Chronological Repair Timeline across all serviced devices */
        <div className="forest-glass-light rounded-2xl overflow-hidden">
          <div
            ref={tableDrag.scrollRef}
            {...tableDrag.dragHandlers}
            className={`overflow-x-auto max-h-[620px] forest-scroll ${
              tableDrag.isDragging ? 'cursor-grabbing select-none' : 'cursor-grab'
            }`}
          >
            <table className="w-full border-collapse text-left text-xs">
              <thead className="sticky top-0 z-10 bg-[#0C4319] text-white">
                <tr>
                  {[
                    { key: 'date' as TimelineSortKey, label: 'Repair Date' },
                    { key: 'deviceName' as TimelineSortKey, label: 'Device' },
                    { key: 'serviceTagNo' as TimelineSortKey, label: 'Service Tag' },
                    { key: 'category' as TimelineSortKey, label: 'Maintenance Type' },
                  ].map((col) => (
                    <th
                      key={col.key}
                      className="px-4 py-3 font-semibold border-b-2 border-[#9E8356] whitespace-nowrap"
                    >
                      <button
                        type="button"
                        onClick={() => toggleTimelineSort(col.key)}
                        className="inline-flex items-center gap-1.5 hover:text-[#DFC48C] transition-colors"
                      >
                        <span>{col.label}</span>
                        <ArrowDownUp
                          className={`h-3 w-3 ${
                            timelineSortKey === col.key ? 'text-[#DFC48C]' : 'text-white/45'
                          }`}
                        />
                      </button>
                    </th>
                  ))}
                  <th className="px-4 py-3 font-semibold border-b-2 border-[#9E8356]">
                    Parts Replaced / Work Details
                  </th>
                  <th className="px-4 py-3 font-semibold border-b-2 border-[#9E8356] whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => toggleTimelineSort('performedBy')}
                      className="inline-flex items-center gap-1.5 hover:text-[#DFC48C] transition-colors"
                    >
                      <span>Performed By</span>
                      <ArrowDownUp
                        className={`h-3 w-3 ${
                          timelineSortKey === 'performedBy' ? 'text-[#DFC48C]' : 'text-white/45'
                        }`}
                      />
                    </button>
                  </th>
                  <th className="px-4 py-3 font-semibold border-b-2 border-[#9E8356] text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => toggleTimelineSort('costRm')}
                      className="inline-flex items-center gap-1.5 hover:text-[#DFC48C] transition-colors"
                    >
                      <span>Cost (RM)</span>
                      <ArrowDownUp
                        className={`h-3 w-3 ${
                          timelineSortKey === 'costRm' ? 'text-[#DFC48C]' : 'text-white/45'
                        }`}
                      />
                    </button>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#0C4319]/8 text-[#082F12]">
                {filteredLogs.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-6 py-12 text-center text-sm text-[#082F12]/60">
                      {maintenanceLogs.length === 0
                        ? 'No maintenance or repair logs recorded yet. Log repairs from the Warranty / Maintenance tab.'
                        : 'No maintenance logs match your active search or filter criteria.'}
                    </td>
                  </tr>
                ) : (
                  filteredLogs.map((entry) => (
                    <tr
                      key={entry.log.id}
                      onClick={() => setSelectedDeviceKey(entry.deviceKey)}
                      className={`hover:bg-[#EDF2EC]/80 transition-colors align-top ${
                        tableDrag.isDragging ? 'cursor-grabbing' : 'cursor-pointer'
                      }`}
                    >
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="font-mono font-semibold text-[#0C4319] flex items-center gap-1.5">
                          <Calendar className="h-3.5 w-3.5 text-[#9E8356] shrink-0" />
                          {formatDateDmy(entry.log.maintenanceDate)}
                        </div>
                        {entry.relativeDate && (
                          <span className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#EDF2EC] text-[#0C4319] text-[10px] font-semibold">
                            <Clock className="h-2.5 w-2.5" />
                            {entry.relativeDate}
                          </span>
                        )}
                      </td>

                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          <span className="h-6 w-6 rounded-md bg-[#0C4319]/10 text-[#0C4319] flex items-center justify-center shrink-0">
                            {entry.deviceKind === 'Laptop' ? (
                              <Laptop className="h-3.5 w-3.5" />
                            ) : (
                              <Monitor className="h-3.5 w-3.5" />
                            )}
                          </span>
                          <div>
                            <div className="font-semibold text-[#082F12]">{entry.deviceName}</div>
                            <div className="text-[11px] text-[#082F12]/60">
                              {entry.matched?.name || 'Unassigned'}
                              {entry.matched?.loc ? ` · ${entry.matched.loc}` : ''}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="font-mono font-semibold text-[#0C4319]">
                          {entry.log.serviceTagNo || entry.matched?.serviceTagNo || '—'}
                        </div>
                        <div className="font-mono text-[11px] text-[#082F12]/55">
                          {entry.log.runningNo || entry.matched?.runningNo || '—'}
                        </div>
                      </td>

                      <td className="px-4 py-3 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#0C4319]/10 text-[#0C4319] font-semibold">
                          <Wrench className="h-3 w-3 text-[#9E8356]" />
                          {entry.log.category}
                        </span>
                      </td>

                      <td className="px-4 py-3 text-[#082F12]/85 max-w-md break-words">
                        {entry.log.description}
                      </td>

                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="font-medium text-[#082F12]">
                          {entry.log.performedBy || '—'}
                        </div>
                        <div className="text-[11px] text-[#082F12]/55">
                          Logged: {entry.log.createdBy || '—'}
                        </div>
                      </td>

                      <td className="px-4 py-3 text-right font-mono font-semibold text-[#0C4319] whitespace-nowrap tabular-nums">
                        {formatRm(entry.log.costRm)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-[#F7F8F5] border-t border-[#0C4319]/10 text-xs text-[#082F12]/70 tabular-nums">
            <span>
              Showing {filteredLogs.length} of {maintenanceLogs.length} maintenance logs
            </span>
            <span>Sorted newest repair first · Click any row to view full repair history</span>
          </div>
        </div>
      )}

      {/* Read-Only Device Maintenance Logs Modal */}
      {selectedDeviceDetail && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#082F12]/65 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-3xl bg-white rounded-2xl border border-[#0C4319]/20 shadow-2xl overflow-hidden max-h-[88vh] flex flex-col">
            <div className="flex items-start justify-between gap-4 px-6 py-4 bg-[#0C4319] text-white border-b-2 border-[#9E8356]">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white/15 text-[#DFC48C] font-semibold">
                    {selectedDeviceDetail.deviceKind === 'Laptop' ? (
                      <Laptop className="h-3 w-3" />
                    ) : (
                      <Monitor className="h-3 w-3" />
                    )}
                    {selectedDeviceDetail.matched?.pcNotebook || selectedDeviceDetail.deviceKind}
                  </span>
                  <span className="font-mono text-[#DFC48C] font-semibold">
                    {selectedDeviceDetail.runningNo}
                  </span>
                  <span className="text-white/50">·</span>
                  <span className="font-mono text-white/90">
                    Tag: {selectedDeviceDetail.serviceTagNo}
                  </span>
                  <span className="text-white/50">·</span>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#DFC48C] text-[#082F12] font-bold">
                    <Wrench className="h-3 w-3" />
                    {selectedDeviceDetail.logs.length}{' '}
                    {selectedDeviceDetail.logs.length === 1 ? 'repair' : 'repairs'}
                  </span>
                </div>
                <h3 className="font-display text-xl font-bold mt-1 truncate">
                  {selectedDeviceDetail.deviceName}
                  {selectedDeviceDetail.matched?.model &&
                  selectedDeviceDetail.deviceName !== selectedDeviceDetail.matched.model
                    ? ` — ${selectedDeviceDetail.matched.model}`
                    : ''}
                </h3>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {viewMode === 'devices' && selectedDeviceIndex >= 0 && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        selectedDeviceIndex > 0 &&
                        setSelectedDeviceKey(filteredDevices[selectedDeviceIndex - 1].deviceKey)
                      }
                      disabled={selectedDeviceIndex <= 0}
                      title="Previous device"
                      aria-label="Previous device"
                      className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/10 disabled:opacity-35"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        selectedDeviceIndex < filteredDevices.length - 1 &&
                        setSelectedDeviceKey(filteredDevices[selectedDeviceIndex + 1].deviceKey)
                      }
                      disabled={selectedDeviceIndex >= filteredDevices.length - 1}
                      title="Next device"
                      aria-label="Next device"
                      className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/10 disabled:opacity-35"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setSelectedDeviceKey(null)}
                  aria-label="Close maintenance logs"
                  className="p-1.5 rounded-lg text-white/75 hover:text-white hover:bg-white/10"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            <div className="p-6 overflow-y-auto space-y-5 text-sm forest-scroll">
              <div className="rounded-xl border border-[#0C4319]/15 bg-[#F7F8F5] p-4 space-y-3 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <span className="text-[#082F12]/55">Assigned Staff</span>
                    <p className="font-semibold text-[#082F12] mt-0.5">
                      {selectedDeviceDetail.matched?.name || '—'}
                    </p>
                  </div>
                  <div>
                    <span className="text-[#082F12]/55">Service Tag</span>
                    <p className="font-mono font-semibold text-[#0C4319] mt-0.5">
                      {selectedDeviceDetail.serviceTagNo}
                    </p>
                  </div>
                  <div>
                    <span className="text-[#082F12]/55">Model</span>
                    <p className="font-semibold text-[#082F12] mt-0.5">
                      {selectedDeviceDetail.matched?.model || '—'}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-3 border-t border-[#0C4319]/10">
                  <div>
                    <span className="text-[#082F12]/55">Warranty</span>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      {renderWarrantyBadge(
                        selectedDeviceDetail.warranty.status,
                        selectedDeviceDetail.warranty.daysRemaining,
                        selectedDeviceDetail.warranty.expiryIso
                      )}
                    </div>
                    {selectedDeviceDetail.warranty.periodLabel !== 'Not Set' && (
                      <p className="text-[11px] font-medium text-[#082F12]/80 mt-1">
                        {selectedDeviceDetail.warranty.periodLabel}
                        {selectedDeviceDetail.warrantyRange
                          ? ` (${selectedDeviceDetail.warrantyRange})`
                          : ''}
                      </p>
                    )}
                  </div>
                  <div>
                    <span className="text-[#082F12]/55">Last Repair Date</span>
                    <p className="font-mono font-bold text-[#0C4319] mt-0.5">
                      {selectedDeviceDetail.latest
                        ? `${formatDateDmy(selectedDeviceDetail.latest.maintenanceDate)} (${getRelativeDaysLabel(
                            selectedDeviceDetail.latest.maintenanceDate
                          )})`
                        : 'No repairs recorded yet'}
                    </p>
                  </div>
                  <div>
                    <span className="text-[#082F12]/55">Total Repair Spend</span>
                    <p className="font-mono font-bold text-[#0C4319] mt-0.5">
                      {formatRm(selectedDeviceDetail.totalCost)}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-3 border-t border-[#0C4319]/10">
                  <div>
                    <span className="text-[#082F12]/55">Location</span>
                    <p className="font-semibold text-[#082F12] mt-0.5">
                      {selectedDeviceDetail.matched?.loc || '—'}
                    </p>
                  </div>
                  <div className="sm:col-span-2">
                    <span className="text-[#082F12]/55">Spec</span>
                    <p className="font-medium text-[#082F12]/85 mt-0.5">
                      {selectedDeviceDetail.specSummary || 'CPU / RAM / Storage specs not set'}
                    </p>
                  </div>
                </div>
              </div>

              {selectedDeviceDetail.logs.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#0C4319]/20 p-8 text-center text-xs text-[#082F12]/60">
                  No maintenance or repair logs recorded for this device yet.
                </div>
              ) : (
                <div className="space-y-3">
                  {selectedDeviceDetail.logs.map((entry, idx) => (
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
                          <span className="inline-flex items-center gap-1 text-xs font-mono text-[#082F12]/80 font-semibold">
                            <Calendar className="h-3 w-3 text-[#9E8356]" />
                            {formatDateDmy(entry.maintenanceDate)}
                          </span>
                          {idx === 0 && (
                            <span className="px-2 py-0.5 rounded-md bg-[#DFC48C]/40 text-[#082F12] text-[10px] font-bold">
                              Latest Repair
                            </span>
                          )}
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
            </div>

            <div className="px-6 py-3.5 bg-[#F7F8F5] border-t border-[#0C4319]/12 flex items-center justify-end">
              <button
                type="button"
                onClick={() => setSelectedDeviceKey(null)}
                className="px-4 py-2 text-xs font-semibold rounded-xl border border-[#0C4319]/20 bg-white text-[#082F12] hover:bg-[#EDF2EC]"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
