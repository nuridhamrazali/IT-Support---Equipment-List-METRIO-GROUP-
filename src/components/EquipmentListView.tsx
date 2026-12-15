import { useMemo, useState } from 'react';
import {
  ArrowDownUp,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import {
  formatDateDmy,
  formatDateTimeReadable,
  formatRm,
  getWarrantyStatus,
} from '../lib/format.ts';
import { useHorizontalDragScroll } from '../lib/useDragScroll.ts';
import { matchesCpuFilter } from '../lib/specParser.ts';
import type {
  EquipmentRecord,
  LookupItem,
  UserRole,
} from '../types/portal.ts';
import { ConfirmModal } from './ConfirmModal.tsx';

export interface EquipmentFilterState {
  search: string;
  loc: string;
  dept: string;
  pcNotebook: string;
  cpu: string;
  ram: string;
  storage: string;
  dateFrom: string;
  dateTo: string;
}

interface EquipmentListViewProps {
  equipment: EquipmentRecord[];
  locations: LookupItem[];
  departments: LookupItem[];
  userRole: UserRole;
  canExport: boolean;
  onAddNew: () => void;
  onEdit: (record: EquipmentRecord) => void;
  onDelete: (id: string) => Promise<void>;
  onExportFiltered: (filters: EquipmentFilterState) => Promise<void>;
}

type SortKey =
  | 'requestDate'
  | 'loc'
  | 'dept'
  | 'name'
  | 'historicalUser'
  | 'pcNotebook'
  | 'runningNo'
  | 'computerName'
  | 'serviceTagNo'
  | 'model'
  | 'cpu'
  | 'ram'
  | 'storage'
  | 'po'
  | 'invoice'
  | 'amountRm'
  | 'remarks';

const COLUMNS: Array<{ key: SortKey; label: string; align?: 'right' | 'left' }> = [
  { key: 'requestDate', label: 'Purchase Date' },
  { key: 'loc', label: 'Loc.' },
  { key: 'dept', label: 'Dept.' },
  { key: 'name', label: 'Name' },
  { key: 'historicalUser', label: 'Historical User' },
  { key: 'pcNotebook', label: 'PC / Notebook' },
  { key: 'runningNo', label: 'Running No.' },
  { key: 'computerName', label: 'Computer Name' },
  { key: 'serviceTagNo', label: 'Service Tag No.' },
  { key: 'model', label: 'Model' },
  { key: 'cpu', label: 'CPU' },
  { key: 'ram', label: 'RAM' },
  { key: 'storage', label: 'SSD / HDD' },
  { key: 'po', label: 'PO' },
  { key: 'invoice', label: 'Invoice' },
  { key: 'amountRm', label: 'Amount (RM)', align: 'right' },
  { key: 'remarks', label: 'Remarks' },
];

export function EquipmentListView({
  equipment,
  locations,
  departments,
  userRole,
  canExport,
  onAddNew,
  onEdit,
  onDelete,
  onExportFiltered,
}: EquipmentListViewProps) {
  const [filters, setFilters] = useState<EquipmentFilterState>({
    search: '',
    loc: '',
    dept: '',
    pcNotebook: '',
    cpu: '',
    ram: '',
    storage: '',
    dateFrom: '',
    dateTo: '',
  });
  const [sortKey, setSortKey] = useState<SortKey>('runningNo');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [pageSize, setPageSize] = useState<number>(25);
  const [page, setPage] = useState<number>(1);
  const [detailRecord, setDetailRecord] = useState<EquipmentRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<EquipmentRecord | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [showActions, setShowActions] = useState(false);
  const tableDrag = useHorizontalDragScroll();

  const locationOptions = useMemo(() => {
    const codes = new Set<string>(locations.map((l) => l.code));
    equipment.forEach((e) => {
      if (e.loc) codes.add(e.loc);
    });
    return Array.from(codes).sort();
  }, [locations, equipment]);

  const deptOptions = useMemo(() => {
    const codes = new Set<string>(departments.map((d) => d.code));
    equipment.forEach((e) => {
      if (e.dept) codes.add(e.dept);
    });
    return Array.from(codes).sort();
  }, [departments, equipment]);

  const cpuExactOptions = useMemo(() => {
    const set = new Set<string>();
    equipment.forEach((e) => {
      if (e.cpu?.trim()) set.add(e.cpu.trim());
    });
    return Array.from(set).sort();
  }, [equipment]);

  const ramExactOptions = useMemo(() => {
    const set = new Set<string>();
    equipment.forEach((e) => {
      if (e.ram?.trim()) set.add(e.ram.trim());
    });
    return Array.from(set).sort();
  }, [equipment]);

  const storageExactOptions = useMemo(() => {
    const set = new Set<string>();
    equipment.forEach((e) => {
      if (e.storage?.trim()) set.add(e.storage.trim());
    });
    return Array.from(set).sort();
  }, [equipment]);

  const filtered = useMemo(() => {
    const q = filters.search.trim().toLowerCase();
    const cpuQ = filters.cpu.trim().toLowerCase();
    const ramQ = filters.ram.trim().toLowerCase();
    const storageQ = filters.storage.trim().toLowerCase();

    return equipment.filter((r) => {
      if (filters.loc && r.loc !== filters.loc) return false;
      if (filters.dept && r.dept !== filters.dept) return false;
      if (filters.pcNotebook && r.pcNotebook !== filters.pcNotebook) return false;
      if (cpuQ && !matchesCpuFilter(r.cpu, cpuQ)) return false;
      if (ramQ && !(r.ram || '').toLowerCase().includes(ramQ)) return false;
      if (storageQ && !(r.storage || '').toLowerCase().includes(storageQ)) return false;
      if (filters.dateFrom && r.requestDate < filters.dateFrom) return false;
      if (filters.dateTo && r.requestDate > filters.dateTo) return false;
      if (q) {
        const tokens = q.split(/\s+/).filter(Boolean);
        const typeAliases =
          r.pcNotebook === 'PC' ? 'pc computer desktop' : 'notebook laptop';
        const searchable = [
          typeAliases,
          r.name,
          r.historicalUser,
          r.computerName,
          r.serviceTagNo,
          r.runningNo,
          r.model,
          r.cpu || '',
          r.ram || '',
          r.storage || '',
          r.loc,
          r.dept,
          r.po,
          r.invoice,
          r.remarks,
        ]
          .join(' ')
          .toLowerCase();
        if (!tokens.every((tok) => searchable.includes(tok))) return false;
      }
      return true;
    });
  }, [equipment, filters]);

  const sorted = useMemo(() => {
    const copy = [...filtered];
    copy.sort((a, b) => {
      const av = a[sortKey];
      const bv = b[sortKey];
      let cmp = 0;
      if (typeof av === 'number' && typeof bv === 'number') {
        cmp = av - bv;
      } else {
        cmp = String(av ?? '').localeCompare(String(bv ?? ''), undefined, {
          numeric: true,
          sensitivity: 'base',
        });
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });
    return copy;
  }, [filtered, sortKey, sortDir]);

  const totalPages = pageSize === 0 ? 1 : Math.max(1, Math.ceil(sorted.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginated = useMemo(() => {
    if (pageSize === 0) return sorted;
    const start = (safePage - 1) * pageSize;
    return sorted.slice(start, start + pageSize);
  }, [sorted, safePage, pageSize]);

  const totalFilteredRm = useMemo(
    () => filtered.reduce((sum, item) => sum + (item.amountRm || 0), 0),
    [filtered]
  );

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
  };

  const resetFilters = () => {
    setFilters({
      search: '',
      loc: '',
      dept: '',
      pcNotebook: '',
      cpu: '',
      ram: '',
      storage: '',
      dateFrom: '',
      dateTo: '',
    });
    setPage(1);
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await onDelete(deleteTarget.id);
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  const handleQuickExport = async () => {
    setExporting(true);
    try {
      await onExportFiltered(filters);
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
        <div>
          <h2 className="font-display text-2xl font-bold text-white">
            Equipment Master List
          </h2>
          <p className="mt-1 text-sm text-white/75 tabular-nums">
            Showing {filtered.length} of {equipment.length} assets · Filtered Total:{' '}
            {formatRm(totalFilteredRm)}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {canExport && (
            <button
              type="button"
              onClick={handleQuickExport}
              disabled={exporting || filtered.length === 0}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-xl border border-white/22 bg-white/12 hover:bg-white/22 backdrop-blur-md text-white transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <Download className="h-4 w-4 text-[#DFC48C]" />
              {exporting ? 'Exporting...' : 'Export Filtered (.xlsx)'}
            </button>
          )}
          <button
            type="button"
            onClick={onAddNew}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold rounded-xl bg-[#0C4319]/90 hover:bg-[#145D25] border border-[#DFC48C]/50 text-white shadow-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4 text-[#DFC48C]" />
            Add Equipment
          </button>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="forest-glass-light rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          <div className="sm:col-span-2 relative">
            <Search className="h-4 w-4 text-[#0C4319]/50 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={filters.search}
              onChange={(e) => {
                setFilters((f) => ({ ...f, search: e.target.value }));
                setPage(1);
              }}
              placeholder="Search name, computer, tag, CPU, RAM, SSD/HDD..."
              className="w-full h-10 pl-10 pr-4 rounded-xl border border-[#0C4319]/20 bg-[#F7F8F5] text-sm text-[#082F12] placeholder:text-[#082F12]/40 focus:outline-none focus:bg-white focus:border-[#0C4319]"
            />
          </div>

          <select
            value={filters.loc}
            onChange={(e) => {
              setFilters((f) => ({ ...f, loc: e.target.value }));
              setPage(1);
            }}
            aria-label="Filter by Location"
            className="h-10 px-3 rounded-xl border border-[#0C4319]/20 bg-[#F7F8F5] text-sm text-[#082F12] focus:outline-none focus:bg-white focus:border-[#0C4319]"
          >
            <option value="">All Locations</option>
            {locationOptions.map((code) => (
              <option key={code} value={code}>
                {code}
              </option>
            ))}
          </select>

          <select
            value={filters.dept}
            onChange={(e) => {
              setFilters((f) => ({ ...f, dept: e.target.value }));
              setPage(1);
            }}
            aria-label="Filter by Department"
            className="h-10 px-3 rounded-xl border border-[#0C4319]/20 bg-[#F7F8F5] text-sm text-[#082F12] focus:outline-none focus:bg-white focus:border-[#0C4319]"
          >
            <option value="">All Departments</option>
            {deptOptions.map((code) => (
              <option key={code} value={code}>
                {code}
              </option>
            ))}
          </select>

          <select
            value={filters.pcNotebook}
            onChange={(e) => {
              setFilters((f) => ({ ...f, pcNotebook: e.target.value }));
              setPage(1);
            }}
            aria-label="Filter by PC or Notebook"
            className="h-10 px-3 rounded-xl border border-[#0C4319]/20 bg-[#F7F8F5] text-sm text-[#082F12] focus:outline-none focus:bg-white focus:border-[#0C4319]"
          >
            <option value="">All Types (PC &amp; Notebook)</option>
            <option value="PC">PC</option>
            <option value="Notebook">Notebook</option>
          </select>

          <button
            type="button"
            onClick={resetFilters}
            className="h-10 px-3 rounded-xl border border-[#0C4319]/20 bg-white hover:bg-[#EDF2EC] text-sm font-medium text-[#082F12] inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset Filters
          </button>
        </div>

        {/* Hardware Spec Filter Row: CPU, RAM, SSD / HDD */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <select
            value={filters.cpu}
            onChange={(e) => {
              setFilters((f) => ({ ...f, cpu: e.target.value }));
              setPage(1);
            }}
            aria-label="Filter by CPU"
            className="h-10 px-3 rounded-xl border border-[#0C4319]/20 bg-[#F7F8F5] text-sm text-[#082F12] focus:outline-none focus:bg-white focus:border-[#0C4319]"
          >
            <option value="">All CPUs</option>
            <optgroup label="CPU Family">
              <option value="Intel">Intel (All)</option>
              <option value="Intel i3">Intel i3</option>
              <option value="Intel i5">Intel i5</option>
              <option value="Intel i7">Intel i7</option>
              <option value="Intel i9">Intel i9</option>
              <option value="Ryzen">AMD Ryzen (All)</option>
              <option value="Ryzen 3">Ryzen 3</option>
              <option value="Ryzen 5">Ryzen 5</option>
              <option value="Ryzen 7">Ryzen 7</option>
            </optgroup>
            {cpuExactOptions.length > 0 && (
              <optgroup label="Exact CPU Models in Inventory">
                {cpuExactOptions.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </optgroup>
            )}
          </select>

          <select
            value={filters.ram}
            onChange={(e) => {
              setFilters((f) => ({ ...f, ram: e.target.value }));
              setPage(1);
            }}
            aria-label="Filter by RAM"
            className="h-10 px-3 rounded-xl border border-[#0C4319]/20 bg-[#F7F8F5] text-sm text-[#082F12] focus:outline-none focus:bg-white focus:border-[#0C4319]"
          >
            <option value="">All RAM</option>
            <optgroup label="RAM Capacity">
              <option value="4GB">4GB</option>
              <option value="8GB">8GB</option>
              <option value="16GB">16GB</option>
              <option value="32GB">32GB</option>
              <option value="64GB">64GB</option>
            </optgroup>
            {ramExactOptions.length > 0 && (
              <optgroup label="Exact RAM Specs in Inventory">
                {ramExactOptions.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </optgroup>
            )}
          </select>

          <select
            value={filters.storage}
            onChange={(e) => {
              setFilters((f) => ({ ...f, storage: e.target.value }));
              setPage(1);
            }}
            aria-label="Filter by SSD or HDD"
            className="h-10 px-3 rounded-xl border border-[#0C4319]/20 bg-[#F7F8F5] text-sm text-[#082F12] focus:outline-none focus:bg-white focus:border-[#0C4319]"
          >
            <option value="">All SSD / HDD</option>
            <optgroup label="Drive Type &amp; Capacity">
              <option value="SSD">SSD (All)</option>
              <option value="HDD">HDD (All)</option>
              <option value="256GB">256GB</option>
              <option value="512GB">512GB</option>
              <option value="1TB">1TB</option>
              <option value="2TB">2TB</option>
            </optgroup>
            {storageExactOptions.length > 0 && (
              <optgroup label="Exact Storage Specs in Inventory">
                {storageExactOptions.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#0C4319]/8 text-sm">
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-[#082F12]/75">
              <span>Date From</span>
              <input
                type="date"
                value={filters.dateFrom}
                onChange={(e) => {
                  setFilters((f) => ({ ...f, dateFrom: e.target.value }));
                  setPage(1);
                }}
                className="h-9 px-2.5 rounded-lg border border-[#0C4319]/20 bg-[#F7F8F5] text-sm text-[#082F12]"
              />
            </label>
            <label className="flex items-center gap-2 text-[#082F12]/75">
              <span>Date To</span>
              <input
                type="date"
                value={filters.dateTo}
                onChange={(e) => {
                  setFilters((f) => ({ ...f, dateTo: e.target.value }));
                  setPage(1);
                }}
                className="h-9 px-2.5 rounded-lg border border-[#0C4319]/20 bg-[#F7F8F5] text-sm text-[#082F12]"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-[#082F12]/75">
            <button
              type="button"
              onClick={() => setShowActions((prev) => !prev)}
              aria-pressed={showActions}
              className={`h-9 px-3 rounded-lg border text-sm font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                showActions
                  ? 'bg-[#0C4319] text-white border-[#0C4319]'
                  : 'bg-white text-[#082F12] border-[#0C4319]/20 hover:bg-[#EDF2EC]'
              }`}
            >
              <SlidersHorizontal className="h-4 w-4" />
              {showActions ? 'Hide Actions' : 'Show Actions'}
            </button>

            <div className="flex items-center gap-2">
              <span>Rows per page</span>
              <select
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setPage(1);
                }}
                aria-label="Rows per page"
                className="h-9 px-2.5 rounded-lg border border-[#0C4319]/20 bg-[#F7F8F5] text-sm text-[#082F12] font-medium"
              >
                <option value={10}>10</option>
                <option value={25}>25</option>
                <option value={50}>50</option>
                <option value={100}>100</option>
                <option value={0}>All ({sorted.length})</option>
              </select>
            </div>
          </div>
        </div>
      </div>

      {/* 14-Column Sticky Header Master Table */}
      <div className="forest-glass-light rounded-2xl overflow-hidden">
        <div
          ref={tableDrag.scrollRef}
          {...tableDrag.dragHandlers}
          className={`overflow-x-auto max-h-[620px] forest-scroll ${
            tableDrag.isDragging ? 'cursor-grabbing select-none' : 'cursor-grab'
          }`}
        >
          <table className="w-full border-collapse text-left text-sm">
            <thead className="sticky top-0 z-10 bg-[#0C4319] text-white">
              <tr>
                {COLUMNS.map((col) => (
                  <th
                    key={col.key}
                    scope="col"
                    className={`px-4 py-3.5 font-semibold whitespace-nowrap border-b-2 border-[#9E8356] ${
                      col.align === 'right' ? 'text-right' : 'text-left'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => toggleSort(col.key)}
                      className={`inline-flex items-center gap-1.5 hover:text-[#EDF2EC] transition-colors ${
                        col.align === 'right' ? 'flex-row-reverse' : ''
                      }`}
                    >
                      <span>{col.label}</span>
                      <ArrowDownUp
                        className={`h-3.5 w-3.5 ${
                          sortKey === col.key ? 'text-[#9E8356]' : 'text-white/50'
                        }`}
                      />
                    </button>
                  </th>
                ))}
                {showActions && (
                  <th
                    scope="col"
                    className="sticky right-0 bg-[#082F12] px-4 py-3.5 font-semibold text-right whitespace-nowrap border-b-2 border-[#9E8356]"
                  >
                    Actions
                  </th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#0C4319]/8 text-[#082F12]">
              {paginated.length === 0 ? (
                <tr>
                  <td
                    colSpan={showActions ? 18 : 17}
                    className="px-6 py-12 text-center text-sm text-[#082F12]/60"
                  >
                    {equipment.length === 0
                      ? 'No IT equipment records found in Google Sheets. Click "Add Equipment" to create your first record.'
                      : 'No equipment records match the active search or filter criteria.'}
                  </td>
                </tr>
              ) : (
                paginated.map((row) => (
                  <tr
                    key={row.id}
                    onClick={() => setDetailRecord(row)}
                    className={`hover:bg-[#EDF2EC]/65 transition-colors group ${
                      tableDrag.isDragging ? 'cursor-grabbing' : 'cursor-pointer'
                    }`}
                  >
                    <td className="px-3.5 py-2.5 whitespace-nowrap font-mono tabular-nums text-[#082F12]/80">
                      {formatDateDmy(row.requestDate)}
                    </td>
                    <td className="px-3.5 py-2.5 whitespace-nowrap font-medium">{row.loc}</td>
                    <td className="px-3.5 py-2.5 whitespace-nowrap font-medium">{row.dept}</td>
                    <td className="px-3.5 py-2.5 whitespace-nowrap font-semibold">{row.name}</td>
                    <td className="px-3.5 py-2.5 whitespace-nowrap text-[#082F12]/70">
                      {row.historicalUser || '—'}
                    </td>
                    <td className="px-3.5 py-2.5 whitespace-nowrap">
                      {row.pcNotebook}
                    </td>
                    <td className="px-3.5 py-2.5 whitespace-nowrap font-mono font-semibold text-[#0C4319]">
                      {row.runningNo}
                    </td>
                    <td className="px-3.5 py-2.5 whitespace-nowrap font-mono">
                      {row.computerName || '—'}
                    </td>
                    <td className="px-3.5 py-2.5 whitespace-nowrap font-mono">
                      {row.serviceTagNo}
                    </td>
                    <td className="px-3.5 py-2.5 whitespace-nowrap">{row.model}</td>
                    <td className="px-3.5 py-2.5 whitespace-nowrap text-[#082F12]/85">
                      {row.cpu || '—'}
                    </td>
                    <td className="px-3.5 py-2.5 whitespace-nowrap text-[#082F12]/85">
                      {row.ram || '—'}
                    </td>
                    <td className="px-3.5 py-2.5 whitespace-nowrap text-[#082F12]/85">
                      {row.storage || '—'}
                    </td>
                    <td className="px-3.5 py-2.5 whitespace-nowrap font-mono text-[#082F12]/75">
                      {row.po || '—'}
                    </td>
                    <td className="px-3.5 py-2.5 whitespace-nowrap font-mono text-[#082F12]/75">
                      {row.invoice || '—'}
                    </td>
                    <td className="px-3.5 py-2.5 whitespace-nowrap font-mono tabular-nums text-right font-medium">
                      {formatRm(row.amountRm)}
                    </td>
                    <td
                      className="px-3.5 py-2.5 max-w-[220px] truncate text-[#082F12]/75"
                      title={row.remarks}
                    >
                      {row.remarks || '—'}
                    </td>
                    {showActions && (
                      <td
                        onClick={(e) => e.stopPropagation()}
                        className="sticky right-0 bg-white group-hover:bg-[#EDF2EC] px-3 py-2 whitespace-nowrap text-right border-l border-[#0C4319]/10"
                      >
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setDetailRecord(row)}
                            title="View full details"
                            className="p-1.5 rounded-lg text-[#082F12]/65 hover:text-[#0C4319] hover:bg-white transition-colors"
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onEdit(row)}
                            title="Edit record"
                            className="p-1.5 rounded-lg text-[#082F12]/65 hover:text-[#0C4319] hover:bg-white transition-colors"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          {userRole === 'ADMIN' && (
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(row)}
                              title="Delete record"
                              className="p-1.5 rounded-lg text-red-700/70 hover:text-red-800 hover:bg-red-50 transition-colors"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        <div className="flex flex-wrap items-center justify-between gap-4 px-4 py-3 bg-[#F7F8F5] border-t border-[#0C4319]/10 text-sm text-[#082F12]/75">
          <span className="tabular-nums">
            Page {safePage} of {totalPages} · {sorted.length} records · Drag table left or right · Click any row for details or Show Actions
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="h-9 px-3 rounded-lg border border-[#0C4319]/20 bg-white hover:bg-[#EDF2EC] disabled:opacity-40 inline-flex items-center gap-1 font-medium"
            >
              <ChevronLeft className="h-4 w-4" />
              Prev
            </button>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="h-9 px-3 rounded-lg border border-[#0C4319]/20 bg-white hover:bg-[#EDF2EC] disabled:opacity-40 inline-flex items-center gap-1 font-medium"
            >
              Next
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Full Details Modal */}
      {detailRecord && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#082F12]/55 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-2xl bg-white rounded-2xl border border-[#0C4319]/15 shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between px-6 py-4 bg-[#0C4319] text-white">
              <div>
                <p className="text-sm text-[#DFC48C] font-semibold font-mono">
                  {detailRecord.runningNo}
                </p>
                <h3 className="font-display text-xl font-bold mt-0.5">
                  {detailRecord.computerName || detailRecord.model}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setDetailRecord(null)}
                className="p-1.5 rounded-lg text-white/75 hover:text-white hover:bg-white/10"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-6 text-base">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <span className="text-xs text-[#082F12]/55">Purchase Date</span>
                  <p className="font-medium font-mono mt-0.5">
                    {formatDateDmy(detailRecord.requestDate)}
                  </p>
                </div>
                <div>
                  <span className="text-xs text-[#082F12]/55">Location · Department</span>
                  <p className="font-medium mt-0.5">
                    {detailRecord.loc} · {detailRecord.dept}
                  </p>
                </div>
                <div>
                  <span className="text-xs text-[#082F12]/55">Assigned Name</span>
                  <p className="font-semibold mt-0.5">{detailRecord.name}</p>
                </div>
                <div>
                  <span className="text-xs text-[#082F12]/55">Historical User</span>
                  <p className="font-medium mt-0.5">{detailRecord.historicalUser || '—'}</p>
                </div>
                <div>
                  <span className="text-xs text-[#082F12]/55">Equipment Type</span>
                  <p className="font-medium mt-0.5">{detailRecord.pcNotebook}</p>
                </div>
                <div>
                  <span className="text-xs text-[#082F12]/55">Running No.</span>
                  <p className="font-mono font-semibold text-[#0C4319] mt-0.5">
                    {detailRecord.runningNo}
                  </p>
                </div>
                <div>
                  <span className="text-xs text-[#082F12]/55">Computer Name</span>
                  <p className="font-mono mt-0.5">{detailRecord.computerName || '—'}</p>
                </div>
                <div>
                  <span className="text-xs text-[#082F12]/55">Service Tag No.</span>
                  <p className="font-mono mt-0.5">{detailRecord.serviceTagNo}</p>
                </div>
                <div>
                  <span className="text-xs text-[#082F12]/55">Model</span>
                  <p className="font-medium mt-0.5">{detailRecord.model}</p>
                </div>
                <div>
                  <span className="text-xs text-[#082F12]/55">CPU</span>
                  <p className="font-medium mt-0.5">{detailRecord.cpu || '—'}</p>
                </div>
                <div>
                  <span className="text-xs text-[#082F12]/55">RAM</span>
                  <p className="font-medium mt-0.5">{detailRecord.ram || '—'}</p>
                </div>
                <div>
                  <span className="text-xs text-[#082F12]/55">SSD / HDD</span>
                  <p className="font-medium mt-0.5">{detailRecord.storage || '—'}</p>
                </div>
                <div>
                  <span className="text-xs text-[#082F12]/55">PO · Invoice</span>
                  <p className="font-mono mt-0.5">
                    {detailRecord.po || '—'} · {detailRecord.invoice || '—'}
                  </p>
                </div>
                <div>
                  <span className="text-xs text-[#082F12]/55">Amount (RM)</span>
                  <p className="font-mono font-semibold mt-0.5">
                    {formatRm(detailRecord.amountRm)}
                  </p>
                </div>
                <div>
                  <span className="text-xs text-[#082F12]/55">Warranty Period &amp; Status</span>
                  {(() => {
                    const w = getWarrantyStatus(detailRecord);
                    const startText = detailRecord.requestDate
                      ? formatDateDmy(detailRecord.requestDate)
                      : '';
                    const rangeText = w.expiryIso
                      ? startText
                        ? `from ${startText} to ${formatDateDmy(w.expiryIso)}`
                        : `until ${formatDateDmy(w.expiryIso)}`
                      : '';
                    if (w.status === 'EXPIRED') {
                      return (
                        <p className="font-semibold text-red-700 mt-0.5">
                          {w.periodLabel} · Expired ({rangeText})
                        </p>
                      );
                    }
                    if (w.status === 'EXPIRING_SOON') {
                      return (
                        <p className="font-semibold text-amber-700 mt-0.5">
                          {w.periodLabel} · Expiring in {w.daysRemaining}d ({rangeText})
                        </p>
                      );
                    }
                    if (w.status === 'ACTIVE') {
                      return (
                        <p className="font-semibold text-[#0C4319] mt-0.5">
                          {w.periodLabel} · Active ({rangeText})
                        </p>
                      );
                    }
                    return <p className="font-medium text-[#082F12]/70 mt-0.5">{w.periodLabel}</p>;
                  })()}
                </div>
                <div className="sm:col-span-2">
                  <span className="text-xs text-[#082F12]/55">Remarks</span>
                  <p className="mt-0.5 text-[#082F12]/85">{detailRecord.remarks || '—'}</p>
                </div>
              </div>

              <div className="pt-4 border-t border-[#0C4319]/10 grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm text-[#082F12]/65">
                <div>Created By: {detailRecord.createdBy || '—'}</div>
                <div>Created At: {formatDateTimeReadable(detailRecord.createdAt)}</div>
                <div>Last Edited By: {detailRecord.updatedBy || '—'}</div>
                <div>Modified At: {formatDateTimeReadable(detailRecord.updatedAt)}</div>
              </div>
            </div>

            <div className="px-6 py-4 bg-[#F7F8F5] border-t border-[#0C4319]/10 flex flex-wrap items-center justify-between gap-3">
              <div>
                {userRole === 'ADMIN' && (
                  <button
                    type="button"
                    onClick={() => {
                      const rec = detailRecord;
                      setDetailRecord(null);
                      setDeleteTarget(rec);
                    }}
                    className="px-4 py-2 text-sm font-semibold rounded-lg border border-red-200 bg-red-50 text-red-700 hover:bg-red-100 inline-flex items-center gap-1.5"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete Record
                  </button>
                )}
              </div>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    const rec = detailRecord;
                    setDetailRecord(null);
                    onEdit(rec);
                  }}
                  className="px-4 py-2 text-sm font-semibold rounded-lg bg-[#0C4319] text-white hover:bg-[#082F12]"
                >
                  Edit Record
                </button>
                <button
                  type="button"
                  onClick={() => setDetailRecord(null)}
                  className="px-4 py-2 text-sm font-medium rounded-lg border border-[#0C4319]/20 bg-white text-[#082F12] hover:bg-[#EDF2EC]"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete Equipment Record"
        description={
          deleteTarget
            ? `Are you sure you want to permanently delete "${deleteTarget.runningNo}" (${deleteTarget.name} · ${deleteTarget.serviceTagNo}) from the Google Sheets Master List? This action will be recorded in Maintenance Logs and cannot be undone.`
            : ''
        }
        confirmLabel="Delete Record"
        tone="danger"
        busy={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
