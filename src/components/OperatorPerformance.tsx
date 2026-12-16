import React, { useMemo } from 'react';
import { DailyRecord, Project, ThemeMode } from '../types/dsm';
import { exportCsv } from '../utils/csvExport';
import { todayISO } from '../utils/dsmMath';

interface OperatorPerformanceProps {
  projects: Project[];
  dailyRecords: DailyRecord[];
  notify: (msg: string) => void;
  theme: ThemeMode;
  isAdmin: boolean;
}

export const OperatorPerformance: React.FC<OperatorPerformanceProps> = ({
  projects,
  dailyRecords,
  notify,
  theme,
  isAdmin,
}) => {
  const isDark = theme === 'dark';

  const rows = useMemo(() => {
    const pm = new Map(projects.map((p) => [p.id, p]));
    const map = new Map<
      string,
      { op: string; wells: number; meters: number; days: Set<string>; projs: Set<number> }
    >();

    dailyRecords.forEach((r) => {
      const w = Number(r.wells) || 0;
      if (w <= 0) return;
      const op = (r.operator || '').trim() || 'Belirtilmemiş';
      const p = pm.get(r.projectId);
      const dp = parseFloat(String(p?.depth ?? p?.wellDepth ?? '').replace(',', '.')) || 0;
      const cur = map.get(op) || {
        op,
        wells: 0,
        meters: 0,
        days: new Set<string>(),
        projs: new Set<number>(),
      };
      cur.wells += w;
      cur.meters += w * dp;
      if (r.wellsDate) cur.days.add(r.wellsDate);
      if (r.projectId) cur.projs.add(r.projectId);
      map.set(op, cur);
    });

    return Array.from(map.values())
      .map((x) => ({
        op: x.op,
        wells: x.wells,
        meters: Math.round(x.meters * 10) / 10,
        days: x.days.size,
        avg: x.days.size > 0 ? Math.round((x.wells / x.days.size) * 10) / 10 : 0,
        projs: x.projs.size,
      }))
      .sort((a, b) => b.wells - a.wells);
  }, [projects, dailyRecords]);

  if (!rows.length) return null;

  const handleExportCsv = () => {
    const headers = [
      'Operatör',
      'Toplam Kuyu',
      'Toplam Metraj (m)',
      'Çalışılan Gün',
      'Günlük Ort. (kuyu/gün)',
      'Proje Sayısı',
    ];
    const data = rows.map((r) => [
      r.op,
      r.wells,
      String(r.meters).replace('.', ','),
      r.days,
      String(r.avg).replace('.', ','),
      r.projs,
    ]);
    exportCsv(
      `DSM_Operator_Performans_${todayISO()}.csv`,
      headers,
      data,
      notify,
      'Operatör performans Excel'
    );
  };

  return (
    <div
      className={`rounded-[26px] border p-4 sm:p-5 space-y-3 ${
        isDark
          ? 'bg-[#101322] border-white/10 text-slate-100'
          : 'bg-white border-slate-900/10 text-slate-900'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-extrabold">Operatör Performans Özeti</h2>
          <p className={`text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
            Tüm kayıtlardan otomatik hesaplanan ekip verimliliği
          </p>
        </div>
        {isAdmin && (
          <button
            type="button"
            onClick={handleExportCsv}
            className="px-3 py-1.5 rounded-full text-xs font-bold border border-emerald-400/35 bg-emerald-400/12 text-emerald-400 hover:bg-emerald-400/20 transition-colors cursor-pointer shrink-0"
          >
            Excel
          </button>
        )}
      </div>

      <div className="space-y-2">
        {rows.map((r, idx) => (
          <div
            key={r.op}
            className={`rounded-2xl border px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 ${
              isDark ? 'bg-white/[0.04] border-white/10' : 'bg-slate-50 border-slate-900/10'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <span
                className={`w-6 h-6 rounded-full text-[11px] font-mono font-black flex items-center justify-center shrink-0 ${
                  idx === 0
                    ? 'bg-emerald-400/20 text-emerald-400'
                    : 'bg-blue-500/15 text-blue-400'
                }`}
              >
                {idx + 1}
              </span>
              <div className="min-w-0">
                <div className="text-xs font-extrabold truncate">{r.op}</div>
                <div
                  className={`text-[10px] font-mono ${isDark ? 'text-slate-400' : 'text-slate-600'}`}
                >
                  {r.days} gün · {r.projs} proje · ort. {String(r.avg).replace('.', ',')} kuyu/gün
                </div>
              </div>
            </div>
            <div className="text-right font-mono tabular-nums">
              <div className="text-sm font-black text-emerald-400">
                {r.wells.toLocaleString('tr-TR')} kuyu
              </div>
              {r.meters > 0 && (
                <div className={`text-[10px] ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
                  {r.meters.toLocaleString('tr-TR')} m
                </div>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
