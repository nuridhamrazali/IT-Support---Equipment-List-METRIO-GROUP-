import { useMemo, useState } from 'react';
import {
  ArrowDownUp,
  Calendar,
  Clock,
  Laptop,
  Monitor,
  RefreshCw,
  RotateCcw,
  ScrollText,
  Search,
  Wrench,
  X,
} from 'lucide-react';
import {
  formatDateDmy,
  formatDateTimeReadable,
  formatRm,
} from '../lib/format.ts';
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

type MaintenanceViewMode = 'timeline' | 'devices';
type TimelineSortKey = 'date' | 'deviceName' | 'serviceTagNo' | 'category' | 'performedBy' | 'costRm';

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
  const [viewMode, setViewMode] = useState<MaintenanceViewMode>('timeline');
  const [refreshing, setRefreshing] = useState(false);

  // Filters
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [sortKey, setSortKey] = useState<TimelineSortKey>('date');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  // Read-only detail modal for inspecting all repair logs of one device
  const [selectedDeviceKey, setSelectedDeviceKey] = useState<string | null>(null);

  const tableDrag = useHorizontalDragScroll();

  const categoryOptions = useMemo(() => {
    const set = new Set<string>(MAINTENANCE_CATEGORIES);
    maintenanceLogs.forEach((m) => {
      if (m.category.trim()) set.add(m.category.trim());
    });
    return Array.from(set);
  }, [maintenanceLogs]);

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
      switch (sortKey) {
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
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [enrichedLogs, search, categoryFilter, dateFrom, dateTo, sortKey, sortDir]);

  // Serviced Devices summary (only devices that actually have maintenance logs, sorted by latest repair date)
  const servicedDevices = useMemo(() => {
    const groups = new Map<
      string,
      {
        deviceKey: string;
        matched?: EquipmentRecord;
        deviceKind: 'Laptop' | 'Computer';
        deviceName: string;
        runningNo: string;
        serviceTagNo: string;
        logs: MaintenanceLogEntry[];
        lastRepair: MaintenanceLogEntry;
        totalCost: number;
      }
    >();

    for (const item of filteredLogs) {
      const existing = groups.get(item.deviceKey);
      if (!existing) {
        groups.set(item.deviceKey, {
          deviceKey: item.deviceKey,
          matched: item.matched,
          deviceKind: item.deviceKind,
          deviceName: item.deviceName,
          runningNo: item.matched?.runningNo || item.log.runningNo,
          serviceTagNo: item.matched?.serviceTagNo || item.log.serviceTagNo,
          logs: [item.log],
          lastRepair: item.log,
          totalCost: item.log.costRm || 0,
        });
      } else {
        existing.logs.push(item.log);
        existing.totalCost += item.log.costRm || 0;
        if (sortLogsNewestFirst(item.log, existing.lastRepair) < 0) {
          existing.lastRepair = item.log;
        }
      }
    }

    return Array.from(groups.values())
      .map((g) => ({
        ...g,
        logs: [...g.logs].sort(sortLogsNewestFirst),
        lastRelative: getRelativeDaysLabel(g.lastRepair.maintenanceDate),
      }))
      .sort((a, b) => sortLogsNewestFirst(a.lastRepair, b.lastRepair));
  }, [filteredLogs]);

  const kpis = useMemo(() => {
    const latestEntry = enrichedLogs[0] || null;
    const uniqueDeviceKeys = new Set(enrichedLogs.map((e) => e.deviceKey));
    const totalCost = enrichedLogs.reduce((sum, e) => sum + (e.log.costRm || 0), 0);
    return {
      totalLogs: enrichedLogs.length,
      servicedDevicesCount: uniqueDeviceKeys.size,
      latestEntry,
      totalCost,
    };
  }, [enrichedLogs]);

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

    return {
      matched,
      deviceKind,
      deviceName,
      runningNo: matched?.runningNo || latest?.runningNo || '—',
      serviceTagNo: matched?.serviceTagNo || latest?.serviceTagNo || '—',
      logs: logsForDevice,
      latest,
      totalCost,
    };
  }, [selectedDeviceKey, equipment, maintenanceLogs]);

  const toggleSort = (key: TimelineSortKey) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'date' || key === 'costRm' ? 'desc' : 'asc');
    }
  };

  const resetFilters = () => {
    setSearch('');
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
            Track device repair logs and see when each asset had its last repair or hardware upgrade.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex rounded-xl bg-white/10 border border-white/18 p-1 backdrop-blur-md">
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
              By Serviced Device (Last Repair)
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
          <p className="text-xs font-semibold text-[#082F12]/65">Total Maintenance Logs</p>
          <p className="mt-1.5 font-display text-2xl font-bold text-[#0C4319] tabular-nums">
            {kpis.totalLogs}
          </p>
          <p className="mt-1 text-[11px] text-[#082F12]/60">Recorded repair &amp; upgrade entries</p>
        </div>

        <div className="forest-glass-light rounded-2xl p-4">
          <p className="text-xs font-semibold text-[#082F12]/65">Serviced Devices</p>
          <p className="mt-1.5 font-display text-2xl font-bold text-[#0C4319] tabular-nums">
            {kpis.servicedDevicesCount}
          </p>
          <p className="mt-1 text-[11px] text-[#082F12]/60">Assets with repair history</p>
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
      <div className="forest-glass-light rounded-2xl p-4 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[240px]">
          <Search className="h-4 w-4 text-[#0C4319]/50 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search device name, running no., service tag, staff, repair type, or technician..."
            className="w-full h-10 pl-10 pr-4 rounded-xl border border-[#0C4319]/20 bg-[#F7F8F5] text-sm text-[#082F12] focus:bg-white focus:outline-none focus:border-[#0C4319]"
          />
        </div>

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

        <div className="flex items-center gap-2">
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            aria-label="Repair Date From"
            title="Repair Date From"
            className="h-10 px-2.5 rounded-xl border border-[#0C4319]/20 bg-[#F7F8F5] text-xs text-[#082F12]"
          />
          <span className="text-xs text-[#082F12]/50">to</span>
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            aria-label="Repair Date To"
            title="Repair Date To"
            className="h-10 px-2.5 rounded-xl border border-[#0C4319]/20 bg-[#F7F8F5] text-xs text-[#082F12]"
          />
        </div>

        <button
          type="button"
          onClick={resetFilters}
          className="h-10 px-3.5 rounded-xl border border-[#0C4319]/20 bg-white hover:bg-[#EDF2EC] text-xs font-semibold text-[#082F12] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Reset
        </button>
      </div>

      {/* Main Content Table */}
      {viewMode === 'timeline' ? (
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
                        onClick={() => toggleSort(col.key)}
                        className="inline-flex items-center gap-1.5 hover:text-[#DFC48C] transition-colors"
                      >
                        <span>{col.label}</span>
                        <ArrowDownUp
                          className={`h-3 w-3 ${
                            sortKey === col.key ? 'text-[#DFC48C]' : 'text-white/45'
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
                      onClick={() => toggleSort('performedBy')}
                      className="inline-flex items-center gap-1.5 hover:text-[#DFC48C] transition-colors"
                    >
                      <span>Performed By</span>
                      <ArrowDownUp
                        className={`h-3 w-3 ${
                          sortKey === 'performedBy' ? 'text-[#DFC48C]' : 'text-white/45'
                        }`}
                      />
                    </button>
                  </th>
                  <th className="px-4 py-3 font-semibold border-b-2 border-[#9E8356] text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => toggleSort('costRm')}
                      className="inline-flex items-center gap-1.5 hover:text-[#DFC48C] transition-colors"
                    >
                      <span>Cost (RM)</span>
                      <ArrowDownUp
                        className={`h-3 w-3 ${
                          sortKey === 'costRm' ? 'text-[#DFC48C]' : 'text-white/45'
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
      ) : (
        /* Serviced Devices View — focused on Last Repair Date per device */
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
                  <th className="px-4 py-3 font-semibold border-b-2 border-[#9E8356] whitespace-nowrap">
                    Last Repair Date
                  </th>
                  <th className="px-4 py-3 font-semibold border-b-2 border-[#9E8356] whitespace-nowrap">
                    Device
                  </th>
                  <th className="px-4 py-3 font-semibold border-b-2 border-[#9E8356] whitespace-nowrap">
                    Service Tag
                  </th>
                  <th className="px-4 py-3 font-semibold border-b-2 border-[#9E8356] whitespace-nowrap">
                    Last Repair Type
                  </th>
                  <th className="px-4 py-3 font-semibold border-b-2 border-[#9E8356]">
                    Last Repair Details
                  </th>
                  <th className="px-4 py-3 font-semibold border-b-2 border-[#9E8356] whitespace-nowrap">
                    Times Serviced
                  </th>
                  <th className="px-4 py-3 font-semibold border-b-2 border-[#9E8356] text-right whitespace-nowrap">
                    Total Cost
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#0C4319]/8 text-[#082F12]">
                {servicedDevices.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-6 py-12 text-center text-sm text-[#082F12]/60">
                      No serviced devices match your active search or filter criteria.
                    </td>
                  </tr>
                ) : (
                  servicedDevices.map((item) => (
                    <tr
                      key={item.deviceKey}
                      onClick={() => setSelectedDeviceKey(item.deviceKey)}
                      className={`hover:bg-[#EDF2EC]/80 transition-colors align-top ${
                        tableDrag.isDragging ? 'cursor-grabbing' : 'cursor-pointer'
                      }`}
                    >
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="font-mono font-semibold text-[#0C4319] flex items-center gap-1.5">
                          <Calendar className="h-3.5 w-3.5 text-[#9E8356] shrink-0" />
                          {formatDateDmy(item.lastRepair.maintenanceDate)}
                        </div>
                        {item.lastRelative && (
                          <span className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#EDF2EC] text-[#0C4319] text-[10px] font-semibold">
                            <Clock className="h-2.5 w-2.5" />
                            {item.lastRelative}
                          </span>
                        )}
                      </td>

                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          <span className="h-6 w-6 rounded-md bg-[#0C4319]/10 text-[#0C4319] flex items-center justify-center shrink-0">
                            {item.deviceKind === 'Laptop' ? (
                              <Laptop className="h-3.5 w-3.5" />
                            ) : (
                              <Monitor className="h-3.5 w-3.5" />
                            )}
                          </span>
                          <div>
                            <div className="font-semibold text-[#082F12]">{item.deviceName}</div>
                            <div className="text-[11px] text-[#082F12]/60">
                              {item.matched?.name || 'Unassigned'}
                              {item.matched?.loc ? ` · ${item.matched.loc}` : ''}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="font-mono font-semibold text-[#0C4319]">
                          {item.serviceTagNo || '—'}
                        </div>
                        <div className="font-mono text-[11px] text-[#082F12]/55">
                          {item.runningNo || '—'}
                        </div>
                      </td>

                      <td className="px-4 py-3 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#0C4319]/10 text-[#0C4319] font-semibold">
                          <Wrench className="h-3 w-3 text-[#9E8356]" />
                          {item.lastRepair.category}
                        </span>
                      </td>

                      <td className="px-4 py-3 text-[#082F12]/85 max-w-md break-words">
                        {item.lastRepair.description}
                        {item.lastRepair.performedBy && (
                          <div className="text-[11px] text-[#082F12]/55 mt-0.5">
                            Performed by: {item.lastRepair.performedBy}
                          </div>
                        )}
                      </td>

                      <td className="px-4 py-3 whitespace-nowrap font-semibold text-[#0C4319]">
                        {item.logs.length} {item.logs.length === 1 ? 'time' : 'times'}
                      </td>

                      <td className="px-4 py-3 text-right font-mono font-semibold text-[#0C4319] whitespace-nowrap tabular-nums">
                        {formatRm(item.totalCost)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-[#F7F8F5] border-t border-[#0C4319]/10 text-xs text-[#082F12]/70 tabular-nums">
            <span>Showing {servicedDevices.length} serviced devices</span>
            <span>Sorted by most recent repair date · Click any row to view all repair logs</span>
          </div>
        </div>
      )}

      {/* Read-Only Device Repair History Modal */}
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
                    {selectedDeviceDetail.deviceKind}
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

              <button
                type="button"
                onClick={() => setSelectedDeviceKey(null)}
                aria-label="Close repair history"
                className="p-1.5 rounded-lg text-white/75 hover:text-white hover:bg-white/10 shrink-0"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-5 text-sm forest-scroll">
              <div className="rounded-xl border border-[#0C4319]/15 bg-[#F7F8F5] p-4 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div>
                  <span className="text-[#082F12]/55">Last Repair Date</span>
                  <p className="font-mono font-bold text-[#0C4319] mt-0.5">
                    {selectedDeviceDetail.latest
                      ? `${formatDateDmy(selectedDeviceDetail.latest.maintenanceDate)} (${getRelativeDaysLabel(
                          selectedDeviceDetail.latest.maintenanceDate
                        )})`
                      : '—'}
                  </p>
                </div>
                <div>
                  <span className="text-[#082F12]/55">Assigned Staff</span>
                  <p className="font-semibold text-[#082F12] mt-0.5">
                    {selectedDeviceDetail.matched?.name || '—'}
                  </p>
                </div>
                <div>
                  <span className="text-[#082F12]/55">Total Repair Spend</span>
                  <p className="font-mono font-bold text-[#0C4319] mt-0.5">
                    {formatRm(selectedDeviceDetail.totalCost)}
                  </p>
                </div>
              </div>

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
