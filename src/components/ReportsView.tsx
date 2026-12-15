import { useMemo, useState } from 'react';
import { Download, FileSpreadsheet, FileText, Lock } from 'lucide-react';
import { api } from '../lib/api.ts';
import { formatRm } from '../lib/format.ts';
import {
  EQUIPMENT_COLUMN_HEADERS,
  type EquipmentRecord,
  type LookupItem,
} from '../types/portal.ts';

interface ReportsViewProps {
  equipment: EquipmentRecord[];
  locations: LookupItem[];
  departments: LookupItem[];
  canExport: boolean;
  onSuccess: (message: string) => void;
  onError: (message: string) => void;
}

type ExportScope = 'all' | 'department' | 'location' | 'type' | 'dateRange' | 'filtered';

export function ReportsView({
  equipment,
  locations,
  departments,
  canExport,
  onSuccess,
  onError,
}: ReportsViewProps) {
  const [format, setFormat] = useState<'xlsx' | 'csv'>('xlsx');
  const [scope, setScope] = useState<ExportScope>('all');
  const [dept, setDept] = useState('');
  const [loc, setLoc] = useState('');
  const [pcNotebook, setPcNotebook] = useState<'PC' | 'Notebook'>('Notebook');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [search, setSearch] = useState('');
  const [exporting, setExporting] = useState(false);

  const locationOptions = useMemo(() => {
    const set = new Set(locations.map((l) => l.code));
    equipment.forEach((e) => e.loc && set.add(e.loc));
    return Array.from(set).sort();
  }, [locations, equipment]);

  const deptOptions = useMemo(() => {
    const set = new Set(departments.map((d) => d.code));
    equipment.forEach((e) => e.dept && set.add(e.dept));
    return Array.from(set).sort();
  }, [departments, equipment]);

  const matchedRecords = useMemo(() => {
    if (scope === 'all') return equipment;
    if (scope === 'department') return dept ? equipment.filter((r) => r.dept === dept) : equipment;
    if (scope === 'location') return loc ? equipment.filter((r) => r.loc === loc) : equipment;
    if (scope === 'type') return equipment.filter((r) => r.pcNotebook === pcNotebook);
    if (scope === 'dateRange') {
      return equipment.filter((r) => {
        if (dateFrom && r.requestDate < dateFrom) return false;
        if (dateTo && r.requestDate > dateTo) return false;
        return true;
      });
    }
    const q = search.trim().toLowerCase();
    return equipment.filter((r) => {
      if (loc && r.loc !== loc) return false;
      if (dept && r.dept !== dept) return false;
      if (dateFrom && r.requestDate < dateFrom) return false;
      if (dateTo && r.requestDate > dateTo) return false;
      if (q) {
        const hay = [
          r.name,
          r.computerName,
          r.serviceTagNo,
          r.runningNo,
          r.model,
          r.cpu || '',
          r.ram || '',
          r.storage || '',
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [equipment, scope, dept, loc, pcNotebook, dateFrom, dateTo, search]);

  const totalAmount = useMemo(
    () => matchedRecords.reduce((sum, r) => sum + (r.amountRm || 0), 0),
    [matchedRecords]
  );

  const handleExport = async () => {
    setExporting(true);
    try {
      const filters: Record<string, string> = {};
      if (dept) filters.dept = dept;
      if (loc) filters.loc = loc;
      if (scope === 'type') filters.pcNotebook = pcNotebook;
      if (dateFrom) filters.dateFrom = dateFrom;
      if (dateTo) filters.dateTo = dateTo;
      if (search) filters.search = search;

      const filename = await api.downloadReport({ format, scope, filters });
      onSuccess(`Exported ${matchedRecords.length} records to ${filename}`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setExporting(false);
    }
  };

  if (!canExport) {
    return (
      <div className="max-w-2xl mx-auto py-12">
        <div className="forest-glass-light rounded-2xl p-8 text-center">
          <div className="h-12 w-12 rounded-xl bg-[#EDF2EC] text-[#9E8356] flex items-center justify-center mx-auto">
            <Lock className="h-6 w-6" />
          </div>
          <h2 className="mt-4 font-display text-xl font-bold text-[#082F12]">
            Export Permission Restricted
          </h2>
          <p className="mt-2 text-sm text-[#082F12]/70">
            Data exports for IT Support accounts are currently disabled by your Metrio Group
            Administrator in Settings.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="pt-1">
        <h2 className="font-display text-2xl font-bold text-white">
          Reports &amp; Export
        </h2>
        <p className="mt-1 text-sm text-white/75">
          Generate audit-ready Excel (.xlsx) and CSV workbooks preserving all{' '}
          {EQUIPMENT_COLUMN_HEADERS.length} official columns.
        </p>
      </div>

      <div className="forest-glass-light rounded-2xl p-6 sm:p-8 space-y-6">
        {/* Format & Scope Selection */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div>
            <label className="block text-xs font-semibold text-[#082F12]/80 mb-2">
              Export File Format
            </label>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setFormat('xlsx')}
                className={`p-3.5 rounded-xl border text-left transition-colors ${
                  format === 'xlsx'
                    ? 'border-[#0C4319] bg-[#EDF2EC] text-[#082F12]'
                    : 'border-[#0C4319]/15 bg-white text-[#082F12]/70 hover:bg-[#F7F8F5]'
                }`}
              >
                <div className="flex items-center gap-2 font-semibold text-sm">
                  <FileSpreadsheet className="h-4 w-4 text-[#0C4319]" />
                  Excel (.xlsx)
                </div>
                <p className="mt-1 text-xs opacity-75">
                  Frozen header, RM currency &amp; DD/MM/YYYY format
                </p>
              </button>

              <button
                type="button"
                onClick={() => setFormat('csv')}
                className={`p-3.5 rounded-xl border text-left transition-colors ${
                  format === 'csv'
                    ? 'border-[#0C4319] bg-[#EDF2EC] text-[#082F12]'
                    : 'border-[#0C4319]/15 bg-white text-[#082F12]/70 hover:bg-[#F7F8F5]'
                }`}
              >
                <div className="flex items-center gap-2 font-semibold text-sm">
                  <FileText className="h-4 w-4 text-[#9E8356]" />
                  CSV (.csv)
                </div>
                <p className="mt-1 text-xs opacity-75">
                  UTF-8 comma-separated universal tabular export
                </p>
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#082F12]/80 mb-2">
              Report Scope
            </label>
            <select
              value={scope}
              onChange={(e) => setScope(e.target.value as ExportScope)}
              className="w-full h-11 px-3.5 rounded-xl border border-[#0C4319]/20 bg-white text-sm text-[#082F12] focus:outline-none focus:border-[#0C4319]"
            >
              <option value="all">All Records</option>
              <option value="department">By Department</option>
              <option value="location">By Location</option>
              <option value="type">By Equipment Type (PC / Notebook)</option>
              <option value="dateRange">By Purchase Date Range</option>
              <option value="filtered">Custom Combined Filters</option>
            </select>
          </div>
        </div>

        {/* Dynamic Scope Parameters */}
        {scope === 'department' && (
          <div>
            <label className="block text-xs font-semibold text-[#082F12]/80 mb-1.5">
              Select Department
            </label>
            <select
              value={dept}
              onChange={(e) => setDept(e.target.value)}
              className="w-full sm:w-72 h-10 px-3 rounded-xl border border-[#0C4319]/20 bg-white text-sm"
            >
              <option value="">All Departments</option>
              {deptOptions.map((code) => (
                <option key={code} value={code}>
                  {code}
                </option>
              ))}
            </select>
          </div>
        )}

        {scope === 'location' && (
          <div>
            <label className="block text-xs font-semibold text-[#082F12]/80 mb-1.5">
              Select Location
            </label>
            <select
              value={loc}
              onChange={(e) => setLoc(e.target.value)}
              className="w-full sm:w-72 h-10 px-3 rounded-xl border border-[#0C4319]/20 bg-white text-sm"
            >
              <option value="">All Locations</option>
              {locationOptions.map((code) => (
                <option key={code} value={code}>
                  {code}
                </option>
              ))}
            </select>
          </div>
        )}

        {scope === 'type' && (
          <div>
            <label className="block text-xs font-semibold text-[#082F12]/80 mb-1.5">
              Equipment Type
            </label>
            <select
              value={pcNotebook}
              onChange={(e) =>
                setPcNotebook(e.target.value === 'PC' ? 'PC' : 'Notebook')
              }
              className="w-full sm:w-72 h-10 px-3 rounded-xl border border-[#0C4319]/20 bg-white text-sm"
            >
              <option value="Notebook">Notebook</option>
              <option value="PC">PC</option>
            </select>
          </div>
        )}

        {(scope === 'dateRange' || scope === 'filtered') && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {scope === 'filtered' && (
              <>
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search keyword..."
                  className="h-10 px-3 rounded-xl border border-[#0C4319]/20 text-sm"
                />
                <select
                  value={loc}
                  onChange={(e) => setLoc(e.target.value)}
                  className="h-10 px-3 rounded-xl border border-[#0C4319]/20 text-sm"
                >
                  <option value="">All Locations</option>
                  {locationOptions.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <select
                  value={dept}
                  onChange={(e) => setDept(e.target.value)}
                  className="h-10 px-3 rounded-xl border border-[#0C4319]/20 text-sm"
                >
                  <option value="">All Departments</option>
                  {deptOptions.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </>
            )}
            <div>
              <label className="block text-xs font-semibold text-[#082F12]/80 mb-1">
                From Date
              </label>
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="w-full h-10 px-3 rounded-xl border border-[#0C4319]/20 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#082F12]/80 mb-1">
                To Date
              </label>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="w-full h-10 px-3 rounded-xl border border-[#0C4319]/20 text-sm"
              />
            </div>
          </div>
        )}

        {/* Export Summary & Column Verification */}
        <div className="pt-5 border-t border-[#0C4319]/10 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="text-sm font-semibold text-[#082F12] tabular-nums">
              {matchedRecords.length} matching records · Total {formatRm(totalAmount)}
            </p>
            <p className="text-xs text-[#082F12]/60">
              Output filename: IT_Equipment_Master_List_{new Date().toISOString().slice(0, 10).replace(/-/g, '')}.{format}
            </p>
          </div>

          <button
            type="button"
            onClick={handleExport}
            disabled={exporting || matchedRecords.length === 0}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0C4319] hover:bg-[#082F12] text-white text-sm font-semibold transition-colors whitespace-nowrap disabled:opacity-50"
          >
            <Download className="h-4 w-4" />
            {exporting ? 'Generating Report...' : `Download ${format.toUpperCase()}`}
          </button>
        </div>

        <div className="pt-4 border-t border-[#0C4319]/8 text-xs text-[#082F12]/60">
          Included Columns ({EQUIPMENT_COLUMN_HEADERS.length}): {EQUIPMENT_COLUMN_HEADERS.join(' · ')}
        </div>
      </div>
    </div>
  );
}
