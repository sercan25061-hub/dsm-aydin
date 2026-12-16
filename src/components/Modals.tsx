import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Calendar,
  Check,
  Clock,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Fingerprint,
  Gauge,
  Image as ImageIcon,
  Lock,
  Minus,
  Moon,
  Plus,
  Share2,
  Truck,
  Unlock,
  User,
  UserCheck,
  X,
} from 'lucide-react';
import { DsmStore } from '../hooks/useDsmStore';
import { DailyRecord, DowntimeReason } from '../types/dsm';
import {
  buildWhatsAppReportText,
  DEFAULT_OPERATOR,
  DOWNTIME_HOUR_PRESETS,
  DOWNTIME_REASONS,
  fmtDate,
  formatProjectLocation,
  formatProjectOptionLabel,
  getCompletedWells,
  getInjectionDownPct,
  getLocalTodayStr,
  getMinutesPerWell,
  PRESET_OPERATORS,
  round1,
} from '../utils/dsmMath';
import {
  renderDailyEveningCardPNG,
  renderOperatorFieldCardPNG,
  renderProjectShareCardPNG,
  ShareCardResult,
  shareOrDownloadCardPNG,
} from '../utils/shareCardExport';
import { DEV_TAG, dsmWin, logDsmAccess, nowHM, sendAdminTg } from '../utils/dsmCloud';

const inputClass =
  'w-full px-3.5 py-2.5 min-h-[44px] rounded-2xl border border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-white/[0.05] text-sm font-medium text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#3B82F6]/60';
const labelClass = 'block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5';

/* ─── QUICK ENTRY MODAL ──────────────────────────────────────────── */
interface QuickEntryModalProps {
  open: boolean;
  initialExpandDowntime?: boolean;
  store: DsmStore;
  onClose: () => void;
}

