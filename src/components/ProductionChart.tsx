import React, { useMemo, useState } from 'react';
import { BarMode, DailyRecord } from '../types/dsm';
import { fmtDateShort, TURKISH_DAYS_SHORT, TURKISH_MONTHS_SHORT } from '../utils/dsmMath';

interface ProductionChartProps {
  records: DailyRecord[];
}

interface BarPoint {
  shortLabel: string;
  fullLabel: string;
  value: number;
}

const MODES: { id: BarMode; short: string; label: string; title: string; range: string }[] = [
  { id: 'daily', short: 'G', label: 'Günlük', title: 'Günlük Ortalama', range: 'Bu Ay' },
  { id: 'weekly', short: 'H', label: 'Haftalık', title: 'Haftalık Ortalama', range: 'Bu Yıl' },
  { id: 'monthly', short: 'A', label: 'Aylık', title: 'Aylık Ortalama', range: 'Bu Yıl' },
  { id: 'yearly', short: 'Y', label: 'Yıllık', title: 'Yıllık Ortalama', range: 'Tüm Zamanlar' },
];

export const ProductionChart: React.FC<ProductionChartProps> = ({ records }) => {
  const [mode, setMode] = useState<BarMode>('monthly');
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);

  const { points, average, total, rangeLabel } = useMemo(() => {
    const worked = records.filter((r) => r.wellsDate && (Number(r.wells) || 0) > 0);
    const dateMap: Record<string, number> = {};
    worked.forEach((r) => {
      if (r.wellsDate) {
        dateMap[r.wellsDate] = (dateMap[r.wellsDate] || 0) + (Number(r.wells) || 0);
      }
    });

    const now = new Date();
    const thisYear = now.getFullYear();
    const monthPrefix = `${thisYear}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const allDates = Object.keys(dateMap).sort();
    const hasThisYear = allDates.some((d) => d.startsWith(String(thisYear)));
    const targetYear = hasThisYear
      ? thisYear
      : allDates.length
        ? parseInt(allDates[allDates.length - 1].slice(0, 4), 10) || thisYear
        : thisYear;

    let pts: BarPoint[] = [];
    let resolvedRange = MODES.find((m) => m.id === mode)?.range || '';

    if (mode === 'daily') {
      let days = allDates.filter((d) => d.substring(0, 7) === monthPrefix);
      if (!days.length && allDates.length) {
        days = allDates.slice(-14);
        resolvedRange = 'Son Kayıtlar';
      }
      pts = days.map((d) => {
        const dt = new Date(`${d}T00:00:00`);
        return {
          shortLabel: `${dt.getDate()} ${TURKISH_DAYS_SHORT[dt.getDay()]}`,
          fullLabel: fmtDateShort(d),
          value: dateMap[d],
        };
      });
    } else if (mode === 'weekly') {
      const weekMap: Record<string, number> = {};
      allDates
        .filter((d) => d.startsWith(String(targetYear)))
        .forEach((d) => {
          const dt = new Date(`${d}T00:00:00`);
          const jan1 = new Date(targetYear, 0, 1);
          const wk = Math.ceil(((dt.getTime() - jan1.getTime()) / 86400000 + jan1.getDay() + 1) / 7);
          const key = `H${wk}`;
          weekMap[key] = (weekMap[key] || 0) + dateMap[d];
        });
      resolvedRange = targetYear === thisYear ? 'Bu Yıl' : `${targetYear} Yılı`;
      pts = Object.keys(weekMap)
        .sort((a, b) => parseInt(a.slice(1), 10) - parseInt(b.slice(1), 10))
        .map((k) => ({
          shortLabel: k,
          fullLabel: `${k.slice(1)}. Hafta (${targetYear})`,
          value: weekMap[k],
        }));
    } else if (mode === 'monthly') {
      const monthMap: Record<string, number> = {};
      allDates
        .filter((d) => d.startsWith(String(targetYear)))
        .forEach((d) => {
          const key = d.substring(0, 7);
          monthMap[key] = (monthMap[key] || 0) + dateMap[d];
        });
      resolvedRange = targetYear === thisYear ? 'Bu Yıl' : `${targetYear} Yılı`;
      pts = Object.keys(monthMap)
        .sort()
        .map((k) => {
          const mIdx = parseInt(k.split('-')[1], 10) - 1;
          const lbl = TURKISH_MONTHS_SHORT[mIdx] || k;
          return { shortLabel: lbl, fullLabel: `${lbl} ${targetYear}`, value: monthMap[k] };
        });
    } else {
      const yearMap: Record<string, number> = {};
      allDates.forEach((d) => {
        const k = d.substring(0, 4);
        yearMap[k] = (yearMap[k] || 0) + dateMap[d];
      });
      pts = Object.keys(yearMap)
        .sort()
        .map((k) => ({ shortLabel: k, fullLabel: `${k} Yılı`, value: yearMap[k] }));
    }

    const sum = pts.reduce((s, p) => s + p.value, 0);
    const avg = pts.length ? Math.round(sum / pts.length) : 0;
    return { points: pts, average: avg, total: sum, rangeLabel: resolvedRange };
  }, [records, mode]);

  const activeMeta = MODES.find((m) => m.id === mode)!;
  const maxVal = Math.max(...points.map((p) => p.value), 1);
  const selectedPoint = selectedIdx !== null && points[selectedIdx] ? points[selectedIdx] : null;

  return (
    <div className="rounded-[26px] border border-slate-200 dark:border-white/[0.08] bg-white/90 dark:bg-[#101322]/85 backdrop-blur-xl p-5 shadow-sm dark:shadow-[0_12px_40px_rgba(0,0,0,0.4)] space-y-5">
      {/* Top Segmented Pill Control (G | H | A | Y) */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="inline-flex items-center p-1 rounded-full bg-slate-100 dark:bg-white/[0.06] border border-slate-200/80 dark:border-white/[0.07]"
          role="tablist"
          aria-label="Grafik periyodu"
        >
          {MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              role="tab"
              aria-selected={mode === m.id}
              title={m.label}
              onClick={() => {
                setMode(m.id);
                setSelectedIdx(null);
              }}
              className={`min-w-[38px] px-3 py-1.5 text-xs font-bold rounded-full transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                mode === m.id
                  ? 'bg-slate-900 dark:bg-white/[0.16] text-white shadow-xs'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {m.short}
            </button>
          ))}
        </div>

        <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
          Toplam:{' '}
          <strong className="text-slate-900 dark:text-white">
            {total}
          </strong>
        </span>
      </div>

      {/* Apple Health-Style Big Average Readout */}
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500 dark:text-slate-400">
          {activeMeta.title}
        </p>
        <div className="text-4xl sm:text-5xl font-black tracking-tight text-slate-900 dark:text-white tabular-nums mt-1 leading-none">
          {average}
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5">
          {selectedPoint
            ? `${selectedPoint.fullLabel}: ${selectedPoint.value} kuyu`
            : rangeLabel}
        </p>
      </div>

      {/* Vibrant Azure Bar Chart */}
      <div>
        {!points.length ? (
          <div className="h-44 flex items-center justify-center text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-white/[0.1] rounded-2xl">
            Bu dönem için kuyu üretim kaydı bulunmuyor.
          </div>
        ) : (
          <div className="overflow-x-auto pb-1 no-scrollbar">
            <div
              className="relative h-56 flex items-end gap-2 pt-7 pb-7 px-1"
              style={{ minWidth: `${Math.max(points.length * 46, 290)}px` }}
            >
              {/* Horizontal Reference Lines */}
              {[1, 0.5, 0].map((level) => (
                <div
                  key={level}
                  className="absolute left-0 right-0 flex items-center pointer-events-none"
                  style={{ bottom: `${28 + level * 154}px` }}
                >
                  <div className="flex-1 border-t border-slate-200/70 dark:border-white/[0.06]" />
                  <span className="pl-2 font-mono text-[10px] text-slate-400 dark:text-slate-500 tabular-nums w-9 text-right">
                    {Math.round(maxVal * level)}
                  </span>
                </div>
              ))}

              {/* Bars */}
              <div className="relative z-10 flex items-end justify-around flex-1 h-[154px] pr-10 gap-1.5 sm:gap-2">
                {points.map((pt, idx) => {
                  const heightPx = Math.max(10, Math.round((pt.value / maxVal) * 148));
                  const isSelected = selectedIdx === idx;
                  return (
                    <button
                      key={`${pt.fullLabel}-${idx}`}
                      type="button"
                      onClick={() => setSelectedIdx(isSelected ? null : idx)}
                      className="group relative flex flex-col items-center justify-end flex-1 max-w-[44px] h-full focus:outline-none cursor-pointer"
                      title={`${pt.fullLabel}: ${pt.value} kuyu`}
                    >
                      <span
                        className={`font-mono text-[11px] font-bold mb-1.5 tabular-nums transition-colors ${
                          isSelected
                            ? 'text-emerald-600 dark:text-[#10D98B]'
                            : 'text-[#0A7BFF] dark:text-[#2F95FF]'
                        }`}
                      >
                        {pt.value}
                      </span>
                      <div
                        className={`w-full max-w-[28px] rounded-t-md transition-all duration-200 ${
                          isSelected
                            ? 'bg-gradient-to-t from-emerald-500 to-[#10D98B] shadow-[0_0_16px_rgba(16,217,139,0.4)]'
                            : 'bg-gradient-to-t from-[#0A6CFF] to-[#2494FF] group-hover:brightness-110'
                        }`}
                        style={{ height: `${heightPx}px` }}
                      />
                      <span
                        className={`absolute -bottom-6 text-[11px] font-medium whitespace-nowrap transition-colors ${
                          isSelected
                            ? 'text-slate-900 dark:text-white font-bold'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {pt.shortLabel}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
