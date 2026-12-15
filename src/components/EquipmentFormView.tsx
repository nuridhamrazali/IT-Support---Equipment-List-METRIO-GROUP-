import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { AlertCircle, RefreshCw, RotateCcw, Save } from 'lucide-react';
import { api } from '../lib/api.ts';
import {
  computeWarrantyExpiryIso,
  formatDateDmy,
  formatDateTimeReadable,
  getWarrantyStatus,
} from '../lib/format.ts';
import type { EquipmentRecord, EquipmentType, LookupItem } from '../types/portal.ts';
import { ConfirmModal } from './ConfirmModal.tsx';

interface EquipmentFormViewProps {
  mode: 'add' | 'edit';
  initialRecord?: EquipmentRecord | null;
  existingEquipment: EquipmentRecord[];
  locations: LookupItem[];
  departments: LookupItem[];
  onSaved: (record: EquipmentRecord, isEdit: boolean) => void;
  onCancel: () => void;
}

interface FormFields {
  requestDate: string;
  loc: string;
  dept: string;
  name: string;
  historicalUser: string;
  pcNotebook: EquipmentType;
  runningNo: string;
  computerName: string;
  serviceTagNo: string;
  model: string;
  cpu: string;
  ram: string;
  storage: string;
  po: string;
  invoice: string;
  amountRm: string;
  remarks: string;
  warrantyPeriod: string;
  warrantyExpiry: string;
}

const CPU_QUICK_PREFIXES = [
  'Intel i3 - ',
  'Intel i5 - ',
  'Intel i7 - ',
  'Intel i9 - ',
  'Ryzen 3 - ',
  'Ryzen 5 - ',
  'Ryzen 7 - ',
] as const;

const RAM_QUICK_EXAMPLES = [
  'Kingston 8GB (3200MHz)',
  'Kingston 16GB (3200MHz)',
  'Crucial 16GB (4800MHz)',
  'Corsair 32GB (3200MHz)',
] as const;

const STORAGE_QUICK_EXAMPLES = [
  'SSD Samsung 256GB',
  'SSD Samsung 512GB',
  'SSD Kingston 1TB',
  'HDD WD 1TB',
] as const;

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

