import React, { useMemo, useState } from 'react';
import { Calendar, FileDown, List, Pencil, Trash2, User } from 'lucide-react';
import { DsmStore } from '../hooks/useDsmStore';
import { DailyRecord } from '../types/dsm';
import { fmtDate, formatProjectOptionLabel, round1, TURKISH_MONTHS } from '../utils/dsmMath';
import { exportRecordsCsv } from '../utils/csvExport';
import { exportRecordsPDF } from '../utils/pdfExport';
import { MonthlyCalendar } from './MonthlyCalendar';

interface RecordsViewProps {
  store: DsmStore;
  onEditRecord: (record: DailyRecord) => void;
}

export const RecordsView: React.FC<RecordsViewProps> = ({ store, onEditRecord }) => {
  const {
    projects,
    dailyRecords,
    downtimeLogs,
    isAdmin,
    deleteDailyRecord,
    saveDowntimeLog,
    deleteDowntimeLog,
    notify,
  } = store;

  const [viewMode, setViewMode] = useState<'calendar' | 'list'>('calendar');
  const [selectedYear, setSelectedYear] = useState<string>('all');
  const [selectedMonth, setSelectedMonth] = useState<number>(-1);
  const [filterPid, setFilterPid] = useState<string>('');
  const [confirmDelId, setConfirmDelId] = useState<number | null>(null);

  const availableYears = useMemo(() => {
    const set = new Set<string>();
    dailyRecords.forEach((r) => {
      const dStr = r.wellsDate || r.siloDate;
      if (dStr && dStr.length >= 4) set.add(dStr.slice(0, 4));
    });
    return Array.from(set).sort().reverse();
  }, [dailyRecords]);

  const filtered = useMemo(() => {
    return dailyRecords
      .filter((r) => {
        if (filterPid && r.projectId !== parseInt(filterPid, 10)) return false;
        if (viewMode === 'list') {
          const dStr = r.wellsDate || r.siloDate;
          if (selectedYear !== 'all') {
            if (!dStr || !dStr.startsWith(`${selectedYear}-`)) return false;
          }
          if (selectedMonth !== -1) {
            if (!dStr || new Date(`${dStr}T00:00:00`).getMonth() !== selectedMonth) return false;
          }
        }
        return true;
      })
      .sort((a, b) => {
        const da = a.wellsDate || a.siloDate || '';
        const db = b.wellsDate || b.siloDate || '';
        if (da > db) return -1;
        if (da < db) return 1;
        return b.id - a.id;
      });
  }, [dailyRecords, filterPid, viewMode, selectedYear, selectedMonth]);

  const activeFilterLabel = useMemo(() => {
    const parts: string[] = [];
    if (filterPid) {
      const p = projects.find((pr) => pr.id === parseInt(filterPid, 10));
      if (p) parts.push(p.company);
    }
    if (viewMode === 'list') {
      if (selectedMonth !== -1 && selectedYear !== 'all') {
        parts.push(`${TURKISH_MONTHS[selectedMonth]} ${selectedYear}`);
      } else if (selectedMonth !== -1) {
        parts.push(TURKISH_MONTHS[selectedMonth]);
      } else if (selectedYear !== 'all') {
        parts.push(`${selectedYear} Yılı`);
      }
    }
    return parts.join(' · ');
  }, [filterPid, projects, viewMode, selectedMonth, selectedYear]);

  const totalWells = filtered.reduce((s, r) => s + (Number(r.wells) || 0), 0);
  const totalSilo = filtered.reduce((s, r) => s + (Number(r.siloCement) || 0), 0);
  const totalMeters = useMemo(() => {
    return round1(
      filtered.reduce((sum, r) => {
        if (!r.wells) return sum;
        const p = projects.find((pr) => pr.id === r.projectId);
        const depthM = p ? parseFloat(String(p.depth || '').replace(',', '.')) || 0 : 0;
        return sum + (Number(r.wells) || 0) * depthM;
      }, 0)
    );
  }, [filtered, projects]);

  const handleDelete = (id: number) => {
    if (confirmDelId === id) {
      deleteDailyRecord(id);
      setConfirmDelId(null);
    } else {
      setConfirmDelId(id);
      window.setTimeout(() => {
        setConfirmDelId((cur) => (cur === id ? null : cur));
      }, 3500);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 px-0.5">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white">
            Günlük Kayıtlar
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
            {filtered.length} kayıt · {totalWells.toLocaleString('tr-TR')} kuyu
            {totalMeters > 0
              ? ` · ${totalMeters.toLocaleString('tr-TR', { maximumFractionDigits: 1 })} m`
              : ''}
            {' · '}
            {totalSilo.toLocaleString('tr-TR')} kg çimento
          </p>
        </div>

        {isAdmin && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                exportRecordsCsv(projects, filtered, notify, Boolean(activeFilterLabel))
              }
              disabled={!filtered.length}
              title="Excel (.csv) olarak indir"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-full text-xs font-semibold border border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <FileDown className="w-3.5 h-3.5" />
              <span>Excel</span>
            </button>
            <button
              type="button"
              onClick={() =>
                exportRecordsPDF(projects, filtered, notify, activeFilterLabel || undefined)
              }
              disabled={!filtered.length}
              title={
                activeFilterLabel
                  ? `Filtrelenmiş kayıtları PDF indir (${activeFilterLabel})`
                  : 'Tüm günlük kayıtları PDF indir'
              }
              className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] rounded-full text-xs font-bold bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-100 text-white dark:text-[#070812] disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <FileDown className="w-3.5 h-3.5" />
              <span>{activeFilterLabel ? 'Filtreli PDF' : 'Kayıtlar PDF'}</span>
            </button>
          </div>
        )}
      </div>

      {/* View Switcher + Project Filter Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex w-full sm:w-auto items-center p-1 rounded-2xl bg-slate-200/75 dark:bg-white/[0.06] border border-slate-200/80 dark:border-white/[0.08] gap-1">
          <button
            type="button"
            onClick={() => setViewMode('calendar')}
            className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-4 py-2 min-h-[38px] rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
              viewMode === 'calendar'
                ? 'bg-white dark:bg-[#181D31] text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Calendar className="w-3.5 h-3.5 text-[#3B82F6]" />
            <span>Aylık Takvim</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('list')}
            className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-4 py-2 min-h-[38px] rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
              viewMode === 'list'
                ? 'bg-white dark:bg-[#181D31] text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <List className="w-3.5 h-3.5 text-[#10D98B]" />
            <span>Kayıt Listesi</span>
          </button>
        </div>

        <div className="w-full sm:max-w-xs">
          <select
            id="records-filter-proj"
            aria-label="Projeye Göre Filtrele"
            value={filterPid}
            onChange={(e) => setFilterPid(e.target.value)}
            className="w-full px-4 py-2.5 min-h-[44px] rounded-2xl border border-slate-200 dark:border-white/[0.1] bg-white/90 dark:bg-[#101322]/90 text-sm font-medium text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#3B82F6]/60"
          >
            <option value="" className="text-slate-900 bg-white">
              Tüm Projeler
            </option>
            {projects
              .slice()
              .reverse()
              .map((p) => (
                <option key={p.id} value={p.id} className="text-slate-900 bg-white">
                  {formatProjectOptionLabel(p, fmtDate(p.date))}
                </option>
              ))}
          </select>
        </div>
      </div>

      {viewMode === 'calendar' ? (
        <MonthlyCalendar
          projects={projects}
          records={dailyRecords}
          downtimeLogs={downtimeLogs}
          filterPid={filterPid}
          isAdmin={isAdmin}
          onEditRecord={onEditRecord}
          onSaveDowntime={saveDowntimeLog}
          onDeleteDowntime={deleteDowntimeLog}
          onNotify={notify}
        />
      ) : (
        <>
          {/* Year + Month Filter Pills */}
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
            {availableYears.length > 0 && (
              <select
                aria-label="Yıla Göre Filtrele"
                value={selectedYear}
                onChange={(e) => setSelectedYear(e.target.value)}
                className="px-3.5 py-2 min-h-[38px] rounded-full text-xs font-mono font-bold whitespace-nowrap shrink-0 border border-slate-200 dark:border-white/[0.12] bg-white/95 dark:bg-[#101322]/90 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#3B82F6]/60 cursor-pointer"
              >
                <option value="all" className="text-slate-900 bg-white">
                  Tüm Yıllar
                </option>
                {availableYears.map((y) => (
                  <option key={y} value={y} className="text-slate-900 bg-white">
                    {y}
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              onClick={() => setSelectedMonth(-1)}
              className={`px-4 py-2 min-h-[38px] rounded-full text-xs font-bold whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                selectedMonth === -1
                  ? 'bg-slate-900 dark:bg-white text-white dark:text-[#070812] shadow-sm'
                  : 'bg-white/85 dark:bg-white/[0.05] text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-white/[0.09] hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Tümü
            </button>
            {TURKISH_MONTHS.map((m, idx) => (
              <button
                key={m}
                type="button"
                onClick={() => setSelectedMonth(idx)}
                className={`px-4 py-2 min-h-[38px] rounded-full text-xs font-bold whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                  selectedMonth === idx
                    ? 'bg-slate-900 dark:bg-white text-white dark:text-[#070812] shadow-sm'
                    : 'bg-white/85 dark:bg-white/[0.05] text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-white/[0.09] hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {idx + 1}. {m}
              </button>
            ))}
          </div>

          {!filtered.length ? (
            <div className="rounded-[26px] border border-slate-200 dark:border-white/[0.08] bg-white/85 dark:bg-[#101322]/80 p-12 text-center text-xs text-slate-500 dark:text-slate-400">
              Seçili filtreye uygun günlük kayıt bulunmuyor.
            </div>
          ) : (
            <>
          <div className="hidden md:block rounded-[26px] border border-slate-200 dark:border-white/[0.08] bg-white/90 dark:bg-[#101322]/85 backdrop-blur-xl overflow-hidden shadow-sm dark:shadow-[0_12px_36px_rgba(0,0,0,0.35)]">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-100 dark:border-white/[0.08] bg-slate-50/80 dark:bg-white/[0.03] text-slate-500 dark:text-slate-400 text-xs font-semibold">
                    <th className="py-3.5 px-5">Proje / Firma</th>
                    <th className="py-3.5 px-4">Kuyu Tarihi</th>
                    <th className="py-3.5 px-4 text-right">Yapılan Kuyu</th>
                    <th className="py-3.5 px-4">Operatör</th>
                    <th className="py-3.5 px-4">Çimento Tarihi</th>
                    <th className="py-3.5 px-4 text-right">Silobas (kg)</th>
                    {isAdmin && <th className="py-3.5 px-5 text-right">İşlem</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06] text-xs">
                  {filtered.map((r) => {
                    const p = projects.find((pr) => pr.id === r.projectId);
                    return (
                      <tr
                        key={r.id}
                        className="hover:bg-slate-50 dark:hover:bg-white/[0.03] transition-colors"
                      >
                        <td className="py-3.5 px-5 font-semibold text-slate-900 dark:text-white">
                          {p ? (
                            p.company
                          ) : (
                            <span className="text-rose-600 dark:text-[#FF5C77]">Silinmiş Proje</span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                          {r.wellsDate ? fmtDate(r.wellsDate) : '—'}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono font-bold text-emerald-600 dark:text-[#10D98B] tabular-nums">
                          {r.wells ? `${r.wells} adet` : '—'}
                        </td>
                        <td className="py-3.5 px-4 text-slate-700 dark:text-slate-200 font-medium">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {r.wells && r.operator ? (
                              <span className="inline-flex items-center gap-1.5">
                                <User className="w-3 h-3 text-[#3B82F6] shrink-0" />
                                <span>{r.operator}</span>
                              </span>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                            {r.addedBy === 'operator' && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold border border-blue-500/35 bg-blue-500/14 text-blue-400">
                                Operatör Girişi
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                          {r.siloDate ? fmtDate(r.siloDate) : '—'}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono font-bold text-[#2563EB] dark:text-[#60A5FA] tabular-nums">
                          {r.siloCement ? `${r.siloCement.toLocaleString('tr-TR')} kg` : '—'}
                        </td>
                        {isAdmin && (
                          <td className="py-3.5 px-5 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => onEditRecord(r)}
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-semibold bg-slate-100 dark:bg-white/[0.07] text-slate-800 dark:text-white hover:bg-slate-200 dark:hover:bg-white/[0.14] cursor-pointer"
                              >
                                <Pencil className="w-3 h-3" />
                                <span>Düzenle</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDelete(r.id)}
                                className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-semibold cursor-pointer ${
                                  confirmDelId === r.id
                                    ? 'bg-rose-600 text-white'
                                    : 'bg-rose-500/12 text-rose-600 dark:text-[#FF5C77]'
                                }`}
                              >
                                <Trash2 className="w-3 h-3" />
                                <span>{confirmDelId === r.id ? 'Onayla' : 'Sil'}</span>
                              </button>
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="md:hidden space-y-3">
            {filtered.map((r) => {
              const p = projects.find((pr) => pr.id === r.projectId);
              return (
                <div
                  key={r.id}
                  className="rounded-[22px] border border-slate-200 dark:border-white/[0.08] bg-white/90 dark:bg-[#101322]/85 p-4 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-100 dark:border-white/[0.06]">
                    <span className="font-bold text-xs text-slate-900 dark:text-white truncate">
                      {p ? p.company : 'Silinmiş Proje'}
                    </span>
                    {isAdmin && (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => onEditRecord(r)}
                          className="px-3 py-1 min-h-[32px] rounded-full text-xs font-semibold bg-slate-100 dark:bg-white/[0.08] text-slate-800 dark:text-white cursor-pointer"
                        >
                          Düzenle
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(r.id)}
                          className={`px-3 py-1 min-h-[32px] rounded-full text-xs font-semibold cursor-pointer ${
                            confirmDelId === r.id
                              ? 'bg-rose-600 text-white'
                              : 'bg-rose-500/12 text-rose-600 dark:text-[#FF5C77]'
                          }`}
                        >
                          {confirmDelId === r.id ? 'Onayla' : 'Sil'}
                        </button>
                      </div>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-3 text-xs">
                    {r.wells ? (
                      <div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          Yapılan Kuyu
                        </p>
                        <p className="font-mono font-bold text-emerald-600 dark:text-[#10D98B] tabular-nums mt-0.5">
                          {r.wells} adet · {fmtDate(r.wellsDate)}
                        </p>
                        {(r.operator || r.addedBy === 'operator') && (
                          <div className="flex flex-wrap items-center gap-1.5 mt-1">
                            {r.operator && (
                              <p className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                                <User className="w-3 h-3 text-[#3B82F6] shrink-0" />
                                <span>{r.operator}</span>
                              </p>
                            )}
                            {r.addedBy === 'operator' && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold border border-blue-500/35 bg-blue-500/14 text-blue-400">
                                Operatör Girişi
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    ) : null}
                    {r.siloCement ? (
                      <div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          Silobas Çimento
                        </p>
                        <p className="font-mono font-bold text-[#2563EB] dark:text-[#60A5FA] tabular-nums mt-0.5">
                          {r.siloCement.toLocaleString('tr-TR')} kg · {fmtDate(r.siloDate)}
                        </p>
                      </div>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
            </>
          )}
        </>
      )}
    </div>
  );
};
