import { useMemo } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowUpRight, Laptop, Monitor, Plus, Server, TrendingUp } from 'lucide-react';
import { formatRm } from '../lib/format.ts';
import type { EquipmentRecord } from '../types/portal.ts';

interface DashboardViewProps {
  equipment: EquipmentRecord[];
  userName?: string;
  onAddEquipment: () => void;
  onViewList: () => void;
}

const CHART_PALETTE = ['#34A853', '#DFC48C', '#74C69D', '#9E8356', '#52B788', '#E5D3A8'];

const GLASS_TOOLTIP_STYLE = {
  backgroundColor: 'rgba(6, 26, 12, 0.94)',
  borderColor: 'rgba(223, 196, 140, 0.45)',
  borderRadius: '12px',
  color: '#FFFFFF',
  fontSize: '12px',
  boxShadow: '0 12px 32px rgba(0,0,0,0.45)',
};

function getTimeGreeting(): string {
  const hr = new Date().getHours();
  if (hr < 12) return 'Good morning';
  if (hr < 18) return 'Good afternoon';
  return 'Good evening';
}

export function DashboardView({
  equipment,
  userName,
  onAddEquipment,
  onViewList,
}: DashboardViewProps) {
  const prefersReducedMotion = useReducedMotion();

  const stats = useMemo(() => {
    const total = equipment.length;
    const desktops = equipment.filter((e) => e.pcNotebook === 'PC').length;
    const notebooks = equipment.filter((e) => e.pcNotebook === 'Notebook').length;
    const totalAmount = equipment.reduce((sum, e) => sum + (e.amountRm || 0), 0);

    const now = new Date();
    const currentYm = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const newThisMonth = equipment.filter((e) =>
      (e.requestDate || '').startsWith(currentYm)
    ).length;

    return { total, desktops, notebooks, newThisMonth, totalAmount };
  }, [equipment]);

  const byLocation = useMemo(() => {
    const map = new Map<string, number>();
    equipment.forEach((e) => {
      const key = e.loc || 'Unassigned';
      map.set(key, (map.get(key) || 0) + 1);
    });
    return Array.from(map.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count);
  }, [equipment]);

  const byDepartment = useMemo(() => {
    const map = new Map<string, number>();
    equipment.forEach((e) => {
      const key = e.dept || 'Unassigned';
      map.set(key, (map.get(key) || 0) + 1);
    });
    return Array.from(map.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 8);
  }, [equipment]);

  const pcVsNotebook = useMemo(
    () => [
      { name: 'Desktop PC', value: stats.desktops },
      { name: 'Notebook', value: stats.notebooks },
    ],
    [stats.desktops, stats.notebooks]
  );

  const overTime = useMemo(() => {
    const map = new Map<string, number>();
    equipment.forEach((e) => {
      const ym = (e.requestDate || '').slice(0, 7);
      if (/^\d{4}-\d{2}$/.test(ym)) {
        map.set(ym, (map.get(ym) || 0) + 1);
      }
    });
    return Array.from(map.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([month, records]) => ({ month, records }));
  }, [equipment]);

  const statCards = [
    {
      label: 'Total Equipment',
      value: stats.total.toLocaleString(),
      sublabel: `Total Asset Value: ${formatRm(stats.totalAmount)}`,
      icon: Server,
      tint: 'from-[#185B2A]/45 via-[#0B3316]/60 to-[#07200D]/75',
      accentText: 'text-[#DFC48C]',
      onClick: onViewList,
    },
    {
      label: 'Total Desktop PCs',
      value: stats.desktops.toLocaleString(),
      sublabel:
        stats.total > 0
          ? `${Math.round((stats.desktops / stats.total) * 100)}% of deployed fleet`
          : '0% of deployed fleet',
      icon: Monitor,
      tint: 'from-[#1F6A34]/40 via-[#0E3B1B]/60 to-[#07200D]/75',
      accentText: 'text-[#9DE0B0]',
      onClick: onViewList,
    },
    {
      label: 'Total Notebooks',
      value: stats.notebooks.toLocaleString(),
      sublabel:
        stats.total > 0
          ? `${Math.round((stats.notebooks / stats.total) * 100)}% of deployed fleet`
          : '0% of deployed fleet',
      icon: Laptop,
      tint: 'from-[#5A4B2E]/35 via-[#16381F]/60 to-[#07200D]/75',
      accentText: 'text-[#DFC48C]',
      onClick: onViewList,
    },
    {
      label: 'New Records This Month',
      value: stats.newThisMonth.toLocaleString(),
      sublabel: 'Current calendar month requests',
      icon: TrendingUp,
      tint: 'from-[#145024]/45 via-[#0B3116]/60 to-[#061C0B]/75',
      accentText: 'text-[#9DE0B0]',
      onClick: onAddEquipment,
    },
  ];

  const firstName = userName ? userName.split(' ')[0] : '';

  return (
    <div className="space-y-6">
      {/* Greeting & Quick Actions Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
        <div>
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-white tracking-tight">
            {getTimeGreeting()}
            {firstName ? (
              <>
                , <span className="text-[#DFC48C]">{firstName}</span>
              </>
            ) : null}
          </h2>
          <p className="mt-1 text-sm text-white/75">
            Live metrics aggregated directly from the Metrio Group Google Sheets Master List.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onViewList}
            className="px-4 py-2 text-sm font-medium rounded-xl border border-white/22 bg-white/12 hover:bg-white/22 backdrop-blur-md text-white transition-colors whitespace-nowrap shrink-0"
          >
            View Master List
          </button>
          <button
            type="button"
            onClick={onAddEquipment}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold rounded-xl bg-[#0C4319]/90 hover:bg-[#145D25] border border-[#DFC48C]/50 text-white shadow-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4 text-[#DFC48C]" />
            Add New Equipment
          </button>
        </div>
      </div>

      {/* 4 Glassy Statistic Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-5">
        {statCards.map((card, idx) => {
          const Icon = card.icon;
          return (
            <motion.button
              key={card.label}
              type="button"
              onClick={card.onClick}
              initial={prefersReducedMotion ? false : { opacity: 0, y: 14, scale: 0.96 }}
              animate={{
                opacity: 1,
                y: 0,
                scale: 1,
                transition: {
                  duration: 0.3,
                  delay: prefersReducedMotion ? 0 : idx * 0.045,
                  ease: [0.16, 1, 0.3, 1],
                },
              }}
              whileHover={
                prefersReducedMotion
                  ? undefined
                  : { y: -5, transition: { duration: 0.18, ease: [0.16, 1, 0.3, 1] } }
              }
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className={`forest-glass-stat bg-gradient-to-br ${card.tint} rounded-2xl p-5 text-left text-white cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#DFC48C]`}
            >
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs font-semibold text-white/75">{card.label}</span>
                <div className="h-9 w-9 rounded-xl bg-white/12 border border-white/18 text-[#DFC48C] flex items-center justify-center shrink-0">
                  <Icon className="h-4 w-4" />
                </div>
              </div>
              <p className="mt-3 font-display text-3xl font-bold text-white tabular-nums">
                {card.value}
              </p>
              <div
                className={`mt-2.5 flex items-center gap-1.5 text-xs font-medium tabular-nums ${card.accentText}`}
              >
                <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{card.sublabel}</span>
              </div>
            </motion.button>
          );
        })}
      </div>

      {/* Empty State or 4 Live Glass Analytics Charts */}
      {equipment.length === 0 ? (
        <div className="forest-glass-stat rounded-2xl p-12 text-center text-white">
          <h3 className="font-display text-lg font-semibold text-white">
            Your Google Sheet Master List is Ready
          </h3>
          <p className="mt-2 text-sm text-white/75 max-w-lg mx-auto">
            No IT equipment records were found in the <span className="font-semibold text-[#DFC48C]">Equipment</span> tab of your Google Sheet yet. Add a record below, or paste existing rows into your Google Sheet and click <span className="font-semibold text-white">Sync</span>.
          </p>
          <button
            type="button"
            onClick={onAddEquipment}
            className="mt-6 inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#16662B] hover:bg-[#1D7F37] border border-[#DFC48C]/45 text-white text-sm font-semibold transition-colors shadow-lg"
          >
            <Plus className="h-4 w-4 text-[#DFC48C]" />
            Log First Equipment Record
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Chart 1: Equipment by Location */}
          <motion.div
            initial={prefersReducedMotion ? false : { opacity: 0, y: 16, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.34, delay: prefersReducedMotion ? 0 : 0.14, ease: [0.16, 1, 0.3, 1] }}
            className="forest-glass-stat rounded-2xl p-6 text-white"
          >
            <div className="mb-4">
              <h3 className="font-display text-base font-semibold text-white">
                Equipment by Location
              </h3>
              <p className="text-xs text-white/65 mt-0.5">
                Distribution of deployed assets across offices
              </p>
            </div>
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={byLocation} margin={{ top: 10, right: 16, left: -12, bottom: 10 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.10)" vertical={false} />
                  <XAxis dataKey="name" tick={{ fill: 'rgba(255,255,255,0.78)', fontSize: 12 }} axisLine={{ stroke: 'rgba(255,255,255,0.18)' }} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{ fill: 'rgba(255,255,255,0.78)', fontSize: 12 }} axisLine={false} tickLine={false} />
                  <Tooltip
                    contentStyle={GLASS_TOOLTIP_STYLE}
                    itemStyle={{ color: '#FFFFFF' }}
                    labelStyle={{ color: '#DFC48C', fontWeight: 600 }}
                    cursor={{ fill: 'rgba(255,255,255,0.06)' }}
                  />
                  <Bar dataKey="count" name="Assets" fill="#34A853" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </motion.div>

          {/* Chart 2: Equipment by Department */}
          <motion.div
            initial={prefersReducedMotion ? false : { opacity: 0, y: 16, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.34, delay: prefersReducedMotion ? 0 : 0.19, ease: [0.16, 1, 0.3, 1] }}
            className="forest-glass-stat rounded-2xl p-6 text-white"
          >
            <div className="mb-4">
              <h3 className="font-display text-base font-semibold text-white">
                Equipment by Department
              </h3>
              <p className="text-xs text-white/65 mt-0.5">
                Top departmental allocations by count
              </p>
            </div>
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={byDepartment}
                  layout="vertical"
                  margin={{ top: 10, right: 20, left: 20, bottom: 10 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.10)" horizontal={false} />
                  <XAxis type="number" allowDecimals={false} tick={{ fill: 'rgba(255,255,255,0.78)', fontSize: 12 }} axisLine={{ stroke: 'rgba(255,255,255,0.18)' }} tickLine={false} />
                  <YAxis
                    type="category"
                    dataKey="name"
                    width={72}
                    tick={{ fill: 'rgba(255,255,255,0.82)', fontSize: 12 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={GLASS_TOOLTIP_STYLE}
                    itemStyle={{ color: '#FFFFFF' }}
                    labelStyle={{ color: '#DFC48C', fontWeight: 600 }}
                    cursor={{ fill: 'rgba(255,255,255,0.06)' }}
                  />
                  <Bar dataKey="count" name="Assets" fill="#DFC48C" radius={[0, 6, 6, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </motion.div>

          {/* Chart 3: PC vs Notebook */}
          <motion.div
            initial={prefersReducedMotion ? false : { opacity: 0, y: 16, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.34, delay: prefersReducedMotion ? 0 : 0.24, ease: [0.16, 1, 0.3, 1] }}
            className="forest-glass-stat rounded-2xl p-6 text-white"
          >
            <div className="mb-4">
              <h3 className="font-display text-base font-semibold text-white">
                PC vs Notebook
              </h3>
              <p className="text-xs text-white/65 mt-0.5">
                Workstation form-factor ratio
              </p>
            </div>
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={pcVsNotebook}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={62}
                    outerRadius={96}
                    paddingAngle={3}
                    stroke="rgba(255,255,255,0.16)"
                  >
                    {pcVsNotebook.map((entry, idx) => (
                      <Cell key={entry.name} fill={CHART_PALETTE[idx % CHART_PALETTE.length]} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={GLASS_TOOLTIP_STYLE}
                    itemStyle={{ color: '#FFFFFF' }}
                    labelStyle={{ color: '#DFC48C', fontWeight: 600 }}
                  />
                  <Legend
                    verticalAlign="bottom"
                    height={36}
                    formatter={(val) => <span className="text-xs text-white/85">{val}</span>}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>
          </motion.div>

          {/* Chart 4: Equipment Records Over Time */}
          <motion.div
            initial={prefersReducedMotion ? false : { opacity: 0, y: 16, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.34, delay: prefersReducedMotion ? 0 : 0.29, ease: [0.16, 1, 0.3, 1] }}
            className="forest-glass-stat rounded-2xl p-6 text-white"
          >
            <div className="mb-4">
              <h3 className="font-display text-base font-semibold text-white">
                Equipment Records Over Time
              </h3>
              <p className="text-xs text-white/65 mt-0.5">
                Monthly equipment request volume
              </p>
            </div>
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={overTime} margin={{ top: 10, right: 16, left: -12, bottom: 10 }}>
                  <defs>
                    <linearGradient id="forestAreaGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#34A853" stopOpacity={0.48} />
                      <stop offset="95%" stopColor="#34A853" stopOpacity={0.03} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.10)" vertical={false} />
                  <XAxis dataKey="month" tick={{ fill: 'rgba(255,255,255,0.78)', fontSize: 12 }} axisLine={{ stroke: 'rgba(255,255,255,0.18)' }} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{ fill: 'rgba(255,255,255,0.78)', fontSize: 12 }} axisLine={false} tickLine={false} />
                  <Tooltip
                    contentStyle={GLASS_TOOLTIP_STYLE}
                    itemStyle={{ color: '#FFFFFF' }}
                    labelStyle={{ color: '#DFC48C', fontWeight: 600 }}
                  />
                  <Area
                    type="monotone"
                    dataKey="records"
                    name="New Assets"
                    stroke="#74C69D"
                    strokeWidth={2.5}
                    fillOpacity={1}
                    fill="url(#forestAreaGrad)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </motion.div>
        </div>
      )}
    </div>
  );
}
