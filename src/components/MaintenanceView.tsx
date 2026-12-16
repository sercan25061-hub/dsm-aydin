import React, { useEffect, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Clock,
  Download,
  Droplets,
  Gauge,
  Minus,
  Plus,
  Trash2,
  Upload,
  Wrench,
} from 'lucide-react';
import { DsmStore } from '../hooks/useDsmStore';
import { DegisimType } from '../types/dsm';
import {
  calcDaysBetweenDates,
  calcDsmTechnicalMetrics,
  calcSlurryMix,
  CEMENT_SPECIFIC_GRAVITY,
  fmtDate,
  formatDurationMinSec,
  getEffectiveKgPerMin,
  getEffectiveLiterPerMin,
  getFirstRecordDate,
  getInjectionDownPct,
  getKgPerMin,
  getLastDegisim,
  getLiterPerMin,
  getMachineBladeCount,
  getMachineRpm,
  getPumpRateMode,
  getWellsBetween,
  getWellsUpToDate,
  getWorkSchedule,
  parseScRatio,
  round1,
  roundHours,
} from '../utils/dsmMath';

interface MaintenanceViewProps {
  store: DsmStore;
}

interface NumericSettingInputProps {
  id?: string;
  value: number;
  onCommit: (val: number) => void;
  minPositive?: boolean;
  disabled?: boolean;
  className?: string;
}

const NumericSettingInput: React.FC<NumericSettingInputProps> = ({
  id,
  value,
  onCommit,
  minPositive = false,
  disabled = false,
  className = '',
}) => {
  const [draft, setDraft] = useState<string>(String(value));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setDraft(String(value));
    }
  }, [value, focused]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    const normalized = raw.replace(',', '.');
    if (normalized !== '' && !/^\d*\.?\d*$/.test(normalized)) {
      return;
    }
    setDraft(raw);
    if (normalized === '' || normalized === '.') {
      return;
    }
    const parsed = parseFloat(normalized);
    if (Number.isFinite(parsed) && (minPositive ? parsed > 0 : parsed >= 0)) {
      onCommit(parsed);
    }
  };

  const handleBlur = () => {
    setFocused(false);
    const normalized = draft.trim().replace(',', '.');
    const parsed = parseFloat(normalized);
    if (!Number.isFinite(parsed) || (minPositive ? parsed <= 0 : parsed < 0)) {
      setDraft(String(value));
    } else {
      onCommit(parsed);
      setDraft(String(parsed));
    }
  };

  return (
    <input
      id={id}
      type="text"
      inputMode="decimal"
      autoComplete="off"
      disabled={disabled}
      value={draft}
      onFocus={() => setFocused(true)}
      onChange={handleChange}
      onBlur={handleBlur}
      className={className}
    />
  );
};