export const QuickEntryModal: React.FC<QuickEntryModalProps> = ({
  open,
  initialExpandDowntime = false,
  store,
  onClose,
}) => {
  const {
    projects,
    dailyRecords,
    activeProject,
    maintSettings,
    addDailyRecord,
    saveDowntimeLog,
    notify,
  } = store;

  const [pid, setPid] = useState<string>('');
  const [wells, setWells] = useState<string>('');
  const [siloKg, setSiloKg] = useState<string>('');
  const [date, setDate] = useState<string>(getLocalTodayStr());
  const [operator, setOperator] = useState<string>(DEFAULT_OPERATOR);
  const [customOperator, setCustomOperator] = useState<boolean>(false);
  const [opConfirmPending, setOpConfirmPending] = useState<boolean>(false);
  const [dtEnabled, setDtEnabled] = useState<boolean>(false);
  const [dtReason, setDtReason] = useState<DowntimeReason>('cement');
  const [dtHours, setDtHours] = useState<string>('');
  const [dtNote, setDtNote] = useState<string>('');
  const [dupIds, setDupIds] = useState<number[] | null>(null);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    const justOpened = open && !wasOpenRef.current;
    wasOpenRef.current = open;
    if (justOpened) {
      setPid(
        activeProject
          ? String(activeProject.id)
          : projects.length
            ? String(projects[projects.length - 1].id)
            : ''
      );
      setWells('');
      setSiloKg('');
      setDate(getLocalTodayStr());
      setOperator(DEFAULT_OPERATOR);
      setCustomOperator(false);
      setOpConfirmPending(false);
      setDtEnabled(Boolean(initialExpandDowntime));
      setDtReason('cement');
      setDtHours('');
      setDtNote('');
      setDupIds(null);
    } else if (open && !pid && projects.length > 0) {
      setPid(
        activeProject ? String(activeProject.id) : String(projects[projects.length - 1].id)
      );
    }
  }, [open, initialExpandDowntime, activeProject, projects, pid]);

  if (!open) return null;

  const proj = projects.find((p) => p.id === Number(pid));
  const comp = proj ? getCompletedWells(proj.id, dailyRecords) : 0;
  const rem = proj ? Math.max(0, proj.wellCount - comp) : 0;
  const pct =
    proj && proj.wellCount > 0 ? Math.min(100, Math.round((comp / proj.wellCount) * 100)) : 0;
  const resolvedOperator = customOperator ? operator.trim() : operator || DEFAULT_OPERATOR;

  const handleSave = (overwriteIds?: number[], operatorConfirmed = false) => {
    const pidNum = Number(pid);
    const wNum = parseInt(wells, 10) || 0;
    const sNum = parseFloat(siloKg) || 0;
    if (!pidNum && (wNum > 0 || sNum > 0)) {
      notify('Proje seçin');
      return;
    }
    if (!wNum && !sNum && !dtEnabled) {
      notify('Kuyu sayısı, çimento veya duruş bilgisi girin');
      return;
    }
    if (!date) {
      notify('Tarih seçin');
      return;
    }
    if (wNum > 0 && !resolvedOperator) {
      notify('Operatör adını yazın');
      return;
    }

    if (wNum > 0 && !operatorConfirmed && overwriteIds === undefined) {
      setDupIds(null);
      setOpConfirmPending(true);
      return;
    }

    if (wNum > 0 || sNum > 0) {
      const res = addDailyRecord({
        projectId: pidNum,
        wells: wNum,
        wellsDate: wNum > 0 ? date : null,
        siloCement: sNum,
        siloDate: sNum > 0 ? date : null,
        operator: wNum > 0 ? resolvedOperator : undefined,
        overwriteIds,
      });
      if ('duplicateIds' in res) {
        setOpConfirmPending(false);
        setDupIds(res.duplicateIds);
        return;
      }
    }

    if (dtEnabled) {
      const parsedH = parseFloat(dtHours.replace(',', '.'));
      saveDowntimeLog({
        date,
        reason: dtReason,
        hours: Number.isFinite(parsedH) && parsedH > 0 ? parsedH : undefined,
        note: dtNote,
        projectId: pidNum > 0 ? pidNum : undefined,
      });
    }

    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-[26px] border border-slate-200 dark:border-white/[0.1] bg-white dark:bg-[#101322] overflow-hidden shadow-2xl max-h-[92dvh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-100 dark:border-white/[0.08] flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">
            Hızlı Giriş (Kuyu / Silobas / Duruş)
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Kapat"
            className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-white/[0.08] dark:hover:bg-white/[0.15] text-slate-700 dark:text-white flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto">
          {proj && (
            <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/[0.08] text-xs">
              <div className="font-bold text-slate-900 dark:text-white">{proj.company}</div>
              {formatProjectLocation(proj) && (
                <div className="text-[11px] font-medium text-[#9B7732] dark:text-[#E2C37B] mt-0.5 truncate">
                  {formatProjectLocation(proj)}
                </div>
              )}
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-1">
                <span>Tamamlanan: {comp}</span>
                <span>·</span>
                <span>Kalan: {rem}</span>
                <span>·</span>
                <span className="text-emerald-600 dark:text-[#10D98B] font-bold">
                  %{pct} · ~{round1(getMinutesPerWell(proj.id, projects, maintSettings))} dk/kuyu
                </span>
              </div>
            </div>
          )}

          <div>
            <label htmlFor="quick-proj" className={labelClass}>
              Proje
            </label>
            <select
              id="quick-proj"
              value={pid}
                onChange={(e) => {
                  setPid(e.target.value);
                  setDupIds(null);
                  setOpConfirmPending(false);
                }}
                className={inputClass}
              >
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

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="quick-wells" className={labelClass}>
                  Kuyu Sayısı
                </label>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    aria-label="Azalt"
                    onClick={() => {
                      setWells(String(Math.max(0, (parseInt(wells, 10) || 0) - 1)));
                      setOpConfirmPending(false);
                    }}
                    className="w-10 h-[44px] rounded-2xl border border-slate-200 dark:border-white/[0.1] bg-slate-100 dark:bg-white/[0.06] flex items-center justify-center text-slate-700 dark:text-white cursor-pointer shrink-0"
                  >
                    <Minus className="w-4 h-4" />
                  </button>
                  <input
                    id="quick-wells"
                    type="number"
                    inputMode="numeric"
                    placeholder="0"
                    value={wells}
                    onChange={(e) => {
                      setWells(e.target.value);
                      setDupIds(null);
                      setOpConfirmPending(false);
                    }}
                    className={`${inputClass} text-center font-mono tabular-nums`}
                  />
                  <button
                    type="button"
                    aria-label="Artır"
                    onClick={() => {
                      setWells(String((parseInt(wells, 10) || 0) + 1));
                      setOpConfirmPending(false);
                    }}
                    className="w-10 h-[44px] rounded-2xl bg-slate-900 dark:bg-white text-white dark:text-[#070812] flex items-center justify-center cursor-pointer shrink-0"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <div>
                <label htmlFor="quick-date" className={labelClass}>
                  Tarih
                </label>
                <input
                  id="quick-date"
                  type="date"
                  value={date}
                  onChange={(e) => {
                    setDate(e.target.value);
                    setDupIds(null);
                    setOpConfirmPending(false);
                  }}
                  className={inputClass}
                />
              </div>
            </div>

            {/* Silobas / Çimento Input */}
            <div>
              <label
                htmlFor="quick-silo"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5"
              >
                <Truck className="w-3.5 h-3.5 text-emerald-600 dark:text-[#10D98B]" />
                <span>Silobas / Çimento (kg)</span>
              </label>
              <input
                id="quick-silo"
                type="number"
                inputMode="numeric"
                placeholder="Örn: 27000 (isteğe bağlı)"
                value={siloKg}
                onChange={(e) => {
                  setSiloKg(e.target.value);
                  setDupIds(null);
                }}
                className={`${inputClass} font-mono tabular-nums`}
              />
            </div>

            {/* Operator Selector */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label
                  htmlFor="quick-operator"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-400"
                >
                  <User className="w-3.5 h-3.5 text-[#3B82F6]" />
                  <span>Operatör</span>
                </label>
                {customOperator && (
                  <button
                    type="button"
                    onClick={() => {
                      setCustomOperator(false);
                      setOperator(DEFAULT_OPERATOR);
                    }}
                    className="text-[11px] font-semibold text-[#2563EB] dark:text-[#60A5FA] hover:underline cursor-pointer"
                  >
                    Listeden seç
                  </button>
                )}
              </div>
              {!customOperator ? (
                <select
                  id="quick-operator"
                  value={operator}
                  onChange={(e) => {
                    if (e.target.value === '__CUSTOM__') {
                      setCustomOperator(true);
                      setOperator('');
                    } else {
                      setOperator(e.target.value);
                    }
                  }}
                  className={inputClass}
                >
                  {PRESET_OPERATORS.map((op) => (
                    <option key={op} value={op} className="text-slate-900 bg-white">
                      {op}
                    </option>
                  ))}
                  <option value="__CUSTOM__" className="text-slate-900 bg-white">
                    Diğer (Manuel Giriş)...
                  </option>
                </select>
              ) : (
                <input
                  id="quick-operator"
                  type="text"
                  placeholder="Operatör adını yazın"
                  value={operator}
                  onChange={(e) => setOperator(e.target.value)}
                  className={inputClass}
                />
              )}
            </div>

            {/* Optional Quick Downtime Section */}
            <div className="p-3.5 rounded-2xl border border-slate-200/80 dark:border-white/[0.08] bg-slate-50/70 dark:bg-white/[0.03] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-600 dark:text-amber-400">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>Duruş / Bekleme</span>
                </span>
                <button
                  type="button"
                  onClick={() => setDtEnabled((v) => !v)}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition-colors cursor-pointer ${
                    dtEnabled
                      ? 'bg-amber-500 text-white border-amber-500'
                      : 'bg-white dark:bg-white/[0.06] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-white/[0.1]'
                  }`}
                >
                  {dtEnabled ? 'Kaldır' : '+ Ekle'}
                </button>
              </div>

              {dtEnabled && (
                <div className="space-y-2.5 pt-1 border-t border-slate-200/60 dark:border-white/[0.07]">
                  <select
                    aria-label="Duruş sebebi"
                    value={dtReason}
                    onChange={(e) => setDtReason(e.target.value as DowntimeReason)}
                    className={inputClass}
                  >
                    {DOWNTIME_REASONS.map((r) => (
                      <option key={r.id} value={r.id} className="text-slate-900 bg-white">
                        {r.label}
                      </option>
                    ))}
                  </select>

                  <div className="space-y-1.5">
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      <Clock className="w-3 h-3 text-amber-500" />
                      <span>Kayıp Süre (Saat)</span>
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {DOWNTIME_HOUR_PRESETS.map((h) => {
                        const active = parseFloat(dtHours.replace(',', '.')) === h;
                        return (
                          <button
                            key={h}
                            type="button"
                            onClick={() => setDtHours(active ? '' : String(h))}
                            className={`px-2 py-1 min-h-[32px] rounded-xl text-[11px] font-mono font-bold border transition-colors cursor-pointer tabular-nums ${
                              active
                                ? 'bg-amber-500 text-white border-amber-500'
                                : 'bg-white dark:bg-white/[0.05] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-white/[0.1]'
                            }`}
                          >
                            {h === 8 ? 'Tam (8s)' : `${h}s`}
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
                        placeholder="Saat"
                        aria-label="Duruş süresi (saat)"
                        className="w-20 px-2.5 py-1 min-h-[32px] rounded-xl border border-slate-200 dark:border-white/[0.1] bg-white dark:bg-[#101322] text-xs font-mono font-semibold text-slate-900 dark:text-white placeholder:text-slate-400 tabular-nums focus:outline-none focus:ring-2 focus:ring-[#3B82F6]/60"
                      />
                    </div>
                  </div>

                  <input
                    type="text"
                    value={dtNote}
                    onChange={(e) => setDtNote(e.target.value)}
                    placeholder="Kısa not (isteğe bağlı — PDF'de görünmez)"
                    className={inputClass}
                  />
                </div>
              )}
            </div>

            {opConfirmPending && (
              <div className="p-3.5 rounded-2xl bg-[#3B82F6]/[0.09] dark:bg-[#3B82F6]/[0.13] border border-[#3B82F6]/35 space-y-2.5">
                <div className="flex items-start gap-2 text-xs text-slate-800 dark:text-slate-100">
                  <UserCheck className="w-4 h-4 shrink-0 mt-0.5 text-[#2563EB] dark:text-[#60A5FA]" />
                  <div>
                    <p className="font-bold text-slate-900 dark:text-white">Operatör Teyidi</p>
                    <p className="mt-0.5">
                      Operatör{' '}
                      <strong className="text-[#2563EB] dark:text-[#60A5FA]">
                        {resolvedOperator || '—'}
                      </strong>{' '}
                      mı?
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {PRESET_OPERATORS.map((op) => {
                    const active = !customOperator && operator === op;
                    return (
                      <button
                        key={op}
                        type="button"
                        onClick={() => {
                          setCustomOperator(false);
                          setOperator(op);
                        }}
                        className={`px-2.5 py-1 rounded-xl text-[11px] font-bold border transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#2563EB] text-white border-[#2563EB]'
                            : 'bg-white/90 dark:bg-white/[0.06] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-white/[0.1]'
                        }`}
                      >
                        {op}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => {
                      setCustomOperator(true);
                      if ((PRESET_OPERATORS as readonly string[]).includes(operator)) {
                        setOperator('');
                      }
                    }}
                    className={`px-2.5 py-1 rounded-xl text-[11px] font-bold border transition-colors cursor-pointer ${
                      customOperator
                        ? 'bg-[#2563EB] text-white border-[#2563EB]'
                        : 'bg-white/90 dark:bg-white/[0.06] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-white/[0.1]'
                    }`}
                  >
                    Diğer
                  </button>
                </div>

                <div className="flex flex-wrap gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={() => handleSave(undefined, true)}
                    className="flex-1 px-3.5 py-2 min-h-[40px] rounded-xl text-xs font-extrabold bg-emerald-600 hover:bg-emerald-700 dark:bg-[#10D98B] dark:hover:bg-[#0EC47D] text-white dark:text-[#070812] transition-colors cursor-pointer"
                  >
                    Evet, {resolvedOperator || 'Operatör'} ile Kaydet
                  </button>
                  <button
                    type="button"
                    onClick={() => setOpConfirmPending(false)}
                    className="px-3.5 py-2 min-h-[40px] rounded-xl text-xs font-semibold border border-slate-300 dark:border-white/[0.15] text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    Vazgeç
                  </button>
                </div>
              </div>
            )}

            {dupIds !== null && (
              <div className="p-3.5 rounded-2xl bg-amber-500/[0.1] border border-amber-500/30 space-y-2.5">
                <div className="flex items-start gap-2 text-xs text-amber-800 dark:text-amber-200">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-500" />
                  <span>
                    Bu tarihte bu proje için zaten bir kayıt var. Üzerine yazılsın mı?
                  </span>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => handleSave(dupIds, true)}
                    className="px-3.5 py-1.5 rounded-full text-xs font-bold bg-amber-500 text-white cursor-pointer"
                  >
                    Üzerine Yaz
                  </button>
                  <button
                    type="button"
                    onClick={() => setDupIds(null)}
                    className="px-3.5 py-1.5 rounded-full text-xs font-semibold border border-amber-400/40 text-amber-800 dark:text-amber-200 cursor-pointer"
                  >
                    Vazgeç
                  </button>
                </div>
              </div>
            )}

            {!opConfirmPending && (
              <button
                type="button"
                onClick={() => handleSave()}
                className="w-full py-3 min-h-[46px] rounded-2xl text-sm font-extrabold bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-100 text-white dark:text-[#070812] transition-colors cursor-pointer"
              >
                Kaydet
              </button>
            )}
        </div>
      </div>
    </div>
  );
};

/* ─── EDIT RECORD MODAL ──────────────────────────────────────────── */
interface EditRecordModalProps {
  record: DailyRecord | null;
  store: DsmStore;
  onClose: () => void;
}

export const EditRecordModal: React.FC<EditRecordModalProps> = ({ record, store, onClose }) => {
  const [pid, setPid] = useState('');
  const [wells, setWells] = useState('');
  const [wellsDate, setWellsDate] = useState('');
  const [operator, setOperator] = useState('');
  const [customOperator, setCustomOperator] = useState(false);
  const [silo, setSilo] = useState('');
  const [siloDate, setSiloDate] = useState('');

  const lastRecordIdRef = useRef<number | null>(null);
  useEffect(() => {
    const recId = record?.id ?? null;
    if (recId === lastRecordIdRef.current) return;
    lastRecordIdRef.current = recId;
    if (record) {
      setPid(String(record.projectId));
      setWells(record.wells ? String(record.wells) : '');
      setWellsDate(record.wellsDate || '');
      const recOp = record.operator || '';
      setOperator(recOp);
      setCustomOperator(
        Boolean(recOp) && !(PRESET_OPERATORS as readonly string[]).includes(recOp)
      );
      setSilo(record.siloCement ? String(record.siloCement) : '');
      setSiloDate(record.siloDate || '');
    }
  }, [record]);

  if (!record) return null;

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const pidNum = Number(pid);
    const wNum = parseFloat(wells) || 0;
    const sNum = parseFloat(silo) || 0;
    if (!pidNum) {
      store.notify('Proje seçin');
      return;
    }
    if (!wNum && !sNum) {
      store.notify('Kuyu veya çimento girin');
      return;
    }
    if (wNum && !wellsDate) {
      store.notify('Kuyu tarihi girin');
      return;
    }
    if (sNum && !siloDate) {
      store.notify('Çimento tarihi girin');
      return;
    }
    store.updateDailyRecord(record.id, {
      projectId: pidNum,
      wells: wNum,
      wellsDate: wNum ? wellsDate : null,
      siloCement: sNum,
      siloDate: sNum ? siloDate : null,
      operator: wNum ? operator.trim() : undefined,
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <form
        onSubmit={handleSave}
        className="w-full max-w-md rounded-[26px] border border-slate-200 dark:border-white/[0.1] bg-white dark:bg-[#101322] overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-100 dark:border-white/[0.08] flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">Kaydı Düzenle</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Kapat"
            className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-white/[0.08] dark:hover:bg-white/[0.15] text-slate-700 dark:text-white flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div>
            <label className={labelClass}>Proje</label>
            <select value={pid} onChange={(e) => setPid(e.target.value)} className={inputClass}>
              {store.projects
                .slice()
                .reverse()
                .map((p) => (
                  <option key={p.id} value={p.id} className="text-slate-900 bg-white">
                    {formatProjectOptionLabel(p, fmtDate(p.date))}
                  </option>
                ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelClass}>Kuyu Sayısı</label>
              <input
                type="number"
                inputMode="numeric"
                value={wells}
                onChange={(e) => setWells(e.target.value)}
                className={`${inputClass} font-mono tabular-nums`}
              />
            </div>
            <div>
              <label className={labelClass}>Kuyu Tarihi</label>
              <input
                type="date"
                value={wellsDate}
                onChange={(e) => setWellsDate(e.target.value)}
                className={inputClass}
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-400">
                <User className="w-3.5 h-3.5 text-[#3B82F6]" />
                <span>Operatör</span>
              </label>
              {customOperator && (
                <button
                  type="button"
                  onClick={() => {
                    setCustomOperator(false);
                    setOperator(DEFAULT_OPERATOR);
                  }}
                  className="text-[11px] font-semibold text-[#2563EB] dark:text-[#60A5FA] hover:underline cursor-pointer"
                >
                  Listeden seç
                </button>
              )}
            </div>
            {!customOperator ? (
              <select
                value={operator}
                onChange={(e) => {
                  if (e.target.value === '__CUSTOM__') {
                    setCustomOperator(true);
                    setOperator('');
                  } else {
                    setOperator(e.target.value);
                  }
                }}
                className={inputClass}
              >
                <option value="" className="text-slate-900 bg-white">
                  — Belirtilmedi —
                </option>
                {PRESET_OPERATORS.map((op) => (
                  <option key={op} value={op} className="text-slate-900 bg-white">
                    {op}
                  </option>
                ))}
                <option value="__CUSTOM__" className="text-slate-900 bg-white">
                  Diğer (Manuel Giriş)...
                </option>
              </select>
            ) : (
              <input
                type="text"
                placeholder="Operatör adını yazın"
                value={operator}
                onChange={(e) => setOperator(e.target.value)}
                className={inputClass}
              />
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelClass}>Çimento (kg)</label>
              <input
                type="number"
                inputMode="numeric"
                value={silo}
                onChange={(e) => setSilo(e.target.value)}
                className={`${inputClass} font-mono tabular-nums`}
              />
            </div>
            <div>
              <label className={labelClass}>Çimento Tarihi</label>
              <input
                type="date"
                value={siloDate}
                onChange={(e) => setSiloDate(e.target.value)}
                className={inputClass}
              />
            </div>
          </div>

          <button
            type="submit"
            className="w-full py-3 min-h-[46px] rounded-2xl text-sm font-extrabold bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-100 text-white dark:text-[#070812] transition-colors cursor-pointer"
          >
            Güncelle
          </button>
        </div>
      </form>
    </div>
  );
};

/* ─── AUTH MODAL ─────────────────────────────────────────────────── */
interface AuthModalProps {
  open: boolean;
  store: DsmStore;
  onClose: () => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({ open, store, onClose }) => {
  const [mode, setMode] = useState<'op' | 'admin'>('op');
  const [pin, setPin] = useState('');
  const [email, setEmail] = useState<string>(() => {
    try {
      const sv = localStorage.getItem('dsm_fb_email') || '';
      return sv === 'operator@dsm.aydin' ? '' : sv;
    } catch {
      return '';
    }
  });
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (open) {
      setPin('');
      setPassword('');
      setError('');
      setLoading(false);
      try {
        const sv = localStorage.getItem('dsm_fb_email');
        if (sv && sv !== 'operator@dsm.aydin') setEmail(sv);
      } catch {
        // ignore
      }
    }
  }, [open]);

  if (!open) return null;

  const loggedIn = Boolean(store.canEnterData);
  const isDark = store.theme === 'dark';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loggedIn) {
      if (store.isOperator) {
        const openTs = dsmWin()._dsmOpenTs;
        const durSec = openTs ? Math.max(1, Math.round((Date.now() - openTs) / 1000)) : 0;
        sendAdminTg(`🚪 Operatör ${DEV_TAG} oturumunu kapattı (${nowHM()})`);
        logDsmAccess('operator', 'logout', '', true, durSec);
      }
      store.logoutAdmin();
      onClose();
      return;
    }

    if (loading) return;
    setLoading(true);
    setError('');

    const res =
      mode === 'op'
        ? await store.loginWithOperatorPin(pin)
        : await store.loginWithEmail(email, password);

    setLoading(false);

    if (res.ok && mode === 'op') {
      try {
        localStorage.setItem('dsm_tg_seen_operator', String(Date.now()));
      } catch {
        // ignore
      }
      sendAdminTg(`🔑 Operatör ${DEV_TAG} PIN ile giriş yaptı (${nowHM()})`);
      logDsmAccess('operator', 'pin_login', '');
    }

    if (res.ok) {
      onClose();
    } else {
      setError(res.error || 'Giriş yapılamadı.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-xs rounded-[26px] border border-slate-200 dark:border-white/[0.1] bg-white dark:bg-[#101322] overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-100 dark:border-white/[0.08] flex items-center justify-between">
          <span className="text-sm font-bold text-slate-900 dark:text-white">
            {loggedIn
              ? store.isAdmin
                ? 'Yönetici Oturumu'
                : 'Operatör Oturumu'
              : 'İzleyici Modu · Giriş Yap'}
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Kapat"
            className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-white/[0.08] dark:hover:bg-white/[0.15] text-slate-700 dark:text-white flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {loggedIn ? (
            <div className="text-center">
              <div
                className={`w-12 h-12 rounded-2xl mx-auto mb-3 flex items-center justify-center ${
                  store.isAdmin
                    ? 'bg-emerald-500/15 text-emerald-600 dark:text-[#10D98B]'
                    : 'bg-[#3B82F6]/15 text-[#2563EB] dark:text-[#60A5FA]'
                }`}
              >
                <Unlock className="w-5 h-5" />
              </div>
              <p className="text-xs font-bold text-slate-900 dark:text-white">
                {store.isAdmin
                  ? 'Yönetici (Tam Yetki)'
                  : 'Operatör (Veri Girişi & Kronometre)'}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                {store.isAdmin
                  ? store.adminEmail || 'Oturum açık'
                  : 'Kuyu / silobas girişi ve canlı delgi aktif'}
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              <div
                className={`grid grid-cols-2 gap-1.5 p-1 rounded-2xl border ${
                  isDark
                    ? 'bg-white/[0.05] border-white/[0.08]'
                    : 'bg-slate-100 border-slate-200'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    setMode('op');
                    setError('');
                  }}
                  className={`py-2 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
                    mode === 'op'
                      ? 'bg-[#3B82F6] text-white'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Operatör (PIN)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('admin');
                    setError('');
                  }}
                  className={`py-2 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
                    mode === 'admin'
                      ? 'bg-[#3B82F6] text-white'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Yönetici
                </button>
              </div>

              {mode === 'op' ? (
                <div className="space-y-2">
                  <p className="text-[11px] text-center text-slate-500 dark:text-slate-400">
                    Kuyu girişi ve canlı kronometre için 4 haneli PIN girin
                  </p>
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={6}
                    autoFocus
                    placeholder="• • • •"
                    value={pin}
                    onChange={(e) => {
                      setPin(e.target.value.replace(/\D/g, ''));
                      setError('');
                    }}
                    className={`${inputClass} text-center font-mono text-lg tracking-[0.4em] font-black`}
                  />
                </div>
              ) : (
                <div className="space-y-2.5">
                  <input
                    type="email"
                    autoComplete="username"
                    autoFocus={!email}
                    placeholder="E-posta"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      setError('');
                    }}
                    className={inputClass}
                  />
                  <input
                    type="password"
                    autoComplete="current-password"
                    autoFocus={Boolean(email)}
                    placeholder="Şifre"
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      setError('');
                    }}
                    className={inputClass}
                  />
                </div>
              )}

              {error && (
                <p className="text-xs font-bold text-rose-600 dark:text-[#FF5C77] text-center mt-1">
                  {error}
                </p>
              )}
            </div>
          )}

          <div className="space-y-2">
            <button
              type="submit"
              disabled={loading}
              className={`w-full py-3 min-h-[44px] rounded-2xl text-sm font-extrabold transition-colors cursor-pointer disabled:opacity-60 ${
                loggedIn
                  ? 'bg-rose-600 hover:bg-rose-700 text-white'
                  : 'bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-100 text-white dark:text-[#070812]'
              }`}
            >
              {loggedIn
                ? 'Çıkış Yap'
                : loading
                  ? 'Giriş yapılıyor...'
                  : mode === 'op'
                    ? 'Operatör Girişi'
                    : 'Yönetici Girişi'}
            </button>

            {!loggedIn && store.hasFaceIdCred && (
              <button
                type="button"
                onClick={async () => {
                  const ok = await store.loginWithFaceId();
                  if (ok) onClose();
                }}
                className="w-full inline-flex items-center justify-center gap-2 py-2.5 min-h-[42px] rounded-2xl text-xs font-semibold border border-slate-200 dark:border-white/[0.1] text-slate-800 dark:text-white hover:bg-slate-50 dark:hover:bg-white/[0.08] cursor-pointer"
              >
                <Fingerprint className="w-4 h-4 text-[#3B82F6]" />
                <span>Face ID / Touch ID</span>
              </button>
            )}
          </div>
        </div>
      </form>
    </div>
  );
};

