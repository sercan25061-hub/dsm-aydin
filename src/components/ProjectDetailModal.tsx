import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  CalendarClock,
  Camera,
  FileDown,
  Gauge,
  Link2,
  MapPin,
  Share2,
  Timer,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import { DsmStore } from '../hooks/useDsmStore';
import { ReportModalMode } from './Modals';
import {
  buildSilobasOrderWhatsAppText,
  calcCementVariance,
  calcDsmTechnicalMetrics,
  calcProjectElapsedDays,
  calcProjectETA,
  calcSiloOrderForecast,
  calcSlurryMix,
  fmtDate,
  formatDurationMinSec,
  formatProjectLocation,
  getCompletedWells,
  getInjectionDownPct,
  getMinutesPerWell,
  getProjectSiloIn,
  round1,
} from '../utils/dsmMath';
import { exportProjectPDF } from '../utils/pdfExport';

interface ProjectDetailModalProps {
  projectId: number | null;
  store: DsmStore;
  onClose: () => void;
  onOpenReport: (pid: number, mode?: ReportModalMode, downPct?: number) => void;
  onOpenTimer?: (pid: number, downPct?: number) => void;
}

export const ProjectDetailModal: React.FC<ProjectDetailModalProps> = ({
  projectId,
  store,
  onClose,
  onOpenReport,
  onOpenTimer,
}) => {
  const [lightboxSrc, setLightboxSrc] = useState<string | null>(null);
  const defaultDownPct = getInjectionDownPct(store.maintSettings);
  const [splitDownPct, setSplitDownPct] = useState<number>(defaultDownPct);

  useEffect(() => {
    setSplitDownPct(defaultDownPct);
  }, [defaultDownPct, projectId]);

  if (!projectId) return null;

  const project = store.projects.find((p) => p.id === projectId);
  if (!project) return null;

  const comp = getCompletedWells(project.id, store.dailyRecords);
  const rem = Math.max(0, project.wellCount - comp);
  const elapsed = calcProjectElapsedDays(project, store.dailyRecords);
  const recs = store.dailyRecords.filter((r) => r.projectId === project.id);
  const usedCement = getProjectSiloIn(project.id, store.dailyRecords);
  const totalCement =
    project.totalCement || (project.cementPerWell || 0) * (project.wellCount || 0);
  const remCement = Math.max(0, totalCement - usedCement);
  const overflow = usedCement > totalCement;
  const overflowAmt = overflow ? usedCement - totalCement : 0;
  const cementPct = Math.min(100, Math.round((usedCement / Math.max(1, totalCement)) * 100));
  const eta = calcProjectETA(project.id, store.projects, store.dailyRecords, store.maintSettings);
  const siloForecast = calcSiloOrderForecast(
    project.id,
    store.projects,
    store.dailyRecords,
    store.maintSettings
  );
  const cementVariance = calcCementVariance(project.id, store.projects, store.dailyRecords);
  const wellMins = round1(getMinutesPerWell(project.id, store.projects, store.maintSettings));
  const wellSlurry = calcSlurryMix(project.cementPerWell || 0, project.scRatio);
  const totalProjectSlurryM3 = round1((wellSlurry.totalLiters * (project.wellCount || 0)) / 1000);
  const techMetrics = calcDsmTechnicalMetrics({
    diameterCm: parseFloat(String(project.diameter || '').replace(',', '.')) || 0,
    depthM: parseFloat(String(project.depth || '').replace(',', '.')) || 0,
    cementPerWellKg: project.cementPerWell || 0,
    wellCount: project.wellCount || 0,
    scRatio: project.scRatio,
    maint: store.maintSettings,
    downPctOverride: splitDownPct,
  });

  const wellRecs = recs
    .filter((r) => r.wells && r.wellsDate)
    .slice()
    .sort((a, b) => (b.wellsDate || '').localeCompare(a.wellsDate || '') || b.id - a.id);
  const cementRecs = recs
    .filter((r) => r.siloCement && r.siloDate)
    .slice()
    .sort((a, b) => (b.siloDate || '').localeCompare(a.siloDate || '') || b.id - a.id);
  const projPhotos = store.photos[project.id] || [];

  return (
    <div className="fixed inset-0 z-50 dsm-ambient-bg overflow-y-auto overscroll-y-contain">
      {/* Frosted Top Navigation */}
      <div className="sticky top-0 z-20 bg-white/80 dark:bg-[#070812]/80 backdrop-blur-xl border-b border-slate-200/80 dark:border-white/[0.07] pt-[env(safe-area-inset-top)]">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[38px] rounded-full text-xs font-semibold bg-slate-100 hover:bg-slate-200 dark:bg-white/[0.07] dark:hover:bg-white/[0.13] border border-slate-200 dark:border-white/[0.1] text-slate-800 dark:text-slate-100 transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Geri Dön</span>
          </button>

          <div className="flex items-center gap-2">
            {store.isAdmin && (
              <button
                type="button"
                onClick={() => {
                  const url = `${window.location.origin}${window.location.pathname}?proje=${project.id}`;
                  if (navigator.clipboard?.writeText) {
                    navigator.clipboard
                      .writeText(url)
                      .then(() => store.notify('Müşteri takip linki kopyalandı'))
                      .catch(() => store.notify(url));
                  } else {
                    store.notify(url);
                  }
                }}
                title="Müşteri Proje Takip Linkini Kopyala"
                className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-full text-xs font-semibold bg-indigo-500/10 hover:bg-indigo-500/20 border border-indigo-500/30 text-indigo-700 dark:text-indigo-300 transition-colors cursor-pointer"
              >
                <Link2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Müşteri Linki</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onOpenReport(project.id)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] rounded-full text-xs font-semibold bg-slate-100 hover:bg-slate-200 dark:bg-white/[0.07] dark:hover:bg-white/[0.13] border border-slate-200 dark:border-white/[0.1] text-slate-800 dark:text-slate-100 transition-colors cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5 text-[#3B82F6]" />
              <span>Paylaş</span>
            </button>
            <button
              type="button"
              onClick={() =>
                exportProjectPDF(
                  project,
                  store.dailyRecords,
                  store.photos,
                  store.notify,
                  store.maintSettings,
                  splitDownPct
                )
              }
              className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[38px] rounded-full text-xs font-bold bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-100 text-white dark:text-[#070812] transition-colors cursor-pointer"
            >
              <FileDown className="w-3.5 h-3.5" />
              <span>PDF İndir</span>
            </button>
          </div>
        </div>
      </div>

      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-5 pb-20 space-y-5">
        {/* Project Title */}
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight">
            {project.company}
          </h1>
          {formatProjectLocation(project, { includeCityDistrict: true }) && (
            <p className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-[#9B7732] dark:text-[#E2C37B] mt-1">
              <MapPin className="w-3.5 h-3.5 shrink-0" />
              <span>{formatProjectLocation(project, { includeCityDistrict: true })}</span>
            </p>
          )}
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
            Başlangıç: {fmtDate(project.date)} · ~{wellMins} dk/kuyu
          </p>
        </div>

        {/* 2x2 Tinted Translucent Stat Cards (Matching IMG_7285) */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
          <div className="rounded-[22px] p-4 border bg-emerald-500/[0.08] dark:bg-emerald-500/[0.11] border-emerald-500/25">
            <p className="text-xs font-medium text-slate-600 dark:text-slate-300">Yapılan Kuyu</p>
            <p className="font-mono text-3xl sm:text-4xl font-extrabold text-emerald-600 dark:text-[#10D98B] mt-2 tabular-nums leading-none">
              {comp}
            </p>
          </div>
          <div className="rounded-[22px] p-4 border bg-rose-500/[0.08] dark:bg-rose-500/[0.11] border-rose-500/25">
            <p className="text-xs font-medium text-slate-600 dark:text-slate-300">Kalan</p>
            <p className="font-mono text-3xl sm:text-4xl font-extrabold text-rose-600 dark:text-[#FF4D6D] mt-2 tabular-nums leading-none">
              {rem}
            </p>
          </div>
          <div className="rounded-[22px] p-4 border bg-indigo-500/[0.08] dark:bg-indigo-500/[0.13] border-indigo-400/30">
            <p className="text-xs font-medium text-slate-600 dark:text-slate-300">Hedef</p>
            <p className="font-mono text-3xl sm:text-4xl font-extrabold text-indigo-600 dark:text-[#6C8CFF] mt-2 tabular-nums leading-none">
              {project.wellCount}
            </p>
          </div>
          <div className="rounded-[22px] p-4 border bg-white/85 dark:bg-white/[0.05] border-slate-200 dark:border-white/[0.09]">
            <p className="text-xs font-medium text-slate-600 dark:text-slate-300">Geçen</p>
            <p className="font-mono text-3xl sm:text-4xl font-extrabold text-slate-900 dark:text-white mt-2 tabular-nums leading-none">
              {elapsed}
              <span className="text-xs font-semibold text-slate-400 ml-1">gün</span>
            </p>
          </div>
        </div>

        {/* Cement Per Well + Technical Specs Row (Matching IMG_7285) */}
        <div className="space-y-2.5">
          <p className="text-xs font-semibold uppercase tracking-[0.08em] text-slate-500 dark:text-slate-400 px-0.5 font-mono tabular-nums">
            Kuyu Başına {project.cementPerWell.toLocaleString('tr-TR')} kg Çimento
          </p>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {(project.scRatio || project.diameter || project.depth) && (
              <div className="rounded-[22px] border border-slate-200 dark:border-white/[0.08] bg-white/90 dark:bg-[#101322]/85 p-4 grid grid-cols-3 divide-x divide-slate-200 dark:divide-white/[0.08]">
                <div className="pr-3">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    S/Ç Oranı
                  </p>
                  <p className="font-mono text-base font-bold text-slate-900 dark:text-white mt-1">
                    {project.scRatio || '—'}
                  </p>
                </div>
                <div className="px-3">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Kolon Çapı
                  </p>
                  <p className="font-mono text-base font-bold text-slate-900 dark:text-white mt-1">
                    {project.diameter ? `${project.diameter} cm` : '—'}
                  </p>
                </div>
                <div className="pl-3">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Derinlik
                  </p>
                  <p className="font-mono text-base font-bold text-slate-900 dark:text-white mt-1">
                    {project.depth ? `${project.depth} m` : '—'}
                  </p>
                </div>
              </div>
            )}

            {eta && (
              <div className="rounded-[22px] border border-slate-200 dark:border-white/[0.08] bg-white/90 dark:bg-[#101322]/85 p-4 flex items-start sm:items-center justify-between gap-4">
                <div className="flex items-start gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-2xl bg-[#3B82F6]/15 text-[#2563EB] dark:text-[#60A5FA] flex items-center justify-center shrink-0">
                    <CalendarClock className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-900 dark:text-white">
                      {eta.done ? 'Tüm kuyular tamamlandı' : `Tahmini Bitiş: ${eta.dateText}`}
                    </p>
                    {!eta.done && (
                      <>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
                          Pompa hedefi: {String(eta.avgPerDay).replace('.', ',')} kuyu/gün
                          {eta.kgPerHour ? ` · ${eta.kgPerHour.toLocaleString('tr-TR')} kg/sa` : ''}
                        </p>
                        {eta.fieldDaysLeft !== undefined &&
                          eta.fieldDateText &&
                          eta.fieldAvgPerDay !== undefined && (
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
                              Saha temposuyla ({String(eta.fieldAvgPerDay).replace('.', ',')} kuyu/gün):{' '}
                              <strong className="text-slate-700 dark:text-slate-200">
                                ~{eta.fieldDaysLeft} iş günü · {eta.fieldDateText}
                              </strong>
                            </p>
                          )}
                      </>
                    )}
                  </div>
                </div>
                {!eta.done && (
                  <span className="font-mono text-xs font-bold text-[#2563EB] dark:text-[#60A5FA] tabular-nums shrink-0">
                    ~{eta.daysLeft} iş günü
                  </span>
                )}
              </div>
            )}
          </div>

          {project.cementPerWell > 0 && (
            <div className="rounded-[22px] border border-slate-200 dark:border-white/[0.08] bg-white/90 dark:bg-[#101322]/85 p-4 grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Kuyu Başı Su
                </p>
                <p className="font-mono text-sm font-bold text-slate-900 dark:text-white mt-1 tabular-nums">
                  {wellSlurry.waterKg.toLocaleString('tr-TR')} kg
                </p>
              </div>
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-cyan-700 dark:text-cyan-400">
                  Kuyu Başı Şerbet
                </p>
                <p className="font-mono text-sm font-bold text-cyan-700 dark:text-cyan-300 mt-1 tabular-nums">
                  {wellSlurry.totalLiters.toLocaleString('tr-TR')} L
                </p>
              </div>
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Şerbet Yoğunluğu
                </p>
                <p className="font-mono text-sm font-bold text-slate-900 dark:text-white mt-1 tabular-nums">
                  {wellSlurry.densityKgPerL.toFixed(2).replace('.', ',')} kg/L
                </p>
              </div>
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Proje Şerbeti
                </p>
                <p className="font-mono text-sm font-bold text-[#2563EB] dark:text-[#60A5FA] mt-1 tabular-nums">
                  {totalProjectSlurryM3.toLocaleString('tr-TR')} m³
                </p>
              </div>
            </div>
          )}

          {/* DSM Geotechnical Technical Specs: Volume, Dosage, Operator Speed & BRN */}
          {techMetrics && (
            <div className="rounded-[24px] border border-slate-200 dark:border-white/[0.08] bg-white/90 dark:bg-[#101322]/85 p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-xl bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                    <Activity className="w-4 h-4" />
                  </div>
                  <div>
                    <h2 className="text-xs font-bold uppercase tracking-wider text-slate-900 dark:text-white">
                      DSM Teknik &amp; Karışım Özeti
                    </h2>
                    <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                      Ø{techMetrics.diameterCm} cm × {techMetrics.depthM} m · {techMetrics.effectiveLiterPerMin} L/dk
                    </p>
                  </div>
                </div>

                <span
                  className={`px-2.5 py-1 rounded-full text-[11px] font-mono font-bold tabular-nums border ${
                    techMetrics.brnStatus === 'good'
                      ? 'bg-emerald-500/12 text-emerald-700 dark:text-[#10D98B] border-emerald-500/25'
                      : techMetrics.brnStatus === 'borderline'
                        ? 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/25'
                        : 'bg-rose-500/12 text-rose-700 dark:text-[#FF5C77] border-rose-500/25'
                  }`}
                >
                  BRN {techMetrics.brn} devir/m · {techMetrics.brnLabel}
                </span>
              </div>

              {/* 1. Column Volume, Dosage & Per-Meter */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="p-3 rounded-2xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/[0.07]">
                  <p className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                    Kolon Hacmi
                  </p>
                  <p className="font-mono text-sm font-extrabold text-slate-900 dark:text-white mt-0.5 tabular-nums">
                    {techMetrics.columnVolumeM3.toFixed(2).replace('.', ',')} m³
                  </p>
                  <p className="text-[10px] font-mono text-slate-400 dark:text-slate-500 mt-0.5 tabular-nums">
                    Toplam: {techMetrics.totalVolumeM3.toLocaleString('tr-TR')} m³
                  </p>
                </div>

                <div className="p-3 rounded-2xl bg-indigo-500/[0.07] dark:bg-indigo-500/[0.11] border border-indigo-500/25">
                  <p className="text-[10px] font-medium text-indigo-700 dark:text-indigo-300">
                    Çimento Dozajı
                  </p>
                  <p className="font-mono text-sm font-extrabold text-indigo-700 dark:text-indigo-300 mt-0.5 tabular-nums">
                    {techMetrics.cementDosageKgPerM3.toLocaleString('tr-TR')} kg/m³
                  </p>
                  <p className="text-[10px] font-mono text-indigo-700/70 dark:text-indigo-300/75 mt-0.5 tabular-nums">
                    Hacim Oranı: %{techMetrics.binderVolumeRatioPct}
                  </p>
                </div>

                <div className="p-3 rounded-2xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/[0.07]">
                  <p className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                    Metre Başı Çimento
                  </p>
                  <p className="font-mono text-sm font-extrabold text-slate-900 dark:text-white mt-0.5 tabular-nums">
                    {techMetrics.cementPerMeterKg.toLocaleString('tr-TR')} kg/m
                  </p>
                  <p className="text-[10px] font-mono text-slate-400 dark:text-slate-500 mt-0.5 tabular-nums">
                    {techMetrics.effectiveKgPerMin} kg/dk hızla
                  </p>
                </div>

                <div className="p-3 rounded-2xl bg-cyan-500/[0.07] dark:bg-cyan-500/[0.1] border border-cyan-500/25">
                  <p className="text-[10px] font-medium text-cyan-700 dark:text-cyan-300">
                    Metre Başı Şerbet
                  </p>
                  <p className="font-mono text-sm font-extrabold text-cyan-700 dark:text-cyan-300 mt-0.5 tabular-nums">
                    {techMetrics.slurryPerMeterL.toLocaleString('tr-TR')} L/m
                  </p>
                  <p className="text-[10px] font-mono text-cyan-700/70 dark:text-cyan-300/75 mt-0.5 tabular-nums">
                    Toplam {techMetrics.totalSecPerMeter} sn/m
                  </p>
                </div>
              </div>

              {/* 2. Operator Penetration / Withdrawal Speed Guide */}
              <div className="pt-3 border-t border-slate-100 dark:border-white/[0.07] space-y-2.5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <p className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                    Operatör İniş / Çıkış Hızı Kılavuzu
                  </p>
                  <div className="grid grid-cols-4 sm:grid-cols-7 gap-1">
                    {([30, 40, 50, 60, 70, 100, 0] as const).map((pct) => (
                      <button
                        key={pct}
                        type="button"
                        onClick={() => setSplitDownPct(pct)}
                        className={`px-2 py-1.5 rounded-lg text-[10px] font-mono font-bold transition-colors cursor-pointer ${
                          splitDownPct === pct
                            ? 'bg-[#3B82F6] text-white'
                            : 'bg-slate-100 dark:bg-white/[0.06] text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-white/[0.12]'
                        }`}
                      >
                        {pct}/{100 - pct}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div className="p-3 rounded-2xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/[0.07]">
                    <p className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                      İniş Hızı (%{techMetrics.downPct} enjeksiyon)
                    </p>
                    <p className="font-mono text-sm font-extrabold text-slate-900 dark:text-white mt-0.5 tabular-nums">
                      {techMetrics.downSpeedMPerMin !== null
                        ? `${techMetrics.downSpeedMPerMin.toFixed(2).replace('.', ',')} m/dk`
                        : 'Enjeksiyonsuz'}
                    </p>
                    <p className="text-[10px] font-mono text-[#2563EB] dark:text-[#60A5FA] mt-0.5 tabular-nums">
                      {techMetrics.downSecPerMeter !== null
                        ? `1 m ≈ ${techMetrics.downSecPerMeter} sn`
                        : 'Serbest iniş'}
                    </p>
                    {techMetrics.downTotalSec !== null && (
                      <p className="text-[11px] font-mono font-bold text-slate-800 dark:text-slate-100 mt-1.5 pt-1.5 border-t border-slate-200/70 dark:border-white/[0.07] tabular-nums">
                        Toplam İniş: {formatDurationMinSec(techMetrics.downTotalSec)}
                      </p>
                    )}
                  </div>

                  <div className="p-3 rounded-2xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/[0.07]">
                    <p className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                      Çıkış Hızı (%{techMetrics.upPct} enjeksiyon)
                    </p>
                    <p className="font-mono text-sm font-extrabold text-slate-900 dark:text-white mt-0.5 tabular-nums">
                      {techMetrics.upSpeedMPerMin !== null
                        ? `${techMetrics.upSpeedMPerMin.toFixed(2).replace('.', ',')} m/dk`
                        : 'Enjeksiyonsuz'}
                    </p>
                    <p className="text-[10px] font-mono text-emerald-600 dark:text-[#10D98B] mt-0.5 tabular-nums">
                      {techMetrics.upSecPerMeter !== null
                        ? `1 m ≈ ${techMetrics.upSecPerMeter} sn`
                        : 'Karıştırma çıkışı'}
                    </p>
                    {techMetrics.upTotalSec !== null && (
                      <p className="text-[11px] font-mono font-bold text-slate-800 dark:text-slate-100 mt-1.5 pt-1.5 border-t border-slate-200/70 dark:border-white/[0.07] tabular-nums">
                        Toplam Çıkış: {formatDurationMinSec(techMetrics.upTotalSec)}
                      </p>
                    )}
                  </div>
                </div>

                {/* Separate Total Well Duration Bar */}
                <div className="px-3.5 py-2.5 rounded-2xl bg-[#3B82F6]/[0.08] dark:bg-[#3B82F6]/[0.12] border border-[#3B82F6]/25 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                    Toplam Süre ({techMetrics.depthM} m İniş + Çıkış)
                  </span>
                  <span className="font-mono text-xs sm:text-sm font-extrabold text-[#2563EB] dark:text-[#60A5FA] tabular-nums">
                    {formatDurationMinSec(techMetrics.totalWellSec)}{' '}
                    <span className="text-[11px] font-semibold opacity-80">
                      ({techMetrics.totalWellMin} dk · {techMetrics.totalSecPerMeter} sn/m)
                    </span>
                  </span>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-1">
                  <p className="text-[10px] font-mono text-slate-400 dark:text-slate-500 tabular-nums">
                    BRN (T = ΣM × N × dk/m): {techMetrics.bladeCount} kanat × {techMetrics.rpm} RPM ×{' '}
                    {techMetrics.totalMinPerMeter.toFixed(2).replace('.', ',')} dk/m ={' '}
                    <strong className="text-slate-600 dark:text-slate-300">
                      {techMetrics.brn} devir/m
                    </strong>{' '}
                    (Değişim sekmesinden kalibre edilir)
                  </p>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {onOpenTimer && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenTimer(project.id, splitDownPct);
                        }}
                        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[38px] rounded-full text-xs font-bold bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-700 dark:text-[#10D98B] transition-colors cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <Timer className="w-3.5 h-3.5" />
                        <span>Canlı Kronometre</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onOpenReport(project.id, 'operator', splitDownPct)}
                      className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[38px] rounded-full text-xs font-bold bg-[#C8A45D]/15 hover:bg-[#C8A45D]/25 border border-[#C8A45D]/40 text-[#9B7732] dark:text-[#E2C37B] transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Gauge className="w-3.5 h-3.5" />
                      <span>Operatör Kartı (PNG)</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Overflow Alert Banner */}
        {overflow && (
          <div className="rounded-[22px] border border-rose-500/30 bg-rose-500/[0.09] dark:bg-rose-500/[0.12] px-4 py-3.5 flex items-center gap-3">
            <div className="w-8 h-8 rounded-full bg-rose-500/20 text-rose-500 dark:text-[#FF5C77] flex items-center justify-center shrink-0">
              <AlertTriangle className="w-4 h-4" />
            </div>
            <div>
              <p className="text-xs font-bold text-rose-700 dark:text-[#FF5C77]">
                Çimento Limiti Aşıldı!
              </p>
              <p className="text-xs text-rose-700/80 dark:text-rose-200/80 mt-0.5 font-mono tabular-nums">
                Proje limitinin {overflowAmt.toLocaleString('tr-TR')} kg üzerinde çimento kullanıldı.
              </p>
            </div>
          </div>
        )}

        {/* Cement Summary + Variance + Silobas Order Card */}
        <div className="rounded-[26px] border border-slate-200 dark:border-white/[0.08] bg-white/90 dark:bg-[#101322]/85 backdrop-blur-xl p-5 space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                {overflow ? 'Limit Fazlası Çimento' : 'Kalan Çimento'}
              </p>
              <p
                className={`font-mono text-3xl font-extrabold mt-1 tabular-nums ${
                  overflow
                    ? 'text-rose-600 dark:text-[#FF4D6D]'
                    : 'text-emerald-600 dark:text-[#10D98B]'
                }`}
              >
                {(overflow ? overflowAmt : remCement).toLocaleString('tr-TR')}{' '}
                <span className="text-sm font-semibold opacity-85">
                  kg{overflow ? ' fazla' : ''}
                </span>
              </p>
            </div>
            <div className="text-right font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              <div>Gelen: {usedCement.toLocaleString('tr-TR')} kg</div>
              <div>Toplam: {totalCement.toLocaleString('tr-TR')} kg</div>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-white/[0.08] overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  overflow
                    ? 'bg-gradient-to-r from-rose-500 to-[#FF4D6D]'
                    : 'bg-gradient-to-r from-[#2563EB] to-[#10D98B]'
                }`}
                style={{ width: `${cementPct}%` }}
              />
            </div>
            <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
              %{cementPct} çimento girişi
            </p>
          </div>

          {cementVariance && cementVariance.status !== 'no_data' && (
            <div className="pt-4 border-t border-slate-100 dark:border-white/[0.07] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-bold text-slate-900 dark:text-white">
                  Çimento Sapma / Fire Analizi
                </p>
                <span
                  className={`font-mono text-xs font-bold tabular-nums ${
                    cementVariance.status === 'over'
                      ? 'text-rose-600 dark:text-[#FF5C77]'
                      : cementVariance.status === 'under'
                        ? 'text-emerald-600 dark:text-[#10D98B]'
                        : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {cementVariance.statusLabel}
                  {cementVariance.status !== 'in_stock' &&
                    ` · ${cementVariance.variancePct > 0 ? '+' : ''}%${cementVariance.variancePct}`}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="p-3 rounded-2xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/[0.07]">
                  <p className="text-[10px] text-slate-500 dark:text-slate-400">Teorik Tüketim</p>
                  <p className="font-mono text-xs font-bold text-slate-900 dark:text-white mt-0.5 tabular-nums">
                    {cementVariance.theoreticalUsedKg.toLocaleString('tr-TR')} kg
                  </p>
                </div>
                <div className="p-3 rounded-2xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/[0.07]">
                  <p className="text-[10px] text-slate-500 dark:text-slate-400">Gelen Silobas</p>
                  <p className="font-mono text-xs font-bold text-slate-900 dark:text-white mt-0.5 tabular-nums">
                    {cementVariance.siloInKg.toLocaleString('tr-TR')} kg
                  </p>
                </div>
                <div className="p-3 rounded-2xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/[0.07]">
                  <p className="text-[10px] text-slate-500 dark:text-slate-400">Sapma / Fire</p>
                  <p
                    className={`font-mono text-xs font-bold mt-0.5 tabular-nums ${
                      cementVariance.status === 'over'
                        ? 'text-rose-600 dark:text-[#FF5C77]'
                        : cementVariance.status === 'under'
                          ? 'text-emerald-600 dark:text-[#10D98B]'
                          : 'text-slate-900 dark:text-white'
                    }`}
                  >
                    {cementVariance.status === 'in_stock'
                      ? 'Limit İçinde'
                      : `${cementVariance.varianceKg > 0 ? '+' : ''}${cementVariance.varianceKg.toLocaleString('tr-TR')} kg`}
                  </p>
                </div>
                <div className="p-3 rounded-2xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/[0.07]">
                  <p className="text-[10px] text-slate-500 dark:text-slate-400">
                    Gerçek / Planlanan
                  </p>
                  <p className="font-mono text-xs font-bold text-[#2563EB] dark:text-[#60A5FA] mt-0.5 tabular-nums">
                    {cementVariance.actualPerWellKg !== null
                      ? `${cementVariance.actualPerWellKg.toLocaleString('tr-TR')} / ${cementVariance.plannedPerWellKg.toLocaleString('tr-TR')} kg`
                      : `Plan: ${cementVariance.plannedPerWellKg.toLocaleString('tr-TR')} kg/kuyu`}
                  </p>
                </div>
              </div>

              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {cementVariance.summaryText}
              </p>
            </div>
          )}

          {siloForecast && (
            <div className="pt-4 border-t border-slate-100 dark:border-white/[0.07] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <Truck
                  className={`w-4 h-4 shrink-0 mt-0.5 ${
                    siloForecast.severity === 'urgent'
                      ? 'text-rose-600 dark:text-[#FF5C77]'
                      : siloForecast.severity === 'soon'
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-emerald-600 dark:text-[#10D98B]'
                  }`}
                />
                <div>
                  <p className="text-xs font-bold text-slate-900 dark:text-white">
                    {siloForecast.headline}
                  </p>
                  {siloForecast.severity !== 'done' && (
                    <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                      Bitiş:{' '}
                      <strong className="text-slate-900 dark:text-white">
                        {siloForecast.depletionText}
                      </strong>
                      {' · '}Sipariş:{' '}
                      <strong className="text-slate-900 dark:text-white">
                        {siloForecast.orderTimingText}
                      </strong>
                      {siloForecast.isFinalPartialSilobas && (
                        <>
                          {' · '}Son Silobas:{' '}
                          <strong className="text-amber-600 dark:text-amber-300">
                            {siloForecast.recommendedKg.toLocaleString('tr-TR')} kg
                          </strong>
                        </>
                      )}
                    </p>
                  )}
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                    {siloForecast.detail}
                  </p>
                </div>
              </div>
              {siloForecast.recommendedKg > 0 && (
                <a
                  href={`https://wa.me/?text=${encodeURIComponent(
                    buildSilobasOrderWhatsAppText(project, siloForecast)
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-full text-xs font-bold bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-100 text-white dark:text-[#070812] whitespace-nowrap shrink-0 transition-colors"
                >
                  <Truck className="w-3.5 h-3.5" />
                  <span>Silobas Sipariş Et</span>
                </a>
              )}
            </div>
          )}
        </div>

        {/* Well & Cement History Lists */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="rounded-[26px] border border-slate-200 dark:border-white/[0.08] bg-white/90 dark:bg-[#101322]/85 overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-100 dark:border-white/[0.07] flex items-center justify-between">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-900 dark:text-white">
                Kuyu Kayıtları
              </h2>
              <span className="font-mono text-xs font-semibold text-emerald-600 dark:text-[#10D98B] tabular-nums">
                {wellRecs.length} kayıt
              </span>
            </div>
            {!wellRecs.length ? (
              <p className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                Henüz kuyu kaydı yok.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-white/[0.06] max-h-80 overflow-y-auto">
                {wellRecs.map((r) => (
                  <div
                    key={r.id}
                    className="px-5 py-3 flex items-center justify-between text-xs"
                  >
                    <span className="font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                      {fmtDate(r.wellsDate)}
                    </span>
                    <span className="font-mono font-bold text-emerald-600 dark:text-[#10D98B] tabular-nums">
                      {r.wells} adet
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-[26px] border border-slate-200 dark:border-white/[0.08] bg-white/90 dark:bg-[#101322]/85 overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-100 dark:border-white/[0.07] flex items-center justify-between">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-900 dark:text-white">
                Silobas / Çimento Kayıtları
              </h2>
              <span className="font-mono text-xs font-semibold text-[#2563EB] dark:text-[#60A5FA] tabular-nums">
                {cementRecs.length} kayıt
              </span>
            </div>
            {!cementRecs.length ? (
              <p className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                Henüz çimento kaydı yok.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-white/[0.06] max-h-80 overflow-y-auto">
                {cementRecs.map((r) => (
                  <div
                    key={r.id}
                    className="px-5 py-3 flex items-center justify-between text-xs"
                  >
                    <span className="font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                      {fmtDate(r.siloDate)}
                    </span>
                    <span className="font-mono font-bold text-[#2563EB] dark:text-[#60A5FA] tabular-nums">
                      {(r.siloCement || 0).toLocaleString('tr-TR')} kg
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Field Photos */}
        <div className="rounded-[26px] border border-slate-200 dark:border-white/[0.08] bg-white/90 dark:bg-[#101322]/85 p-5">
          <div className="flex items-center justify-between mb-3.5">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-900 dark:text-white">
              Saha Fotoğrafları ({projPhotos.length})
            </h2>
            {store.isAdmin && (
              <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-bold bg-slate-900 dark:bg-white text-white dark:text-[#070812] transition-colors cursor-pointer">
                <Camera className="w-3.5 h-3.5" />
                <span>Fotoğraf Ekle</span>
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files && e.target.files.length) {
                      store.addProjectPhotos(project.id, e.target.files);
                      e.target.value = '';
                    }
                  }}
                />
              </label>
            )}
          </div>

          {!projPhotos.length ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-8 text-center border border-dashed border-slate-200 dark:border-white/[0.1] rounded-2xl">
              Bu projeye henüz saha fotoğrafı eklenmedi.
            </p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
              {projPhotos.map((photo, idx) => (
                <div
                  key={`${photo.date}-${idx}`}
                  className="relative aspect-square rounded-2xl overflow-hidden border border-slate-200 dark:border-white/[0.1] group"
                >
                  <img
                    src={photo.data}
                    alt={photo.name || `Saha fotoğrafı ${idx + 1}`}
                    referrerPolicy="no-referrer"
                    onClick={() => setLightboxSrc(photo.data)}
                    className="w-full h-full object-cover cursor-pointer group-hover:scale-105 transition-transform duration-200"
                  />
                  {store.isAdmin && (
                    <button
                      type="button"
                      onClick={() => store.deleteProjectPhoto(project.id, idx)}
                      aria-label="Fotoğrafı sil"
                      className="absolute top-2 right-2 w-8 h-8 rounded-full bg-black/70 text-white flex items-center justify-center hover:bg-rose-600 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {lightboxSrc && (
        <div
          className="fixed inset-0 z-[70] bg-black/92 backdrop-blur-md flex items-center justify-center p-4"
          onClick={() => setLightboxSrc(null)}
        >
          <img
            src={lightboxSrc}
            alt="Büyütülmüş saha fotoğrafı"
            referrerPolicy="no-referrer"
            className="max-w-full max-h-[88vh] object-contain rounded-2xl"
            onClick={(e) => e.stopPropagation()}
          />
          <button
            type="button"
            onClick={() => setLightboxSrc(null)}
            aria-label="Kapat"
            className="absolute top-5 right-5 w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      )}
    </div>
  );
};
