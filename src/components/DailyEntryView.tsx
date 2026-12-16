import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CircleDot,
  Clock,
  Lock,
  MapPin,
  Plus,
  Truck,
  User,
  UserCheck,
} from 'lucide-react';
import { DsmStore } from '../hooks/useDsmStore';
import { DowntimeReason, Project } from '../types/dsm';
import {
  calcDsmTechnicalMetrics,
  calcElapsedDays,
  calcSlurryMix,
  DEFAULT_CITY,
  DEFAULT_DISTRICT,
  DEFAULT_OPERATOR,
  DOWNTIME_HOUR_PRESETS,
  DOWNTIME_REASONS,
  formatProjectOptionLabel,
  getEffectiveKgPerMin,
  getLiterPerMin,
  getLocalTodayStr,
  getPumpRateMode,
  KARASU_NEIGHBORHOODS,
  PRESET_OPERATORS,
  round1,
  wellsToHours,
} from '../utils/dsmMath';

interface DailyEntryViewProps {
  store: DsmStore;
  editingProject: Project | null;
  onClearEditingProject: () => void;
  onOpenAuth: () => void;
}

export const DailyEntryView: React.FC<DailyEntryViewProps> = ({
  store,
  editingProject,
  onClearEditingProject,
  onOpenAuth,
}) => {
  const {
    projects,
    activeProject,
    maintSettings,
    isAdmin,
    addDailyRecord,
    addOrUpdateProject,
    saveDowntimeLog,
    notify,
  } = store;

  const [selectedPid, setSelectedPid] = useState<string>(() =>
    activeProject
      ? String(activeProject.id)
      : projects.length
        ? String(projects[projects.length - 1].id)
        : ''
  );
  const [wells, setWells] = useState('');
  const [wellsDate, setWellsDate] = useState(getLocalTodayStr);
  const [operator, setOperator] = useState<string>(DEFAULT_OPERATOR);
  const [customOperator, setCustomOperator] = useState(false);
  const [operatorConfirmPending, setOperatorConfirmPending] = useState(false);
  const [siloKg, setSiloKg] = useState('');
  const [siloDate, setSiloDate] = useState(getLocalTodayStr);
  const [dtEnabled, setDtEnabled] = useState(false);
  const [dtReason, setDtReason] = useState<DowntimeReason>('cement');
  const [dtHours, setDtHours] = useState('');
  const [dtNote, setDtNote] = useState('');
  const [duplicateConfirmIds, setDuplicateConfirmIds] = useState<number[] | null>(null);

  const [company, setCompany] = useState('');
  const [city, setCity] = useState(DEFAULT_CITY);
  const [district, setDistrict] = useState(DEFAULT_DISTRICT);
  const [neighborhood, setNeighborhood] = useState('');
  const [customNeighborhood, setCustomNeighborhood] = useState(false);
  const [ada, setAda] = useState('');
  const [parsel, setParsel] = useState('');
  const [projDate, setProjDate] = useState(getLocalTodayStr);
  const [cpw, setCpw] = useState('');
  const [wc, setWc] = useState('');
  const [scRatio, setScRatio] = useState('1/1');
  const [diameter, setDiameter] = useState('60');
  const [depth, setDepth] = useState('8');

  const isKarasuDistrict = district.trim().toLocaleLowerCase('tr-TR') === 'karasu';

  const activeProjId = activeProject ? String(activeProject.id) : '';
  const prevActiveProjIdRef = useRef<string>(activeProjId);
  useEffect(() => {
    const activeChanged = prevActiveProjIdRef.current !== activeProjId;
    prevActiveProjIdRef.current = activeProjId;

    if (activeChanged && activeProjId) {
      setSelectedPid(activeProjId);
      setDuplicateConfirmIds(null);
      setOperatorConfirmPending(false);
      return;
    }

    const exists = selectedPid && projects.some((p) => String(p.id) === selectedPid);
    if (!exists) {
      if (activeProjId) {
        setSelectedPid(activeProjId);
      } else if (projects.length) {
        setSelectedPid(String(projects[projects.length - 1].id));
      } else if (selectedPid) {
        setSelectedPid('');
      }
    }
  }, [activeProjId, projects, selectedPid]);

  useEffect(() => {
    if (editingProject) {
      setCompany(editingProject.company);
      const nextCity = editingProject.city || DEFAULT_CITY;
      const nextDistrict = editingProject.district || DEFAULT_DISTRICT;
      const nextNeighborhood = editingProject.neighborhood || '';
      setCity(nextCity);
      setDistrict(nextDistrict);
      setNeighborhood(nextNeighborhood);
      const inKarasuList = (KARASU_NEIGHBORHOODS as readonly string[]).includes(nextNeighborhood);
      setCustomNeighborhood(Boolean(nextNeighborhood) && !inKarasuList);
      setAda(editingProject.ada || '');
      setParsel(editingProject.parsel || '');
      setProjDate(editingProject.date);
      setCpw(String(editingProject.cementPerWell));
      setWc(String(editingProject.wellCount));
      setScRatio(editingProject.scRatio || '');
      setDiameter(editingProject.diameter || '');
      setDepth(editingProject.depth || '');
    }
  }, [editingProject]);

  if (!isAdmin) {
    return (
      <div className="rounded-[26px] border border-slate-200 dark:border-white/[0.08] bg-white/90 dark:bg-[#101322]/85 backdrop-blur-xl p-10 text-center max-w-lg mx-auto mt-6">
        <div className="w-12 h-12 rounded-2xl bg-[#3B82F6]/15 text-[#2563EB] dark:text-[#60A5FA] flex items-center justify-center mx-auto mb-4">
          <Lock className="w-5 h-5" />
        </div>
        <h2 className="text-base font-bold text-slate-900 dark:text-white">
          Yönetici Yetkisi Gerekli
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5">
          Günlük kuyu/silobas girişi yapmak veya yeni proje oluşturmak için yönetici şifresiyle oturum açın.
        </p>
        <button
          type="button"
          onClick={onOpenAuth}
          className="mt-5 inline-flex items-center gap-2 px-6 py-2.5 min-h-[44px] rounded-full text-xs font-bold bg-slate-900 dark:bg-white text-white dark:text-[#070812] transition-colors cursor-pointer"
        >
          Yönetici Girişi Yap
        </button>
      </div>
    );
  }

  const resolvedOperator = customOperator ? operator.trim() : operator || DEFAULT_OPERATOR;

  const clearDaily = () => {
    setWells('');
    setSiloKg('');
    setOperator(DEFAULT_OPERATOR);
    setCustomOperator(false);
    setOperatorConfirmPending(false);
    setDtEnabled(false);
    setDtReason('cement');
    setDtHours('');
    setDtNote('');
    const today = getLocalTodayStr();
    setWellsDate(today);
    setSiloDate(today);
    setDuplicateConfirmIds(null);
  };

  const handleSaveDaily = (overwriteIds?: number[], operatorConfirmed = false) => {
    const pid = parseInt(selectedPid, 10);
    const wVal = parseInt(wells, 10) || 0;
    const sVal = parseFloat(siloKg) || 0;

    if (!pid && (wVal > 0 || sVal > 0)) {
      notify('Lütfen proje seçin');
      return;
    }
    if (!wVal && !sVal && !dtEnabled) {
      notify('Kuyu sayısı, çimento miktarı veya duruş bilgisi girin');
      return;
    }
    if (wVal > 0 && !wellsDate) {
      notify('Kuyu için tarih seçin');
      return;
    }
    if (wVal > 0 && !resolvedOperator) {
      notify('Lütfen operatör adını yazın');
      return;
    }
    if (sVal > 0 && !siloDate) {
      notify('Çimento için tarih seçin');
      return;
    }

    if (wVal > 0 && !operatorConfirmed && overwriteIds === undefined) {
      setDuplicateConfirmIds(null);
      setOperatorConfirmPending(true);
      return;
    }

    if (wVal > 0 || sVal > 0) {
      const res = addDailyRecord({
        projectId: pid,
        wells: wVal,
        wellsDate: wVal > 0 ? wellsDate : null,
        siloCement: sVal,
        siloDate: sVal > 0 ? siloDate : null,
        operator: wVal > 0 ? resolvedOperator : undefined,
        overwriteIds,
      });

      if ('duplicateIds' in res) {
        setOperatorConfirmPending(false);
        setDuplicateConfirmIds(res.duplicateIds);
        return;
      }
    }

    if (dtEnabled) {
      const parsedH = parseFloat(dtHours.replace(',', '.'));
      saveDowntimeLog({
        date: wellsDate || siloDate || getLocalTodayStr(),
        reason: dtReason,
        hours: Number.isFinite(parsedH) && parsedH > 0 ? parsedH : undefined,
        note: dtNote,
        projectId: pid > 0 ? pid : undefined,
      });
    }

    clearDaily();
  };

  const clearProject = () => {
    setCompany('');
    setCity(DEFAULT_CITY);
    setDistrict(DEFAULT_DISTRICT);
    setNeighborhood('');
    setCustomNeighborhood(false);
    setAda('');
    setParsel('');
    setProjDate(getLocalTodayStr());
    setCpw('');
    setWc('');
    setScRatio('1/1');
    setDiameter('60');
    setDepth('8');
    onClearEditingProject();
  };

  const handleSaveProject = (e: React.FormEvent) => {
    e.preventDefault();
    const cpwNum = parseFloat(cpw);
    const wcNum = parseFloat(wc);
    if (!company.trim() || !projDate || !cpwNum || !wcNum) {
      notify('Tüm zorunlu proje alanlarını doldurun');
      return;
    }
    const cleanCity = city.trim() || DEFAULT_CITY;
    const cleanDistrict = district.trim() || DEFAULT_DISTRICT;
    const cleanNeighborhood = neighborhood.trim();
    const cleanAda = ada.trim();
    const cleanParsel = parsel.trim();
    const hasParcelInfo = Boolean(cleanNeighborhood || cleanAda || cleanParsel);
    const isCustomArea =
      cleanCity.toLocaleLowerCase('tr-TR') !== 'sakarya' ||
      cleanDistrict.toLocaleLowerCase('tr-TR') !== 'karasu';

    addOrUpdateProject(
      {
        company: company.trim(),
        city: hasParcelInfo || isCustomArea ? cleanCity : '',
        district: hasParcelInfo || isCustomArea ? cleanDistrict : '',
        neighborhood: cleanNeighborhood,
        ada: cleanAda,
        parsel: cleanParsel,
        date: projDate,
        cementPerWell: cpwNum,
        wellCount: wcNum,
        scRatio: scRatio.trim(),
        diameter: diameter.trim(),
        depth: depth.trim(),
      },
      editingProject ? editingProject.id : null
    );
    clearProject();
  };

  const previewHours =
    selectedPid && Number(wells) > 0
      ? round1(wellsToHours(Number(wells), Number(selectedPid), projects, maintSettings))
      : 0;
  const cpwNumPreview = parseFloat(cpw) || 0;
  const totalCementPreview = cpwNumPreview * (parseFloat(wc) || 0);
  const effKgRatePreview = getEffectiveKgPerMin(maintSettings, scRatio);
  const wellDurPreview = cpwNumPreview > 0 ? round1(cpwNumPreview / effKgRatePreview) : 0;
  const slurryPreview = cpwNumPreview > 0 ? calcSlurryMix(cpwNumPreview, scRatio) : null;
  const techPreview = calcDsmTechnicalMetrics({
    diameterCm: parseFloat(diameter.replace(',', '.')) || 0,
    depthM: parseFloat(depth.replace(',', '.')) || 0,
    cementPerWellKg: cpwNumPreview,
    wellCount: parseFloat(wc) || 0,
    scRatio,
    maint: maintSettings,
  });
  const isLiterMode = getPumpRateMode(maintSettings) === 'liter';
  const elapsedPreview = projDate ? calcElapsedDays(projDate) : 0;

  const inputClass =
    'w-full px-4 py-2.5 min-h-[46px] rounded-2xl border border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-white/[0.05] text-sm font-medium text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:bg-white dark:focus:bg-white/[0.08] focus:ring-2 focus:ring-[#3B82F6]/60';
  const labelClass = 'block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5';

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
      {/* Left: Daily Entry Stacked Glass Cards (Matching IMG_7286) */}
      <div className="space-y-4">
        <div>
          <label htmlFor="daily-project" className={labelClass}>
            Proje Seç
          </label>
          <select
            id="daily-project"
            value={selectedPid}
            onChange={(e) => {
              setSelectedPid(e.target.value);
              setDuplicateConfirmIds(null);
              setOperatorConfirmPending(false);
            }}
            className="w-full px-4 py-3 min-h-[48px] rounded-2xl border border-slate-200 dark:border-white/[0.1] bg-white/90 dark:bg-[#101322]/90 text-sm font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#3B82F6]/60"
          >
            <option value="" className="text-slate-900 bg-white">
              — Proje seçin —
            </option>
            {projects
              .slice()
              .reverse()
              .map((p) => (
                <option key={p.id} value={p.id} className="text-slate-900 bg-white">
                  {formatProjectOptionLabel(p, p.date)}
                </option>
              ))}
          </select>
        </div>

        {/* Yapılan Kuyu Card */}
        <div className="rounded-[26px] border border-slate-200 dark:border-white/[0.08] bg-white/90 dark:bg-[#101322]/85 backdrop-blur-xl p-5 space-y-3.5 shadow-sm dark:shadow-[0_12px_36px_rgba(0,0,0,0.35)]">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-bold text-amber-600 dark:text-[#FF9500]">
              <CircleDot className="w-4 h-4" />
              <span>Yapılan Kuyu</span>
            </div>
            {previewHours > 0 && (
              <span className="font-mono text-xs font-bold text-[#2563EB] dark:text-[#60A5FA] tabular-nums">
                +{previewHours} saat çalışma
              </span>
            )}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="daily-wells" className={labelClass}>
                Kuyu Sayısı
              </label>
              <input
                id="daily-wells"
                type="number"
                inputMode="numeric"
                placeholder="Adet"
                value={wells}
                onChange={(e) => {
                  setWells(e.target.value);
                  setDuplicateConfirmIds(null);
                  setOperatorConfirmPending(false);
                }}
                className={`${inputClass} font-mono tabular-nums`}
              />
            </div>
            <div>
              <label htmlFor="daily-wells-date" className={labelClass}>
                Tarih
              </label>
              <input
                id="daily-wells-date"
                type="date"
                value={wellsDate}
                onChange={(e) => {
                  setWellsDate(e.target.value);
                  setDuplicateConfirmIds(null);
                  setOperatorConfirmPending(false);
                }}
                className={inputClass}
              />
            </div>
          </div>

          {/* Operator Selection */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="daily-operator"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400"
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
                id="daily-operator"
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
                id="daily-operator"
                type="text"
                placeholder="Operatör adını yazın"
                value={operator}
                onChange={(e) => setOperator(e.target.value)}
                className={inputClass}
              />
            )}
          </div>
        </div>

        {/* Silobas Card */}
        <div className="rounded-[26px] border border-slate-200 dark:border-white/[0.08] bg-white/90 dark:bg-[#101322]/85 backdrop-blur-xl p-5 space-y-3.5 shadow-sm dark:shadow-[0_12px_36px_rgba(0,0,0,0.35)]">
          <div className="flex items-center gap-2 text-sm font-bold text-emerald-600 dark:text-[#10D98B]">
            <Truck className="w-4 h-4" />
            <span>Silobas</span>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="daily-silo" className={labelClass}>
                Miktar (kg)
              </label>
              <input
                id="daily-silo"
                type="number"
                inputMode="numeric"
                placeholder="kg"
                value={siloKg}
                onChange={(e) => {
                  setSiloKg(e.target.value);
                  setDuplicateConfirmIds(null);
                }}
                className={`${inputClass} font-mono tabular-nums`}
              />
            </div>
            <div>
              <label htmlFor="daily-silo-date" className={labelClass}>
                Tarih
              </label>
              <input
                id="daily-silo-date"
                type="date"
                value={siloDate}
                onChange={(e) => {
                  setSiloDate(e.target.value);
                  setDuplicateConfirmIds(null);
                }}
                className={inputClass}
              />
            </div>
          </div>
        </div>

        {/* Optional Downtime / Fault Card (In-App & Analysis PNG Only) */}
        <div className="rounded-[26px] border border-slate-200 dark:border-white/[0.08] bg-white/90 dark:bg-[#101322]/85 backdrop-blur-xl p-5 space-y-3.5 shadow-sm dark:shadow-[0_12px_36px_rgba(0,0,0,0.35)]">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold text-amber-600 dark:text-amber-400">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>Duruş / Bekleme</span>
              <span className="text-[10px] font-semibold text-slate-400 dark:text-slate-500">
                (İsteğe Bağlı)
              </span>
            </div>
            <button
              type="button"
              onClick={() => setDtEnabled((v) => !v)}
              className={`px-3 py-1.5 min-h-[32px] rounded-full text-[11px] font-bold border transition-colors cursor-pointer whitespace-nowrap ${
                dtEnabled
                  ? 'bg-amber-500 text-white border-amber-500'
                  : 'bg-slate-100 hover:bg-slate-200 dark:bg-white/[0.06] dark:hover:bg-white/[0.12] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-white/[0.1]'
              }`}
            >
              {dtEnabled ? 'Kaldır' : '+ Duruş Ekle'}
            </button>
          </div>

          {dtEnabled && (
            <div className="space-y-3 pt-1 border-t border-slate-100 dark:border-white/[0.07]">
              <div className="flex flex-wrap gap-1.5">
                {DOWNTIME_REASONS.map((r) => {
                  const active = dtReason === r.id;
                  return (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => setDtReason(r.id)}
                      className={`px-2.5 py-1.5 min-h-[34px] rounded-xl text-[11px] font-bold border transition-colors cursor-pointer ${
                        active
                          ? 'bg-slate-900 dark:bg-white text-white dark:text-[#070812] border-slate-900 dark:border-white'
                          : 'bg-slate-50 dark:bg-white/[0.05] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-white/[0.1] hover:bg-slate-100 dark:hover:bg-white/[0.1]'
                      }`}
                    >
                      {r.label}
                    </button>
                  );
                })}
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    <Clock className="w-3 h-3 text-amber-500" />
                    <span>Kayıp Süre (Saat)</span>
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
                            : 'bg-slate-50 dark:bg-white/[0.05] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-white/[0.1] hover:bg-slate-100 dark:hover:bg-white/[0.1]'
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
                    className="w-24 px-2.5 py-1.5 min-h-[34px] rounded-xl border border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-white/[0.05] text-xs font-mono font-semibold text-slate-900 dark:text-white placeholder:text-slate-400 tabular-nums focus:outline-none focus:ring-2 focus:ring-[#3B82F6]/60"
                  />
                </div>
              </div>

              <input
                type="text"
                value={dtNote}
                onChange={(e) => setDtNote(e.target.value)}
                placeholder="Kısa açıklama (isteğe bağlı — PDF'de görünmez)"
                className={inputClass}
              />
            </div>
          )}
        </div>

        {operatorConfirmPending && (
          <div className="p-4 rounded-2xl bg-[#3B82F6]/[0.09] dark:bg-[#3B82F6]/[0.12] border border-[#3B82F6]/35 space-y-3">
            <div className="flex items-start gap-2.5 text-xs text-slate-800 dark:text-slate-100">
              <UserCheck className="w-4 h-4 shrink-0 mt-0.5 text-[#2563EB] dark:text-[#60A5FA]" />
              <div>
                <p className="font-bold text-slate-900 dark:text-white">Operatör Teyidi</p>
                <p className="mt-0.5 leading-relaxed">
                  Bu kuyu kaydında çalışan operatör{' '}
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
                    className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#2563EB] text-white border-[#2563EB]'
                        : 'bg-white/90 dark:bg-white/[0.06] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-white/[0.1] hover:bg-slate-100 dark:hover:bg-white/[0.12]'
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
                className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition-colors cursor-pointer ${
                  customOperator
                    ? 'bg-[#2563EB] text-white border-[#2563EB]'
                    : 'bg-white/90 dark:bg-white/[0.06] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-white/[0.1] hover:bg-slate-100 dark:hover:bg-white/[0.12]'
                }`}
              >
                Diğer
              </button>
            </div>

            {customOperator && (
              <input
                type="text"
                placeholder="Operatör adını yazın"
                value={operator}
                onChange={(e) => setOperator(e.target.value)}
                className={inputClass}
              />
            )}

            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <button
                type="button"
                onClick={() => handleSaveDaily(undefined, true)}
                className="flex-1 sm:flex-initial px-4 py-2.5 min-h-[42px] rounded-xl text-xs font-extrabold bg-emerald-600 hover:bg-emerald-700 dark:bg-[#10D98B] dark:hover:bg-[#0EC47D] text-white dark:text-[#070812] transition-colors cursor-pointer"
              >
                Evet, {resolvedOperator || 'Operatör'} ile Kaydet
              </button>
              <button
                type="button"
                onClick={() => setOperatorConfirmPending(false)}
                className="px-4 py-2.5 min-h-[42px] rounded-xl text-xs font-semibold border border-slate-300 dark:border-white/[0.15] text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                Vazgeç
              </button>
            </div>
          </div>
        )}

        {duplicateConfirmIds !== null && (
          <div className="p-4 rounded-2xl bg-amber-500/[0.1] border border-amber-500/30 space-y-3">
            <div className="flex items-start gap-2.5 text-xs font-medium text-amber-800 dark:text-amber-200">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-500" />
              <span>
                Seçilen tarihte bu proje için zaten bir kayıt bulunuyor. Mevcut kaydın üzerine yazmak istiyor musunuz?
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleSaveDaily(duplicateConfirmIds, true)}
                className="px-4 py-2 rounded-full text-xs font-bold bg-amber-500 text-white cursor-pointer"
              >
                Üzerine Yaz
              </button>
              <button
                type="button"
                onClick={() => setDuplicateConfirmIds(null)}
                className="px-4 py-2 rounded-full text-xs font-semibold border border-amber-400/40 text-amber-800 dark:text-amber-200 cursor-pointer"
              >
                Vazgeç
              </button>
            </div>
          </div>
        )}

        {/* Primary White CTA + Dark Glass Clear (Matching IMG_7286) */}
        {!operatorConfirmPending && (
          <div className="grid grid-cols-2 gap-3 pt-1">
            <button
              type="button"
              onClick={() => handleSaveDaily()}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-3.5 min-h-[50px] rounded-2xl text-sm font-extrabold bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-100 text-white dark:text-[#070812] transition-colors cursor-pointer shadow-sm"
            >
              <Plus className="w-4 h-4" />
              <span>Kaydet</span>
            </button>
            <button
              type="button"
              onClick={clearDaily}
              className="inline-flex items-center justify-center px-4 py-3.5 min-h-[50px] rounded-2xl text-sm font-semibold border border-slate-200 dark:border-white/[0.1] bg-white/90 hover:bg-slate-50 dark:bg-white/[0.06] dark:hover:bg-white/[0.11] text-slate-800 dark:text-white transition-colors cursor-pointer"
            >
              Temizle
            </button>
          </div>
        )}
      </div>

      {/* Right: New / Edit Project Form */}
      <form
        onSubmit={handleSaveProject}
        className="rounded-[26px] border border-slate-200 dark:border-white/[0.08] bg-white/90 dark:bg-[#101322]/85 backdrop-blur-xl p-5 space-y-4 shadow-sm dark:shadow-[0_12px_36px_rgba(0,0,0,0.35)]"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-[#2563EB] dark:text-[#5B8DEF] flex items-center gap-1.5">
            <Plus className="w-4 h-4" />
            <span>{editingProject ? 'Projeyi Düzenle' : 'Yeni Proje'}</span>
          </h2>
          {editingProject && (
            <button
              type="button"
              onClick={clearProject}
              className="text-xs font-bold text-rose-600 dark:text-[#FF5C77] hover:underline cursor-pointer"
            >
              İptal Et
            </button>
          )}
        </div>

        <div>
          <label htmlFor="proj-company" className={labelClass}>
            Firma / Proje Adı
          </label>
          <input
            id="proj-company"
            type="text"
            placeholder="Örn: İsmail Sivişoğlu İnşaat"
            value={company}
            onChange={(e) => setCompany(e.target.value)}
            className={inputClass}
          />
        </div>

        {/* Arsa & Konum Bilgileri (İl, İlçe, Mahalle, Ada | Parsel) */}
        <div className="p-3.5 rounded-2xl border border-slate-200/80 dark:border-white/[0.08] bg-slate-50/70 dark:bg-white/[0.025] space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-600 dark:text-slate-300">
              <MapPin className="w-3.5 h-3.5 text-[#C8A45D]" />
              <span>Arsa / Konum Bilgileri</span>
            </span>
            {(!isKarasuDistrict ||
              city.trim().toLocaleLowerCase('tr-TR') !== 'sakarya') && (
              <button
                type="button"
                onClick={() => {
                  setCity(DEFAULT_CITY);
                  setDistrict(DEFAULT_DISTRICT);
                  setCustomNeighborhood(false);
                }}
                className="text-[11px] font-semibold text-[#2563EB] dark:text-[#60A5FA] hover:underline cursor-pointer"
              >
                Sakarya / Karasu yap
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label htmlFor="proj-city" className={labelClass}>
                İl
              </label>
              <input
                id="proj-city"
                type="text"
                placeholder="Sakarya"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label htmlFor="proj-district" className={labelClass}>
                İlçe
              </label>
              <input
                id="proj-district"
                type="text"
                placeholder="Karasu"
                value={district}
                onChange={(e) => {
                  setDistrict(e.target.value);
                  if (e.target.value.trim().toLocaleLowerCase('tr-TR') !== 'karasu') {
                    setCustomNeighborhood(false);
                  }
                }}
                className={inputClass}
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="proj-neighborhood" className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Mahalle / Köy
              </label>
              {isKarasuDistrict && customNeighborhood && (
                <button
                  type="button"
                  onClick={() => {
                    setCustomNeighborhood(false);
                    setNeighborhood('');
                  }}
                  className="text-[11px] font-semibold text-[#2563EB] dark:text-[#60A5FA] hover:underline cursor-pointer"
                >
                  Listeden seç
                </button>
              )}
            </div>

            {isKarasuDistrict && !customNeighborhood ? (
              <select
                id="proj-neighborhood"
                value={neighborhood}
                onChange={(e) => {
                  if (e.target.value === '__CUSTOM__') {
                    setCustomNeighborhood(true);
                    setNeighborhood('');
                  } else {
                    setNeighborhood(e.target.value);
                  }
                }}
                className={inputClass}
              >
                <option value="" className="text-slate-900 bg-white">
                  — Mahalle Seçiniz —
                </option>
                {KARASU_NEIGHBORHOODS.map((m) => (
                  <option key={m} value={m} className="text-slate-900 bg-white">
                    {m}
                  </option>
                ))}
                <option value="__CUSTOM__" className="text-slate-900 bg-white">
                  Diğer (Manuel Yaz)...
                </option>
              </select>
            ) : (
              <input
                id="proj-neighborhood"
                type="text"
                placeholder="Mahalle veya köy adı yazın"
                value={neighborhood}
                onChange={(e) => setNeighborhood(e.target.value)}
                className={inputClass}
              />
            )}
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label htmlFor="proj-ada" className={labelClass}>
                Ada
              </label>
              <input
                id="proj-ada"
                type="text"
                inputMode="numeric"
                placeholder="Örn: 106"
                value={ada}
                onChange={(e) => setAda(e.target.value)}
                className={`${inputClass} font-mono tabular-nums`}
              />
            </div>
            <div>
              <label htmlFor="proj-parsel" className={labelClass}>
                Parsel
              </label>
              <input
                id="proj-parsel"
                type="text"
                inputMode="numeric"
                placeholder="Örn: 701"
                value={parsel}
                onChange={(e) => setParsel(e.target.value)}
                className={`${inputClass} font-mono tabular-nums`}
              />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="proj-date" className={labelClass}>
              Proje Tarihi
            </label>
            <input
              id="proj-date"
              type="date"
              value={projDate}
              onChange={(e) => setProjDate(e.target.value)}
              className={inputClass}
            />
          </div>
          <div>
            <label className={labelClass}>Geçen Süre</label>
            <div className="px-4 py-2.5 min-h-[46px] rounded-2xl border border-slate-200/80 dark:border-white/[0.07] bg-slate-100/70 dark:bg-white/[0.03] text-sm font-mono font-semibold text-slate-500 dark:text-slate-400 flex items-center tabular-nums">
              {elapsedPreview} gün
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="proj-cpw" className={labelClass}>
              Kuyu Başına Çimento (kg)
            </label>
            <input
              id="proj-cpw"
              type="number"
              inputMode="numeric"
              placeholder="Çimento miktarını girin"
              value={cpw}
              onChange={(e) => setCpw(e.target.value)}
              className={`${inputClass} font-mono tabular-nums`}
            />
          </div>
          <div>
            <label htmlFor="proj-wc" className={labelClass}>
              Kuyu Sayısı
            </label>
            <input
              id="proj-wc"
              type="number"
              inputMode="numeric"
              placeholder="Kuyu sayısını girin"
              value={wc}
              onChange={(e) => setWc(e.target.value)}
              className={`${inputClass} font-mono tabular-nums`}
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={labelClass}>Toplam Proje Çimentosu</label>
            <div className="px-4 py-2.5 min-h-[46px] rounded-2xl border border-slate-200/80 dark:border-white/[0.07] bg-slate-100/70 dark:bg-white/[0.03] text-sm font-mono font-bold text-slate-800 dark:text-white flex items-center tabular-nums">
              {totalCementPreview > 0 ? `${totalCementPreview.toLocaleString('tr-TR')} kg` : 'Otomatik hesaplanır'}
            </div>
          </div>
          <div>
            <label className={labelClass}>
              Tahmini Süre (
              {isLiterMode
                ? `${getLiterPerMin(maintSettings)} L/dk → ${effKgRatePreview} kg/dk`
                : `${effKgRatePreview} kg/dk`}
              )
            </label>
            <div className="px-4 py-2.5 min-h-[46px] rounded-2xl border border-[#3B82F6]/25 bg-[#3B82F6]/10 text-sm font-mono font-bold text-[#2563EB] dark:text-[#60A5FA] flex items-center tabular-nums">
              {wellDurPreview > 0 ? `${wellDurPreview} dk / kuyu` : '—'}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-3">
          <div>
            <label htmlFor="proj-sc" className={labelClass}>
              S/Ç Oranı
            </label>
            <input
              id="proj-sc"
              type="text"
              value={scRatio}
              onChange={(e) => setScRatio(e.target.value)}
              placeholder="1/1"
              className={`${inputClass} font-mono`}
            />
          </div>
          <div>
            <label htmlFor="proj-dia" className={labelClass}>
              Çap (cm)
            </label>
            <input
              id="proj-dia"
              type="number"
              inputMode="numeric"
              value={diameter}
              onChange={(e) => setDiameter(e.target.value)}
              placeholder="60"
              className={`${inputClass} font-mono tabular-nums`}
            />
          </div>
          <div>
            <label htmlFor="proj-depth" className={labelClass}>
              Derinlik (m)
            </label>
            <input
              id="proj-depth"
              type="number"
              inputMode="decimal"
              step="0.1"
              value={depth}
              onChange={(e) => setDepth(e.target.value)}
              placeholder="8"
              className={`${inputClass} font-mono tabular-nums`}
            />
          </div>
        </div>

        {slurryPreview && (
          <div className="px-4 py-2.5 rounded-2xl bg-cyan-500/[0.07] dark:bg-cyan-500/[0.1] border border-cyan-500/25 flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums">
            <span className="font-sans font-semibold text-cyan-800 dark:text-cyan-300">
              Kuyu Başı Şerbet
            </span>
            <span className="font-bold text-slate-900 dark:text-white">
              {slurryPreview.totalLiters.toLocaleString('tr-TR')} L{' '}
              <span className="font-normal text-slate-500 dark:text-slate-400">
                (Su: {slurryPreview.waterKg.toLocaleString('tr-TR')} kg ·{' '}
                {slurryPreview.densityKgPerL.toFixed(2).replace('.', ',')} kg/L)
              </span>
            </span>
          </div>
        )}

        {techPreview && (
          <div className="px-4 py-2.5 rounded-2xl bg-indigo-500/[0.07] dark:bg-indigo-500/[0.11] border border-indigo-500/25 grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono tabular-nums">
            <div>
              <span className="font-sans text-[10px] text-slate-500 dark:text-slate-400 block">
                Kolon Hacmi
              </span>
              <strong className="text-slate-900 dark:text-white">
                {techPreview.columnVolumeM3.toFixed(2).replace('.', ',')} m³
              </strong>
            </div>
            <div>
              <span className="font-sans text-[10px] text-slate-500 dark:text-slate-400 block">
                Dozaj
              </span>
              <strong className="text-indigo-700 dark:text-indigo-300">
                {techPreview.cementDosageKgPerM3} kg/m³
              </strong>
            </div>
            <div>
              <span className="font-sans text-[10px] text-slate-500 dark:text-slate-400 block">
                Metre Başı
              </span>
              <strong className="text-slate-900 dark:text-white">
                {techPreview.cementPerMeterKg} kg/m
              </strong>
            </div>
            <div>
              <span className="font-sans text-[10px] text-slate-500 dark:text-slate-400 block">
                BRN İndeksi
              </span>
              <strong
                className={
                  techPreview.brnStatus === 'good'
                    ? 'text-emerald-600 dark:text-[#10D98B]'
                    : techPreview.brnStatus === 'borderline'
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-rose-600 dark:text-[#FF5C77]'
                }
              >
                {techPreview.brn} dev/m
              </strong>
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 gap-3 pt-2">
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-1.5 px-4 py-3 min-h-[48px] rounded-2xl text-sm font-extrabold bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-100 text-white dark:text-[#070812] transition-colors cursor-pointer"
          >
            <span>{editingProject ? 'Projeyi Güncelle' : '+ Proje Ekle'}</span>
          </button>
          <button
            type="button"
            onClick={clearProject}
            className="inline-flex items-center justify-center px-4 py-3 min-h-[48px] rounded-2xl text-sm font-semibold border border-slate-200 dark:border-white/[0.1] bg-slate-50 hover:bg-slate-100 dark:bg-white/[0.06] dark:hover:bg-white/[0.11] text-slate-800 dark:text-white transition-colors cursor-pointer"
          >
            Temizle
          </button>
        </div>
      </form>
    </div>
  );
};