/* ─── WHATSAPP / VISUAL CARD & TEXT REPORT MODAL ─────────────────── */
export type ReportModalMode = 'daily' | 'project' | 'operator' | 'text';

interface ReportModalProps {
  open: boolean;
  projectId?: number;
  initialMode?: ReportModalMode;
  downPctOverride?: number;
  store: DsmStore;
  onClose: () => void;
}

export const ReportModal: React.FC<ReportModalProps> = ({
  open,
  projectId,
  initialMode,
  downPctOverride,
  store,
  onClose,
}) => {
  const [copied, setCopied] = useState(false);
  const [mode, setMode] = useState<ReportModalMode>('daily');
  const [dailyDate, setDailyDate] = useState<string>(getLocalTodayStr());
  const defaultDownPct = getInjectionDownPct(store.maintSettings);
  const [opDownPct, setOpDownPct] = useState<number>(downPctOverride ?? defaultDownPct);
  const [cardResult, setCardResult] = useState<ShareCardResult | null>(null);
  const [cardLoading, setCardLoading] = useState(false);

  const targetProject =
    (projectId ? store.projects.find((p) => p.id === projectId) : store.activeProject) ||
    store.projects[store.projects.length - 1] ||
    null;

  const latestRecDate = useMemo(() => {
    let latest = '';
    store.dailyRecords.forEach((r) => {
      if (r.wellsDate && r.wellsDate > latest) latest = r.wellsDate;
      if (r.siloDate && r.siloDate > latest) latest = r.siloDate;
    });
    return latest || null;
  }, [store.dailyRecords]);

  const selectedDayHasActivity = useMemo(() => {
    return store.dailyRecords.some(
      (r) =>
        (r.wellsDate === dailyDate && (Number(r.wells) || 0) > 0) ||
        (r.siloDate === dailyDate && (Number(r.siloCement) || 0) > 0)
    );
  }, [store.dailyRecords, dailyDate]);

  const reportWasOpenRef = useRef(false);
  const lastReportKeyRef = useRef('');
  const targetProjectId = targetProject?.id ?? null;
  useEffect(() => {
    if (!open) {
      reportWasOpenRef.current = false;
      return;
    }
    const openKey = `${initialMode ?? ''}|${projectId ?? ''}|${downPctOverride ?? ''}`;
    const justOpened = !reportWasOpenRef.current || lastReportKeyRef.current !== openKey;
    reportWasOpenRef.current = true;
    lastReportKeyRef.current = openKey;
    if (!justOpened) return;

    const requested: ReportModalMode = initialMode ?? (projectId ? 'project' : 'daily');
    if ((requested === 'project' || requested === 'operator') && !targetProjectId) {
      setMode('daily');
    } else {
      setMode(requested);
    }
    setDailyDate(getLocalTodayStr());
    setOpDownPct(downPctOverride ?? defaultDownPct);
  }, [open, initialMode, projectId, downPctOverride, defaultDownPct, targetProjectId]);

  useEffect(() => {
    if (!open || mode === 'text') {
      return;
    }

    let cancelled = false;
    setCardLoading(true);

    const renderPromise: Promise<ShareCardResult> | null =
      mode === 'daily'
        ? renderDailyEveningCardPNG({
            dateStr: dailyDate,
            projects: store.projects,
            records: store.dailyRecords,
            activeProject: targetProject || store.activeProject,
            maintInput: store.maintSettings,
            downtimeLogs: store.downtimeLogs,
          })
        : mode === 'project' && targetProject
          ? renderProjectShareCardPNG(targetProject, store.dailyRecords, store.maintSettings)
          : mode === 'operator' && targetProject
            ? renderOperatorFieldCardPNG(targetProject, store.maintSettings, opDownPct)
            : null;

    if (!renderPromise) {
      setCardResult(null);
      setCardLoading(false);
      return;
    }

    renderPromise
      .then((res) => {
        if (!cancelled) {
          setCardResult(res);
          setCardLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setCardResult(null);
          setCardLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    open,
    mode,
    dailyDate,
    opDownPct,
    targetProject,
    store.projects,
    store.dailyRecords,
    store.downtimeLogs,
    store.activeProject,
    store.maintSettings,
  ]);

  if (!open) return null;

  const text = buildWhatsAppReportText({
    specificPid: projectId,
    projects: store.projects,
    records: store.dailyRecords,
    activeProject: store.activeProject,
    maint: store.maintSettings,
    santral: store.santralSettings,
  });

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      store.notify('Rapor panoya kopyalandı');
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      store.notify('Kopyalama başarısız');
    }
  };

  const shareTitle =
    mode === 'daily'
      ? `Aydın Jeoteknik — Günlük Rapor (${fmtDate(dailyDate)})`
      : mode === 'operator' && targetProject
        ? `${targetProject.company} — DSM Operatör Saha Kartı`
        : targetProject
          ? `${targetProject.company} — DSM Özet`
          : 'Aydın Jeoteknik — DSM Rapor';

  const tabs: {
    id: ReportModalMode;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    accentClass: string;
  }[] = targetProject
    ? [
        { id: 'daily', label: 'Akşam', icon: Moon, accentClass: 'text-[#C8A45D]' },
        { id: 'project', label: 'Proje', icon: ImageIcon, accentClass: 'text-[#10D98B]' },
        { id: 'operator', label: 'Operatör', icon: Gauge, accentClass: 'text-[#3B82F6]' },
        { id: 'text', label: 'Metin', icon: FileText, accentClass: 'text-slate-500 dark:text-slate-300' },
      ]
    : [
        { id: 'daily', label: 'Akşam Kartı', icon: Moon, accentClass: 'text-[#C8A45D]' },
        { id: 'text', label: 'Metin Raporu', icon: FileText, accentClass: 'text-[#3B82F6]' },
      ];

  const todayStr = getLocalTodayStr();

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-[26px] border border-slate-200 dark:border-white/[0.1] bg-white dark:bg-[#101322] overflow-hidden shadow-2xl max-h-[92dvh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-100 dark:border-white/[0.08] flex items-center justify-between shrink-0">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">
            Rapor &amp; Saha Kartları
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Kapat"
            className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-white/[0.08] dark:hover:bg-white/[0.15] text-slate-700 dark:text-white flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-3.5 overflow-y-auto">
          {/* Mode Switcher */}
          <div
            className={`grid p-1 rounded-2xl bg-slate-100 dark:bg-white/[0.06] border border-slate-200/80 dark:border-white/[0.08] gap-1 ${
              tabs.length === 4 ? 'grid-cols-4' : 'grid-cols-2'
            }`}
          >
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const active = mode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setMode(tab.id)}
                  className={`inline-flex items-center justify-center gap-1 py-2 min-h-[38px] rounded-xl text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap px-1 ${
                    active
                      ? 'bg-white dark:bg-[#181D31] text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Icon className={`w-3.5 h-3.5 shrink-0 ${tab.accentClass}`} />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {/* Daily Evening Card Date Controls */}
          {mode === 'daily' && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 rounded-2xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/[0.08]">
              <label
                htmlFor="daily-report-date"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300"
              >
                <Calendar className="w-3.5 h-3.5 text-[#C8A45D]" />
                <span>Tarih</span>
              </label>

              <div className="flex items-center gap-1.5 flex-wrap">
                {!selectedDayHasActivity && latestRecDate && latestRecDate !== dailyDate && (
                  <button
                    type="button"
                    onClick={() => setDailyDate(latestRecDate)}
                    className="px-2.5 py-1.5 rounded-xl text-[11px] font-mono font-bold bg-[#3B82F6]/12 text-[#2563EB] dark:text-[#60A5FA] hover:bg-[#3B82F6]/20 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Son: {fmtDate(latestRecDate).slice(0, 5)}
                  </button>
                )}
                {dailyDate !== todayStr && (
                  <button
                    type="button"
                    onClick={() => setDailyDate(todayStr)}
                    className="px-2.5 py-1.5 rounded-xl text-[11px] font-semibold bg-slate-200/70 dark:bg-white/[0.08] text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-white/[0.14] transition-colors cursor-pointer"
                  >
                    Bugün
                  </button>
                )}
                <input
                  id="daily-report-date"
                  type="date"
                  value={dailyDate}
                  onChange={(e) => {
                    if (e.target.value) setDailyDate(e.target.value);
                  }}
                  className="px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-white/[0.1] bg-white dark:bg-[#101322] text-xs font-mono font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#3B82F6]/60"
                />
              </div>
            </div>
          )}

          {/* Operator Field Card Injection Split Controls */}
          {mode === 'operator' && targetProject && (
            <div className="p-3 rounded-2xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/[0.08] space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  İniş / Çıkış Enjeksiyon Oranı
                </span>
                <span className="font-mono text-[11px] font-bold text-[#2563EB] dark:text-[#60A5FA] tabular-nums">
                  %{opDownPct} / %{100 - opDownPct}
                </span>
              </div>
              <div className="grid grid-cols-7 gap-1">
                {([30, 40, 50, 60, 70, 100, 0] as const).map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => setOpDownPct(pct)}
                    className={`py-1.5 rounded-lg text-[10px] font-mono font-bold transition-colors cursor-pointer ${
                      opDownPct === pct
                        ? 'bg-[#3B82F6] text-white'
                        : 'bg-white dark:bg-white/[0.06] text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-white/[0.06] hover:bg-slate-100 dark:hover:bg-white/[0.12]'
                    }`}
                  >
                    {pct}/{100 - pct}
                  </button>
                ))}
              </div>
            </div>
          )}

          {mode !== 'text' ? (
            <>
              <div className="rounded-2xl overflow-hidden border border-slate-200 dark:border-white/[0.1] bg-[#090C15] aspect-[4/5] flex items-center justify-center">
                {cardLoading ? (
                  <p className="text-xs font-medium text-slate-400">Görsel kart hazırlanıyor…</p>
                ) : cardResult ? (
                  <img
                    src={cardResult.dataUrl}
                    alt={shareTitle}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <p className="text-xs text-slate-400">Önizleme oluşturulamadı</p>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={!cardResult || cardLoading}
                  onClick={() => {
                    if (cardResult) {
                      shareOrDownloadCardPNG(cardResult, shareTitle, store.notify, true);
                    }
                  }}
                  className="inline-flex items-center justify-center gap-1.5 py-3 min-h-[44px] rounded-2xl text-xs font-semibold border border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-white/[0.06] text-slate-800 dark:text-white hover:bg-slate-100 dark:hover:bg-white/[0.12] disabled:opacity-50 transition-colors cursor-pointer"
                >
                  <Download className="w-4 h-4 text-[#3B82F6]" />
                  <span>PNG İndir</span>
                </button>
                <button
                  type="button"
                  disabled={!cardResult || cardLoading}
                  onClick={() => {
                    if (cardResult) {
                      shareOrDownloadCardPNG(cardResult, shareTitle, store.notify, false);
                    }
                  }}
                  className="inline-flex items-center justify-center gap-1.5 py-3 min-h-[44px] rounded-2xl text-xs font-bold bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-100 text-white dark:text-[#070812] disabled:opacity-50 transition-colors cursor-pointer"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span>WhatsApp / Paylaş</span>
                </button>
              </div>
            </>
          ) : (
            <>
              <pre className="p-4 rounded-2xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/[0.08] text-xs font-mono text-slate-800 dark:text-slate-200 whitespace-pre-wrap leading-relaxed max-h-64 overflow-y-auto">
                {text}
              </pre>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={handleCopy}
                  className="inline-flex items-center justify-center gap-1.5 py-3 min-h-[44px] rounded-2xl text-xs font-semibold border border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-white/[0.06] text-slate-800 dark:text-white hover:bg-slate-100 dark:hover:bg-white/[0.12] transition-colors cursor-pointer"
                >
                  {copied ? (
                    <Check className="w-4 h-4 text-emerald-600 dark:text-[#10D98B]" />
                  ) : (
                    <Copy className="w-4 h-4" />
                  )}
                  <span>{copied ? 'Kopyalandı' : 'Metni Kopyala'}</span>
                </button>
                <a
                  href={`https://wa.me/?text=${encodeURIComponent(text)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-1.5 py-3 min-h-[44px] rounded-2xl text-xs font-bold bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-100 text-white dark:text-[#070812] transition-colors"
                >
                  <span>WhatsApp Aç</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
