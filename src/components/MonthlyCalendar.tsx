import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Clock,
  Image as ImageIcon,
  Pencil,
  Trash2,
  Truck,
  User,
  Users,
} from 'lucide-react';
import { DailyRecord, DowntimeLog, DowntimeReason, Project } from '../types/dsm';
import {
  calcMonthlyEfficiency,
  calcOperatorStats,
  DOWNTIME_HOUR_PRESETS,
  DOWNTIME_REASONS,
  fmtDate,
  formatDowntimeHours,
  formatDowntimeReasonValue,
  getDowntimeReasonMeta,
  getLocalTodayStr,
  isFullDayDowntime,
  round1,
  TURKISH_MONTHS,
} from '../utils/dsmMath';
import {
  renderMonthlyCalendarPNG,
  renderMonthlyEfficiencyPNG,
  shareOrDownloadCardPNG,
} from '../utils/shareCardExport';

interface MonthlyCalendarProps {
  projects: Project[];
  records: DailyRecord[];
  downtimeLogs: DowntimeLog[];
  filterPid: string;
  isAdmin: boolean;
  onEditRecord: (record: DailyRecord) => void;
  onSaveDowntime: (entry: {
    date: string;
    reason: DowntimeReason;
    hours?: number;
    note?: string;
    projectId?: number;
  }) => void;
  onDeleteDowntime: (date: string) => void;
  onNotify?: (msg: string) => void;
}

interface DaySummary {
  dateKey: string;
  wells: number;
  meters: number;
  siloKg: number;
  siloCount: number;
  wellRecords: { record: DailyRecord; project?: Project; meters: number }[];
  siloRecords: { record: DailyRecord; project?: Project }[];
}

const WEEKDAYS_MON_FIRST = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'] as const;