export const MaintenanceView: React.FC<MaintenanceViewProps> = ({ store }) => {
  const {
    dailyRecords,
    degisimRecords,
    maintSettings,
    santralSettings,
    maintHistory,
    isAdmin,
    updateMaintSettings,
    updateSantralSettings,
    completeMaintenance,
    addDegisimRecord,
    deleteDegisimRecord,
    notify,
  } = store;

  const [confirmMaint, setConfirmMaint] = useState<'jenerator' | 'santral' | null>(null);
  const [confirmDelDegId, setConfirmDelDegId] = useState<number | null>(null);

  const [pistonDate, setPistonDate] = useState('');
  const [pistonKece, setPistonKece] = useState('');
  const [milDate, setMilDate] = useState('');
  const [milKece, setMilKece] = useState('');

  const refProj = store.activeProject;
  const activeProjId = refProj ? refProj.id : 0;
  const activeProjCpw = refProj && refProj.cementPerWell > 0 ? refProj.cementPerWell : 0;
  const activeProjSc = refProj?.scRatio?.trim() || '1/1';
  const halfBatchKg = activeProjCpw > 0 ? round1(activeProjCpw / 2) : 0;

  // Interactive Şerbet & Litre Hesaplayıcı state (persisted in localStorage, defaults to active project)
  const [calcCementKg, setCalcCementKg] = useState<number>(() => {
    try {
      const raw = localStorage.getItem('dsm_slurry_calc');
      if (raw) {
        const parsed = JSON.parse(raw) as { pid?: number; kg?: number; sc?: string };
        if (
          parsed &&
          Number(parsed.kg) > 0 &&
          (!activeProjId || parsed.pid === activeProjId)
        ) {
          return Number(parsed.kg);
        }
      }
    } catch {
      // ignore
    }
    return activeProjCpw > 0 ? activeProjCpw : 500;
  });

  const [calcScRatio, setCalcScRatio] = useState<string>(() => {
    try {
      const raw = localStorage.getItem('dsm_slurry_calc');
      if (raw) {
        const parsed = JSON.parse(raw) as { pid?: number; kg?: number; sc?: string };
        if (
          parsed &&
          typeof parsed.sc === 'string' &&
          parsed.sc.trim() &&
          (!activeProjId || parsed.pid === activeProjId)
        ) {
          return parsed.sc.trim();
        }
      }
    } catch {
      // ignore
    }
    return activeProjSc;
  });

  const persistSlurryCalc = (kg: number, sc: string) => {
    try {
      localStorage.setItem(
        'dsm_slurry_calc',
        JSON.stringify({ pid: activeProjId, kg, sc })
      );
    } catch {
      // ignore
    }
  };

  // Sync automatically if user switches to a different active project
  useEffect(() => {
    if (!activeProjId || activeProjCpw <= 0) return;
    try {
      const raw = localStorage.getItem('dsm_slurry_calc');
      if (raw) {
        const parsed = JSON.parse(raw) as { pid?: number; kg?: number; sc?: string };
        if (parsed && parsed.pid === activeProjId && Number(parsed.kg) > 0) {
          return;
        }
      }
    } catch {
      // ignore
    }
    setCalcCementKg(activeProjCpw);
    setCalcScRatio(activeProjSc);
    try {
      localStorage.setItem(
        'dsm_slurry_calc',
        JSON.stringify({ pid: activeProjId, kg: activeProjCpw, sc: activeProjSc })
      );
    } catch {
      // ignore
    }
  }, [activeProjId, activeProjCpw, activeProjSc]);

  const pumpRateMode = getPumpRateMode(maintSettings);
  const activeLiterPerMin = getLiterPerMin(maintSettings);
  const machineRpm = getMachineRpm(maintSettings);
  const machineBlades = getMachineBladeCount(maintSettings);
  const injectionDownPct = getInjectionDownPct(maintSettings);
  const calcMix = calcSlurryMix(calcCementKg, calcScRatio);
  const calcEffKgPerMin = getEffectiveKgPerMin(maintSettings, calcScRatio);
  const calcEffLiterPerMin = getEffectiveLiterPerMin(maintSettings, calcScRatio);
  const calcPumpMins = calcEffKgPerMin > 0 ? round1(calcCementKg / calcEffKgPerMin) : 0;

  // Live DSM technical preview for active project (or Ø60 cm × 9 m × 1020 kg reference)
  const refDia = parseFloat(String(refProj?.diameter || '').replace(',', '.')) || 60;
  const refDepth = parseFloat(String(refProj?.depth || '').replace(',', '.')) || 9;
  const refCpw = refProj && refProj.cementPerWell > 0 ? refProj.cementPerWell : 1020;
  const refSc = refProj?.scRatio || '1/1';
  const liveTechPreview = calcDsmTechnicalMetrics({
    diameterCm: refDia,
    depthM: refDepth,
    cementPerWellKg: refCpw,
    wellCount: refProj?.wellCount || 0,
    scRatio: refSc,
    maint: maintSettings,
  });

  const inputClass =
    'w-full px-3.5 py-2.5 min-h-[44px] rounded-2xl border border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-white/[0.05] text-sm font-mono font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#3B82F6]/60 tabular-nums';
  const labelClass = 'block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5';

  const jenNext = roundHours((maintSettings.last || 0) + (maintSettings.interval || 200));
  const jenRem = round1(jenNext - (maintSettings.current || 0));
  const jenUsedSince = Math.max(0, round1((maintSettings.current || 0) - (maintSettings.last || 0)));
  const jenPct = Math.min(
    100,
    Math.round((jenUsedSince / Math.max(1, maintSettings.interval || 200)) * 100)
  );

  const sanNext = roundHours((santralSettings.last || 0) + (santralSettings.interval || 200));
  const sanRem = round1(sanNext - (santralSettings.current || 0));
  const sanUsedSince = Math.max(
    0,
    round1((santralSettings.current || 0) - (santralSettings.last || 0))
  );
  const sanPct = Math.min(
    100,
    Math.round((sanUsedSince / Math.max(1, santralSettings.interval || 200)) * 100)
  );

  const handleCompleteMaint = (type: 'jenerator' | 'santral') => {
    if (confirmMaint === type) {
      completeMaintenance(type);
      setConfirmMaint(null);
    } else {
      setConfirmMaint(type);
      window.setTimeout(() => setConfirmMaint((c) => (c === type ? null : c)), 4000);
    }
  };

  const renderSealSection = (
    type: DegisimType,
    title: string,
    dateVal: string,
    setDateVal: (v: string) => void,
    keceVal: string,
    setKeceVal: (v: string) => void
  ) => {
    const recs = degisimRecords
      .filter((r) => r.type === type)
      .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

    const autoKuyu = dateVal ? getWellsUpToDate(dateVal, dailyRecords) : null;
    const autoKullanim = dateVal
      ? getWellsBetween(type, dateVal, dailyRecords, degisimRecords)
      : null;
    const last = getLastDegisim(type, degisimRecords, dateVal || undefined);
    const refDate = last ? last.date : getFirstRecordDate(dailyRecords);
    const autoGun = dateVal && refDate ? calcDaysBetweenDates(refDate, dateVal) : null;

    const handleAdd = (e: React.FormEvent) => {
      e.preventDefault();
      if (!dateVal) {
        notify('Değişim tarihi girin');
        return;
      }
      addDegisimRecord(type, dateVal, keceVal);
      setDateVal('');
      setKeceVal('');
    };

    const handleDel = (id: number) => {
      if (confirmDelDegId === id) {
        deleteDegisimRecord(id);
        setConfirmDelDegId(null);
      } else {
        setConfirmDelDegId(id);
        window.setTimeout(() => setConfirmDelDegId((c) => (c === id ? null : c)), 3500);
      }
    };

    return (
      <div className="rounded-[26px] border border-slate-200 dark:border-white/[0.08] bg-white/90 dark:bg-[#101322]/85 backdrop-blur-xl overflow-hidden shadow-sm dark:shadow-[0_12px_36px_rgba(0,0,0,0.35)]">
        <div className="px-5 py-4 border-b border-slate-100 dark:border-white/[0.07] flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">{title}</h3>
          <span className="text-xs font-mono font-semibold text-[#2563EB] dark:text-[#60A5FA] tabular-nums">
            {recs.length} kayıt
          </span>
        </div>

        <div className="p-5 space-y-4">
          {isAdmin && (
            <form
              onSubmit={handleAdd}
              className="space-y-3 pb-4 border-b border-slate-100 dark:border-white/[0.07]"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={labelClass}>Değişim Tarihi</label>
                  <input
                    type="date"
                    value={dateVal}
                    onChange={(e) => setDateVal(e.target.value)}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className={labelClass}>Keçe Adı / Türü</label>
                  <input
                    type="text"
                    value={keceVal}
                    onChange={(e) => setKeceVal(e.target.value)}
                    placeholder="Keçe bilgisi girin"
                    className={`${inputClass} font-sans`}
                  />
                </div>
              </div>

              {dateVal && (
                <div className="grid grid-cols-3 gap-2 p-3 rounded-2xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/[0.07] text-xs font-mono tabular-nums">
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block font-sans text-[11px]">
                      O Güne Kadar
                    </span>
                    <strong className="text-emerald-600 dark:text-[#10D98B]">
                      {autoKuyu} kuyu
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block font-sans text-[11px]">
                      Kullanım
                    </span>
                    <strong className="text-[#2563EB] dark:text-[#60A5FA]">
                      {autoKullanim} kuyu
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block font-sans text-[11px]">
                      Gün Süre
                    </span>
                    <strong className="text-slate-900 dark:text-white">
                      {autoGun !== null && autoGun >= 0 ? `${autoGun} gün` : '—'}
                    </strong>
                  </div>
                </div>
              )}

              <button
                type="submit"
                className="w-full py-3 min-h-[44px] rounded-2xl text-xs font-bold bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-100 text-white dark:text-[#070812] transition-colors cursor-pointer"
              >
                Değişim Kaydı Ekle
              </button>
            </form>
          )}

          {!recs.length ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center">
              Henüz değişim kaydı yok.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-white/[0.06]">
              {recs.map((r, idx) => (
                <div key={r.id} className="py-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-bold text-slate-900 dark:text-white">
                      {idx + 1}. {fmtDate(r.date)}
                      {r.kece && (
                        <span className="font-normal text-slate-500 dark:text-slate-400">
                          {' '}
                          · {r.kece}
                        </span>
                      )}
                    </div>
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => handleDel(r.id)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold cursor-pointer ${
                          confirmDelDegId === r.id
                            ? 'bg-rose-600 text-white'
                            : 'bg-rose-500/12 text-rose-600 dark:text-[#FF5C77]'
                        }`}
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>{confirmDelDegId === r.id ? 'Onayla' : 'Sil'}</span>
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-400">
                    <span>
                      Toplam:{' '}
                      <strong className="text-emerald-600 dark:text-[#10D98B]">
                        {r.kuyuOAnda} kuyu
                      </strong>
                    </span>
                    <span>
                      Ömür:{' '}
                      <strong className="text-[#2563EB] dark:text-[#60A5FA]">
                        {r.kullanimKuyu} kuyu
                      </strong>
                    </span>
                    <span>
                      Süre:{' '}
                      <strong className="text-slate-900 dark:text-white">
                        {r.gunSure !== null && r.gunSure !== undefined ? `${r.gunSure} gün` : '—'}
                      </strong>
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  };

  const jenHist = maintHistory.filter((h) => h.type === 'jenerator').slice(0, 5);
  const sanHist = maintHistory.filter((h) => h.type === 'santral').slice(0, 5);

  return (
    <div className="space-y-5">
      <div className="px-0.5">
        <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white">
          Bakım &amp; Keçe Değişimi
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          Jeneratör, santral çalışma saatleri, çimento basım hızı ve keçe ömür takibi
        </p>
      </div>

      {/* Working Time Rate Calibration + Slurry / Litre Calculator */}
      <div className="rounded-[26px] border border-slate-200 dark:border-white/[0.08] bg-white/90 dark:bg-[#101322]/85 backdrop-blur-xl p-5 space-y-5 shadow-sm dark:shadow-[0_12px_36px_rgba(0,0,0,0.35)]">
        <div className="flex flex-col gap-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-2xl bg-[#3B82F6]/15 text-[#2563EB] dark:text-[#60A5FA] flex items-center justify-center shrink-0">
                <Clock className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  Çalışma Süresi Hesaplama Hızı
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Pompayı <strong className="text-slate-700 dark:text-slate-200">kg/dk</strong> (sabit çimento) veya{' '}
                  <strong className="text-slate-700 dark:text-slate-200">L/dk</strong> (S/Ç oranına göre otomatik) modunda kalibre edin.
                </p>
              </div>
            </div>

            {/* Pump Rate Mode Segmented Toggle */}
            <div className="inline-flex items-center p-1 rounded-2xl bg-slate-100 dark:bg-white/[0.06] border border-slate-200/80 dark:border-white/[0.08] shrink-0 self-start sm:self-center">
              <button
                type="button"
                disabled={!isAdmin}
                onClick={() => updateMaintSettings({ pumpRateMode: 'kg' })}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer disabled:cursor-default ${
                  pumpRateMode === 'kg'
                    ? 'bg-slate-900 text-white dark:bg-white dark:text-[#070812] shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                kg / dk
              </button>
              <button
                type="button"
                disabled={!isAdmin}
                onClick={() =>
                  updateMaintSettings({
                    pumpRateMode: 'liter',
                    literPerMin: activeLiterPerMin,
                  })
                }
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer disabled:cursor-default ${
                  pumpRateMode === 'liter'
                    ? 'bg-[#3B82F6] text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                L / dk (S/Ç Oto)
              </button>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-1">
            {pumpRateMode === 'kg' ? (
              <div className="flex items-center gap-3">
                <div className="w-28">
                  <label className="sr-only" htmlFor="rate-kg-min">
                    Dakikada kg
                  </label>
                  <NumericSettingInput
                    id="rate-kg-min"
                    disabled={!isAdmin}
                    minPositive
                    value={maintSettings.kgPerMin}
                    onCommit={(v) => updateMaintSettings({ kgPerMin: v })}
                    className={`${inputClass} text-center disabled:opacity-60`}
                  />
                </div>
                <div className="text-xs font-mono tabular-nums space-y-0.5">
                  <div className="font-bold text-slate-900 dark:text-white">
                    kg / dk{' '}
                    <span className="font-normal text-slate-500 dark:text-slate-400">
                      (≈ {getEffectiveLiterPerMin(maintSettings, refSc)} L/dk @ S/Ç {refSc})
                    </span>
                  </div>
                  <div className="text-slate-700 dark:text-slate-200 font-semibold">
                    {Math.round(getKgPerMin(maintSettings) * 60).toLocaleString('tr-TR')} kg/sa{' '}
                    <span className="font-normal text-slate-500 dark:text-slate-400">
                      · {Math.round(getKgPerMin(maintSettings) * 330).toLocaleString('tr-TR')} kg/gün
                    </span>
                  </div>
                  <div className="text-[#2563EB] dark:text-[#60A5FA]">
                    {refCpw.toLocaleString('tr-TR')} kg ≈ {round1(refCpw / getKgPerMin(maintSettings))} dk
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-3 w-full">
                <div className="flex items-center gap-3">
                  <div className="w-28">
                    <label className="sr-only" htmlFor="rate-liter-min">
                      Dakikada litre
                    </label>
                    <NumericSettingInput
                      id="rate-liter-min"
                      disabled={!isAdmin}
                      minPositive
                      value={activeLiterPerMin}
                      onCommit={(v) => updateMaintSettings({ literPerMin: v })}
                      className={`${inputClass} text-center disabled:opacity-60`}
                    />
                  </div>
                  <div className="text-xs font-mono tabular-nums space-y-0.5">
                    <div className="font-bold text-slate-900 dark:text-white">
                      L / dk şerbet{' '}
                      <span className="font-normal text-slate-500 dark:text-slate-400">
                        (→ {String(getEffectiveKgPerMin(maintSettings, refSc)).replace('.', ',')} kg/dk @ S/Ç {refSc})
                      </span>
                    </div>
                    <div className="text-slate-700 dark:text-slate-200 font-semibold">
                      {Math.round(getEffectiveKgPerMin(maintSettings, refSc) * 60).toLocaleString('tr-TR')} kg/sa{' '}
                      <span className="font-normal text-slate-500 dark:text-slate-400">
                        · {Math.round(getEffectiveKgPerMin(maintSettings, refSc) * 330).toLocaleString('tr-TR')} kg/gün
                      </span>
                    </div>
                    <div className="text-[#2563EB] dark:text-[#60A5FA]">
                      Projenin S/Ç oranına göre saatlik ve dakikalık hız otomatik hesaplanır
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-1.5 text-[11px] font-mono tabular-nums">
                  {(['0,8', '0,85', '0,9', '0,95', '1/1', '1,2', '1,5'] as const).map((ratio) => (
                    <span
                      key={ratio}
                      className="px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-white/[0.05] border border-slate-200/80 dark:border-white/[0.08] text-slate-700 dark:text-slate-200 flex items-center justify-between sm:justify-start gap-1.5"
                    >
                      <span>S/Ç {ratio}:</span>
                      <strong className="text-[#2563EB] dark:text-[#60A5FA]">
                        {getEffectiveKgPerMin(maintSettings, ratio)} kg/dk
                      </strong>
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Work Schedule & Shift Hours */}
        {(() => {
          const ws = getWorkSchedule(maintSettings);
          return (
            <div className="pt-4 border-t border-slate-100 dark:border-white/[0.07] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-bold text-slate-900 dark:text-white">
                    Çalışma Saatleri &amp; Vardiya
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                    {ws.label} · {String(Math.round(ws.dailyMin / 6) / 10).replace('.', ',')} saat/gün ({ws.dailyMin} dk)
                  </p>
                </div>
                <button
                  type="button"
                  disabled={!isAdmin}
                  onClick={() => updateMaintSettings({ workSunday: !ws.sun })}
                  className={`px-3 py-1.5 rounded-xl text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-60 ${
                    ws.sun
                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
                      : 'bg-slate-100 dark:bg-white/[0.06] text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-white/[0.08]'
                  }`}
                >
                  {ws.sun ? 'Pazar Çalışması: Açık' : 'Pazar: Tatil (Pzt–Cmt)'}
                </button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div>
                  <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                    Sabah Başlangıç
                  </label>
                  <input
                    type="time"
                    disabled={!isAdmin}
                    value={ws.workStart}
                    onChange={(e) => e.target.value && updateMaintSettings({ workStart: e.target.value })}
                    className={`${inputClass} text-center disabled:opacity-60`}
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                    Öğle Arası Baş.
                  </label>
                  <input
                    type="time"
                    disabled={!isAdmin}
                    value={ws.lunchStart}
                    onChange={(e) => e.target.value && updateMaintSettings({ lunchStart: e.target.value })}
                    className={`${inputClass} text-center disabled:opacity-60`}
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                    Öğle Arası Bitiş
                  </label>
                  <input
                    type="time"
                    disabled={!isAdmin}
                    value={ws.lunchEnd}
                    onChange={(e) => e.target.value && updateMaintSettings({ lunchEnd: e.target.value })}
                    className={`${inputClass} text-center disabled:opacity-60`}
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                    Akşam Bitiş
                  </label>
                  <input
                    type="time"
                    disabled={!isAdmin}
                    value={ws.workEnd}
                    onChange={(e) => e.target.value && updateMaintSettings({ workEnd: e.target.value })}
                    className={`${inputClass} text-center disabled:opacity-60`}
                  />
                </div>
              </div>
            </div>
          );
        })()}

        {/* Interactive Şerbet & Litre Hesaplayıcı */}
        <div className="pt-4 border-t border-slate-100 dark:border-white/[0.07] space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-xl bg-cyan-500/15 text-cyan-600 dark:text-cyan-400 flex items-center justify-center shrink-0">
                <Droplets className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-xs font-bold text-slate-900 dark:text-white">
                  Şerbet &amp; Litre Hesaplayıcı
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Literatür (CEM I 42,5 · γ = {String(CEMENT_SPECIFIC_GRAVITY).replace('.', ',')} kg/L): V = Su + Çimento / 3,15
                </p>
              </div>
            </div>

            {activeProjCpw > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setCalcCementKg(activeProjCpw);
                    setCalcScRatio(activeProjSc);
                    persistSlurryCalc(activeProjCpw, activeProjSc);
                  }}
                  className={`px-2.5 py-1.5 min-h-[32px] rounded-xl text-[11px] font-bold border transition-colors cursor-pointer whitespace-nowrap ${
                    calcCementKg === activeProjCpw
                      ? 'bg-[#3B82F6] text-white border-[#3B82F6]'
                      : 'bg-slate-100 hover:bg-slate-200 dark:bg-white/[0.06] dark:hover:bg-white/[0.12] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-white/[0.1]'
                  }`}
                >
                  Aktif Proje ({activeProjCpw.toLocaleString('tr-TR')} kg)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCalcCementKg(halfBatchKg);
                    setCalcScRatio(activeProjSc);
                    persistSlurryCalc(halfBatchKg, activeProjSc);
                  }}
                  className={`px-2.5 py-1.5 min-h-[32px] rounded-xl text-[11px] font-bold border transition-colors cursor-pointer whitespace-nowrap ${
                    calcCementKg === halfBatchKg
                      ? 'bg-cyan-600 text-white border-cyan-600'
                      : 'bg-slate-100 hover:bg-slate-200 dark:bg-white/[0.06] dark:hover:bg-white/[0.12] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-white/[0.1]'
                  }`}
                >
                  ½ Kazan ({halfBatchKg.toLocaleString('tr-TR')} kg)
                </button>
              </div>
            )}
          </div>

          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="calc-cement-kg" className={labelClass}>
                  Çimento Miktarı (kg)
                </label>
                <NumericSettingInput
                  id="calc-cement-kg"
                  minPositive
                  value={calcCementKg}
                  onCommit={(v) => {
                    setCalcCementKg(v);
                    persistSlurryCalc(v, calcScRatio);
                  }}
                  className={inputClass}
                />
              </div>

              <div>
                <label htmlFor="calc-sc-ratio" className={labelClass}>
                  S/Ç Oranı
                </label>
                <input
                  id="calc-sc-ratio"
                  type="text"
                  value={calcScRatio}
                  onChange={(e) => {
                    const nextSc = e.target.value;
                    setCalcScRatio(nextSc);
                    persistSlurryCalc(calcCementKg, nextSc);
                  }}
                  placeholder="1/1"
                  className={`${inputClass} text-center`}
                />
              </div>
            </div>

            <div className="grid grid-cols-4 sm:grid-cols-7 gap-1.5">
              {(['0,8', '0,85', '0,9', '0,95', '1/1', '1,2', '1,5'] as const).map((preset) => {
                const active =
                  calcScRatio.trim() !== '' &&
                  Math.abs(parseScRatio(calcScRatio) - parseScRatio(preset)) < 0.005;
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => {
                      setCalcScRatio(preset);
                      persistSlurryCalc(calcCementKg, preset);
                    }}
                    className={`w-full py-2 min-h-[38px] rounded-xl text-xs font-mono font-bold transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#3B82F6] text-white shadow-sm'
                        : 'bg-slate-100 dark:bg-white/[0.06] text-slate-700 dark:text-slate-300 border border-slate-200/80 dark:border-white/[0.08] hover:bg-slate-200 dark:hover:bg-white/[0.12]'
                    }`}
                  >
                    {preset}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="p-3 rounded-2xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/[0.07]">
              <p className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                Su Miktarı
              </p>
              <p className="font-mono text-sm font-extrabold text-slate-900 dark:text-white mt-0.5 tabular-nums">
                {calcMix.waterKg.toLocaleString('tr-TR')} kg
              </p>
              <p className="text-[10px] font-mono text-slate-400 dark:text-slate-500 tabular-nums mt-0.5">
                S/Ç = {String(calcMix.wcRatio).replace('.', ',')}
              </p>
            </div>

            <div className="p-3 rounded-2xl bg-cyan-500/[0.07] dark:bg-cyan-500/[0.1] border border-cyan-500/25">
              <p className="text-[10px] font-medium text-cyan-700 dark:text-cyan-300">
                Toplam Şerbet
              </p>
              <p className="font-mono text-sm font-extrabold text-cyan-700 dark:text-cyan-300 mt-0.5 tabular-nums">
                {calcMix.totalLiters.toLocaleString('tr-TR')} L
              </p>
              <p className="text-[10px] font-mono text-cyan-700/70 dark:text-cyan-300/75 tabular-nums mt-0.5">
                {(calcMix.totalLiters / 1000).toFixed(2).replace('.', ',')} m³
              </p>
            </div>

            <div className="p-3 rounded-2xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/[0.07]">
              <p className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                Şerbet Yoğunluğu
              </p>
              <p className="font-mono text-sm font-extrabold text-slate-900 dark:text-white mt-0.5 tabular-nums">
                {calcMix.densityKgPerL.toFixed(2).replace('.', ',')} kg/L
              </p>
              <p className="text-[10px] font-mono text-slate-400 dark:text-slate-500 tabular-nums mt-0.5">
                1 kg çim ≈ {calcMix.litersPerKgCement.toFixed(2).replace('.', ',')} L
              </p>
            </div>

            <div className="p-3 rounded-2xl bg-[#3B82F6]/[0.07] dark:bg-[#3B82F6]/[0.12] border border-[#3B82F6]/25">
              <p className="text-[10px] font-medium text-[#2563EB] dark:text-[#60A5FA]">
                Basım Süresi
              </p>
              <p className="font-mono text-sm font-extrabold text-[#2563EB] dark:text-[#60A5FA] mt-0.5 tabular-nums">
                {calcPumpMins} dk
              </p>
              <p className="text-[10px] font-mono text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                {calcEffKgPerMin} kg/dk · {calcEffLiterPerMin} L/dk
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* DSM Machine Operation & BRN Calibration Card */}
      <div className="rounded-[26px] border border-slate-200 dark:border-white/[0.08] bg-white/90 dark:bg-[#101322]/85 backdrop-blur-xl p-5 space-y-4 shadow-sm dark:shadow-[0_12px_36px_rgba(0,0,0,0.35)]">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-2xl bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
            <Activity className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              DSM Operasyon &amp; Karışım (BRN) Kalibrasyonu
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Makine devri (RPM), kanat sayısı (ΣM) ve iniş/çıkış enjeksiyon dağılımı; tüm projelerde operatör hız kılavuzu ve BRN homojenlik indeksini hesaplar.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="maint-rpm" className={labelClass}>
              Makine Devri (RPM)
            </label>
            <NumericSettingInput
              id="maint-rpm"
              disabled={!isAdmin}
              minPositive
              value={machineRpm}
              onCommit={(v) => updateMaintSettings({ rpm: v })}
              className={`${inputClass} text-center disabled:opacity-60`}
            />
          </div>
          <div>
            <label htmlFor="maint-blades" className={labelClass}>
              Kanat Sayısı (ΣM)
            </label>
            <NumericSettingInput
              id="maint-blades"
              disabled={!isAdmin}
              minPositive
              value={machineBlades}
              onCommit={(v) => updateMaintSettings({ bladeCount: Math.max(1, Math.round(v)) })}
              className={`${inputClass} text-center disabled:opacity-60`}
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <p className={labelClass}>Varsayılan İniş / Çıkış Enjeksiyon Payı (%)</p>
          <div className="grid grid-cols-4 sm:grid-cols-7 gap-1.5">
            {([30, 40, 50, 60, 70, 100, 0] as const).map((pct) => {
              const active = injectionDownPct === pct;
              return (
                <button
                  key={pct}
                  type="button"
                  disabled={!isAdmin}
                  onClick={() => updateMaintSettings({ injectionDownPct: pct })}
                  className={`w-full py-2 min-h-[38px] rounded-xl text-xs font-mono font-bold transition-colors cursor-pointer disabled:cursor-default ${
                    active
                      ? 'bg-indigo-600 text-white shadow-sm'
                      : 'bg-slate-100 dark:bg-white/[0.06] text-slate-700 dark:text-slate-300 border border-slate-200/80 dark:border-white/[0.08] hover:bg-slate-200 dark:hover:bg-white/[0.12]'
                  }`}
                >
                  {pct}/{100 - pct}
                </button>
              );
            })}
          </div>
        </div>

        {liveTechPreview && (
          <div className="pt-3 border-t border-slate-100 dark:border-white/[0.07] space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className="font-semibold text-slate-500 dark:text-slate-400">
                Canlı Önizleme:{' '}
                <strong className="text-slate-800 dark:text-slate-200">
                  {refProj ? refProj.company : 'Referans Kuyu'}
                </strong>{' '}
                (Ø{liveTechPreview.diameterCm} cm × {liveTechPreview.depthM} m · {refCpw} kg)
              </span>
              <span
                className={`font-mono font-bold tabular-nums ${
                  liveTechPreview.brnStatus === 'good'
                    ? 'text-emerald-600 dark:text-[#10D98B]'
                    : liveTechPreview.brnStatus === 'borderline'
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-rose-600 dark:text-[#FF5C77]'
                }`}
              >
                BRN: {liveTechPreview.brn} devir/m ({liveTechPreview.brnLabel})
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div className="p-3 rounded-2xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/[0.07]">
                <p className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                  Kolon / Dozaj
                </p>
                <p className="font-mono text-xs font-extrabold text-slate-900 dark:text-white mt-0.5 tabular-nums">
                  {liveTechPreview.columnVolumeM3.toFixed(2).replace('.', ',')} m³ ·{' '}
                  {liveTechPreview.cementDosageKgPerM3} kg/m³
                </p>
              </div>

              <div className="p-3 rounded-2xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/[0.07]">
                <p className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                  Metre Başı
                </p>
                <p className="font-mono text-xs font-extrabold text-slate-900 dark:text-white mt-0.5 tabular-nums">
                  {liveTechPreview.cementPerMeterKg} kg/m · {liveTechPreview.slurryPerMeterL} L/m
                </p>
              </div>

              <div className="p-3 rounded-2xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/[0.07]">
                <p className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                  İniş (%{liveTechPreview.downPct})
                </p>
                <p className="font-mono text-xs font-extrabold text-[#2563EB] dark:text-[#60A5FA] mt-0.5 tabular-nums">
                  {liveTechPreview.downSpeedMPerMin !== null
                    ? `${liveTechPreview.downSpeedMPerMin.toFixed(2).replace('.', ',')} m/dk (${liveTechPreview.downSecPerMeter} sn/m)`
                    : 'Enjeksiyonsuz'}
                </p>
                {liveTechPreview.downTotalSec !== null && (
                  <p className="text-[10px] font-mono font-bold text-slate-700 dark:text-slate-200 mt-1 tabular-nums">
                    Toplam İniş: {formatDurationMinSec(liveTechPreview.downTotalSec)}
                  </p>
                )}
              </div>

              <div className="p-3 rounded-2xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/[0.07]">
                <p className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                  Çıkış (%{liveTechPreview.upPct})
                </p>
                <p className="font-mono text-xs font-extrabold text-emerald-600 dark:text-[#10D98B] mt-0.5 tabular-nums">
                  {liveTechPreview.upSpeedMPerMin !== null
                    ? `${liveTechPreview.upSpeedMPerMin.toFixed(2).replace('.', ',')} m/dk (${liveTechPreview.upSecPerMeter} sn/m)`
                    : 'Enjeksiyonsuz'}
                </p>
                {liveTechPreview.upTotalSec !== null && (
                  <p className="text-[10px] font-mono font-bold text-slate-700 dark:text-slate-200 mt-1 tabular-nums">
                    Toplam Çıkış: {formatDurationMinSec(liveTechPreview.upTotalSec)}
                  </p>
                )}
              </div>
            </div>

            <div className="px-3.5 py-2.5 rounded-2xl bg-[#3B82F6]/[0.08] dark:bg-[#3B82F6]/[0.12] border border-[#3B82F6]/25 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                Toplam Süre ({liveTechPreview.depthM} m İniş + Çıkış)
              </span>
              <span className="font-mono text-xs sm:text-sm font-extrabold text-[#2563EB] dark:text-[#60A5FA] tabular-nums">
                {formatDurationMinSec(liveTechPreview.totalWellSec)}{' '}
                <span className="text-[11px] font-semibold opacity-80">
                  ({liveTechPreview.totalWellMin} dk · {liveTechPreview.totalSecPerMeter} sn/m)
                </span>
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Generator & Santral Side by Side */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Generator */}
        <div className="rounded-[26px] border border-slate-200 dark:border-white/[0.08] bg-white/90 dark:bg-[#101322]/85 backdrop-blur-xl overflow-hidden shadow-sm dark:shadow-[0_12px_36px_rgba(0,0,0,0.35)]">
          <div className="px-5 py-4 border-b border-slate-100 dark:border-white/[0.07] flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-[#3B82F6]/15 text-[#2563EB] dark:text-[#60A5FA] flex items-center justify-center shrink-0">
                <Gauge className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  Jeneratör Bakımı
                </h2>
                <p
                  className={`text-[11px] font-semibold font-mono tabular-nums mt-0.5 ${
                    jenRem <= 0
                      ? 'text-rose-600 dark:text-[#FF5C77]'
                      : jenRem <= 50
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {jenRem <= 0
                    ? `${Math.abs(jenRem)} saat gecikme (${jenNext}h hedefli)`
                    : `Sonraki bakım ${jenNext}h · ${jenRem} saat kaldı`}
                </p>
              </div>
            </div>
            <span className="font-mono text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums">
              {maintSettings.current}h
            </span>
          </div>

          <div className="p-5 space-y-4">
            <div className="h-2 rounded-full bg-slate-200 dark:bg-white/[0.08] overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  jenRem <= 0
                    ? 'bg-[#F43F5E]'
                    : jenRem <= 50
                      ? 'bg-[#FF8A00]'
                      : 'bg-gradient-to-r from-[#2563EB] to-[#10D98B]'
                }`}
                style={{ width: `${jenPct}%` }}
              />
            </div>

            {isAdmin ? (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className={labelClass}>Mevcut Saat</label>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        aria-label="1 saat azalt"
                        onClick={() => updateMaintSettings({ current: maintSettings.current - 1 })}
                        className="w-10 h-[44px] rounded-2xl border border-slate-200 dark:border-white/[0.1] bg-slate-100 dark:bg-white/[0.06] flex items-center justify-center text-slate-700 dark:text-white cursor-pointer shrink-0 hover:bg-slate-200 dark:hover:bg-white/[0.12]"
                      >
                        <Minus className="w-4 h-4" />
                      </button>
                      <NumericSettingInput
                        value={maintSettings.current}
                        onCommit={(v) => updateMaintSettings({ current: v })}
                        className={`${inputClass} text-center px-1.5`}
                      />
                      <button
                        type="button"
                        aria-label="1 saat artır"
                        onClick={() => updateMaintSettings({ current: maintSettings.current + 1 })}
                        className="w-10 h-[44px] rounded-2xl bg-slate-900 dark:bg-white text-white dark:text-[#070812] flex items-center justify-center cursor-pointer shrink-0"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className={labelClass}>Son Bakım (h)</label>
                    <NumericSettingInput
                      value={maintSettings.last}
                      onCommit={(v) => updateMaintSettings({ last: v })}
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>Aralık (saat)</label>
                    <NumericSettingInput
                      minPositive
                      value={maintSettings.interval}
                      onCommit={(v) => updateMaintSettings({ interval: v })}
                      className={inputClass}
                    />
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => handleCompleteMaint('jenerator')}
                  className={`w-full inline-flex items-center justify-center gap-2 py-3 min-h-[44px] rounded-2xl text-xs font-bold transition-colors cursor-pointer ${
                    confirmMaint === 'jenerator'
                      ? 'bg-[#10D98B] text-[#070812]'
                      : 'bg-[#3B82F6]/12 text-[#2563EB] dark:text-[#60A5FA] border border-[#3B82F6]/25 hover:bg-[#3B82F6]/20'
                  }`}
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>
                    {confirmMaint === 'jenerator'
                      ? `${maintSettings.current}h olarak onaylamak için tekrar tıklayın`
                      : 'Jeneratör Bakımı Yapıldı (Sıfırla)'}
                  </span>
                </button>
              </div>
            ) : (
              <p className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                Son Bakım: {maintSettings.last}h · Bakım Aralığı: {maintSettings.interval}h
              </p>
            )}

            {jenHist.length > 0 && (
              <div className="pt-3 border-t border-slate-100 dark:border-white/[0.07]">
                <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-2">
                  Son Bakım Geçmişi
                </p>
                <div className="divide-y divide-slate-100 dark:divide-white/[0.06] text-xs font-mono tabular-nums">
                  {jenHist.map((h) => (
                    <div key={h.id} className="py-2 flex items-center justify-between">
                      <span className="text-slate-600 dark:text-slate-400">{fmtDate(h.date)}</span>
                      <span className="font-bold text-emerald-600 dark:text-[#10D98B]">
                        {h.hour} h
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Santral */}
        <div className="rounded-[26px] border border-slate-200 dark:border-white/[0.08] bg-white/90 dark:bg-[#101322]/85 backdrop-blur-xl overflow-hidden shadow-sm dark:shadow-[0_12px_36px_rgba(0,0,0,0.35)]">
          <div className="px-5 py-4 border-b border-slate-100 dark:border-white/[0.07] flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-emerald-500/15 text-emerald-600 dark:text-[#10D98B] flex items-center justify-center shrink-0">
                <Wrench className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">Santral Bakımı</h2>
                <p
                  className={`text-[11px] font-semibold font-mono tabular-nums mt-0.5 ${
                    sanRem <= 0
                      ? 'text-rose-600 dark:text-[#FF5C77]'
                      : sanRem <= 10
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {sanRem <= 0
                    ? `${Math.abs(sanRem)} saat gecikme (${sanNext}h hedefli)`
                    : `Sonraki bakım ${sanNext}h · ${sanRem} saat kaldı`}
                </p>
              </div>
            </div>
            <span className="font-mono text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums">
              {santralSettings.current}h
            </span>
          </div>

          <div className="p-5 space-y-4">
            <div className="h-2 rounded-full bg-slate-200 dark:bg-white/[0.08] overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  sanRem <= 0
                    ? 'bg-[#F43F5E]'
                    : sanRem <= 10
                      ? 'bg-[#FF8A00]'
                      : 'bg-gradient-to-r from-[#2563EB] to-[#10D98B]'
                }`}
                style={{ width: `${sanPct}%` }}
              />
            </div>

            {isAdmin ? (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className={labelClass}>Mevcut Saat</label>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        aria-label="1 saat azalt"
                        onClick={() =>
                          updateSantralSettings({ current: santralSettings.current - 1 })
                        }
                        className="w-10 h-[44px] rounded-2xl border border-slate-200 dark:border-white/[0.1] bg-slate-100 dark:bg-white/[0.06] flex items-center justify-center text-slate-700 dark:text-white cursor-pointer shrink-0 hover:bg-slate-200 dark:hover:bg-white/[0.12]"
                      >
                        <Minus className="w-4 h-4" />
                      </button>
                      <NumericSettingInput
                        value={santralSettings.current}
                        onCommit={(v) => updateSantralSettings({ current: v })}
                        className={`${inputClass} text-center px-1.5`}
                      />
                      <button
                        type="button"
                        aria-label="1 saat artır"
                        onClick={() =>
                          updateSantralSettings({ current: santralSettings.current + 1 })
                        }
                        className="w-10 h-[44px] rounded-2xl bg-slate-900 dark:bg-white text-white dark:text-[#070812] flex items-center justify-center cursor-pointer shrink-0"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className={labelClass}>Son Bakım (h)</label>
                    <NumericSettingInput
                      value={santralSettings.last}
                      onCommit={(v) => updateSantralSettings({ last: v })}
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>Aralık (saat)</label>
                    <NumericSettingInput
                      minPositive
                      value={santralSettings.interval}
                      onCommit={(v) => updateSantralSettings({ interval: v })}
                      className={inputClass}
                    />
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => handleCompleteMaint('santral')}
                  className={`w-full inline-flex items-center justify-center gap-2 py-3 min-h-[44px] rounded-2xl text-xs font-bold transition-colors cursor-pointer ${
                    confirmMaint === 'santral'
                      ? 'bg-[#10D98B] text-[#070812]'
                      : 'bg-emerald-500/12 text-emerald-600 dark:text-[#10D98B] border border-emerald-500/25 hover:bg-emerald-500/20'
                  }`}
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>
                    {confirmMaint === 'santral'
                      ? `${santralSettings.current}h olarak onaylamak için tekrar tıklayın`
                      : 'Santral Bakımı Yapıldı (Sıfırla)'}
                  </span>
                </button>
              </div>
            ) : (
              <p className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                Son Bakım: {santralSettings.last}h · Bakım Aralığı: {santralSettings.interval}h
              </p>
            )}

            {sanHist.length > 0 && (
              <div className="pt-3 border-t border-slate-100 dark:border-white/[0.07]">
                <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-2">
                  Son Bakım Geçmişi
                </p>
                <div className="divide-y divide-slate-100 dark:divide-white/[0.06] text-xs font-mono tabular-nums">
                  {sanHist.map((h) => (
                    <div key={h.id} className="py-2 flex items-center justify-between">
                      <span className="text-slate-600 dark:text-slate-400">{fmtDate(h.date)}</span>
                      <span className="font-bold text-emerald-600 dark:text-[#10D98B]">
                        {h.hour} h
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Seal Replacements */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {renderSealSection(
          'piston',
          'Piston Keçe Değişimi',
          pistonDate,
          setPistonDate,
          pistonKece,
          setPistonKece
        )}
        {renderSealSection('mil', 'Mil Keçe Değişimi', milDate, setMilDate, milKece, setMilKece)}
      </div>

      {/* Backup & Restore Card */}
      <div className="rounded-[26px] border border-slate-200 dark:border-white/[0.08] bg-white/90 dark:bg-[#101322]/85 backdrop-blur-xl p-5 space-y-4 shadow-sm dark:shadow-[0_12px_36px_rgba(0,0,0,0.35)]">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Veri Yedekleme ve Eski Verileri Yükleme
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Mevcut tüm projeleri, günlük kayıtları, bakım geçmişini ve fotoğrafları JSON olarak yedekleyin veya önceki yedeğinizi geri yükleyin.
            </p>
          </div>

          {isAdmin ? (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={store.exportBackup}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 min-h-[40px] rounded-full text-xs font-semibold border border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-white/[0.06] text-slate-800 dark:text-white hover:bg-slate-100 dark:hover:bg-white/[0.12] transition-colors cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5 text-[#3B82F6]" />
                <span>Yedek İndir (.json)</span>
              </button>
              <label className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 min-h-[40px] rounded-full text-xs font-bold bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-100 text-white dark:text-[#070812] transition-colors cursor-pointer whitespace-nowrap">
                <Upload className="w-3.5 h-3.5" />
                <span>Eski Yedeği Yükle</span>
                <input
                  type="file"
                  accept=".json"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) store.importBackup(f);
                    e.target.value = '';
                  }}
                />
              </label>
            </div>
          ) : (
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 shrink-0">
              Yedekleme ve yükleme için yönetici girişi yapın.
            </span>
          )}
        </div>

        {/* Standalone GitHub Pages Export */}
        <div className="pt-4 border-t border-slate-100 dark:border-white/[0.07] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              GitHub Pages Tek Dosya Çıktısı (index.html)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Derleme gerektirmeden doğrudan GitHub deponuza sürükleyip bırakabileceğiniz tek parça hazır dosya.
            </p>
          </div>
          <button
            type="button"
            onClick={async () => {
              try {
                const res = await fetch('./github-index.html');
                if (!res.ok) throw new Error('Bulunamadı');
                const html = await res.text();
                const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = 'index.html';
                document.body.appendChild(a);
                a.click();
                setTimeout(() => {
                  document.body.removeChild(a);
                  URL.revokeObjectURL(url);
                }, 120);
                notify('GitHub için hazır index.html indirildi');
              } catch {
                notify('Hazır dosya indirilemedi');
              }
            }}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 min-h-[40px] rounded-full text-xs font-bold bg-[#3B82F6] hover:bg-[#2563EB] text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Hazır index.html İndir</span>
          </button>
        </div>
      </div>
    </div>
  );
};
