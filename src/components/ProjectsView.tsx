import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownUp,
  ArrowUpRight,
  FileDown,
  Image as ImageIcon,
  MapPin,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { DsmStore } from '../hooks/useDsmStore';
import { Project } from '../types/dsm';
import {
  calcProjectElapsedDays,
  fmtDate,
  formatProjectLocation,
  getCompletedWells,
  getMinutesPerWell,
  getProjectSiloIn,
  round1,
  TURKISH_MONTHS,
} from '../utils/dsmMath';
import { exportProjectsCsv } from '../utils/csvExport';
import { exportAllPDF, exportProjectPDF } from '../utils/pdfExport';
import { renderProjectShareCardPNG, shareOrDownloadCardPNG } from '../utils/shareCardExport';
import { ProgressRing } from './ProgressRing';

interface ProjectsViewProps {
  store: DsmStore;
  onOpenDetail: (pid: number) => void;
  onEditProject: (project: Project) => void;
  onNewProject: () => void;
}

export const ProjectsView: React.FC<ProjectsViewProps> = ({
  store,
  onOpenDetail,
  onEditProject,
  onNewProject,
}) => {
  const { projects, dailyRecords, maintSettings, photos, isAdmin, deleteProject, notify } = store;

  const [selectedYear, setSelectedYear] = useState<string>('all');
  const [selectedMonth, setSelectedMonth] = useState<number>(-1);
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'done'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortAsc, setSortAsc] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  const availableYears = useMemo(() => {
    const set = new Set<string>();
    projects.forEach((p) => {
      if (p.date && p.date.length >= 4) set.add(p.date.slice(0, 4));
    });
    return Array.from(set).sort().reverse();
  }, [projects]);

  const statusCounts = useMemo(() => {
    let done = 0;
    let active = 0;
    projects.forEach((p) => {
      const comp = getCompletedWells(p.id, dailyRecords);
      if (p.wellCount > 0 && comp >= p.wellCount) done += 1;
      else active += 1;
    });
    return { all: projects.length, active, done };
  }, [projects, dailyRecords]);

  const filteredProjects = useMemo(() => {
    const q = searchQuery.trim().toLocaleLowerCase('tr-TR');
    return projects
      .slice()
      .sort((a, b) => {
        const diff = new Date(a.date).getTime() - new Date(b.date).getTime();
        return sortAsc ? diff : -diff;
      })
      .filter((p) => {
        const comp = getCompletedWells(p.id, dailyRecords);
        const isDone = p.wellCount > 0 && comp >= p.wellCount;
        if (statusFilter === 'done' && !isDone) return false;
        if (statusFilter === 'active' && isDone) return false;
        if (q) {
          const hay = [
            p.company,
            p.neighborhood,
            p.ada,
            p.parsel,
            p.ada && p.parsel ? `${p.ada}/${p.parsel}` : '',
            p.district,
            p.city,
          ]
            .filter(Boolean)
            .join(' ')
            .toLocaleLowerCase('tr-TR');
          if (!hay.includes(q)) return false;
        }
        if (selectedYear !== 'all') {
          if (!p.date || !p.date.startsWith(`${selectedYear}-`)) return false;
        }
        if (selectedMonth !== -1) {
          const m = p.date ? new Date(`${p.date}T00:00:00`).getMonth() : -1;
          if (m !== selectedMonth) return false;
        }
        return true;
      });
  }, [projects, dailyRecords, statusFilter, searchQuery, selectedYear, selectedMonth, sortAsc]);

  const filteredCompletedMeters = useMemo(() => {
    return round1(
      filteredProjects.reduce((sum, p) => {
        const d = parseFloat(String(p.depth || '').replace(',', '.')) || 0;
        if (d <= 0) return sum;
        return sum + getCompletedWells(p.id, dailyRecords) * d;
      }, 0)
    );
  }, [filteredProjects, dailyRecords]);

  const handleShareCard = async (p: Project) => {
    try {
      const card = await renderProjectShareCardPNG(p, dailyRecords, maintSettings);
      await shareOrDownloadCardPNG(card, `${p.company} — DSM Özet`, notify);
    } catch {
      notify('Görsel kart oluşturulamadı');
    }
  };

  const handleDeleteClick = (id: number) => {
    if (confirmDeleteId === id) {
      deleteProject(id);
      setConfirmDeleteId(null);
    } else {
      setConfirmDeleteId(id);
      window.setTimeout(() => {
        setConfirmDeleteId((cur) => (cur === id ? null : cur));
      }, 3500);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-0.5">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white">
            Projelerim
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
            Toplam {projects.length} proje · Görüntülenen {filteredProjects.length}
            {filteredCompletedMeters > 0
              ? ` · ${filteredCompletedMeters.toLocaleString('tr-TR', { maximumFractionDigits: 1 })} m`
              : ''}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {isAdmin && (
            <button
              type="button"
              onClick={() => exportProjectsCsv(filteredProjects, dailyRecords, notify)}
              disabled={!filteredProjects.length}
              title="Excel (.csv) olarak indir"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-full text-xs font-semibold border border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <FileDown className="w-3.5 h-3.5" />
              <span>Excel</span>
            </button>
          )}
          {isAdmin && (
            <button
              type="button"
              onClick={() => exportAllPDF(filteredProjects, dailyRecords, notify)}
              disabled={!filteredProjects.length}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-full text-xs font-semibold border border-slate-200 dark:border-white/[0.1] bg-white/90 dark:bg-white/[0.06] text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-white/[0.12] disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <FileDown className="w-3.5 h-3.5 text-[#3B82F6]" />
              <span>
                {statusFilter !== 'all' ||
                selectedYear !== 'all' ||
                selectedMonth !== -1 ||
                searchQuery.trim().length > 0
                  ? 'Filtreli PDF'
                  : 'Tüm PDF'}
              </span>
            </button>
          )}

          {isAdmin && (
            <button
              type="button"
              onClick={onNewProject}
              className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] rounded-full text-xs font-bold bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-100 text-white dark:text-[#070812] transition-colors cursor-pointer whitespace-nowrap shrink-0 shadow-sm"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Yeni Proje</span>
            </button>
          )}
        </div>
      </div>

      {/* Status Segmented Filter (Tümü / Devam Eden / Biten) */}
      <div className="inline-flex w-full sm:w-auto items-center p-1 rounded-2xl bg-slate-200/75 dark:bg-white/[0.06] border border-slate-200/80 dark:border-white/[0.08] gap-1">
        {(
          [
            { id: 'all', label: 'Tümü', count: statusCounts.all },
            { id: 'active', label: 'Devam Eden', count: statusCounts.active },
            { id: 'done', label: 'Tamamlanan', count: statusCounts.done },
          ] as const
        ).map((tab) => {
          const active = statusFilter === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[38px] rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                active
                  ? 'bg-white dark:bg-[#181D31] text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <span>{tab.label}</span>
              <span
                className={`font-mono text-[11px] tabular-nums ${
                  active ? 'text-[#2563EB] dark:text-[#60A5FA]' : 'opacity-70'
                }`}
              >
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Horizontal Pill Year + Month Filter Bar */}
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
          Tüm Aylar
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

      {/* Search & Sort Toolbar */}
      <div className="flex items-center gap-2.5">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Firma, mahalle veya ada/parsel ara..."
            className="w-full pl-10 pr-10 py-2.5 min-h-[44px] rounded-2xl border border-slate-200 dark:border-white/[0.1] bg-white/90 dark:bg-white/[0.05] text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-[#3B82F6]/60"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Aramayı temizle"
              className="w-7 h-7 rounded-full hover:bg-slate-200/70 dark:hover:bg-white/[0.1] text-slate-400 hover:text-slate-700 dark:hover:text-white flex items-center justify-center absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        <button
          type="button"
          onClick={() => setSortAsc((s) => !s)}
          className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[44px] rounded-2xl text-xs font-semibold border border-slate-200 dark:border-white/[0.1] bg-white/90 dark:bg-white/[0.05] text-slate-700 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-white/[0.1] transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <ArrowDownUp className="w-3.5 h-3.5 text-slate-400 dark:text-slate-300" />
          <span>{sortAsc ? 'Eskiden Yeniye' : 'Yeniden Eskiye'}</span>
        </button>
      </div>

      {/* Project Grid */}
      {!filteredProjects.length ? (
        <div className="rounded-[26px] border border-slate-200 dark:border-white/[0.08] bg-white/85 dark:bg-[#101322]/80 backdrop-blur-xl py-14 px-6 text-center">
          <div className="w-12 h-12 rounded-full bg-slate-100 dark:bg-white/[0.06] flex items-center justify-center mx-auto mb-3 text-slate-400">
            <Search className="w-5 h-5" />
          </div>
          <p className="text-sm font-medium text-slate-500 dark:text-slate-400">
            {searchQuery
              ? 'Arama kriterine uygun proje bulunamadı.'
              : 'Seçili filtrede proje bulunmuyor.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {filteredProjects.map((p) => {
            const comp = getCompletedWells(p.id, dailyRecords);
            const rem = Math.max(0, p.wellCount - comp);
            const pct = p.wellCount > 0 ? Math.min(100, Math.round((comp / p.wellCount) * 100)) : 0;
            const elapsed = calcProjectElapsedDays(p, dailyRecords);
            const usedSilo = getProjectSiloIn(p.id, dailyRecords);
            const totalCement = p.totalCement || (p.cementPerWell || 0) * (p.wellCount || 0);
            const isOver = usedSilo > totalCement;
            const siloCount = dailyRecords.filter(
              (r) => r.projectId === p.id && (Number(r.siloCement) || 0) > 0
            ).length;
            const wellMins = round1(getMinutesPerWell(p.id, projects, maintSettings));
            const depthM = parseFloat(String(p.depth || '').replace(',', '.')) || 0;
            const doneMeters = round1(comp * depthM);
            const targetMeters = round1((p.wellCount || 0) * depthM);
            const ringColor =
              pct >= 100
                ? 'stroke-[#10D98B]'
                : pct >= 60
                  ? 'stroke-[#3B5BFF]'
                  : 'stroke-[#FF8A00]';

            return (
              <div
                key={p.id}
                className="rounded-[26px] border border-slate-200 dark:border-white/[0.08] bg-white/90 dark:bg-[#101322]/85 backdrop-blur-xl overflow-hidden flex flex-col justify-between shadow-sm dark:shadow-[0_12px_36px_rgba(0,0,0,0.35)]"
              >
                <div>
                  <div className="px-5 py-4 border-b border-slate-100 dark:border-white/[0.07] flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <h3 className="text-base font-bold text-slate-900 dark:text-white leading-snug break-words">
                        {p.company}
                      </h3>
                      {formatProjectLocation(p) && (
                        <p className="flex items-start gap-1 text-xs font-medium text-[#9B7732] dark:text-[#E2C37B] mt-1 leading-snug">
                          <MapPin className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                          <span className="break-words">{formatProjectLocation(p)}</span>
                        </p>
                      )}
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400 mt-1.5 font-mono tabular-nums">
                        <span>{fmtDate(p.date)}</span>
                        <span aria-hidden="true">·</span>
                        <span>{elapsed} gün</span>
                        <span aria-hidden="true">·</span>
                        <span>~{wellMins} dk/kuyu</span>
                      </div>
                      {isOver && (
                        <div className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-600 dark:text-[#FF5C77] mt-1.5">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          <span>Çimento limiti aşıldı</span>
                        </div>
                      )}
                    </div>

                    <ProgressRing
                      value={pct}
                      max={100}
                      size={58}
                      strokeWidth={6}
                      displayValue={`%${pct}`}
                      colorClass={ringColor}
                    />
                  </div>

                  <div className="divide-y divide-slate-100 dark:divide-white/[0.06] px-5 text-xs">
                    <div className="py-2.5 flex items-center justify-between gap-2">
                      <span className="text-slate-500 dark:text-slate-400">
                        Hedef / Yapılan / Kalan
                      </span>
                      <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                        {p.wellCount} ·{' '}
                        <span className="text-emerald-600 dark:text-[#10D98B]">{comp}</span> ·{' '}
                        <span className="text-amber-600 dark:text-[#FF8A00]">{rem}</span>
                      </span>
                    </div>
                    <div className="py-2.5 flex items-center justify-between gap-2">
                      <span className="text-slate-500 dark:text-slate-400">Proje Çimentosu</span>
                      <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                        {totalCement.toLocaleString('tr-TR')} kg
                      </span>
                    </div>
                    <div className="py-2.5 flex items-center justify-between gap-2">
                      <span className="text-slate-500 dark:text-slate-400">Gelen Çimento</span>
                      <span
                        className={`font-mono font-bold tabular-nums ${
                          isOver
                            ? 'text-rose-600 dark:text-[#FF5C77]'
                            : 'text-slate-900 dark:text-white'
                        }`}
                      >
                        {usedSilo.toLocaleString('tr-TR')} kg ({siloCount} silobas)
                      </span>
                    </div>
                    {depthM > 0 && (
                      <div className="py-2.5 flex items-center justify-between gap-2">
                        <span className="text-slate-500 dark:text-slate-400">Toplam Metraj</span>
                        <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                          <span className="text-[#2563EB] dark:text-[#60A5FA]">
                            {doneMeters.toLocaleString('tr-TR', { maximumFractionDigits: 1 })} m
                          </span>
                          <span className="text-slate-400 font-normal">
                            {' '}
                            / {targetMeters.toLocaleString('tr-TR', { maximumFractionDigits: 1 })} m
                          </span>
                        </span>
                      </div>
                    )}
                    {(p.scRatio || p.diameter || p.depth) && (
                      <div className="py-2.5 flex items-center justify-between gap-2">
                        <span className="text-slate-500 dark:text-slate-400">Teknik Özellikler</span>
                        <span className="font-mono text-[11px] font-semibold text-slate-700 dark:text-slate-300 tabular-nums">
                          {[
                            p.scRatio ? `S/Ç ${p.scRatio}` : null,
                            p.diameter ? `Ø${p.diameter} cm` : null,
                            p.depth ? `${p.depth} m` : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 px-5 py-3.5 bg-slate-50/70 dark:bg-white/[0.02] border-t border-slate-100 dark:border-white/[0.07]">
                  <button
                    type="button"
                    onClick={() => onOpenDetail(p.id)}
                    className="flex-1 min-w-[92px] inline-flex items-center justify-center gap-1.5 px-4 py-2.5 min-h-[40px] rounded-2xl text-xs font-bold bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-100 text-white dark:text-[#070812] transition-colors cursor-pointer"
                  >
                    <span>Detay</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      exportProjectPDF(p, dailyRecords, photos, notify, store.maintSettings)
                    }
                    className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 min-h-[40px] rounded-2xl text-xs font-semibold border border-slate-200 dark:border-white/[0.1] bg-white dark:bg-white/[0.06] text-slate-800 dark:text-white hover:bg-slate-50 dark:hover:bg-white/[0.12] transition-colors cursor-pointer"
                  >
                    <FileDown className="w-3.5 h-3.5" />
                    <span>PDF</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleShareCard(p)}
                    title="WhatsApp Görsel Kart (PNG)"
                    className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 min-h-[40px] rounded-2xl text-xs font-semibold border border-slate-200 dark:border-white/[0.1] bg-white dark:bg-white/[0.06] text-slate-800 dark:text-white hover:bg-slate-50 dark:hover:bg-white/[0.12] transition-colors cursor-pointer"
                  >
                    <ImageIcon className="w-3.5 h-3.5 text-[#C8A45D]" />
                    <span>Kart</span>
                  </button>
                  {isAdmin && (
                    <>
                      <button
                        type="button"
                        onClick={() => onEditProject(p)}
                        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 min-h-[40px] rounded-2xl text-xs font-semibold bg-[#3B82F6]/12 hover:bg-[#3B82F6]/20 text-[#2563EB] dark:text-[#60A5FA] transition-colors cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        <span>Düzenle</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteClick(p.id)}
                        className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 min-h-[40px] rounded-2xl text-xs font-semibold transition-colors cursor-pointer ${
                          confirmDeleteId === p.id
                            ? 'bg-rose-600 text-white'
                            : 'bg-rose-500/12 text-rose-600 dark:text-[#FF5C77] hover:bg-rose-500/20'
                        }`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>{confirmDeleteId === p.id ? 'Onayla' : 'Sil'}</span>
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