export function EquipmentFormView({
  mode,
  initialRecord,
  existingEquipment,
  locations,
  departments,
  onSaved,
  onCancel,
}: EquipmentFormViewProps) {
  const activeLocations = useMemo(
    () => locations.filter((l) => l.status === 'ACTIVE'),
    [locations]
  );
  const activeDepartments = useMemo(
    () => departments.filter((d) => d.status === 'ACTIVE'),
    [departments]
  );

  const buildInitialFields = (): FormFields => {
    if (mode === 'edit' && initialRecord) {
      return {
        requestDate: initialRecord.requestDate || getTodayIso(),
        loc: initialRecord.loc,
        dept: initialRecord.dept,
        name: initialRecord.name,
        historicalUser: initialRecord.historicalUser,
        pcNotebook: initialRecord.pcNotebook,
        runningNo: initialRecord.runningNo,
        computerName: initialRecord.computerName,
        serviceTagNo: initialRecord.serviceTagNo,
        model: initialRecord.model,
        cpu: initialRecord.cpu || '',
        ram: initialRecord.ram || '',
        storage: initialRecord.storage || '',
        po: initialRecord.po,
        invoice: initialRecord.invoice,
        amountRm: initialRecord.amountRm ? String(initialRecord.amountRm) : '0.00',
        remarks: initialRecord.remarks,
        warrantyPeriod: initialRecord.warrantyPeriod || '',
        warrantyExpiry:
          initialRecord.warrantyExpiry ||
          (initialRecord.warrantyPeriod && initialRecord.requestDate
            ? computeWarrantyExpiryIso(initialRecord.requestDate, initialRecord.warrantyPeriod)
            : ''),
      };
    }
    const today = getTodayIso();
    return {
      requestDate: today,
      loc: activeLocations[0]?.code || '',
      dept: activeDepartments[0]?.code || '',
      name: '',
      historicalUser: '',
      pcNotebook: 'Notebook',
      runningNo: '',
      computerName: '',
      serviceTagNo: '',
      model: '',
      cpu: '',
      ram: '',
      storage: '',
      po: '',
      invoice: '',
      amountRm: '',
      remarks: '',
      warrantyPeriod: '3 Years',
      warrantyExpiry: computeWarrantyExpiryIso(today, '3 Years'),
    };
  };

  const [fields, setFields] = useState<FormFields>(buildInitialFields);
  const [fetchingRunningNo, setFetchingRunningNo] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmEditOpen, setConfirmEditOpen] = useState(false);

  const loadNextRunningNo = async () => {
    setFetchingRunningNo(true);
    try {
      const res = await api.getNextRunningNo();
      setFields((prev) => ({ ...prev, runningNo: res.runningNo }));
    } catch {
      // Non-fatal; user can still type or server generates on save
    } finally {
      setFetchingRunningNo(false);
    }
  };

  useEffect(() => {
    setFields(buildInitialFields());
    setError(null);
    if (mode === 'add') {
      loadNextRunningNo();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, initialRecord?.id]);

  // Real-time local duplicate detection
  const duplicateFlags = useMemo(() => {
    const normRun = fields.runningNo.trim().toLowerCase();
    const normTag = fields.serviceTagNo.trim().toLowerCase();
    const excludeId = mode === 'edit' ? initialRecord?.id : undefined;

    let dupRun = false;
    let dupTag = false;
    for (const item of existingEquipment) {
      if (excludeId && item.id === excludeId) continue;
      if (normRun && item.runningNo.trim().toLowerCase() === normRun) dupRun = true;
      if (normTag && item.serviceTagNo.trim().toLowerCase() === normTag) dupTag = true;
    }
    return { dupRun, dupTag };
  }, [fields.runningNo, fields.serviceTagNo, existingEquipment, mode, initialRecord?.id]);

  const handleReset = () => {
    setFields(buildInitialFields());
    setError(null);
    if (mode === 'add') {
      loadNextRunningNo();
    }
  };

  const executeSave = async () => {
    setError(null);
    setSaving(true);
    try {
      // Server-side duplicate verification before submitting
      const serverDup = await api.checkDuplicate({
        runningNo: fields.runningNo.trim(),
        serviceTagNo: fields.serviceTagNo.trim(),
        excludeId: mode === 'edit' ? initialRecord?.id : undefined,
      });
      if (serverDup.duplicateRunningNo) {
        setError(`Duplicate Running No. "${fields.runningNo.trim()}" already exists in Google Sheets.`);
        setConfirmEditOpen(false);
        return;
      }
      if (serverDup.duplicateServiceTag) {
        setError(
          `Duplicate Service Tag No. "${fields.serviceTagNo.trim()}" already exists in Google Sheets.`
        );
        setConfirmEditOpen(false);
        return;
      }

      const payload = {
        requestDate: fields.requestDate,
        loc: fields.loc.trim(),
        dept: fields.dept.trim(),
        name: fields.name.trim(),
        historicalUser: fields.historicalUser.trim(),
        pcNotebook: fields.pcNotebook,
        runningNo: fields.runningNo.trim(),
        computerName: fields.computerName.trim(),
        serviceTagNo: fields.serviceTagNo.trim(),
        model: fields.model.trim(),
        cpu: fields.cpu.trim(),
        ram: fields.ram.trim(),
        storage: fields.storage.trim(),
        po: fields.po.trim(),
        invoice: fields.invoice.trim(),
        amountRm: Number.parseFloat(fields.amountRm || '0') || 0,
        remarks: fields.remarks.trim(),
        warrantyPeriod: fields.warrantyPeriod.trim(),
        warrantyExpiry: fields.warrantyExpiry.trim(),
      };

      if (mode === 'edit' && initialRecord) {
        const res = await api.updateEquipment(initialRecord.id, payload);
        setConfirmEditOpen(false);
        onSaved(res.record, true);
      } else {
        const res = await api.createEquipment(payload);
        onSaved(res.record, false);
      }
    } catch (err) {
      setConfirmEditOpen(false);
      setError(err instanceof Error ? err.message : 'Failed to save equipment record.');
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (duplicateFlags.dupRun) {
      setError(`Running No. "${fields.runningNo}" is already assigned to another asset.`);
      return;
    }
    if (duplicateFlags.dupTag) {
      setError(`Service Tag No. "${fields.serviceTagNo}" is already registered.`);
      return;
    }

    if (mode === 'edit') {
      setConfirmEditOpen(true);
      return;
    }

    await executeSave();
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
        <div>
          <h2 className="font-display text-2xl font-bold text-white">
            {mode === 'edit' ? 'Edit Equipment Record' : 'Add New Equipment'}
          </h2>
          <p className="mt-1 text-sm text-white/75">
            {mode === 'edit'
              ? `Updating asset ${initialRecord?.runningNo} in Google Sheets.`
              : 'Register a new IT asset directly into the Metrio Group Google Sheets Master List.'}
          </p>
        </div>
      </div>

      {mode === 'edit' && initialRecord && (
        <div className="bg-[#EDF2EC] rounded-xl border border-[#0C4319]/15 px-5 py-3 text-xs text-[#082F12]/80 flex flex-wrap items-center gap-x-6 gap-y-1">
          <span>Created By: {initialRecord.createdBy || '—'}</span>
          <span>Created At: {formatDateTimeReadable(initialRecord.createdAt)}</span>
          <span>Last Editor: {initialRecord.updatedBy || '—'}</span>
          <span>Modified: {formatDateTimeReadable(initialRecord.updatedAt)}</span>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-xl bg-red-50 border border-red-200 px-4 py-3.5 text-sm text-red-800 flex items-start gap-2.5"
        >
          <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="forest-glass-light rounded-2xl overflow-hidden"
      >
        <div className="p-6 sm:p-8 space-y-8">
          {/* A. REQUEST INFORMATION */}
          <section>
            <h3 className="font-display text-base font-bold tracking-wide text-[#0C4319] pb-3 border-b border-[#0C4319]/12">
              A. Purchase Information
            </h3>
            <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-semibold text-[#082F12]/80 mb-1.5">
                  Purchase Date <span className="text-red-700">*</span>
                </label>
                <input
                  type="date"
                  required
                  value={fields.requestDate}
                  onChange={(e) => {
                    const nextDate = e.target.value;
                    setFields((f) => {
                      const autoExpiry =
                        f.warrantyPeriod &&
                        f.warrantyPeriod !== 'Custom' &&
                        f.warrantyPeriod !== 'No Warranty'
                          ? computeWarrantyExpiryIso(nextDate, f.warrantyPeriod)
                          : f.warrantyExpiry;
                      return {
                        ...f,
                        requestDate: nextDate,
                        warrantyExpiry: autoExpiry || f.warrantyExpiry,
                      };
                    });
                  }}
                  className="w-full h-10 px-3 rounded-xl border border-[#0C4319]/20 bg-white text-sm text-[#082F12] focus:outline-none focus:border-[#0C4319] focus:ring-2 focus:ring-[#9E8356]/30"
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-[#082F12]/80 mb-1.5">
                  Loc. (Location) <span className="text-red-700">*</span>
                </label>
                <select
                  required
                  value={fields.loc}
                  onChange={(e) => setFields((f) => ({ ...f, loc: e.target.value }))}
                  className="w-full h-10 px-3 rounded-xl border border-[#0C4319]/20 bg-white text-sm text-[#082F12] focus:outline-none focus:border-[#0C4319] focus:ring-2 focus:ring-[#9E8356]/30"
                >
                  <option value="">Select Location</option>
                  {activeLocations.map((loc) => (
                    <option key={loc.id} value={loc.code}>
                      {loc.code} — {loc.name}
                    </option>
                  ))}
                  {fields.loc && !activeLocations.some((l) => l.code === fields.loc) && (
                    <option value={fields.loc}>{fields.loc}</option>
                  )}
                </select>
              </div>

              <div>
                <label className="block text-sm font-semibold text-[#082F12]/80 mb-1.5">
                  Dept. (Department) <span className="text-red-700">*</span>
                </label>
                <select
                  required
                  value={fields.dept}
                  onChange={(e) => setFields((f) => ({ ...f, dept: e.target.value }))}
                  className="w-full h-10 px-3 rounded-xl border border-[#0C4319]/20 bg-white text-sm text-[#082F12] focus:outline-none focus:border-[#0C4319] focus:ring-2 focus:ring-[#9E8356]/30"
                >
                  <option value="">Select Department</option>
                  {activeDepartments.map((dept) => (
                    <option key={dept.id} value={dept.code}>
                      {dept.code} — {dept.name}
                    </option>
                  ))}
                  {fields.dept && !activeDepartments.some((d) => d.code === fields.dept) && (
                    <option value={fields.dept}>{fields.dept}</option>
                  )}
                </select>
              </div>

              <div>
                <label className="block text-sm font-semibold text-[#082F12]/80 mb-1.5">
                  Name (Assigned Staff) <span className="text-red-700">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={fields.name}
                  onChange={(e) => setFields((f) => ({ ...f, name: e.target.value }))}
                  placeholder="e.g., Nurul Huda binti Ismail"
                  className="w-full h-10 px-3 rounded-xl border border-[#0C4319]/20 bg-white text-sm text-[#082F12] focus:outline-none focus:border-[#0C4319] focus:ring-2 focus:ring-[#9E8356]/30"
                />
              </div>
            </div>
          </section>

          {/* B. EQUIPMENT INFORMATION */}
          <section>
            <h3 className="font-display text-base font-bold tracking-wide text-[#0C4319] pb-3 border-b border-[#0C4319]/12">
              B. Equipment Information
            </h3>
            <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-semibold text-[#082F12]/80 mb-1.5">
                  PC / Notebook <span className="text-red-700">*</span>
                </label>
                <select
                  required
                  value={fields.pcNotebook}
                  onChange={(e) =>
                    setFields((f) => ({
                      ...f,
                      pcNotebook: e.target.value === 'PC' ? 'PC' : 'Notebook',
                    }))
                  }
                  className="w-full h-10 px-3 rounded-xl border border-[#0C4319]/20 bg-white text-sm text-[#082F12] focus:outline-none focus:border-[#0C4319] focus:ring-2 focus:ring-[#9E8356]/30"
                >
                  <option value="Notebook">Notebook</option>
                  <option value="PC">PC</option>
                </select>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-semibold text-[#082F12]/80">
                    Running No. <span className="text-red-700">*</span>
                  </label>
                  {mode === 'add' && (
                    <button
                      type="button"
                      onClick={loadNextRunningNo}
                      disabled={fetchingRunningNo}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#9E8356] hover:text-[#0C4319]"
                    >
                      <RefreshCw
                        className={`h-3 w-3 ${fetchingRunningNo ? 'animate-spin' : ''}`}
                      />
                      Auto-Generate Next
                    </button>
                  )}
                </div>
                <input
                  type="text"
                  required
                  value={fields.runningNo}
                  onChange={(e) => setFields((f) => ({ ...f, runningNo: e.target.value }))}
                  placeholder="MG-IT-0001"
                  className={`w-full h-10 px-3 rounded-xl border font-mono text-sm text-[#082F12] focus:outline-none focus:ring-2 ${
                    duplicateFlags.dupRun
                      ? 'border-red-500 bg-red-50 focus:ring-red-200'
                      : 'border-[#0C4319]/20 bg-white focus:border-[#0C4319] focus:ring-[#9E8356]/30'
                  }`}
                />
                {duplicateFlags.dupRun && (
                  <p className="mt-1 text-xs text-red-700 font-medium">
                    Duplicate Running No. detected.
                  </p>
                )}
              </div>

              <div>
                <label className="block text-sm font-semibold text-[#082F12]/80 mb-1.5">
                  Computer Name
                </label>
                <input
                  type="text"
                  value={fields.computerName}
                  onChange={(e) => setFields((f) => ({ ...f, computerName: e.target.value }))}
                  placeholder="e.g., MG-HQ-NB042"
                  className="w-full h-10 px-3 rounded-xl border border-[#0C4319]/20 bg-white font-mono text-sm text-[#082F12] focus:outline-none focus:border-[#0C4319] focus:ring-2 focus:ring-[#9E8356]/30"
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-[#082F12]/80 mb-1.5">
                  Service Tag No. <span className="text-red-700">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={fields.serviceTagNo}
                  onChange={(e) => setFields((f) => ({ ...f, serviceTagNo: e.target.value }))}
                  placeholder="e.g., 8H4K2P3"
                  className={`w-full h-10 px-3 rounded-xl border font-mono text-sm text-[#082F12] focus:outline-none focus:ring-2 ${
                    duplicateFlags.dupTag
                      ? 'border-red-500 bg-red-50 focus:ring-red-200'
                      : 'border-[#0C4319]/20 bg-white focus:border-[#0C4319] focus:ring-[#9E8356]/30'
                  }`}
                />
                {duplicateFlags.dupTag && (
                  <p className="mt-1 text-xs text-red-700 font-medium">
                    Duplicate Service Tag No. detected.
                  </p>
                )}
              </div>

              <div className="sm:col-span-2">
                <label className="block text-sm font-semibold text-[#082F12]/80 mb-1.5">
                  Model <span className="text-red-700">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={fields.model}
                  onChange={(e) => setFields((f) => ({ ...f, model: e.target.value }))}
                  placeholder="e.g., Dell Latitude 5440"
                  className="w-full h-10 px-3 rounded-xl border border-[#0C4319]/20 bg-white text-sm text-[#082F12] focus:outline-none focus:border-[#0C4319] focus:ring-2 focus:ring-[#9E8356]/30"
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-[#082F12]/80 mb-1.5">
                  Warranty Period
                </label>
                <select
                  value={
                    WARRANTY_PRESETS.includes(
                      fields.warrantyPeriod as (typeof WARRANTY_PRESETS)[number]
                    )
                      ? fields.warrantyPeriod
                      : fields.warrantyPeriod
                        ? 'Custom'
                        : ''
                  }
                  onChange={(e) => {
                    const selected = e.target.value;
                    setFields((f) => {
                      if (!selected) {
                        return { ...f, warrantyPeriod: '', warrantyExpiry: '' };
                      }
                      if (selected === 'No Warranty') {
                        return { ...f, warrantyPeriod: 'No Warranty', warrantyExpiry: '' };
                      }
                      if (selected === 'Custom') {
                        return {
                          ...f,
                          warrantyPeriod:
                            f.warrantyPeriod &&
                            f.warrantyPeriod !== 'No Warranty' &&
                            !WARRANTY_PRESETS.includes(
                              f.warrantyPeriod as (typeof WARRANTY_PRESETS)[number]
                            )
                              ? f.warrantyPeriod
                              : 'Custom',
                        };
                      }
                      return {
                        ...f,
                        warrantyPeriod: selected,
                        warrantyExpiry:
                          computeWarrantyExpiryIso(f.requestDate, selected) || f.warrantyExpiry,
                      };
                    });
                  }}
                  className="w-full h-10 px-3 rounded-xl border border-[#0C4319]/20 bg-white text-sm text-[#082F12] focus:outline-none focus:border-[#0C4319] focus:ring-2 focus:ring-[#9E8356]/30"
                >
                  <option value="">Not Set</option>
                  {WARRANTY_PRESETS.map((preset) => (
                    <option key={preset} value={preset}>
                      {preset}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-semibold text-[#082F12]/80">
                    Warranty Expiry Date
                  </label>
                  {(() => {
                    const w = getWarrantyStatus({
                      warrantyPeriod: fields.warrantyPeriod,
                      warrantyExpiry: fields.warrantyExpiry,
                      requestDate: fields.requestDate,
                    });
                    if (w.status === 'EXPIRED') {
                      return (
                        <span className="text-[11px] font-semibold text-red-700">
                          Expired ({Math.abs(w.daysRemaining ?? 0)}d ago)
                        </span>
                      );
                    }
                    if (w.status === 'EXPIRING_SOON') {
                      return (
                        <span className="text-[11px] font-semibold text-amber-700">
                          Expiring in {w.daysRemaining}d
                        </span>
                      );
                    }
                    if (w.status === 'ACTIVE') {
                      return (
                        <span className="text-[11px] font-semibold text-[#0C4319]">
                          Active ({formatDateDmy(w.expiryIso)})
                        </span>
                      );
                    }
                    return null;
                  })()}
                </div>
                <input
                  type="date"
                  value={fields.warrantyExpiry}
                  disabled={fields.warrantyPeriod === 'No Warranty'}
                  onChange={(e) =>
                    setFields((f) => ({
                      ...f,
                      warrantyExpiry: e.target.value,
                      warrantyPeriod: f.warrantyPeriod || 'Custom',
                    }))
                  }
                  className="w-full h-10 px-3 rounded-xl border border-[#0C4319]/20 bg-white text-sm text-[#082F12] disabled:bg-[#F7F8F5] disabled:text-[#082F12]/40 focus:outline-none focus:border-[#0C4319] focus:ring-2 focus:ring-[#9E8356]/30"
                />
              </div>

            </div>
          </section>

          {/* C. SPECIFICATION */}
          <section>
            <h3 className="font-display text-base font-bold tracking-wide text-[#0C4319] pb-3 border-b border-[#0C4319]/12">
              C. Specification
            </h3>
            <p className="mt-2 text-xs text-[#082F12]/60">
              Standardized hardware specs enable instant filtering in Equipment Master List and full spec display in Maintenance Logs.
            </p>
            <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-sm font-semibold text-[#082F12]/80 mb-1.5">
                  CPU (Processor)
                </label>
                <input
                  type="text"
                  list="cpu-spec-suggestions"
                  value={fields.cpu}
                  onChange={(e) => setFields((f) => ({ ...f, cpu: e.target.value }))}
                  placeholder="e.g., Intel i7 - 10800 or Ryzen 5 - 5600G"
                  className="w-full h-10 px-3 rounded-xl border border-[#0C4319]/20 bg-white text-sm text-[#082F12] focus:outline-none focus:border-[#0C4319] focus:ring-2 focus:ring-[#9E8356]/30"
                />
                <datalist id="cpu-spec-suggestions">
                  <option value="Intel i7 - 10800" />
                  <option value="Intel i5 - 12450H" />
                  <option value="Intel i5 - 1335U" />
                  <option value="Intel i7 - 1355U" />
                  <option value="Ryzen 5 - 5600G" />
                  <option value="Ryzen 7 - 5800H" />
                </datalist>
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {CPU_QUICK_PREFIXES.map((prefix) => (
                    <button
                      key={prefix}
                      type="button"
                      onClick={() => setFields((f) => ({ ...f, cpu: prefix }))}
                      className="px-1.5 py-0.5 rounded bg-[#EDF2EC] hover:bg-[#0C4319] text-[10px] font-medium text-[#0C4319] hover:text-white transition-colors"
                    >
                      {prefix.trim()}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-sm font-semibold text-[#082F12]/80 mb-1.5">
                  RAM — (Model) Capacity (Hz)
                </label>
                <input
                  type="text"
                  list="ram-spec-suggestions"
                  value={fields.ram}
                  onChange={(e) => setFields((f) => ({ ...f, ram: e.target.value }))}
                  placeholder="e.g., Kingston 16GB (3200MHz)"
                  className="w-full h-10 px-3 rounded-xl border border-[#0C4319]/20 bg-white text-sm text-[#082F12] focus:outline-none focus:border-[#0C4319] focus:ring-2 focus:ring-[#9E8356]/30"
                />
                <datalist id="ram-spec-suggestions">
                  {RAM_QUICK_EXAMPLES.map((ex) => (
                    <option key={ex} value={ex} />
                  ))}
                </datalist>
                <p className="mt-1.5 text-[11px] text-[#082F12]/55">
                  Format: (Model) Capacity (Hz)
                </p>
              </div>

              <div>
                <label className="block text-sm font-semibold text-[#082F12]/80 mb-1.5">
                  SSD / HDD — Type (Model) Capacity
                </label>
                <input
                  type="text"
                  list="storage-spec-suggestions"
                  value={fields.storage}
                  onChange={(e) => setFields((f) => ({ ...f, storage: e.target.value }))}
                  placeholder="e.g., SSD Samsung 512GB or HDD WD 1TB"
                  className="w-full h-10 px-3 rounded-xl border border-[#0C4319]/20 bg-white text-sm text-[#082F12] focus:outline-none focus:border-[#0C4319] focus:ring-2 focus:ring-[#9E8356]/30"
                />
                <datalist id="storage-spec-suggestions">
                  {STORAGE_QUICK_EXAMPLES.map((ex) => (
                    <option key={ex} value={ex} />
                  ))}
                </datalist>
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {(['SSD ', 'HDD '] as const).map((prefix) => (
                    <button
                      key={prefix}
                      type="button"
                      onClick={() =>
                        setFields((f) => ({
                          ...f,
                          storage: f.storage.startsWith(prefix) ? f.storage : prefix,
                        }))
                      }
                      className="px-1.5 py-0.5 rounded bg-[#EDF2EC] hover:bg-[#0C4319] text-[10px] font-medium text-[#0C4319] hover:text-white transition-colors"
                    >
                      {prefix.trim()}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </section>

          {/* D. PROCUREMENT INFORMATION */}
          <section>
            <h3 className="font-display text-base font-bold tracking-wide text-[#0C4319] pb-3 border-b border-[#0C4319]/12">
              D. Procurement Information
            </h3>
            <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-sm font-semibold text-[#082F12]/80 mb-1.5">PO</label>
                <input
                  type="text"
                  value={fields.po}
                  onChange={(e) => setFields((f) => ({ ...f, po: e.target.value }))}
                  placeholder="PO-2026-0142"
                  className="w-full h-10 px-3 rounded-xl border border-[#0C4319]/20 bg-white font-mono text-sm text-[#082F12] focus:outline-none focus:border-[#0C4319] focus:ring-2 focus:ring-[#9E8356]/30"
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-[#082F12]/80 mb-1.5">
                  Invoice
                </label>
                <input
                  type="text"
                  value={fields.invoice}
                  onChange={(e) => setFields((f) => ({ ...f, invoice: e.target.value }))}
                  placeholder="INV-88291"
                  className="w-full h-10 px-3 rounded-xl border border-[#0C4319]/20 bg-white font-mono text-sm text-[#082F12] focus:outline-none focus:border-[#0C4319] focus:ring-2 focus:ring-[#9E8356]/30"
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-[#082F12]/80 mb-1.5">
                  Amount (RM)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={fields.amountRm}
                  onChange={(e) => setFields((f) => ({ ...f, amountRm: e.target.value }))}
                  placeholder="0.00"
                  className="w-full h-10 px-3 rounded-xl border border-[#0C4319]/20 bg-white font-mono tabular-nums text-sm text-[#082F12] focus:outline-none focus:border-[#0C4319] focus:ring-2 focus:ring-[#9E8356]/30"
                />
              </div>
            </div>
          </section>

          {/* E. ADDITIONAL INFORMATION */}
          <section>
            <h3 className="font-display text-base font-bold tracking-wide text-[#0C4319] pb-3 border-b border-[#0C4319]/12">
              E. Additional Information
            </h3>
            <div className="mt-4">
              <label className="block text-sm font-semibold text-[#082F12]/80 mb-1.5">
                Remarks
              </label>
              <textarea
                rows={3}
                value={fields.remarks}
                onChange={(e) => setFields((f) => ({ ...f, remarks: e.target.value }))}
                placeholder="Warranty end date, hardware upgrades, accessories, or condition notes..."
                className="w-full p-3 rounded-xl border border-[#0C4319]/20 bg-white text-sm text-[#082F12] focus:outline-none focus:border-[#0C4319] focus:ring-2 focus:ring-[#9E8356]/30"
              />
            </div>
          </section>
        </div>

        {/* Form Actions Footer */}
        <div className="px-6 sm:px-8 py-4 bg-[#F7F8F5] border-t border-[#0C4319]/12 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={handleReset}
            disabled={saving}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-xl border border-[#0C4319]/20 bg-white text-[#082F12] hover:bg-[#EDF2EC] transition-colors whitespace-nowrap"
          >
            <RotateCcw className="h-4 w-4" />
            Reset Form
          </button>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onCancel}
              disabled={saving}
              className="px-4 py-2 text-sm font-medium rounded-xl border border-[#0C4319]/20 bg-white text-[#082F12] hover:bg-[#EDF2EC] transition-colors whitespace-nowrap"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || duplicateFlags.dupRun || duplicateFlags.dupTag}
              className="inline-flex items-center gap-2 px-5 py-2 text-sm font-semibold rounded-xl bg-[#0C4319] hover:bg-[#082F12] text-white transition-colors whitespace-nowrap disabled:opacity-60"
            >
              <Save className="h-4 w-4" />
              {saving ? 'Saving...' : 'Save Record'}
            </button>
          </div>
        </div>
      </form>

      <ConfirmModal
        open={confirmEditOpen}
        title="Confirm Equipment Update"
        description={`Save changes to "${fields.runningNo}" (${fields.name} · ${fields.serviceTagNo}) in the Google Sheets Master List? Previous and updated values will be recorded in Maintenance Logs.`}
        confirmLabel="Save Changes"
        busy={saving}
        onConfirm={executeSave}
        onCancel={() => setConfirmEditOpen(false)}
      />
    </div>
  );
}