function toDateKey(year: number, monthIndex: number, day: number): string {
  return `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export const MonthlyCalendar: React.FC<MonthlyCalendarProps> = ({
  projects,
  records,
  downtimeLogs,
  filterPid,
  isAdmin,
  onEditRecord,
  onSaveDowntime,
  onDeleteDowntime,
  onNotify,
}) => {
  const [exportingPng, setExportingPng] = useState(false);
  const [exportingEffPng, setExportingEffPng] = useState(false);
  const [dtReason, setDtReason] = useState<DowntimeReason>('cement');
  const [dtHours, setDtHours] = useState('');
  const [dtNote, setDtNote] = useState('');
  const todayStr = getLocalTodayStr();

  // Default to the latest record's month (or current month if no records)
  const initialYearMonth = useMemo(() => {
    const scoped = filterPid
      ? records.filter((r) => r.projectId === parseInt(filterPid, 10))
      : records;
    let latest = '';
    scoped.forEach((r) => {
      if (r.wellsDate && r.wellsDate > latest) latest = r.wellsDate;
      if (r.siloDate && r.siloDate > latest) latest = r.siloDate;
    });
    const base = latest || todayStr;
    const parts = base.split('-').map((n) => parseInt(n, 10));
    if (parts.length >= 2 && !Number.isNaN(parts[0]) && !Number.isNaN(parts[1])) {
      return { year: parts[0], month: parts[1] - 1 };
    }
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  }, [records, filterPid, todayStr]);

  const [viewYear, setViewYear] = useState(initialYearMonth.year);
  const [viewMonth, setViewMonth] = useState(initialYearMonth.month);
  const [selectedDayKey, setSelectedDayKey] = useState<string | null>(null);

  const prevFilterPidRef = useRef<string>(filterPid);
  const hadRecordsRef = useRef<boolean>(records.length > 0);
  useEffect(() => {
    const filterChanged = prevFilterPidRef.current !== filterPid;
    const justLoadedRecords = !hadRecordsRef.current && records.length > 0;
    prevFilterPidRef.current = filterPid;
    if (records.length > 0) hadRecordsRef.current = true;

    if (filterChanged || justLoadedRecords) {
      setViewYear(initialYearMonth.year);
      setViewMonth(initialYearMonth.month);
      setSelectedDayKey(null);
    }
  }, [filterPid, records.length, initialYearMonth.year, initialYearMonth.month]);

  const projectMap = useMemo(() => {
    const map = new Map<number, Project>();
    projects.forEach((p) => map.set(p.id, p));
    return map;
  }, [projects]);

  const monthPrefix = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-`;

  // Aggregate daily summaries for the selected month
  const { dayMap, monthStats, maxDayWells } = useMemo(() => {
    const map = new Map<string, DaySummary>();
    const pidNum = filterPid ? parseInt(filterPid, 10) : null;

    const getOrCreate = (key: string): DaySummary => {
      let entry = map.get(key);
      if (!entry) {
        entry = {
          dateKey: key,
          wells: 0,
          meters: 0,
          siloKg: 0,
          siloCount: 0,
          wellRecords: [],
          siloRecords: [],
        };
        map.set(key, entry);
      }
      return entry;
    };

    records.forEach((r) => {
      if (pidNum !== null && r.projectId !== pidNum) return;
      const proj = projectMap.get(r.projectId);
      const depthM = proj ? parseFloat(String(proj.depth || '').replace(',', '.')) || 0 : 0;

      if (r.wells && r.wellsDate && r.wellsDate.startsWith(monthPrefix)) {
        const w = Number(r.wells) || 0;
        const m = round1(w * depthM);
        const day = getOrCreate(r.wellsDate);
        day.wells += w;
        day.meters = round1(day.meters + m);
        day.wellRecords.push({ record: r, project: proj, meters: m });
      }

      if (r.siloCement && r.siloDate && r.siloDate.startsWith(monthPrefix)) {
        const kg = Number(r.siloCement) || 0;
        const day = getOrCreate(r.siloDate);
        day.siloKg += kg;
        day.siloCount += 1;
        day.siloRecords.push({ record: r, project: proj });
      }
    });

    let totalWells = 0;
    let totalMeters = 0;
    let totalSiloKg = 0;
    let totalSiloCount = 0;
    let activeWellDays = 0;
    let maxW = 0;

    map.forEach((d) => {
      totalWells += d.wells;
      totalMeters = round1(totalMeters + d.meters);
      totalSiloKg += d.siloKg;
      totalSiloCount += d.siloCount;
      if (d.wells > 0) {
        activeWellDays += 1;
        if (d.wells > maxW) maxW = d.wells;
      }
    });

    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    let workDaysInMonth = 0;
    for (let d = 1; d <= daysInMonth; d++) {
      const dow = new Date(viewYear, viewMonth, d).getDay();
      if (dow !== 0) workDaysInMonth += 1; // Pazartesi-Cumartesi
    }

    const emptyWorkDays = Math.max(0, workDaysInMonth - activeWellDays);
    const avgWellsPerDay = activeWellDays > 0 ? round1(totalWells / activeWellDays) : 0;
    const avgMetersPerDay = activeWellDays > 0 ? round1(totalMeters / activeWellDays) : 0;

    return {
      dayMap: map,
      maxDayWells: maxW,
      monthStats: {
        totalWells,
        totalMeters,
        totalSiloKg,
        totalSiloCount,
        activeWellDays,
        workDaysInMonth,
        emptyWorkDays,
        avgWellsPerDay,
        avgMetersPerDay,
      },
    };
  }, [records, filterPid, projectMap, monthPrefix, viewYear, viewMonth]);

  const {
    downtimeByDate,
    monthDowntimeCounts,
    fullMonthDowntimeDays,
    partialMonthDowntimeHours,
    untimedMonthPartials,
  } = useMemo(() => {
    const map = new Map<string, DowntimeLog>();
    const counts = new Map<DowntimeReason, number>();
    const fullDaysMap = new Map<DowntimeReason, number>();
    const partialHoursMap = new Map<DowntimeReason, number>();
    const untimedPartialsMap = new Map<DowntimeReason, number>();
    const pidNum = filterPid ? parseInt(filterPid, 10) : null;
    let totalFullDays = 0;
    let totalPartialHours = 0;
    let totalUntimedPartials = 0;

    downtimeLogs.forEach((log) => {
      if (!log.date || !log.date.startsWith(monthPrefix)) return;
      if (pidNum !== null && log.projectId && log.projectId !== pidNum) return;
      map.set(log.date, log);
    });

    map.forEach((log, dateKey) => {
      const hasProd = (dayMap.get(dateKey)?.wells || 0) > 0;
      const fullDay = isFullDayDowntime(log, hasProd);
      const h = Number(log.hours);
      const hasValidHours = Number.isFinite(h) && h > 0;

      counts.set(log.reason, (counts.get(log.reason) || 0) + 1);
      if (fullDay) {
        totalFullDays += 1;
        fullDaysMap.set(log.reason, (fullDaysMap.get(log.reason) || 0) + 1);
      } else if (hasValidHours) {
        totalPartialHours = round1(totalPartialHours + h);
        partialHoursMap.set(log.reason, round1((partialHoursMap.get(log.reason) || 0) + h));
      } else {
        totalUntimedPartials += 1;
        untimedPartialsMap.set(log.reason, (untimedPartialsMap.get(log.reason) || 0) + 1);
      }
    });

    const summaryList = DOWNTIME_REASONS.map((meta) => ({
      meta,
      count: counts.get(meta.id) || 0,
      fullDays: fullDaysMap.get(meta.id) || 0,
      partialHours: partialHoursMap.get(meta.id) || 0,
      untimedPartials: untimedPartialsMap.get(meta.id) || 0,
    })).filter((item) => item.count > 0);

    return {
      downtimeByDate: map,
      monthDowntimeCounts: summaryList,
      fullMonthDowntimeDays: totalFullDays,
      partialMonthDowntimeHours: totalPartialHours,
      untimedMonthPartials: totalUntimedPartials,
    };
  }, [downtimeLogs, filterPid, monthPrefix, dayMap]);

  const efficiency = useMemo(
    () =>
      calcMonthlyEfficiency({
        year: viewYear,
        monthIndex: viewMonth,
        records,
        downtimeLogs,
        projects,
        filterPid,
      }),
    [viewYear, viewMonth, records, downtimeLogs, projects, filterPid]
  );

  const monthlyOperators = useMemo(
    () =>
      calcOperatorStats(records, projects, {
        monthPrefix,
        filterPid: filterPid ? parseInt(filterPid, 10) : null,
      }),
    [records, projects, monthPrefix, filterPid]
  );

  // Sync draft downtime editor only when user taps a different day or that day's saved record genuinely changes
  const lastSyncedDayRef = useRef<string | null>(null);
  const lastSyncedDtSigRef = useRef<string>('');
  useEffect(() => {
    if (!selectedDayKey) {
      lastSyncedDayRef.current = null;
      lastSyncedDtSigRef.current = '';
      return;
    }
    const existing = downtimeByDate.get(selectedDayKey);
    const sig = existing
      ? `${existing.reason}|${existing.hours ?? ''}|${existing.note || ''}`
      : '__NONE__';
    if (lastSyncedDayRef.current === selectedDayKey && lastSyncedDtSigRef.current === sig) {
      return;
    }
    lastSyncedDayRef.current = selectedDayKey;
    lastSyncedDtSigRef.current = sig;
    if (existing) {
      setDtReason(existing.reason);
      setDtHours(existing.hours ? String(existing.hours) : '');
      setDtNote(existing.note || '');
    } else {
      setDtReason('cement');
      setDtHours('');
      setDtNote('');
    }
  }, [selectedDayKey, downtimeByDate]);

  // Build calendar cells (Monday-first)
  const calendarCells = useMemo(() => {
    const firstDayJs = new Date(viewYear, viewMonth, 1).getDay(); // 0=Sun..6=Sat
    const leadingBlanks = (firstDayJs + 6) % 7; // Mon=0..Sun=6
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();

    const cells: Array<{
      day: number | null;
      dateKey: string | null;
      isSunday: boolean;
      summary?: DaySummary;
      downtime?: DowntimeLog;
    }> = [];

    for (let i = 0; i < leadingBlanks; i++) {
      cells.push({ day: null, dateKey: null, isSunday: false });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const key = toDateKey(viewYear, viewMonth, d);
      const isSunday = new Date(viewYear, viewMonth, d).getDay() === 0;
      cells.push({
        day: d,
        dateKey: key,
        isSunday,
        summary: dayMap.get(key),
        downtime: downtimeByDate.get(key),
      });
    }
    while (cells.length % 7 !== 0) {
      cells.push({ day: null, dateKey: null, isSunday: false });
    }
    return cells;
  }, [viewYear, viewMonth, dayMap, downtimeByDate]);

  const handlePrevMonth = () => {
    setSelectedDayKey(null);
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    setSelectedDayKey(null);
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const handleGoToday = () => {
    const now = new Date();
    setViewYear(now.getFullYear());
    setViewMonth(now.getMonth());
    setSelectedDayKey(todayStr);
  };

  const getIntensityClass = (wells: number, downtime?: DowntimeLog): string => {
    if (wells <= 0) {
      if (downtime) {
        return getDowntimeReasonMeta(downtime.reason).cellClass;
      }
      return 'bg-slate-50/70 dark:bg-white/[0.025] border-slate-200/70 dark:border-white/[0.06] hover:bg-slate-100 dark:hover:bg-white/[0.06]';
    }
    const ratio = maxDayWells > 0 ? wells / maxDayWells : 1;
    if (ratio >= 0.75) {
      return 'bg-emerald-500/25 dark:bg-[#10D98B]/25 border-emerald-500/45 dark:border-[#10D98B]/45 hover:bg-emerald-500/32';
    }
    if (ratio >= 0.4) {
      return 'bg-emerald-500/14 dark:bg-[#10D98B]/14 border-emerald-500/30 dark:border-[#10D98B]/30 hover:bg-emerald-500/20';
    }
    return 'bg-emerald-500/[0.07] dark:bg-[#10D98B]/[0.08] border-emerald-500/20 dark:border-[#10D98B]/20 hover:bg-emerald-500/12';
  };

  const handleExportMonthPNG = async () => {
    if (exportingPng) return;
    setExportingPng(true);
    try {
      const selectedProj = filterPid ? projectMap.get(parseInt(filterPid, 10)) : undefined;
      const scopeLabel = selectedProj ? selectedProj.company : 'Tüm Projeler';
      const monthName = TURKISH_MONTHS[viewMonth];
      const res = await renderMonthlyCalendarPNG({
        year: viewYear,
        monthIndex: viewMonth,
        monthName,
        scopeLabel,
        projects,
        records,
        downtimeLogs,
        filterPid,
      });
      await shareOrDownloadCardPNG(res, `${monthName} ${viewYear} — DSM Çalışma Takvimi`, onNotify);
    } catch {
      onNotify?.('Takvim PNG oluşturulamadı');
    } finally {
      setExportingPng(false);
    }
  };

  const handleExportEfficiencyPNG = async () => {
    if (exportingEffPng) return;
    setExportingEffPng(true);
    try {
      const selectedProj = filterPid ? projectMap.get(parseInt(filterPid, 10)) : undefined;
      const scopeLabel = selectedProj ? selectedProj.company : 'Tüm Projeler';
      const monthName = TURKISH_MONTHS[viewMonth];
      const res = await renderMonthlyEfficiencyPNG({
        year: viewYear,
        monthIndex: viewMonth,
        monthName,
        scopeLabel,
        projects,
        records,
        downtimeLogs,
        filterPid,
      });
      await shareOrDownloadCardPNG(
        res,
        `${monthName} ${viewYear} — Verimlilik & Duruş Analizi`,
        onNotify
      );
    } catch {
      onNotify?.('Analiz PNG oluşturulamadı');
    } finally {
      setExportingEffPng(false);
    }
  };

  const selectedSummary = selectedDayKey ? dayMap.get(selectedDayKey) : undefined;
  const selectedDowntime = selectedDayKey ? downtimeByDate.get(selectedDayKey) : undefined;

  return (
    <div className="space-y-4">
      {/* Main Calendar Container */}
      <div className="rounded-[26px] border border-slate-200 dark:border-white/[0.08] bg-white/90 dark:bg-[#101322]/85 backdrop-blur-xl shadow-sm dark:shadow-[0_12px_40px_rgba(0,0,0,0.4)] overflow-hidden">
        {/* Month Navigation Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 dark:border-white/[0.07] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <CalendarIcon className="w-4 h-4 text-[#3B82F6] shrink-0" />
            <h2 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white tracking-tight truncate">
              {TURKISH_MONTHS[viewMonth]} {viewYear}
            </h2>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleExportMonthPNG}
              disabled={exportingPng}
              title="Seçili ayın takvimini PNG olarak indir / paylaş"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-full text-xs font-bold border border-[#C8A45D]/40 bg-[#C8A45D]/12 hover:bg-[#C8A45D]/20 text-amber-800 dark:text-[#E2C37B] disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
            >
              <ImageIcon className="w-3.5 h-3.5 shrink-0" />
              <span>{exportingPng ? '…' : 'PNG'}</span>
            </button>
            <button
              type="button"
              onClick={handleGoToday}
              className="px-3 py-1.5 min-h-[36px] rounded-full text-xs font-semibold border border-slate-200 dark:border-white/[0.1] bg-slate-50 hover:bg-slate-100 dark:bg-white/[0.05] dark:hover:bg-white/[0.1] text-slate-700 dark:text-slate-200 transition-colors cursor-pointer whitespace-nowrap"
            >
              Bugün
            </button>
            <button
              type="button"
              onClick={handlePrevMonth}
              aria-label="Önceki ay"
              className="w-9 h-9 rounded-full border border-slate-200 dark:border-white/[0.1] bg-slate-50 hover:bg-slate-100 dark:bg-white/[0.05] dark:hover:bg-white/[0.1] text-slate-700 dark:text-white flex items-center justify-center transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleNextMonth}
              aria-label="Sonraki ay"
              className="w-9 h-9 rounded-full border border-slate-200 dark:border-white/[0.1] bg-slate-50 hover:bg-slate-100 dark:bg-white/[0.05] dark:hover:bg-white/[0.1] text-slate-700 dark:text-white flex items-center justify-center transition-colors cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Monthly KPI Summary Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-100 dark:divide-white/[0.07] border-b border-slate-100 dark:border-white/[0.07] bg-slate-50/60 dark:bg-white/[0.02]">
          <div className="px-4 sm:px-5 py-3">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Çalışma Günü
            </p>
            <p className="font-mono text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white tabular-nums mt-0.5">
              {monthStats.activeWellDays}
              <span className="text-xs font-semibold text-slate-400 ml-1">
                / {monthStats.workDaysInMonth} gün
              </span>
            </p>
            <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
              Boş: {monthStats.emptyWorkDays}
              {fullMonthDowntimeDays > 0 ? ` · Duruş: ${fullMonthDowntimeDays}g` : ''}
            </p>
          </div>

          <div className="px-4 sm:px-5 py-3">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Aylık Kuyu
            </p>
            <p className="font-mono text-lg sm:text-xl font-extrabold text-emerald-600 dark:text-[#10D98B] tabular-nums mt-0.5">
              {monthStats.totalWells.toLocaleString('tr-TR')}{' '}
              <span className="text-xs font-semibold opacity-80">adet</span>
            </p>
            <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
              Ort. {monthStats.avgWellsPerDay.toLocaleString('tr-TR', { maximumFractionDigits: 1 })} kuyu/gün
            </p>
          </div>

          <div className="px-4 sm:px-5 py-3">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Aylık Metraj
            </p>
            <p className="font-mono text-lg sm:text-xl font-extrabold text-[#2563EB] dark:text-[#60A5FA] tabular-nums mt-0.5">
              {monthStats.totalMeters.toLocaleString('tr-TR', { maximumFractionDigits: 1 })}{' '}
              <span className="text-xs font-semibold opacity-80">m</span>
            </p>
            <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
              Ort. {monthStats.avgMetersPerDay.toLocaleString('tr-TR', { maximumFractionDigits: 1 })} m/gün
            </p>
          </div>

          <div className="px-4 sm:px-5 py-3">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Gelen Silobas
            </p>
            <p className="font-mono text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white tabular-nums mt-0.5">
              {monthStats.totalSiloKg > 0
                ? `${round1(monthStats.totalSiloKg / 1000).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} ton`
                : '0 ton'}
            </p>
            <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
              {monthStats.totalSiloCount} sevkiyat · {monthStats.totalSiloKg.toLocaleString('tr-TR')} kg
            </p>
          </div>
        </div>

        {/* Monthly Downtime / Stoppage Summary Strip */}
        {monthDowntimeCounts.length > 0 && (
          <div className="px-4 sm:px-5 py-2.5 border-b border-slate-100 dark:border-white/[0.07] bg-amber-500/[0.04] dark:bg-amber-500/[0.05] flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-amber-700 dark:text-amber-300">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>
                Aylık Duruş (
                {formatDowntimeReasonValue({
                  fullDays: fullMonthDowntimeDays,
                  partialHours: partialMonthDowntimeHours,
                  untimedPartials: untimedMonthPartials,
                })}
                ):
              </span>
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {monthDowntimeCounts.map((item) => (
                <span
                  key={item.meta.id}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[11px] font-semibold ${item.meta.badgeClass}`}
                >
                  <span>{item.meta.label}:</span>
                  <strong className="font-mono tabular-nums">
                    {formatDowntimeReasonValue(item)}
                  </strong>
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Calendar Grid */}
        <div className="p-3 sm:p-5">
          {/* Weekday Headers */}
          <div className="grid grid-cols-7 gap-1.5 sm:gap-2 mb-1.5">
            {WEEKDAYS_MON_FIRST.map((dayName, idx) => (
              <div
                key={dayName}
                className={`text-center text-[11px] font-bold py-1 ${
                  idx === 6
                    ? 'text-rose-500/80 dark:text-rose-400/80'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {dayName}
              </div>
            ))}
          </div>

          {/* Days */}
          <div className="grid grid-cols-7 gap-1.5 sm:gap-2">
            {calendarCells.map((cell, idx) => {
              if (!cell.day || !cell.dateKey) {
                return <div key={`blank-${idx}`} className="min-h-[60px] sm:min-h-[76px]" />;
              }

              const wells = cell.summary?.wells || 0;
              const meters = cell.summary?.meters || 0;
              const hasSilo = (cell.summary?.siloKg || 0) > 0;
              const downtime = cell.downtime;
              const dtMeta = downtime ? getDowntimeReasonMeta(downtime.reason) : null;
              const isToday = cell.dateKey === todayStr;
              const isSelected = cell.dateKey === selectedDayKey;

              return (
                <button
                  key={cell.dateKey}
                  type="button"
                  onClick={() =>
                    setSelectedDayKey((prev) => (prev === cell.dateKey ? null : cell.dateKey))
                  }
                  className={`relative min-h-[62px] sm:min-h-[76px] px-1 py-1.5 sm:p-2 rounded-2xl border text-left flex flex-col justify-between transition-all cursor-pointer ${getIntensityClass(
                    wells,
                    downtime
                  )} ${
                    isSelected
                      ? 'ring-2 ring-[#3B82F6] ring-offset-1 ring-offset-white dark:ring-offset-[#101322]'
                      : isToday
                        ? 'ring-1 ring-[#3B82F6]/70'
                        : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-0.5 w-full">
                    <span
                      className={`font-mono text-[11px] sm:text-xs font-bold tabular-nums leading-none ${
                        isToday
                          ? 'text-[#2563EB] dark:text-[#60A5FA]'
                          : cell.isSunday && wells === 0 && !downtime
                            ? 'text-slate-400 dark:text-slate-600'
                            : 'text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {cell.day}
                    </span>

                    <div className="flex items-center gap-0.5 shrink-0">
                      {downtime && wells > 0 && (
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: dtMeta?.colorHex }}
                          title={dtMeta?.label}
                        />
                      )}
                      {hasSilo && (
                        <Truck
                          className="w-3 h-3 text-[#2563EB] dark:text-[#60A5FA] shrink-0"
                          aria-label="Silobas girişi"
                        />
                      )}
                    </div>
                  </div>

                  {wells > 0 ? (
                    <div className="mt-1 space-y-0.5 min-w-0">
                      <p className="font-mono text-xs sm:text-sm font-extrabold text-emerald-700 dark:text-[#10D98B] tabular-nums leading-none">
                        {wells}
                        <span className="text-[9px] sm:text-[10px] font-semibold ml-0.5 opacity-85">k</span>
                      </p>
                      {meters > 0 && (
                        <p className="font-mono text-[9px] sm:text-[10px] font-semibold text-slate-600 dark:text-slate-300 tabular-nums leading-none tracking-tight">
                          {Math.round(meters).toLocaleString('tr-TR')}m
                        </p>
                      )}
                    </div>
                  ) : dtMeta ? (
                    <div className="mt-1 space-y-0.5 min-w-0">
                      <p
                        className="text-[9px] sm:text-[10px] font-extrabold leading-tight truncate"
                        style={{ color: dtMeta.colorHex }}
                      >
                        {dtMeta.shortLabel}
                      </p>
                      {downtime?.hours ? (
                        <p className="font-mono text-[9px] font-bold text-slate-600 dark:text-slate-300 tabular-nums leading-none">
                          {formatDowntimeHours(downtime.hours)}
                        </p>
                      ) : null}
                    </div>
                  ) : hasSilo ? (
                    <p className="font-mono text-[9px] sm:text-[10px] font-bold text-[#2563EB] dark:text-[#60A5FA] tabular-nums leading-none tracking-tight mt-1">
                      +{Math.round((cell.summary?.siloKg || 0) / 1000)}t
                    </p>
                  ) : (
                    <span className="text-[10px] text-slate-300 dark:text-slate-700 leading-none select-none">
                      —
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Legend */}
          <div className="mt-4 pt-3 border-t border-slate-100 dark:border-white/[0.07] flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
            <div className="flex flex-wrap items-center gap-3">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded bg-slate-100 dark:bg-white/[0.05] border border-slate-200 dark:border-white/[0.1]" />
                <span>Boş gün</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded bg-emerald-500/14 border border-emerald-500/30" />
                <span>Üretim</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded bg-amber-500/20 border border-amber-500/45" />
                <span>Duruş / Bekleme</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Truck className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#60A5FA]" />
                <span>Silobas</span>
              </span>
            </div>
            <span className="text-[11px] text-slate-400 dark:text-slate-500">
              Detay &amp; duruş girişi için güne dokunun
            </span>
          </div>
        </div>
      </div>

      {/* Selected Day Drill-Down Card */}
      {selectedDayKey && (
        <div className="rounded-[24px] border border-slate-200 dark:border-white/[0.08] bg-white/90 dark:bg-[#101322]/85 backdrop-blur-xl overflow-hidden shadow-sm">
          <div className="px-5 py-3.5 border-b border-slate-100 dark:border-white/[0.07] flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                {fmtDate(selectedDayKey)} Gün Özeti
              </h3>
              {selectedSummary && (
                <p className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                  {selectedSummary.wells} kuyu
                  {selectedSummary.meters > 0
                    ? ` · ${selectedSummary.meters.toLocaleString('tr-TR', { maximumFractionDigits: 1 })} m`
                    : ''}
                  {selectedSummary.siloKg > 0
                    ? ` · +${selectedSummary.siloKg.toLocaleString('tr-TR')} kg silobas`
                    : ''}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => setSelectedDayKey(null)}
              className="text-xs font-semibold text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white cursor-pointer"
            >
              Kapat
            </button>
          </div>

          {/* Existing Downtime Banner for Selected Day */}
          {selectedDowntime && (
            <div className="px-5 py-3 border-b border-slate-100 dark:border-white/[0.07] bg-amber-500/[0.06] dark:bg-amber-500/[0.08] flex items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <AlertTriangle
                  className="w-4 h-4 shrink-0 mt-0.5"
                  style={{ color: getDowntimeReasonMeta(selectedDowntime.reason).colorHex }}
                />
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-900 dark:text-white flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                    <span>
                      Duruş Sebebi: {getDowntimeReasonMeta(selectedDowntime.reason).label}
                    </span>
                    {selectedDowntime.hours ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-900/10 dark:bg-white/[0.1] font-mono text-[11px] font-bold text-slate-800 dark:text-amber-200 tabular-nums">
                        <Clock className="w-3 h-3 shrink-0" />
                        <span>{formatDowntimeHours(selectedDowntime.hours)}</span>
                      </span>
                    ) : null}
                  </p>
                  {selectedDowntime.note && (
                    <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 break-words">
                      {selectedDowntime.note}
                    </p>
                  )}
                </div>
              </div>
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => onDeleteDowntime(selectedDayKey)}
                  aria-label="Duruş kaydını sil"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[11px] font-bold bg-rose-500/12 hover:bg-rose-500/20 text-rose-600 dark:text-[#FF5C77] shrink-0 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Sil</span>
                </button>
              )}
            </div>
          )}

          {!selectedSummary ||
          (!selectedSummary.wellRecords.length && !selectedSummary.siloRecords.length) ? (
            !selectedDowntime && (
              <p className="px-5 py-5 text-center text-xs text-slate-500 dark:text-slate-400">
                Bu tarihte kuyu üretimi veya silobas girişi bulunmuyor.
              </p>
            )
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-white/[0.06]">
              {selectedSummary.wellRecords.map(({ record, project, meters }) => (
                <div
                  key={`w-${record.id}`}
                  className="px-5 py-3 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-bold text-slate-900 dark:text-white truncate">
                      {project ? project.company : 'Silinmiş Proje'}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                      <span>
                        Günlük Kuyu Üretimi
                        {meters > 0
                          ? ` · ${meters.toLocaleString('tr-TR', { maximumFractionDigits: 1 })} m`
                          : ''}
                      </span>
                      {record.operator && (
                        <span className="inline-flex items-center gap-1 text-slate-700 dark:text-slate-200 font-semibold">
                          <span>·</span>
                          <User className="w-3 h-3 text-[#3B82F6] shrink-0" />
                          <span>{record.operator}</span>
                        </span>
                      )}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-mono font-extrabold text-emerald-600 dark:text-[#10D98B] tabular-nums">
                      +{record.wells} kuyu
                    </span>
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => onEditRecord(record)}
                        aria-label="Kaydı düzenle"
                        className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-white/[0.08] dark:hover:bg-white/[0.14] text-slate-700 dark:text-white flex items-center justify-center cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}

              {selectedSummary.siloRecords.map(({ record, project }) => (
                <div
                  key={`s-${record.id}`}
                  className="px-5 py-3 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-bold text-slate-900 dark:text-white truncate">
                      {project ? project.company : 'Silinmiş Proje'}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      Silobas Çimento Girişi
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-mono font-extrabold text-[#2563EB] dark:text-[#60A5FA] tabular-nums">
                      +{(record.siloCement || 0).toLocaleString('tr-TR')} kg
                    </span>
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => onEditRecord(record)}
                        aria-label="Kaydı düzenle"
                        className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-white/[0.08] dark:hover:bg-white/[0.14] text-slate-700 dark:text-white flex items-center justify-center cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Admin Quick Downtime / Stoppage Logger */}
          {isAdmin && (
            <div className="px-5 py-4 border-t border-slate-100 dark:border-white/[0.07] bg-slate-50/70 dark:bg-white/[0.02] space-y-3">
              <p className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                {selectedDowntime ? 'Duruş / Bekleme Kaydını Güncelle' : 'Duruş / Bekleme Sebebi Ekle'}
              </p>

              <div className="flex flex-wrap gap-1.5">
                {DOWNTIME_REASONS.map((r) => {
                  const active = dtReason === r.id;
                  return (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => setDtReason(r.id)}
                      className={`px-3 py-1.5 min-h-[36px] rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                        active
                          ? 'bg-slate-900 dark:bg-white text-white dark:text-[#070812] border-slate-900 dark:border-white shadow-xs'
                          : 'bg-white dark:bg-white/[0.05] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-white/[0.1] hover:bg-slate-100 dark:hover:bg-white/[0.1]'
                      }`}
                    >
                      {r.label}
                    </button>
                  );
                })}
              </div>

              {/* Duration Picker (Quick Hour Chips + Custom Input) */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    <Clock className="w-3 h-3 text-amber-500" />
                    <span>Duruş Süresi (isteğe bağlı)</span>
                  </span>
                  {dtHours && (
                    <button
                      type="button"
                      onClick={() => setDtHours('')}
                      className="text-[11px] font-semibold text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                    >
                      Temizle
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {DOWNTIME_HOUR_PRESETS.map((h) => {
                    const active = parseFloat(dtHours.replace(',', '.')) === h;
                    return (
                      <button
                        key={h}
                        type="button"
                        onClick={() => setDtHours(active ? '' : String(h))}
                        className={`px-2.5 py-1.5 min-h-[34px] rounded-xl text-[11px] font-mono font-bold border transition-colors cursor-pointer tabular-nums ${
                          active
                            ? 'bg-amber-500 text-white border-amber-500'
                            : 'bg-white dark:bg-white/[0.05] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-white/[0.1] hover:bg-slate-100 dark:hover:bg-white/[0.1]'
                        }`}
                      >
                        {h === 8 ? 'Tam (8 sa)' : `${h} sa`}
                      </button>
                    );
                  })}
                  <input
                    type="number"
                    inputMode="decimal"
                    step="0.5"
                    min="0.5"
                    max="24"
                    value={dtHours}
                    onChange={(e) => setDtHours(e.target.value)}
                    placeholder="Örn: 2,5"
                    aria-label="Duruş süresi (saat)"
                    className="w-24 px-2.5 py-1.5 min-h-[34px] rounded-xl border border-slate-200 dark:border-white/[0.1] bg-white dark:bg-[#101322] text-xs font-mono font-semibold text-slate-900 dark:text-white placeholder:text-slate-400 tabular-nums focus:outline-none focus:ring-2 focus:ring-[#3B82F6]/60"
                  />
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={dtNote}
                  onChange={(e) => setDtNote(e.target.value)}
                  placeholder="Kısa not (isteğe bağlı, örn: Silobas 15:00'te geldi)"
                  className="flex-1 px-3.5 py-2 min-h-[42px] rounded-xl border border-slate-200 dark:border-white/[0.1] bg-white dark:bg-[#101322] text-xs font-medium text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#3B82F6]/60"
                />
                <button
                  type="button"
                  onClick={() => {
                    const parsedH = parseFloat(dtHours.replace(',', '.'));
                    onSaveDowntime({
                      date: selectedDayKey,
                      reason: dtReason,
                      hours: Number.isFinite(parsedH) && parsedH > 0 ? parsedH : undefined,
                      note: dtNote,
                      projectId: filterPid ? parseInt(filterPid, 10) : undefined,
                    });
                  }}
                  className="px-4 py-2 min-h-[42px] rounded-xl text-xs font-extrabold bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-100 text-white dark:text-[#070812] transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  {selectedDowntime ? 'Güncelle' : 'Duruş Kaydet'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Monthly Efficiency & Downtime Analysis + Operator Monthly Summary Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
        {/* Card 3: Monthly Efficiency & Downtime Analysis */}
        <div className="rounded-[26px] border border-slate-200 dark:border-white/[0.08] bg-white/90 dark:bg-[#101322]/85 backdrop-blur-xl shadow-sm dark:shadow-[0_12px_36px_rgba(0,0,0,0.35)] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-100 dark:border-white/[0.07] flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Activity className="w-4 h-4 text-[#10D98B] shrink-0" />
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
                  Aylık Verimlilik &amp; Duruş Analizi
                </h3>
              </div>
              <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                {efficiency.isCurrentMonthPartial
                  ? `Geçen ${efficiency.basisWorkDays} iş günü bazında`
                  : `${efficiency.basisWorkDays} iş günü bazında`}
                {efficiency.partialDowntimeDays > 0
                  ? ` · ${efficiency.partialDowntimeDays} kısmi duruş`
                  : ''}
              </p>
            </div>
            <button
              type="button"
              onClick={handleExportEfficiencyPNG}
              disabled={exportingEffPng}
              title="Verimlilik & Duruş Analizini PNG olarak indir / paylaş"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] rounded-full text-[11px] font-bold border border-[#C8A45D]/40 bg-[#C8A45D]/12 hover:bg-[#C8A45D]/20 text-amber-800 dark:text-[#E2C37B] disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <ImageIcon className="w-3.5 h-3.5 shrink-0" />
              <span>{exportingEffPng ? '…' : 'Analiz PNG'}</span>
            </button>
          </div>

          <div className="p-5 space-y-4">
            {/* Segmented Stacked Efficiency Bar */}
            <div>
              <div className="flex items-baseline justify-between gap-2 mb-2">
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Aktif Saha Verimliliği
                </span>
                <span className="font-mono text-xl font-extrabold text-emerald-600 dark:text-[#10D98B] tabular-nums">
                  %{efficiency.activePct}
                </span>
              </div>
              <div className="h-3.5 w-full rounded-full bg-slate-200/80 dark:bg-white/[0.07] overflow-hidden flex">
                {efficiency.segments.map((seg) => (
                  <div
                    key={seg.id}
                    style={{
                      width: `${(seg.days / efficiency.basisWorkDays) * 100}%`,
                      backgroundColor: seg.colorHex,
                    }}
                    title={`${seg.label}: ${seg.days} gün (%${seg.pct})`}
                    className="h-full transition-all"
                  />
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-2 text-[11px] text-slate-600 dark:text-slate-300">
                {efficiency.segments.map((seg) => (
                  <span key={seg.id} className="inline-flex items-center gap-1.5">
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: seg.colorHex }}
                    />
                    <span>{seg.label}</span>
                    <strong className="font-mono tabular-nums">%{seg.pct}</strong>
                  </span>
                ))}
              </div>
            </div>

            {/* 4 Mini Category Ratio Tiles */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div className="p-2.5 rounded-2xl bg-emerald-500/[0.08] border border-emerald-500/25">
                <p className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                  Aktif Üretim
                </p>
                <p className="font-mono text-sm font-extrabold text-emerald-600 dark:text-[#10D98B] tabular-nums mt-0.5">
                  {efficiency.activeDays}g{' '}
                  <span className="text-[11px] opacity-80">(%{efficiency.activePct})</span>
                </p>
              </div>
              <div className="p-2.5 rounded-2xl bg-amber-500/[0.08] border border-amber-500/25">
                <p className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                  Çimento Bek.
                </p>
                <p className="font-mono text-sm font-extrabold text-amber-600 dark:text-amber-300 tabular-nums mt-0.5">
                  {efficiency.cementDays}g{' '}
                  <span className="text-[11px] opacity-80">
                    (%{Math.round((efficiency.cementDays / efficiency.basisWorkDays) * 100)})
                  </span>
                </p>
              </div>
              <div className="p-2.5 rounded-2xl bg-rose-500/[0.08] border border-rose-500/25">
                <p className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                  Arıza / Bakım
                </p>
                <p className="font-mono text-sm font-extrabold text-rose-600 dark:text-[#FF5C77] tabular-nums mt-0.5">
                  {efficiency.faultDays + efficiency.maintDays}g{' '}
                  <span className="text-[11px] opacity-80">
                    (%
                    {Math.round(
                      ((efficiency.faultDays + efficiency.maintDays) / efficiency.basisWorkDays) *
                        100
                    )}
                    )
                  </span>
                </p>
              </div>
              <div className="p-2.5 rounded-2xl bg-slate-100/80 dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/[0.08]">
                <p className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                  Boş İş Günü
                </p>
                <p className="font-mono text-sm font-extrabold text-slate-700 dark:text-slate-200 tabular-nums mt-0.5">
                  {efficiency.idleDays}g{' '}
                  <span className="text-[11px] opacity-75">(%{efficiency.idlePct})</span>
                </p>
              </div>
            </div>

            {/* Per-Reason Downtime Bars */}
            {efficiency.reasonBreakdown.length > 0 ? (
              <div className="space-y-2 pt-1 border-t border-slate-100 dark:border-white/[0.07]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                    Sebep Bazlı Duruş Dağılımı ({efficiency.totalDowntimeLogs} kayıt)
                  </p>
                  {(efficiency.fullDowntimeDays > 0 || efficiency.partialDowntimeHours > 0) && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-mono font-bold text-amber-600 dark:text-amber-300 tabular-nums">
                      <Clock className="w-3 h-3 shrink-0" />
                      <span>
                        Toplam{' '}
                        {formatDowntimeReasonValue({
                          fullDays: efficiency.fullDowntimeDays,
                          partialHours: efficiency.partialDowntimeHours,
                        })}
                      </span>
                    </span>
                  )}
                </div>
                <div className="space-y-2">
                  {efficiency.reasonBreakdown.map((item) => (
                    <div key={item.meta.id} className="space-y-1">
                      <div className="flex items-center justify-between text-xs gap-2">
                        <span className="font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5 min-w-0 truncate">
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: item.meta.colorHex }}
                          />
                          <span className="truncate">{item.meta.label}</span>
                        </span>
                        <span
                          className="font-mono text-xs font-bold tabular-nums shrink-0"
                          style={{ color: item.meta.colorHex }}
                        >
                          {formatDowntimeReasonValue(item)} (%{item.pct})
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-slate-100 dark:bg-white/[0.06] overflow-hidden">
                        <div
                          className="h-full rounded-full"
                          style={{ width: `${item.pct}%`, backgroundColor: item.meta.colorHex }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-400 dark:text-slate-500 pt-1 border-t border-slate-100 dark:border-white/[0.07]">
                Bu ay için kaydedilmiş duruş sebebi yok. Bir güne dokunarak ekleyebilirsiniz.
              </p>
            )}
          </div>
        </div>

        {/* Card 1: Monthly Operator Summary (In-App Only, Not in PDF) */}
        <div className="rounded-[26px] border border-slate-200 dark:border-white/[0.08] bg-white/90 dark:bg-[#101322]/85 backdrop-blur-xl shadow-sm dark:shadow-[0_12px_36px_rgba(0,0,0,0.35)] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-100 dark:border-white/[0.07] flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-[#3B82F6] shrink-0" />
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
                  Operatör Aylık Özeti
                </h3>
              </div>
              <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                {TURKISH_MONTHS[viewMonth]} {viewYear} · {monthlyOperators.totalWells.toLocaleString('tr-TR')} kuyu
                {monthlyOperators.totalMeters > 0
                  ? ` · ${monthlyOperators.totalMeters.toLocaleString('tr-TR', { maximumFractionDigits: 1 })} m`
                  : ''}
              </p>
            </div>
            <span className="text-[10px] font-semibold px-2.5 py-1 rounded-full bg-slate-100 dark:bg-white/[0.06] text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
              Sadece Uygulama İçi
            </span>
          </div>

          <div className="p-5">
            {monthlyOperators.stats.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 text-center py-6">
                Bu ay için kuyu üretimi kaydı bulunmuyor.
              </p>
            ) : (
              <div className="space-y-3">
                {monthlyOperators.stats.map((op) => (
                  <div
                    key={op.operator}
                    className="p-3.5 rounded-2xl border border-slate-200/80 dark:border-white/[0.07] bg-slate-50/70 dark:bg-white/[0.025] space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 min-w-0">
                        <span
                          className={`w-7 h-7 rounded-xl flex items-center justify-center shrink-0 ${
                            op.isUnassigned
                              ? 'bg-slate-200 dark:bg-white/[0.08] text-slate-500'
                              : 'bg-[#3B82F6]/15 text-[#2563EB] dark:text-[#60A5FA]'
                          }`}
                        >
                          <User className="w-3.5 h-3.5" />
                        </span>
                        <span
                          className={`text-xs font-bold truncate ${
                            op.isUnassigned
                              ? 'text-slate-500 dark:text-slate-400 italic'
                              : 'text-slate-900 dark:text-white'
                          }`}
                        >
                          {op.operator}
                        </span>
                      </span>
                      <span className="font-mono text-xs font-extrabold text-emerald-600 dark:text-[#10D98B] tabular-nums shrink-0">
                        {op.wells.toLocaleString('tr-TR')} kuyu{' '}
                        <span className="text-slate-400 font-semibold">(%{op.sharePct})</span>
                      </span>
                    </div>

                    <div className="h-1.5 rounded-full bg-slate-200 dark:bg-white/[0.08] overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          op.isUnassigned ? 'bg-slate-400' : 'bg-[#3B82F6]'
                        }`}
                        style={{ width: `${Math.max(4, op.sharePct)}%` }}
                      />
                    </div>

                    <div className="grid grid-cols-3 gap-2 text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-300">
                      <div>
                        <span className="font-sans text-[10px] text-slate-400 block">Çalışma</span>
                        <strong>{op.days} gün</strong>
                      </div>
                      <div>
                        <span className="font-sans text-[10px] text-slate-400 block">Metraj</span>
                        <strong>
                          {op.meters > 0
                            ? `${op.meters.toLocaleString('tr-TR', { maximumFractionDigits: 1 })} m`
                            : '—'}
                        </strong>
                      </div>
                      <div className="text-right">
                        <span className="font-sans text-[10px] text-slate-400 block">Günlük Ort.</span>
                        <strong className="text-[#2563EB] dark:text-[#60A5FA]">
                          {op.avgWellsPerDay} k/g
                        </strong>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
