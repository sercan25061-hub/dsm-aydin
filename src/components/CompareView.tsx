import React, { useMemo, useState } from 'react';
import { ArrowUpRight, User, Users } from 'lucide-react';
import { DsmStore } from '../hooks/useDsmStore';
import {
  calcCementVariance,
  calcProjectElapsedDays,
  calcOperatorStats,
  getCompletedWells,
  getProjectSiloIn,
  round1,
  TURKISH_MONTHS,
} from '../utils/dsmMath';
import { OperatorPerformance } from './OperatorPerformance';

interface CompareViewProps {
  store: DsmStore;
  onOpenDetail: (pid: number) => void;
}

export const CompareView: React.FC<CompareViewProps> = ({ store, onOpenDetail }) => {
  const { projects, dailyRecords } = store;
  const [opPeriod, setOpPeriod] = useState<string>('all');

  const availableMonths = useMemo(() => {
    const set = new Set<string>();
    dailyRecords.forEach((r) => {
      if (r.wells && r.wellsDate && r.wellsDate.length >= 7) {
        set.add(r.wellsDate.slice(0, 7));
      }
    });
    return Array.from(set).sort().reverse();
  }, [dailyRecords]);

  const operatorSummary = useMemo(
    () =>
      calcOperatorStats(dailyRecords, projects, {
        monthPrefix: opPeriod === 'all' ? '' : `${opPeriod}-`,
      }),
    [dailyRecords, projects, opPeriod]
  );

  const formatPeriodLabel = (ym: string): string => {
    const [y, m] = ym.split('-');
    const mIdx = parseInt(m, 10) - 1;
    if (!y || Number.isNaN(mIdx) || mIdx < 0 || mIdx > 11) return ym;
    return `${TURKISH_MONTHS[mIdx]} ${y}`;
  };

  const rows = useMemo(() => {
    return projects
      .map((p) => {
        const comp = getCompletedWells(p.id, dailyRecords);
        const pct = p.wellCount > 0 ? Math.min(100, Math.round((comp / p.wellCount) * 100)) : 0;
        const elapsed = calcProjectElapsedDays(p, dailyRecords);
        const rate = elapsed > 0 ? +(comp / elapsed).toFixed(1) : 0;
        const siloIn = getProjectSiloIn(p.id, dailyRecords);
        const totalCement = p.totalCement || p.cementPerWell * p.wellCount;
        const cementPct =
          totalCement > 0 ? Math.min(130, Math.round((siloIn / totalCement) * 100)) : 0;
        const variance = calcCementVariance(p.id, projects, dailyRecords);
        return { p, comp, pct, elapsed, rate, siloIn, totalCement, cementPct, variance };
      })
      .sort((a, b) => b.pct - a.pct);
  }, [projects, dailyRecords]);

  const fireSummary = useMemo(() => {
    const totalSiloIn = rows.reduce((s, r) => s + r.siloIn, 0);
    const totalTheoretical = rows.reduce(
      (s, r) => s + (r.variance?.theoreticalUsedKg || 0),
      0
    );
    const completedRows = rows.filter(
      (r) => r.variance && r.variance.isCompleted && r.variance.theoreticalUsedKg > 0
    );
    const compSilo = completedRows.reduce((s, r) => s + r.siloIn, 0);
    const compTheo = completedRows.reduce(
      (s, r) => s + (r.variance?.theoreticalUsedKg || 0),
      0
    );
    const compDiffKg = Math.round(compSilo - compTheo);
    const compDiffPct = compTheo > 0 ? round1((compDiffKg / compTheo) * 100) : null;
    const overBudgetCount = rows.filter((r) => r.variance?.status === 'over').length;

    return {
      totalSiloIn,
      totalTheoretical,
      completedCount: completedRows.length,
      compDiffKg,
      compDiffPct,
      overBudgetCount,
    };
  }, [rows]);

  return (
    <div className="space-y-5">
      <div className="px-0.5">
        <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white">
          Proje Karşılaştırma &amp; Sapma / Fire Analizi
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          Tamamlanma yüzdesi, günlük kuyu hızı ve proje bazlı teorik / gerçekleşen çimento fire oranları
        </p>
      </div>

      <OperatorPerformance
        projects={projects}
        dailyRecords={dailyRecords}
        notify={store.notify}
        theme={store.theme}
        isAdmin={store.isAdmin}
      />

      {rows.length > 0 && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div className="rounded-[22px] p-4 border bg-white/90 dark:bg-white/[0.05] border-slate-200 dark:border-white/[0.08]">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Toplam Gelen Çimento
            </p>
            <p className="font-mono text-2xl font-extrabold text-slate-900 dark:text-white mt-1.5 tabular-nums">
              {(fireSummary.totalSiloIn / 1000).toFixed(1)}
              <span className="text-xs font-semibold text-slate-400 ml-1">ton</span>
            </p>
          </div>
          <div className="rounded-[22px] p-4 border bg-indigo-500/[0.08] dark:bg-indigo-500/[0.12] border-indigo-400/25">
            <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
              Toplam Teorik Tüketim
            </p>
            <p className="font-mono text-2xl font-extrabold text-indigo-600 dark:text-[#6C8CFF] mt-1.5 tabular-nums">
              {(fireSummary.totalTheoretical / 1000).toFixed(1)}
              <span className="text-xs font-semibold opacity-75 ml-1">ton</span>
            </p>
          </div>
          <div className="rounded-[22px] p-4 border bg-emerald-500/[0.08] dark:bg-emerald-500/[0.11] border-emerald-500/25">
            <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
              Biten Projeler Ort. Fire ({fireSummary.completedCount})
            </p>
            <p
              className={`font-mono text-2xl font-extrabold mt-1.5 tabular-nums ${
                fireSummary.compDiffPct === null
                  ? 'text-slate-400'
                  : fireSummary.compDiffPct > 2
                    ? 'text-rose-600 dark:text-[#FF5C77]'
                    : 'text-emerald-600 dark:text-[#10D98B]'
              }`}
            >
              {fireSummary.compDiffPct === null
                ? '—'
                : `${fireSummary.compDiffPct > 0 ? '+' : ''}%${fireSummary.compDiffPct}`}
            </p>
            {fireSummary.compDiffPct !== null && (
              <p className="text-[10px] font-mono text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                {fireSummary.compDiffKg > 0 ? '+' : ''}
                {fireSummary.compDiffKg.toLocaleString('tr-TR')} kg fark
              </p>
            )}
          </div>
          <div className="rounded-[22px] p-4 border bg-rose-500/[0.08] dark:bg-rose-500/[0.11] border-rose-500/25">
            <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
              Fire / Aşım Uyarısı
            </p>
            <p
              className={`font-mono text-2xl font-extrabold mt-1.5 tabular-nums ${
                fireSummary.overBudgetCount > 0
                  ? 'text-rose-600 dark:text-[#FF4D6D]'
                  : 'text-emerald-600 dark:text-[#10D98B]'
              }`}
            >
              {fireSummary.overBudgetCount} proje
            </p>
          </div>
        </div>
      )}

      {!rows.length ? (
        <div className="rounded-[26px] border border-slate-200 dark:border-white/[0.08] bg-white/85 dark:bg-[#101322]/80 p-12 text-center text-xs text-slate-500 dark:text-slate-400">
          Karşılaştırmak için en az bir proje eklenmelidir.
        </div>
      ) : (
        <div className="rounded-[26px] border border-slate-200 dark:border-white/[0.08] bg-white/90 dark:bg-[#101322]/85 backdrop-blur-xl overflow-hidden shadow-sm dark:shadow-[0_12px_36px_rgba(0,0,0,0.35)]">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-100 dark:border-white/[0.08] bg-slate-50/80 dark:bg-white/[0.03] text-slate-500 dark:text-slate-400 text-xs font-semibold">
                  <th className="py-3.5 px-5">Proje / Firma</th>
                  <th className="py-3.5 px-4 text-right">Yapılan / Hedef</th>
                  <th className="py-3.5 px-4 w-44">İlerleme</th>
                  <th className="py-3.5 px-4 text-right">Ort. / Gün</th>
                  <th className="py-3.5 px-4 text-right">Gelen / Hedef</th>
                  <th className="py-3.5 px-4 text-right">Sapma / Fire</th>
                  <th className="py-3.5 px-5 text-right">İşlem</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06] text-xs">
                {rows.map((r) => {
                  const v = r.variance;
                  return (
                    <tr
                      key={r.p.id}
                      className="hover:bg-slate-50 dark:hover:bg-white/[0.03] transition-colors"
                    >
                      <td className="py-3.5 px-5 font-semibold text-slate-900 dark:text-white">
                        <div>{r.p.company}</div>
                        <div className="text-[10px] font-mono font-normal text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                          {r.elapsed} gün · Plan: {r.p.cementPerWell.toLocaleString('tr-TR')} kg/kuyu
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums">
                        <span className="font-bold text-emerald-600 dark:text-[#10D98B]">
                          {r.comp}
                        </span>
                        <span className="text-slate-400"> / {r.p.wellCount}</span>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-2.5">
                          <div className="flex-1 h-2 rounded-full bg-slate-200 dark:bg-white/[0.08] overflow-hidden">
                            <div
                              className={`h-full rounded-full ${
                                r.pct >= 100
                                  ? 'bg-[#10D98B]'
                                  : r.pct >= 60
                                    ? 'bg-[#3B82F6]'
                                    : 'bg-[#FF8A00]'
                              }`}
                              style={{ width: `${r.pct}%` }}
                            />
                          </div>
                          <span className="font-mono text-xs font-bold text-slate-800 dark:text-white tabular-nums w-10 text-right">
                            %{r.pct}
                          </span>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono font-bold text-[#2563EB] dark:text-[#60A5FA] tabular-nums">
                        {r.rate}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums">
                        <span
                          className={
                            r.siloIn > r.totalCement
                              ? 'text-rose-600 dark:text-[#FF5C77] font-bold'
                              : 'text-slate-600 dark:text-slate-300'
                          }
                        >
                          {(r.siloIn / 1000).toFixed(1)}t / {(r.totalCement / 1000).toFixed(1)}t
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums">
                        {!v || v.status === 'no_data' ? (
                          <span className="text-slate-400">—</span>
                        ) : v.status === 'in_stock' ? (
                          <div>
                            <div className="font-bold text-slate-600 dark:text-slate-300">
                              Bütçe İçinde
                            </div>
                            <div className="text-[10px] text-slate-400">
                              Stok: {Math.max(0, Math.round(v.siloStockKg)).toLocaleString('tr-TR')} kg
                            </div>
                          </div>
                        ) : (
                          <div>
                            <div
                              className={`font-bold ${
                                v.status === 'over'
                                  ? 'text-rose-600 dark:text-[#FF5C77]'
                                  : v.status === 'under'
                                    ? 'text-emerald-600 dark:text-[#10D98B]'
                                    : 'text-[#2563EB] dark:text-[#60A5FA]'
                              }`}
                            >
                              {v.variancePct > 0 ? '+' : ''}%{v.variancePct} (
                              {v.varianceKg > 0 ? '+' : ''}
                              {v.varianceKg.toLocaleString('tr-TR')} kg)
                            </div>
                            {v.actualPerWellKg !== null && (
                              <div className="text-[10px] text-slate-500 dark:text-slate-400">
                                Gerçek: {v.actualPerWellKg.toLocaleString('tr-TR')} kg/kuyu
                              </div>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-5 text-right">
                        <button
                          type="button"
                          onClick={() => onOpenDetail(r.p.id)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-slate-100 dark:bg-white/[0.08] text-xs font-semibold text-slate-900 dark:text-white hover:bg-slate-200 dark:hover:bg-white/[0.15] cursor-pointer"
                        >
                          <span>Detay</span>
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Operator Performance Summary (All-Time or Monthly) */}
      {dailyRecords.some((r) => (Number(r.wells) || 0) > 0) && (
        <div className="rounded-[26px] border border-slate-200 dark:border-white/[0.08] bg-white/90 dark:bg-[#101322]/85 backdrop-blur-xl overflow-hidden shadow-sm dark:shadow-[0_12px_36px_rgba(0,0,0,0.35)]">
          <div className="px-5 py-4 border-b border-slate-100 dark:border-white/[0.08] flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                <Users className="w-4 h-4 text-[#3B82F6]" />
                <span>Operatör Performans Özeti</span>
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
                {opPeriod === 'all' ? 'Tüm Projeler' : formatPeriodLabel(opPeriod)} ·{' '}
                {operatorSummary.totalWells.toLocaleString('tr-TR')} kuyu
                {operatorSummary.totalMeters > 0
                  ? ` · ${operatorSummary.totalMeters.toLocaleString('tr-TR', { maximumFractionDigits: 1 })} m`
                  : ''}
              </p>
            </div>

            <div className="flex items-center gap-2">
              <select
                aria-label="Operatör özeti dönemi"
                value={opPeriod}
                onChange={(e) => setOpPeriod(e.target.value)}
                className="px-3.5 py-2 min-h-[38px] rounded-xl border border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-white/[0.06] text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#3B82F6]/60"
              >
                <option value="all" className="text-slate-900 bg-white">
                  Tüm Zamanlar
                </option>
                {availableMonths.map((ym) => (
                  <option key={ym} value={ym} className="text-slate-900 bg-white">
                    {formatPeriodLabel(ym)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {operatorSummary.stats.length === 0 ? (
            <p className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
              Seçili dönemde kuyu üretimi kaydı bulunmuyor.
            </p>
          ) : (
            <>
              {/* Desktop Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-100 dark:border-white/[0.08] bg-slate-50/80 dark:bg-white/[0.03] text-slate-500 dark:text-slate-400 text-xs font-semibold">
                      <th className="py-3 px-5">Operatör</th>
                      <th className="py-3 px-4 text-right">Çalışma Günü</th>
                      <th className="py-3 px-4 text-right">Toplam Kuyu</th>
                      <th className="py-3 px-4 text-right">Toplam Metraj</th>
                      <th className="py-3 px-4 text-right">Günlük Ort.</th>
                      <th className="py-3 px-5 w-44">Üretim Payı</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06] text-xs">
                    {operatorSummary.stats.map((op) => (
                      <tr
                        key={op.operator}
                        className="hover:bg-slate-50 dark:hover:bg-white/[0.03] transition-colors"
                      >
                        <td className="py-3.5 px-5 font-bold text-slate-900 dark:text-white">
                          <span className="inline-flex items-center gap-2">
                            <User
                              className={`w-3.5 h-3.5 ${
                                op.isUnassigned ? 'text-slate-400' : 'text-[#3B82F6]'
                              }`}
                            />
                            <span className={op.isUnassigned ? 'italic text-slate-400 font-medium' : ''}>
                              {op.operator}
                            </span>
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono font-semibold text-slate-700 dark:text-slate-200 tabular-nums">
                          {op.days} gün
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono font-extrabold text-emerald-600 dark:text-[#10D98B] tabular-nums">
                          {op.wells.toLocaleString('tr-TR')} adet
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono font-bold text-slate-700 dark:text-slate-200 tabular-nums">
                          {op.meters > 0
                            ? `${op.meters.toLocaleString('tr-TR', { maximumFractionDigits: 1 })} m`
                            : '—'}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono font-bold text-[#2563EB] dark:text-[#60A5FA] tabular-nums">
                          {op.avgWellsPerDay} kuyu/g
                        </td>
                        <td className="py-3.5 px-5">
                          <div className="flex items-center gap-2.5">
                            <div className="flex-1 h-2 rounded-full bg-slate-200 dark:bg-white/[0.08] overflow-hidden">
                              <div
                                className={`h-full rounded-full ${
                                  op.isUnassigned ? 'bg-slate-400' : 'bg-[#3B82F6]'
                                }`}
                                style={{ width: `${Math.max(4, op.sharePct)}%` }}
                              />
                            </div>
                            <span className="font-mono text-xs font-bold text-slate-700 dark:text-white tabular-nums w-10 text-right">
                              %{op.sharePct}
                            </span>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile Cards */}
              <div className="md:hidden p-4 space-y-2.5">
                {operatorSummary.stats.map((op) => (
                  <div
                    key={op.operator}
                    className="p-3.5 rounded-2xl border border-slate-200/80 dark:border-white/[0.07] bg-slate-50/70 dark:bg-white/[0.025] space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-bold text-xs text-slate-900 dark:text-white min-w-0 truncate">
                        <User
                          className={`w-3.5 h-3.5 shrink-0 ${
                            op.isUnassigned ? 'text-slate-400' : 'text-[#3B82F6]'
                          }`}
                        />
                        <span className={op.isUnassigned ? 'italic text-slate-400 font-medium' : ''}>
                          {op.operator}
                        </span>
                      </span>
                      <span className="font-mono text-xs font-extrabold text-emerald-600 dark:text-[#10D98B] tabular-nums shrink-0">
                        {op.wells.toLocaleString('tr-TR')} kuyu (%{op.sharePct})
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
                        <span className="font-sans text-[10px] text-slate-400 block">Gün</span>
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
                        <span className="font-sans text-[10px] text-slate-400 block">Ort.</span>
                        <strong className="text-[#2563EB] dark:text-[#60A5FA]">
                          {op.avgWellsPerDay} k/g
                        </strong>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
};
