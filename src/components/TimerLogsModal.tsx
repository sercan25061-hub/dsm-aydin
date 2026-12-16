import React, { useState } from 'react';
import { X } from 'lucide-react';
import { useDsmStore } from '../hooks/useDsmStore';
import { exportCsv } from '../utils/csvExport';
import { exportTimerLogPdf } from '../utils/pdfExport';
import { todayISO } from '../utils/dsmMath';

interface TimerLogsModalProps {
  open: boolean;
  store: ReturnType<typeof useDsmStore>;
  onClose: () => void;
}

const fmtDT = (ts?: number | null) => {
  if (!ts) return '—';
  const d = new Date(ts);
  return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

const fmtDur = (sec?: number) => {
  const s = Math.max(0, Math.round(sec || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return h > 0 ? `${h} sa ${m} dk` : m > 0 ? `${m} dk ${r} sn` : `${r} sn`;
};

export const TimerLogsModal: React.FC<TimerLogsModalProps> = ({ open, store, onClose }) => {
  const [confirmClear, setConfirmClear] = useState(false);

  if (!open || !store.isAdmin) return null;

  const isDark = store.theme === 'dark';
  const logs = store.timerLogs || [];

  const handleExportCsv = () => {
    const headers = [
      'Proje',
      'Operatör',
      'Başlatan',
      'Başlangıç',
      'Bitiş',
      'Süre',
      'Yapılan Kuyu',
      'Ort. Kuyu',
      'Ort. Geçiş',
      'Verimlilik',
      'Durum',
    ];
    const rows = logs.map((l) => {
      const dur = l.durationSec ?? 0;
      const eff =
        dur > 0 && (l.totalMoveSec ?? 0) >= 0
          ? Math.max(0, Math.min(100, Math.round(((dur - (l.totalMoveSec || 0)) / dur) * 100)))
          : '';
      return [
        l.projectName || '',
        l.operator || '',
        l.startedBy || '',
        fmtDT(l.startedAt),
        fmtDT(l.endedAt),
        fmtDur(l.durationSec),
        l.completedWells || 0,
        l.avgWellSec ? fmtDur(l.avgWellSec) : '',
        l.avgMoveSec ? fmtDur(l.avgMoveSec) : '',
        eff !== '' ? `%${eff}` : '',
        l.status || '',
      ];
    });
    exportCsv(
      `DSM_Kronometre_Gecmisi_${todayISO()}.csv`,
      headers,
      rows,
      store.notify,
      'Kronometre geçmişi Excel'
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-lg rounded-[26px] border overflow-hidden shadow-2xl flex flex-col max-h-[82dvh] h-[82dvh] ${
          isDark
            ? 'bg-[#111528] border-white/10 text-slate-100'
            : 'bg-white border-slate-900/12 text-slate-900'
        }`}
      >
        <div
          className={`px-5 py-4 border-b flex items-center justify-between gap-2 shrink-0 ${
            isDark ? 'border-white/10' : 'border-slate-900/10'
          }`}
        >
          <div>
            <h2 className="text-sm font-extrabold">⏱ Kronometre Geçmişi</h2>
            <p className={`text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
              Kim, ne zaman, ne kadar çalıştırdı ({logs.length} kayıt)
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            {logs.length > 0 && (
              <button
                type="button"
                onClick={handleExportCsv}
                className="px-3 h-8 rounded-full text-xs font-bold border border-emerald-400/35 bg-emerald-400/12 text-emerald-400 cursor-pointer"
              >
                Excel
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Kapat"
              className={`w-8 h-8 rounded-full flex items-center justify-center border cursor-pointer ${
                isDark
                  ? 'bg-white/5 border-white/10 text-slate-100'
                  : 'bg-slate-100 border-slate-900/10 text-slate-800'
              }`}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-4 space-y-2.5 flex-1 min-h-0 overflow-y-auto">
          {logs.length > 0 ? (
            <>
              {logs.map((l) => (
                <div
                  key={l.id}
                  className={`rounded-2xl border p-3 space-y-1.5 ${
                    isDark ? 'bg-white/[0.05] border-white/10' : 'bg-slate-100 border-slate-900/10'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold truncate">
                      {l.projectName || 'Proje'}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                        l.status === 'Aktif'
                          ? 'bg-emerald-400/15 text-emerald-400'
                          : l.status === 'Yönetici İptal Etti'
                            ? 'bg-rose-500/15 text-rose-400'
                            : 'bg-blue-500/15 text-blue-400'
                      }`}
                    >
                      {l.status || 'Tamamlandı'}
                    </span>
                  </div>

                  <div
                    className={`flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono tabular-nums ${
                      isDark ? 'text-slate-400' : 'text-slate-600'
                    }`}
                  >
                    <span>
                      Op:{' '}
                      <strong className={isDark ? 'text-slate-100' : 'text-slate-900'}>
                        {l.operator || '—'}
                      </strong>
                    </span>
                    <span>Başlatan: {l.startedBy || 'Yönetici'}</span>
                    <span className="text-emerald-400 font-bold">{l.completedWells || 0} kuyu</span>
                    <span className="text-blue-400 font-bold">{fmtDur(l.durationSec)}</span>
                    {(l.avgWellSec ?? 0) > 0 && (
                      <span className="text-sky-400">Ort. Kuyu: {fmtDur(l.avgWellSec)}</span>
                    )}
                    {(l.avgMoveSec ?? 0) > 0 && (
                      <span className="text-purple-400 font-bold">
                        Geçiş: {fmtDur(l.avgMoveSec)}
                      </span>
                    )}
                    {(l.durationSec ?? 0) > 0 && (l.totalMoveSec ?? 0) > 0 && (
                      <span className="text-emerald-400 font-bold">
                        %
                        {Math.max(
                          0,
                          Math.min(
                            100,
                            Math.round(
                              (((l.durationSec ?? 0) - (l.totalMoveSec || 0)) /
                                (l.durationSec ?? 1)) *
                                100
                            )
                          )
                        )}{' '}
                        verim
                      </span>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    <div
                      className={`text-[10px] font-mono ${isDark ? 'text-slate-400' : 'text-slate-600'}`}
                    >
                      Başlangıç: {fmtDT(l.startedAt)}
                      {l.endedAt ? ` · Bitiş: ${fmtDT(l.endedAt)}` : ''}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          exportTimerLogPdf(l, {
                            projects: store.projects,
                            maintSettings: store.maintSettings,
                            notify: store.notify,
                          })
                        }
                        className="px-2.5 h-7 rounded-full text-[10px] font-bold border border-blue-500/40 bg-blue-500/15 text-blue-400 cursor-pointer shrink-0"
                      >
                        📄 PDF Log
                      </button>
                      <button
                        type="button"
                        title="Bu kaydı sil"
                        onClick={() => store.deleteTimerLog(l.id)}
                        className="w-7 h-7 rounded-full text-[11px] font-bold border border-rose-500/35 bg-rose-500/12 text-rose-400 cursor-pointer flex items-center justify-center"
                      >
                        🗑
                      </button>
                    </div>
                  </div>
                </div>
              ))}

              {!confirmClear ? (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="w-full py-2.5 rounded-2xl text-xs font-bold border border-rose-500/30 bg-rose-500/8 text-rose-400 cursor-pointer"
                >
                  Geçmişi Temizle
                </button>
              ) : (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      store.clearTimerLogs();
                      setConfirmClear(false);
                    }}
                    className="flex-1 py-2.5 rounded-2xl text-xs font-extrabold bg-rose-500 text-white cursor-pointer"
                  >
                    Evet, Tümünü Sil
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className={`px-4 py-2.5 rounded-2xl text-xs font-bold border cursor-pointer ${
                      isDark
                        ? 'border-white/15 text-slate-300'
                        : 'border-slate-300 text-slate-700'
                    }`}
                  >
                    Vazgeç
                  </button>
                </div>
              )}
            </>
          ) : (
            <p
              className={`text-center text-xs py-10 ${isDark ? 'text-slate-400' : 'text-slate-600'}`}
            >
              Henüz kronometre çalıştırma kaydı bulunmuyor.
            </p>
          )}
        </div>
      </div>
    </div>
  );
};
