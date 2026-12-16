import { DailyRecord, DegisimRecord, DegisimType, DowntimeLog, DowntimeReason, MaintSettings, Project, ProjectETA, PumpRateMode, SantralSettings } from '../types/dsm';

export const TURKISH_MONTHS = [
  'Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran',
  'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık',
];

export const TURKISH_MONTHS_SHORT = [
  'Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz',
  'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara',
];

export const TURKISH_DAYS_SHORT = ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt'];

export const DEFAULT_CITY = 'Sakarya';
export const DEFAULT_DISTRICT = 'Karasu';

export const DEFAULT_OPERATOR = 'Serdar Acar';
export const PRESET_OPERATORS = [
  'Serdar Acar',
  'Cengiz Aydın',
  'Tayfun Kocaman',
  'Enis Batur',
  'Anıl Aydın',
] as const;

export const KARASU_NEIGHBORHOODS = [
  'Adatepe Köyü',
  'Akkum Köyü',
  'Ardıçbeli Köyü',
  'Aşağıaziziye',
  'Aşağıincilli',
  'Camitepe Köyü',
  'Çatalövez Köyü',
  'Darıçayırı Köyü',
  'Denizköy Köyü',
  'Edişe Köyü',
  'Gölköprü Köyü',
  'Hürriyet Köyü',
  'İhsaniye Köyü',
  'Kabakoz',
  'Kancalar Köyü',
  'Karamüezzinler Köyü',
  'Karanlıkdere Köyü',
  'Karapınar Köyü',
  'Karasu Köyü',
  'Kızılcık Köyü',
  'Kurudere/Atatürk Köyü',
  'Kurudere/Kıran Köyü',
  'Kurudere/Kocataş Köyü',
  'Kurudere/Orta Köyü',
  'Kurumeşe Köyü',
  'Kuyumculu Köyü',
  'Kuzuluk',
  'Limandere Köyü',
  'Manavpınar Köyü',
  'Ortaköy Köyü',
  'Paralı Köyü',
  'Resuller Köyü',
  'Subatağı Köyü',
  'Taşlıgeçit Köyü',
  'Tepetarla Köyü',
  'Tuzla Köyü',
  'Üçoluk Köyü',
  'Yassıgeçit Köyü',
  'Yenidoğan Köyü',
  'Yenimahalle',
  'Yeşilköy Köyü',
  'Yukarıaziziye',
  'Yukarıincili',
  'Yuvalıdere Köyü',
] as const;

export function formatProjectAdaParsel(
  p: Pick<Project, 'ada' | 'parsel'>,
  compact = false
): string {
  const ada = (p.ada || '').trim();
  const parsel = (p.parsel || '').trim();
  if (ada && parsel) return compact ? `${ada}/${parsel}` : `${ada} Ada / ${parsel} Parsel`;
  if (ada) return `${ada} Ada`;
  if (parsel) return `${parsel} Parsel`;
  return '';
}

export function formatProjectLocation(
  p: Pick<Project, 'city' | 'district' | 'neighborhood' | 'ada' | 'parsel'>,
  options?: { compact?: boolean; includeCityDistrict?: boolean }
): string {
  const compact = options?.compact ?? false;
  const includeCityDistrict = options?.includeCityDistrict ?? false;
  const city = (p.city || '').trim();
  const district = (p.district || '').trim();
  const neighborhood = (p.neighborhood || '').trim();
  const adaParsel = formatProjectAdaParsel(p, compact);

  const isCustomArea =
    (Boolean(district) && district.toLocaleLowerCase('tr-TR') !== 'karasu') ||
    (Boolean(city) && city.toLocaleLowerCase('tr-TR') !== 'sakarya');

  const areaStr = [district, city].filter(Boolean).join(' / ');
  const parts: string[] = [];

  if (neighborhood) parts.push(neighborhood);
  if (adaParsel) parts.push(adaParsel);

  if (!parts.length) {
    return includeCityDistrict && isCustomArea ? areaStr : '';
  }

  if ((includeCityDistrict || isCustomArea) && areaStr) {
    parts.push(areaStr);
  }

  return parts.join(' · ');
}

export function formatProjectOptionLabel(p: Project, suffix?: string): string {
  const loc = formatProjectLocation(p, { compact: true });
  const parts = [p.company];
  if (loc) parts.push(loc);
  const base = parts.join(' — ');
  return suffix ? `${base} (${suffix})` : base;
}

export interface DowntimeReasonMeta {
  id: import('../types/dsm').DowntimeReason;
  label: string;
  shortLabel: string;
  colorHex: string;
  canvasFill: string;
  canvasBorder: string;
  badgeClass: string;
  cellClass: string;
}

export const DOWNTIME_REASONS: readonly DowntimeReasonMeta[] = [
  {
    id: 'cement',
    label: 'Çimento Bekleme',
    shortLabel: 'Çim.B.',
    colorHex: '#F59E0B',
    canvasFill: 'rgba(245, 158, 11, 0.14)',
    canvasBorder: 'rgba(245, 158, 11, 0.45)',
    badgeClass:
      'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/30',
    cellClass:
      'bg-amber-500/[0.11] dark:bg-amber-500/[0.14] border-amber-500/35 hover:bg-amber-500/[0.18]',
  },
  {
    id: 'breakdown',
    label: 'Makine Arıza',
    shortLabel: 'Arıza',
    colorHex: '#F43F5E',
    canvasFill: 'rgba(244, 63, 94, 0.14)',
    canvasBorder: 'rgba(244, 63, 94, 0.45)',
    badgeClass:
      'bg-rose-500/12 text-rose-700 dark:text-[#FF5C77] border-rose-500/30',
    cellClass:
      'bg-rose-500/[0.11] dark:bg-rose-500/[0.14] border-rose-500/35 hover:bg-rose-500/[0.18]',
  },
  {
    id: 'pump_fault',
    label: 'Pompa Arızası',
    shortLabel: 'Pompa',
    colorHex: '#FB7185',
    canvasFill: 'rgba(251, 113, 133, 0.14)',
    canvasBorder: 'rgba(251, 113, 133, 0.45)',
    badgeClass:
      'bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/30',
    cellClass:
      'bg-rose-500/[0.11] dark:bg-rose-500/[0.14] border-rose-500/35 hover:bg-rose-500/[0.18]',
  },
  {
    id: 'drill_weld',
    label: 'Matkap Kaynak',
    shortLabel: 'Kaynak',
    colorHex: '#FB923C',
    canvasFill: 'rgba(251, 146, 60, 0.14)',
    canvasBorder: 'rgba(251, 146, 60, 0.45)',
    badgeClass:
      'bg-orange-500/12 text-orange-700 dark:text-orange-300 border-orange-500/30',
    cellClass:
      'bg-orange-500/[0.11] dark:bg-orange-500/[0.14] border-orange-500/35 hover:bg-orange-500/[0.18]',
  },
  {
    id: 'gen_maint',
    label: 'Jeneratör Bakımı',
    shortLabel: 'Jen.Bak.',
    colorHex: '#22D3EE',
    canvasFill: 'rgba(34, 211, 238, 0.14)',
    canvasBorder: 'rgba(34, 211, 238, 0.45)',
    badgeClass:
      'bg-cyan-500/12 text-cyan-700 dark:text-cyan-300 border-cyan-500/30',
    cellClass:
      'bg-cyan-500/[0.11] dark:bg-cyan-500/[0.14] border-cyan-500/35 hover:bg-cyan-500/[0.18]',
  },
  {
    id: 'gen_fault',
    label: 'Jeneratör Arızası',
    shortLabel: 'Jen.Arz.',
    colorHex: '#EF4444',
    canvasFill: 'rgba(239, 68, 68, 0.14)',
    canvasBorder: 'rgba(239, 68, 68, 0.45)',
    badgeClass:
      'bg-red-500/12 text-red-700 dark:text-red-300 border-red-500/30',
    cellClass:
      'bg-red-500/[0.11] dark:bg-red-500/[0.14] border-red-500/35 hover:bg-red-500/[0.18]',
  },
  {
    id: 'plant_fault',
    label: 'Santral Arıza',
    shortLabel: 'Snt.Arz.',
    colorHex: '#E879F9',
    canvasFill: 'rgba(232, 121, 249, 0.14)',
    canvasBorder: 'rgba(232, 121, 249, 0.45)',
    badgeClass:
      'bg-fuchsia-500/12 text-fuchsia-700 dark:text-fuchsia-300 border-fuchsia-500/30',
    cellClass:
      'bg-fuchsia-500/[0.11] dark:bg-fuchsia-500/[0.14] border-fuchsia-500/35 hover:bg-fuchsia-500/[0.18]',
  },
  {
    id: 'plant_maint',
    label: 'Santral Bakım',
    shortLabel: 'Snt.Bak.',
    colorHex: '#2DD4BF',
    canvasFill: 'rgba(45, 212, 191, 0.14)',
    canvasBorder: 'rgba(45, 212, 191, 0.45)',
    badgeClass:
      'bg-teal-500/12 text-teal-700 dark:text-teal-300 border-teal-500/30',
    cellClass:
      'bg-teal-500/[0.11] dark:bg-teal-500/[0.14] border-teal-500/35 hover:bg-teal-500/[0.18]',
  },
  {
    id: 'site',
    label: 'Saha Hazır Değil',
    shortLabel: 'Saha',
    colorHex: '#A78BFA',
    canvasFill: 'rgba(139, 92, 246, 0.14)',
    canvasBorder: 'rgba(139, 92, 246, 0.45)',
    badgeClass:
      'bg-violet-500/12 text-violet-700 dark:text-violet-300 border-violet-500/30',
    cellClass:
      'bg-violet-500/[0.11] dark:bg-violet-500/[0.14] border-violet-500/35 hover:bg-violet-500/[0.18]',
  },
  {
    id: 'weather',
    label: 'Yağmur / Hava',
    shortLabel: 'Hava',
    colorHex: '#38BDF8',
    canvasFill: 'rgba(56, 189, 248, 0.14)',
    canvasBorder: 'rgba(56, 189, 248, 0.45)',
    badgeClass:
      'bg-sky-500/12 text-sky-700 dark:text-sky-300 border-sky-500/30',
    cellClass:
      'bg-sky-500/[0.11] dark:bg-sky-500/[0.14] border-sky-500/35 hover:bg-sky-500/[0.18]',
  },
  {
    id: 'other',
    label: 'Diğer Duruş',
    shortLabel: 'Duruş',
    colorHex: '#94A3B8',
    canvasFill: 'rgba(148, 163, 184, 0.13)',
    canvasBorder: 'rgba(148, 163, 184, 0.4)',
    badgeClass:
      'bg-slate-500/12 text-slate-700 dark:text-slate-300 border-slate-400/30',
    cellClass:
      'bg-slate-500/[0.1] dark:bg-white/[0.06] border-slate-400/35 dark:border-white/[0.18] hover:bg-slate-500/[0.15]',
  },
] as const;

export function getDowntimeReasonMeta(
  reason: import('../types/dsm').DowntimeReason
): DowntimeReasonMeta {
  return DOWNTIME_REASONS.find((r) => r.id === reason) || DOWNTIME_REASONS[DOWNTIME_REASONS.length - 1];
}

export function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

export function roundHours(val: number): number {
  return Math.max(0, round1(val));
}

/** Standart Portland Çimento (CEM I 42,5 R) özgül ağırlığı: 3,15 kg/L (Su: 1,00 kg/L) */
export const CEMENT_SPECIFIC_GRAVITY = 3.15;
export const DEFAULT_LITERS_PER_KG_SC1 = 1 + 1 / CEMENT_SPECIFIC_GRAVITY;

export interface SlurryMixResult {
  cementKg: number;
  waterKg: number;
  wcRatio: number;
  totalLiters: number;
  totalMassKg: number;
  densityKgPerL: number;
  litersPerKgCement: number;
}

/** "1/1", "0,8", "0.8/1", "1,2", "4/5" gibi S/Ç ifadelerini sayısal su/çimento oranına çevirir. */
export function parseScRatio(scRatio?: string | number | null): number {
  if (typeof scRatio === 'number') {
    return Number.isFinite(scRatio) && scRatio > 0 ? Math.min(3, Math.max(0.3, scRatio)) : 1;
  }
  const raw = String(scRatio ?? '').trim().replace(/,/g, '.');
  if (!raw) return 1;

  const sep = raw.includes('/') ? '/' : raw.includes(':') ? ':' : null;
  if (sep) {
    const parts = raw.split(sep).map((s) => parseFloat(s.trim()));
    if (parts.length >= 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1]) && parts[0] > 0 && parts[1] > 0) {
      return Math.min(3, Math.max(0.3, parts[0] / parts[1]));
    }
  }
  const val = parseFloat(raw);
  if (Number.isFinite(val) && val > 0) {
    return Math.min(3, Math.max(0.3, val));
  }
  return 1;
}

/** Literatür formülü: V_şerbet (L) = Su (kg) / 1.00 + Çimento (kg) / 3.15 */
export function calcSlurryMix(cementKg: number, scRatio?: string | number | null): SlurryMixResult {
  const c = Math.max(0, Number(cementKg) || 0);
  const wc = parseScRatio(scRatio);
  const litersPerKgCement = wc + 1 / CEMENT_SPECIFIC_GRAVITY;
  const waterKgExact = c * wc;
  const totalLitersExact = c * litersPerKgCement;
  const totalMassKgExact = c + waterKgExact;
  const densityKgPerL = Math.round(((1 + wc) / litersPerKgCement) * 100) / 100;

  return {
    cementKg: round1(c),
    waterKg: Math.round(waterKgExact),
    wcRatio: Math.round(wc * 100) / 100,
    totalLiters: round1(totalLitersExact),
    totalMassKg: Math.round(totalMassKgExact),
    densityKgPerL,
    litersPerKgCement,
  };
}

export function getKgPerMin(maint: MaintSettings): number {
  const r = Number(maint.kgPerMin);
  return r && r > 0 ? r : 68;
}

export function getPumpRateMode(maint?: MaintSettings): PumpRateMode {
  return maint?.pumpRateMode === 'liter' ? 'liter' : 'kg';
}

export function getLiterPerMin(maint: MaintSettings): number {
  const l = Number(maint.literPerMin);
  if (l && l > 0) return round1(l);
  return round1(getKgPerMin(maint) * DEFAULT_LITERS_PER_KG_SC1);
}

/** Aktif pompa moduna (kg/dk veya L/dk + S/Ç) göre efektif çimento basım hızını (kg/dk) döndürür. */
export function getEffectiveKgPerMin(maint: MaintSettings, scRatio?: string | number | null): number {
  if (getPumpRateMode(maint) === 'liter') {
    const wc = parseScRatio(scRatio);
    const lPerKg = wc + 1 / CEMENT_SPECIFIC_GRAVITY;
    return Math.max(1, round1(getLiterPerMin(maint) / lPerKg));
  }
  return getKgPerMin(maint);
}

/** Aktif pompa moduna göre efektif şerbet debisini (L/dk) döndürür. */
export function getEffectiveLiterPerMin(maint: MaintSettings, scRatio?: string | number | null): number {
  if (getPumpRateMode(maint) === 'liter') {
    return getLiterPerMin(maint);
  }
  const wc = parseScRatio(scRatio);
  return round1(getKgPerMin(maint) * (wc + 1 / CEMENT_SPECIFIC_GRAVITY));
}

export function getMachineRpm(maint?: MaintSettings): number {
  const v = Number(maint?.rpm);
  return v && v > 0 ? v : 40;
}

export function getMachineBladeCount(maint?: MaintSettings): number {
  const v = Number(maint?.bladeCount);
  return v && v > 0 ? Math.round(v) : 6;
}

export function getInjectionDownPct(maint?: MaintSettings): number {
  const v = maint?.injectionDownPct;
  if (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100) {
    return Math.round(v);
  }
  return 50;
}

export function formatDurationMinSec(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  if (m === 0) return `${rem} sn`;
  if (rem === 0) return `${m} dk`;
  return `${m} dk ${String(rem).padStart(2, '0')} sn`;
}

export interface DsmTechnicalMetrics {
  diameterCm: number;
  depthM: number;
  areaM2: number;
  columnVolumeM3: number;
  totalVolumeM3: number;
  cementDosageKgPerM3: number;
  cementPerMeterKg: number;
  slurryPerMeterL: number;
  binderVolumeRatioPct: number;
  effectiveKgPerMin: number;
  effectiveLiterPerMin: number;
  totalMinPerMeter: number;
  totalSecPerMeter: number;
  downPct: number;
  upPct: number;
  downSpeedMPerMin: number | null;
  downSecPerMeter: number | null;
  downTotalMin: number | null;
  downTotalSec: number | null;
  upSpeedMPerMin: number | null;
  upSecPerMeter: number | null;
  upTotalMin: number | null;
  upTotalSec: number | null;
  totalWellMin: number;
  totalWellSec: number;
  rpm: number;
  bladeCount: number;
  brn: number;
  brnStatus: 'good' | 'borderline' | 'low';
  brnLabel: string;
}

/**
 * DSM Geoteknik Teknik Hesap Motoru (EN 14679 / FHWA-HRT-13-046 / CDIT):
 * - Kolon Hacmi: V = π × (D/2)² × L
 * - Çimento Dozajı: kg/m³
 * - İniş / Çıkış Hızı: v = Q_pompa / Q_metre
 * - Blade Rotation Number (BRN): T = ΣM × N × (dk/m) [hedef ≥ 360 devir/m]
 */
export function calcDsmTechnicalMetrics(params: {
  diameterCm: number;
  depthM: number;
  cementPerWellKg: number;
  wellCount?: number;
  scRatio?: string | number | null;
  maint: MaintSettings;
  downPctOverride?: number;
  rpmOverride?: number;
  bladeCountOverride?: number;
}): DsmTechnicalMetrics | null {
  const diameterCm = Number(params.diameterCm) || 0;
  const depthM = Number(params.depthM) || 0;
  const cementPerWellKg = Number(params.cementPerWellKg) || 0;
  if (diameterCm <= 0 || depthM <= 0 || cementPerWellKg <= 0) return null;

  const radiusM = diameterCm / 200;
  const areaM2 = Math.PI * radiusM * radiusM;
  const columnVolumeM3Exact = areaM2 * depthM;
  const wellCount = Math.max(0, Number(params.wellCount) || 0);

  const slurry = calcSlurryMix(cementPerWellKg, params.scRatio);
  const cementDosageKgPerM3 = Math.round(cementPerWellKg / columnVolumeM3Exact);
  const cementPerMeterKg = round1(cementPerWellKg / depthM);
  const slurryPerMeterLExact = slurry.totalLiters / depthM;
  const binderVolumeRatioPct = Math.round(((slurry.totalLiters / 1000) / columnVolumeM3Exact) * 100);

  const effectiveKgPerMin = getEffectiveKgPerMin(params.maint, params.scRatio);
  const effectiveLiterPerMin = getEffectiveLiterPerMin(params.maint, params.scRatio);
  const totalMinPerMeterExact = effectiveLiterPerMin > 0 ? slurryPerMeterLExact / effectiveLiterPerMin : 0;
  const totalSecPerMeter = Math.round(totalMinPerMeterExact * 60);

  const rawDown =
    params.downPctOverride !== undefined
      ? params.downPctOverride
      : getInjectionDownPct(params.maint);
  const downPct = Math.min(100, Math.max(0, Math.round(rawDown)));
  const upPct = 100 - downPct;

  const downSlurryPerM = slurryPerMeterLExact * (downPct / 100);
  const upSlurryPerM = slurryPerMeterLExact * (upPct / 100);

  const downSpeedMPerMin =
    downPct > 0 && downSlurryPerM > 0
      ? Math.round((effectiveLiterPerMin / downSlurryPerM) * 100) / 100
      : null;
  const downSecPerMeter =
    downPct > 0 && effectiveLiterPerMin > 0
      ? Math.round((downSlurryPerM / effectiveLiterPerMin) * 60)
      : null;

  const upSpeedMPerMin =
    upPct > 0 && upSlurryPerM > 0
      ? Math.round((effectiveLiterPerMin / upSlurryPerM) * 100) / 100
      : null;
  const upSecPerMeter =
    upPct > 0 && effectiveLiterPerMin > 0
      ? Math.round((upSlurryPerM / effectiveLiterPerMin) * 60)
      : null;

  const totalWellMinExact = totalMinPerMeterExact * depthM;
  const totalWellSec = Math.round(totalWellMinExact * 60);
  const downTotalMinExact = downPct > 0 ? totalWellMinExact * (downPct / 100) : null;
  const downTotalSec = downTotalMinExact !== null ? Math.round(downTotalMinExact * 60) : null;
  const upTotalMinExact = upPct > 0 ? totalWellMinExact * (upPct / 100) : null;
  const upTotalSec = upTotalMinExact !== null ? Math.round(upTotalMinExact * 60) : null;

  const rpm =
    params.rpmOverride !== undefined && params.rpmOverride > 0
      ? params.rpmOverride
      : getMachineRpm(params.maint);
  const bladeCount =
    params.bladeCountOverride !== undefined && params.bladeCountOverride > 0
      ? Math.round(params.bladeCountOverride)
      : getMachineBladeCount(params.maint);

  // Islak karışım BRN: T = ΣM × N × (dk/m)
  const brn = Math.round(bladeCount * rpm * totalMinPerMeterExact);
  const brnStatus: 'good' | 'borderline' | 'low' =
    brn >= 360 ? 'good' : brn >= 270 ? 'borderline' : 'low';
  const brnLabel =
    brnStatus === 'good'
      ? 'Yeterli (≥ 360)'
      : brnStatus === 'borderline'
        ? 'Sınırda (270–359)'
        : 'Düşük (< 270)';

  return {
    diameterCm,
    depthM,
    areaM2: Math.round(areaM2 * 100) / 100,
    columnVolumeM3: Math.round(columnVolumeM3Exact * 100) / 100,
    totalVolumeM3: round1(columnVolumeM3Exact * wellCount),
    cementDosageKgPerM3,
    cementPerMeterKg,
    slurryPerMeterL: round1(slurryPerMeterLExact),
    binderVolumeRatioPct,
    effectiveKgPerMin,
    effectiveLiterPerMin,
    totalMinPerMeter: Math.round(totalMinPerMeterExact * 100) / 100,
    totalSecPerMeter,
    downPct,
    upPct,
    downSpeedMPerMin,
    downSecPerMeter,
    downTotalMin: downTotalMinExact !== null ? round1(downTotalMinExact) : null,
    downTotalSec,
    upSpeedMPerMin,
    upSecPerMeter,
    upTotalMin: upTotalMinExact !== null ? round1(upTotalMinExact) : null,
    upTotalSec,
    totalWellMin: round1(totalWellMinExact),
    totalWellSec,
    rpm,
    bladeCount,
    brn,
    brnStatus,
    brnLabel,
  };
}

export function getMinutesPerWell(projectId: number, projects: Project[], maint: MaintSettings): number {
  const p = projects.find((pr) => pr.id === projectId);
  const rate = getEffectiveKgPerMin(maint, p?.scRatio);
  if (p && p.cementPerWell && p.cementPerWell > 0) {
    return p.cementPerWell / rate;
  }
  return 16;
}

export function wellsToHours(wells: number, projectId: number, projects: Project[], maint: MaintSettings): number {
  const mins = getMinutesPerWell(projectId, projects, maint);
  return ((Number(wells) || 0) * mins) / 60;
}

export function getLocalTodayStr(): string {
  const d = new Date();
  return (
    d.getFullYear() +
    '-' +
    String(d.getMonth() + 1).padStart(2, '0') +
    '-' +
    String(d.getDate()).padStart(2, '0')
  );
}

export function fmtDate(d: Date | string | null | undefined): string {
  if (!d) return '—';
  const dt = d instanceof Date ? d : new Date(d.includes('T') ? d : `${d}T00:00:00`);
  if (Number.isNaN(dt.getTime())) return String(d);
  return dt.toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

export function fmtDateShort(d: Date | string | null | undefined): string {
  if (!d) return '—';
  const dt = d instanceof Date ? d : new Date(d.includes('T') ? d : `${d}T00:00:00`);
  if (Number.isNaN(dt.getTime())) return String(d);
  return dt.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' });
}

export function calcElapsedDays(dateStr: string): number {
  if (!dateStr) return 0;
  const start = new Date(dateStr.includes('T') ? dateStr : `${dateStr}T00:00:00`);
  return Math.max(0, Math.floor((Date.now() - start.getTime()) / 86400000));
}

export function getCompletedWells(pid: number, records: DailyRecord[]): number {
  return records
    .filter((r) => r.projectId === pid)
    .reduce((sum, r) => sum + (Number(r.wells) || 0), 0);
}

/**
 * Computes elapsed days for a project.
 * For completed projects (completed wells >= target wellCount), freezes the duration
 * between project start (or earliest well date) and the final well record date so
 * finished sites do not keep aging forever.
 */
export function calcProjectElapsedDays(project: Project, records: DailyRecord[]): number {
  const comp = getCompletedWells(project.id, records);
  if (project.wellCount > 0 && comp >= project.wellCount) {
    const wellDates = records
      .filter((r) => r.projectId === project.id && (Number(r.wells) || 0) > 0 && r.wellsDate)
      .map((r) => r.wellsDate as string)
      .sort();
    if (wellDates.length > 0) {
      const endDateStr = wellDates[wellDates.length - 1];
      const startDateStr =
        project.date && project.date <= endDateStr ? project.date : wellDates[0];
      const startDt = new Date(
        startDateStr.includes('T') ? startDateStr : `${startDateStr}T00:00:00`
      );
      const endDt = new Date(endDateStr.includes('T') ? endDateStr : `${endDateStr}T00:00:00`);
      if (!Number.isNaN(startDt.getTime()) && !Number.isNaN(endDt.getTime())) {
        return Math.max(1, Math.round((endDt.getTime() - startDt.getTime()) / 86400000) + 1);
      }
    }
  }
  return calcElapsedDays(project.date);
}

export function getProjectSiloIn(pid: number, records: DailyRecord[]): number {
  return records
    .filter((r) => r.projectId === pid)
    .reduce((sum, r) => sum + (Number(r.siloCement) || 0), 0);
}

const DEFAULT_WORK_SHIFTS: ReadonlyArray<readonly [number, number]> = [
  [9 * 60 + 15, 11 * 60 + 45], // 09:15 - 11:45 (150 dk)
  [13 * 60 + 15, 16 * 60 + 15], // 13:15 - 16:15 (180 dk)
];
const DEFAULT_WORK_MINS_PER_DAY = 330; // 150 + 180 dk

function parseTimeMins(v: string | undefined, fallback: number): number {
  if (typeof v !== 'string') return fallback;
  const m = v.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return fallback;
  const h = Number(m[1]);
  const n = Number(m[2]);
  return h >= 0 && h <= 23 && n >= 0 && n <= 59 ? h * 60 + n : fallback;
}

function fmtMinsHHMM(m: number): string {
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

export interface WorkScheduleInfo {
  slots: ReadonlyArray<readonly [number, number]>;
  dailyMin: number;
  sun: boolean;
  label: string;
  workStart: string;
  lunchStart: string;
  lunchEnd: string;
  workEnd: string;
  firstEnd: number;
  lastEnd: number;
}

export function getWorkSchedule(maint?: MaintSettings): WorkScheduleInfo {
  const s1 = parseTimeMins(maint?.workStart, 555);
  const e1 = parseTimeMins(maint?.lunchStart, 705);
  const s2 = parseTimeMins(maint?.lunchEnd, 795);
  const e2 = parseTimeMins(maint?.workEnd, 975);
  const sun = Boolean(maint?.workSunday);
  const slots: ReadonlyArray<readonly [number, number]> =
    s1 < e1 && e1 < s2 && s2 < e2
      ? [
          [s1, e1],
          [s2, e2],
        ]
      : s1 < e2
        ? [[s1, e2]]
        : DEFAULT_WORK_SHIFTS;
  const dailyMin = slots.reduce((a, b) => a + (b[1] - b[0]), 0) || DEFAULT_WORK_MINS_PER_DAY;
  const dl = sun ? 'Pzt–Paz' : 'Pzt–Cmt';
  const label =
    slots.length === 2
      ? `${dl} ${fmtMinsHHMM(slots[0][0])}–${fmtMinsHHMM(slots[0][1])} / ${fmtMinsHHMM(slots[1][0])}–${fmtMinsHHMM(slots[1][1])}`
      : `${dl} ${fmtMinsHHMM(slots[0][0])}–${fmtMinsHHMM(slots[0][1])}`;
  return {
    slots,
    dailyMin,
    sun,
    label,
    workStart: fmtMinsHHMM(s1),
    lunchStart: fmtMinsHHMM(e1),
    lunchEnd: fmtMinsHHMM(s2),
    workEnd: fmtMinsHHMM(e2),
    firstEnd: slots[0][1],
    lastEnd: slots[slots.length - 1][1],
  };
}

function isWorkDay(d: Date, maint?: MaintSettings): boolean {
  return maint?.workSunday ? true : d.getDay() !== 0;
}

function getMinutesOfDay(d: Date): number {
  return d.getHours() * 60 + d.getMinutes();
}

function setDayAndMinutes(base: Date, addDays: number, totalMins: number): Date {
  const dt = new Date(base.getFullYear(), base.getMonth(), base.getDate() + addDays, 0, 0, 0, 0);
  dt.setHours(Math.floor(totalMins / 60), totalMins % 60, 0, 0);
  return dt;
}

function addWorkDays(from: Date, workDays: number, maint?: MaintSettings): Date {
  const target = Math.max(0, Math.round(workDays));
  const dt = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  if (target === 0) return dt;
  let added = 0;
  while (added < target) {
    dt.setDate(dt.getDate() + 1);
    if (isWorkDay(dt, maint)) added += 1;
  }
  return dt;
}

function simulateWorkDepletion(now: Date, workMinutesNeeded: number, maint?: MaintSettings): Date {
  const ws = getWorkSchedule(maint);
  let rem = Math.max(0, workMinutesNeeded);
  const nowMins = getMinutesOfDay(now);

  for (let dayOffset = 0; dayOffset < 1095; dayOffset++) {
    const candidate = new Date(now.getFullYear(), now.getMonth(), now.getDate() + dayOffset);
    if (!isWorkDay(candidate, maint)) continue;

    for (const [sStart, sEnd] of ws.slots) {
      const effectiveStart = dayOffset === 0 ? Math.max(sStart, nowMins) : sStart;
      if (effectiveStart >= sEnd) continue;

      const available = sEnd - effectiveStart;
      if (rem <= available) {
        return setDayAndMinutes(now, dayOffset, Math.round(effectiveStart + rem));
      }
      rem -= available;
    }
  }

  return setDayAndMinutes(now, 1095, ws.slots[0][0]);
}

export function calcProjectETA(
  pid: number,
  projects: Project[],
  records: DailyRecord[],
  maint?: MaintSettings
): ProjectETA | null {
  const p = projects.find((pr) => pr.id === pid);
  if (!p) return null;
  const comp = getCompletedWells(pid, records);
  const rem = Math.max(0, p.wellCount - comp);
  if (rem === 0) return { done: true };

  const now = new Date();
  const ws = getWorkSchedule(maint);
  const dailyMin = ws.dailyMin;
  const cpw = Number(p.cementPerWell) || 0;
  const kgPerMin = maint ? getEffectiveKgPerMin(maint, p.scRatio) : 68;
  const kgPerHour = Math.round(kgPerMin * 60);
  const dailyKgCapacity = kgPerMin * dailyMin;

  // Real field pace (requires at least 3 production days on this project)
  const dayMap: Record<string, number> = {};
  records.forEach((r) => {
    if (r.projectId === pid && r.wellsDate && (Number(r.wells) || 0) > 0) {
      dayMap[r.wellsDate] = (dayMap[r.wellsDate] || 0) + (Number(r.wells) || 0);
    }
  });
  const dayKeys = Object.keys(dayMap).sort();
  let fieldAvgPerDay: number | undefined;
  let fieldDaysLeft: number | undefined;
  let fieldDateText: string | undefined;

  if (dayKeys.length >= 3) {
    const recent = dayKeys.slice(-7);
    const rawFieldAvg = recent.reduce((s, k) => s + dayMap[k], 0) / recent.length;
    if (rawFieldAvg > 0) {
      fieldAvgPerDay = round1(rawFieldAvg);
      fieldDaysLeft = Math.max(1, Math.ceil(rem / rawFieldAvg));
      fieldDateText = fmtDateShort(addWorkDays(now, fieldDaysLeft, maint));
    }
  }

  // Primary ETA: lossless pump-rate target (works from Day 0, respects work schedule)
  if (cpw > 0 && kgPerMin > 0) {
    const remCementKg = rem * cpw;
    const workMinsNeeded = remCementKg / kgPerMin;
    const workHoursLeft = round1(workMinsNeeded / 60);
    const daysLeft = Math.max(1, Math.ceil(workMinsNeeded / dailyMin));
    const pumpWellsPerDay = round1(dailyKgCapacity / cpw);
    const estDate = simulateWorkDepletion(now, workMinsNeeded, maint);

    return {
      done: false,
      avgPerDay: pumpWellsPerDay,
      daysLeft,
      workHoursLeft,
      kgPerHour,
      dateText: fmtDateShort(estDate),
      ...(fieldAvgPerDay !== undefined
        ? { fieldAvgPerDay, fieldDaysLeft, fieldDateText }
        : {}),
    };
  }

  // Fallback if cementPerWell is not set on project
  if (dayKeys.length > 0) {
    const recent = dayKeys.slice(-7);
    const avgPerDay = recent.reduce((s, k) => s + dayMap[k], 0) / recent.length;
    if (avgPerDay > 0) {
      const daysLeft = Math.max(1, Math.ceil(rem / avgPerDay));
      return {
        done: false,
        avgPerDay: round1(avgPerDay),
        daysLeft,
        dateText: fmtDateShort(addWorkDays(now, daysLeft, maint)),
      };
    }
  }

  return null;
}

function getNextWorkStart(now: Date, maint?: MaintSettings): Date {
  const ws = getWorkSchedule(maint);
  const nowMins = getMinutesOfDay(now);
  for (let dayOffset = 0; dayOffset < 14; dayOffset++) {
    const candidate = new Date(now.getFullYear(), now.getMonth(), now.getDate() + dayOffset);
    if (!isWorkDay(candidate, maint)) continue;

    for (const [sStart, sEnd] of ws.slots) {
      const effectiveStart = dayOffset === 0 ? Math.max(sStart, nowMins) : sStart;
      if (effectiveStart < sEnd) {
        return setDayAndMinutes(candidate, 0, effectiveStart);
      }
    }
  }
  return now;
}

function calendarDayDiff(from: Date, to: Date): number {
  const a = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  const b = new Date(to.getFullYear(), to.getMonth(), to.getDate());
  return Math.round((b.getTime() - a.getTime()) / 86400000);
}

function formatDayLabel(now: Date, target: Date): string {
  const diff = calendarDayDiff(now, target);
  if (diff <= 0) return 'Bugün';
  if (diff === 1) return 'Yarın';
  const dayNames = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];
  if (diff < 7) return dayNames[target.getDay()];
  return `${fmtDateShort(target)} ${dayNames[target.getDay()]}`;
}

function formatHHMM(d: Date): string {
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function formatOrderTimingLabel(now: Date, depletion: Date, maint?: MaintSettings): string {
  const ws = getWorkSchedule(maint);
  const dayDiff = calendarDayDiff(now, depletion);
  const mins = getMinutesOfDay(depletion);
  const dayLabel = formatDayLabel(now, depletion);
  const hhmm = formatHHMM(depletion);

  if (
    dayDiff === 0 &&
    depletion.getTime() - now.getTime() <= 30 * 60000 &&
    isWorkDay(now, maint) &&
    getMinutesOfDay(now) < ws.lastEnd
  ) {
    return 'Bugün acil (hemen)';
  }

  if (mins <= ws.firstEnd) {
    return `${dayLabel} sabah ${hhmm}`;
  }

  return `${dayLabel} saat ${hhmm}`;
}

export interface SiloOrderForecast {
  severity: 'urgent' | 'soon' | 'ok' | 'done';
  headline: string;
  detail: string;
  siloRemainingKg: number;
  wellsLeftInSilo: number;
  daysLeft: number | null;
  workHoursLeft: number | null;
  depletionText: string;
  orderTimingText: string;
  isFinalPartialSilobas: boolean;
  gelecekSilobasKg: number;
  kgPerMin: number;
  kgPerHour: number;
  pumpRateMode: PumpRateMode;
  literPerMin: number;
  scRatioValue: number;
  slurryPerWellLiters: number;
  dailyKgCapacity: number;
  dailyWellsPace: number;
  recommendedKg: number;
  remainingProjectNeedKg: number;
}

export function calcSiloOrderForecast(
  pid: number,
  projects: Project[],
  records: DailyRecord[],
  maint?: MaintSettings
): SiloOrderForecast | null {
  const p = projects.find((pr) => pr.id === pid);
  if (!p) return null;

  const now = new Date();
  const ws = getWorkSchedule(maint);
  const dailyMin = ws.dailyMin;
  const pumpRateMode: PumpRateMode = maint ? getPumpRateMode(maint) : 'kg';
  const scRatioValue = Math.round(parseScRatio(p.scRatio) * 100) / 100;
  const kgPerMin = maint ? getEffectiveKgPerMin(maint, p.scRatio) : 68;
  const kgPerHour = Math.round(kgPerMin * 60);
  const literPerMin = maint
    ? getEffectiveLiterPerMin(maint, p.scRatio)
    : round1(kgPerMin * (scRatioValue + 1 / CEMENT_SPECIFIC_GRAVITY));
  const dailyKgCapacity = Math.round(kgPerMin * dailyMin);
  const cpw = Number(p.cementPerWell) || 0;
  const slurryPerWellLiters = calcSlurryMix(cpw, p.scRatio).totalLiters;
  const dailyWellsPace = cpw > 0 ? round1(dailyKgCapacity / cpw) : 0;
  const rateMeta = {
    kgPerMin,
    kgPerHour,
    pumpRateMode,
    literPerMin,
    scRatioValue,
    slurryPerWellLiters,
    dailyKgCapacity,
    dailyWellsPace,
  };

  const comp = getCompletedWells(p.id, records);
  const remWells = Math.max(0, (Number(p.wellCount) || 0) - comp);
  const siloIn = getProjectSiloIn(p.id, records);
  const used = comp * cpw;
  const siloRemainingKg = siloIn - used;
  const totalCement = p.totalCement || cpw * (Number(p.wellCount) || 0);
  const gelecekSilobasKg = Math.max(0, Math.round(totalCement - siloIn));
  const remainingProjectNeedKg = Math.max(0, remWells * cpw);
  const netNeededAfterSilo = Math.max(0, remainingProjectNeedKg - Math.max(0, siloRemainingKg));
  const wellsLeftInSilo = cpw > 0 ? Math.max(0, Math.floor(siloRemainingKg / cpw)) : 0;

  if (remWells === 0) {
    return {
      severity: 'done',
      headline: 'Proje Kuyuları Tamamlandı',
      detail: 'Hedef kuyu sayısına ulaşıldığı için yeni silobas siparişi gerekmiyor.',
      siloRemainingKg,
      wellsLeftInSilo,
      daysLeft: null,
      workHoursLeft: null,
      depletionText: '—',
      orderTimingText: 'Gerekmiyor',
      isFinalPartialSilobas: false,
      gelecekSilobasKg,
      ...rateMeta,
      recommendedKg: 0,
      remainingProjectNeedKg: 0,
    };
  }

  if (netNeededAfterSilo === 0 && siloRemainingKg > 0) {
    return {
      severity: 'done',
      headline: 'Mevcut Çimento Yeterli',
      detail: `Kalan ${remWells} kuyu (${remainingProjectNeedKg.toLocaleString('tr-TR')} kg) için siloda yeterli çimento var.`,
      siloRemainingKg,
      wellsLeftInSilo,
      daysLeft: null,
      workHoursLeft: null,
      depletionText: 'Proje sonuna yeterli',
      orderTimingText: 'Gerekmiyor',
      isFinalPartialSilobas: false,
      gelecekSilobasKg,
      ...rateMeta,
      recommendedKg: 0,
      remainingProjectNeedKg,
    };
  }

  const workMinutesLeft = Math.max(0, siloRemainingKg) / kgPerMin;
  const workHoursLeft = round1(workMinutesLeft / 60);
  const workDaysLeft = round1(workMinutesLeft / dailyMin);

  const isFinalPartialSilobas =
    (gelecekSilobasKg > 0 && gelecekSilobasKg < 27000) ||
    (gelecekSilobasKg === 0 && netNeededAfterSilo > 0 && netNeededAfterSilo < 27000);

  const recommendedKg =
    gelecekSilobasKg > 0
      ? gelecekSilobasKg < 27000
        ? gelecekSilobasKg
        : 27000
      : netNeededAfterSilo >= 27000
        ? 27000
        : Math.round(netNeededAfterSilo);

  const partialSuffix = isFinalPartialSilobas
    ? ` (${recommendedKg.toLocaleString('tr-TR')} kg — son silobas)`
    : '';

  if (siloIn === 0) {
    const nextShift = getNextWorkStart(now, maint);
    const nextLabel =
      calendarDayDiff(now, nextShift) === 0 && getMinutesOfDay(now) < ws.lastEnd - 75
        ? 'Bugün acil (hemen)'
        : `${formatDayLabel(now, nextShift)} sabah 10:00`;
    return {
      severity: 'urgent',
      headline: `İlk Silobas: ${nextLabel}`,
      detail: `Siloda kayıtlı çimento yok. Kalan ${remWells} kuyu için ${nextLabel}${partialSuffix} çimento sevkiyatı planlayın.`,
      siloRemainingKg,
      wellsLeftInSilo: 0,
      daysLeft: 0,
      workHoursLeft: 0,
      depletionText: 'Siloda çimento yok',
      orderTimingText: nextLabel,
      isFinalPartialSilobas,
      gelecekSilobasKg,
      ...rateMeta,
      recommendedKg,
      remainingProjectNeedKg,
    };
  }

  if (siloRemainingKg <= 0) {
    const nextShift = getNextWorkStart(now, maint);
    const immediateLabel =
      calendarDayDiff(now, nextShift) === 0 && getMinutesOfDay(now) < ws.lastEnd - 45
        ? 'Bugün acil (hemen)'
        : `${formatDayLabel(now, nextShift)} sabah 10:00`;
    return {
      severity: 'urgent',
      headline: `Acil Sipariş: ${immediateLabel}`,
      detail: `Silodaki çimento ${Math.abs(siloRemainingKg).toLocaleString('tr-TR')} kg eksiye düştü. ${immediateLabel} için ${recommendedKg.toLocaleString('tr-TR')} kg${isFinalPartialSilobas ? ' (son silobas)' : ''} çimento söylenmeli.`,
      siloRemainingKg,
      wellsLeftInSilo: 0,
      daysLeft: 0,
      workHoursLeft: 0,
      depletionText: 'Tükendi',
      orderTimingText: immediateLabel,
      isFinalPartialSilobas,
      gelecekSilobasKg,
      ...rateMeta,
      recommendedKg,
      remainingProjectNeedKg,
    };
  }

  const depletionDate = simulateWorkDepletion(now, workMinutesLeft, maint);
  const depletionText = `${formatDayLabel(now, depletionDate)} ${formatHHMM(depletionDate)}`;
  const orderTimingText = formatOrderTimingLabel(now, depletionDate, maint);

  if (workDaysLeft <= 1.0) {
    return {
      severity: 'urgent',
      headline: `Silobas Siparişi: ${orderTimingText}`,
      detail: `Kalan ${siloRemainingKg.toLocaleString('tr-TR')} kg (${wellsLeftInSilo} kuyu), ${kgPerMin} kg/dk pompa hızıyla ${workHoursLeft} çalışma saatinde (${depletionText}) biter. ${orderTimingText} için silobas söylenmeli${partialSuffix}.`,
      siloRemainingKg,
      wellsLeftInSilo,
      daysLeft: workDaysLeft,
      workHoursLeft,
      depletionText,
      orderTimingText,
      isFinalPartialSilobas,
      gelecekSilobasKg,
      ...rateMeta,
      recommendedKg,
      remainingProjectNeedKg,
    };
  }

  if (workDaysLeft <= 2.5) {
    return {
      severity: 'soon',
      headline: `Planlı Sipariş: ${orderTimingText}`,
      detail: `Kalan ${siloRemainingKg.toLocaleString('tr-TR')} kg (${wellsLeftInSilo} kuyu), ${kgPerMin} kg/dk pompa hızıyla ${workHoursLeft} çalışma saatinde (${depletionText}) biter. ${orderTimingText} için silobas planlayın${partialSuffix}.`,
      siloRemainingKg,
      wellsLeftInSilo,
      daysLeft: workDaysLeft,
      workHoursLeft,
      depletionText,
      orderTimingText,
      isFinalPartialSilobas,
      gelecekSilobasKg,
      ...rateMeta,
      recommendedKg,
      remainingProjectNeedKg,
    };
  }

  return {
    severity: 'ok',
    headline: `Silo Yeterli · Bitiş: ${depletionText}`,
    detail: `Mevcut ${siloRemainingKg.toLocaleString('tr-TR')} kg çimento (${wellsLeftInSilo} kuyu), ${kgPerMin} kg/dk hızla ~${workDaysLeft} iş günü (${workHoursLeft} saat) yeter. Önerilen sipariş: ${orderTimingText}${partialSuffix}.`,
    siloRemainingKg,
    wellsLeftInSilo,
    daysLeft: workDaysLeft,
    workHoursLeft,
    depletionText,
    orderTimingText,
    isFinalPartialSilobas,
    gelecekSilobasKg,
    ...rateMeta,
    recommendedKg,
    remainingProjectNeedKg,
  };
}

export function buildSilobasOrderWhatsAppText(
  _p: Project,
  forecast: SiloOrderForecast
): string {
  const timing =
    forecast.orderTimingText === 'Bugün acil (hemen)'
      ? 'Bugün acil'
      : forecast.orderTimingText;

  if (forecast.isFinalPartialSilobas) {
    return `${timing} ${forecast.recommendedKg.toLocaleString('tr-TR')} kg çimento`;
  }
  return `${timing} çimento`;
}

export interface CementVarianceAnalysis {
  projectId: number;
  company: string;
  completedWells: number;
  wellCount: number;
  isCompleted: boolean;
  plannedPerWellKg: number;
  actualPerWellKg: number | null;
  totalPlannedKg: number;
  theoreticalUsedKg: number;
  siloInKg: number;
  siloStockKg: number;
  budgetDiffKg: number;
  varianceKg: number;
  variancePct: number;
  status: 'over' | 'under' | 'normal' | 'in_stock' | 'no_data';
  statusLabel: string;
  summaryText: string;
}

export function calcCementVariance(
  pid: number,
  projects: Project[],
  records: DailyRecord[]
): CementVarianceAnalysis | null {
  const p = projects.find((pr) => pr.id === pid);
  if (!p) return null;

  const completedWells = getCompletedWells(p.id, records);
  const wellCount = Number(p.wellCount) || 0;
  const plannedPerWellKg = Number(p.cementPerWell) || 0;
  const totalPlannedKg = Number(p.totalCement) || plannedPerWellKg * wellCount;
  const theoreticalUsedKg = completedWells * plannedPerWellKg;
  const siloInKg = getProjectSiloIn(p.id, records);
  const siloStockKg = siloInKg - theoreticalUsedKg;
  const budgetDiffKg = siloInKg - totalPlannedKg;
  const isCompleted = wellCount > 0 && completedWells >= wellCount;

  if ((siloInKg === 0 && completedWells === 0) || totalPlannedKg <= 0) {
    return {
      projectId: p.id,
      company: p.company,
      completedWells,
      wellCount,
      isCompleted,
      plannedPerWellKg,
      actualPerWellKg: null,
      totalPlannedKg,
      theoreticalUsedKg,
      siloInKg,
      siloStockKg,
      budgetDiffKg,
      varianceKg: 0,
      variancePct: 0,
      status: 'no_data',
      statusLabel: 'Veri Yok',
      summaryText: 'Henüz kuyu veya silobas kaydı girilmedi.',
    };
  }

  if (isCompleted) {
    const varianceKg = Math.round(siloInKg - theoreticalUsedKg);
    const variancePct =
      theoreticalUsedKg > 0 ? round1((varianceKg / theoreticalUsedKg) * 100) : 0;
    const actualPerWellKg = completedWells > 0 ? Math.round(siloInKg / completedWells) : null;

    if (variancePct > 2) {
      return {
        projectId: p.id,
        company: p.company,
        completedWells,
        wellCount,
        isCompleted,
        plannedPerWellKg,
        actualPerWellKg,
        totalPlannedKg,
        theoreticalUsedKg,
        siloInKg,
        siloStockKg,
        budgetDiffKg,
        varianceKg,
        variancePct,
        status: 'over',
        statusLabel: 'Fire / Fazla Tüketim',
        summaryText: `Teorik hesabın ${varianceKg.toLocaleString('tr-TR')} kg (+%${variancePct}) üzerinde çimento kullanıldı.`,
      };
    }

    if (variancePct < -2) {
      return {
        projectId: p.id,
        company: p.company,
        completedWells,
        wellCount,
        isCompleted,
        plannedPerWellKg,
        actualPerWellKg,
        totalPlannedKg,
        theoreticalUsedKg,
        siloInKg,
        siloStockKg,
        budgetDiffKg,
        varianceKg,
        variancePct,
        status: 'under',
        statusLabel: 'Tasarruf',
        summaryText: `Teorik hesabın ${Math.abs(varianceKg).toLocaleString('tr-TR')} kg (%${Math.abs(variancePct)}) altında çimento kullanıldı.`,
      };
    }

    return {
      projectId: p.id,
      company: p.company,
      completedWells,
      wellCount,
      isCompleted,
      plannedPerWellKg,
      actualPerWellKg,
      totalPlannedKg,
      theoreticalUsedKg,
      siloInKg,
      siloStockKg,
      budgetDiffKg,
      varianceKg,
      variancePct,
      status: 'normal',
      statusLabel: 'Normal (±%2)',
      summaryText: 'Proje teorik çimento hedefi ile uyumlu tamamlandı.',
    };
  }

  // Devam eden projede toplam proje bütçesi şimdiden aşıldıysa kesin fire/aşım
  if (budgetDiffKg > 0) {
    const varianceKg = Math.round(budgetDiffKg);
    const variancePct = round1((budgetDiffKg / totalPlannedKg) * 100);
    const actualPerWellKg = completedWells > 0 ? Math.round(siloInKg / completedWells) : null;
    return {
      projectId: p.id,
      company: p.company,
      completedWells,
      wellCount,
      isCompleted,
      plannedPerWellKg,
      actualPerWellKg,
      totalPlannedKg,
      theoreticalUsedKg,
      siloInKg,
      siloStockKg,
      budgetDiffKg,
      varianceKg,
      variancePct,
      status: 'over',
      statusLabel: 'Bütçe Aşımı / Fire',
      summaryText: `Proje bitmeden hedef çimento ${varianceKg.toLocaleString('tr-TR')} kg (+%${variancePct}) aşıldı.`,
    };
  }

  // Teorik tüketim gelen silobas miktarını geçtiyse (silo ekside)
  if (siloStockKg < 0 && siloInKg > 0) {
    const varianceKg = Math.round(siloStockKg);
    const variancePct =
      theoreticalUsedKg > 0 ? round1((siloStockKg / theoreticalUsedKg) * 100) : 0;
    const actualPerWellKg = completedWells > 0 ? Math.round(siloInKg / completedWells) : null;
    return {
      projectId: p.id,
      company: p.company,
      completedWells,
      wellCount,
      isCompleted,
      plannedPerWellKg,
      actualPerWellKg,
      totalPlannedKg,
      theoreticalUsedKg,
      siloInKg,
      siloStockKg,
      budgetDiffKg,
      varianceKg,
      variancePct,
      status: 'under',
      statusLabel: 'Tasarruf / Eksik Giriş',
      summaryText: `Gelen çimento teorik tüketimin ${Math.abs(varianceKg).toLocaleString('tr-TR')} kg (%${Math.abs(variancePct)}) altında.`,
    };
  }

  return {
    projectId: p.id,
    company: p.company,
    completedWells,
    wellCount,
    isCompleted,
    plannedPerWellKg,
    actualPerWellKg: null,
    totalPlannedKg,
    theoreticalUsedKg,
    siloInKg,
    siloStockKg,
    budgetDiffKg,
    varianceKg: 0,
    variancePct: 0,
    status: 'in_stock',
    statusLabel: 'Bütçe İçinde',
    summaryText: `Siloda ${Math.max(0, Math.round(siloStockKg)).toLocaleString('tr-TR')} kg stok var; proje tamamlanınca net fire hesaplanır.`,
  };
}

export function getWellsUpToDate(dateStr: string, records: DailyRecord[]): number {
  const d = new Date(`${dateStr}T23:59:59`);
  return records.reduce((s, r) => {
    if (!r.wellsDate) return s;
    const rd = new Date(`${r.wellsDate}T12:00:00`);
    return rd <= d ? s + (Number(r.wells) || 0) : s;
  }, 0);
}

export function calcDaysBetweenDates(fromDateStr: string, toDateStr: string): number | null {
  const fromIso = String(fromDateStr || '').slice(0, 10);
  const toIso = String(toDateStr || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fromIso) || !/^\d{4}-\d{2}-\d{2}$/.test(toIso)) return null;
  const [fy, fm, fd] = fromIso.split('-').map(Number);
  const [ty, tm, td] = toIso.split('-').map(Number);
  const diff = Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86400000);
  return diff >= 0 ? diff : null;
}

export function getLastDegisim(
  type: DegisimType,
  degisimRecords: DegisimRecord[],
  beforeDateStr?: string
): DegisimRecord | null {
  const cutoff = beforeDateStr ? beforeDateStr.slice(0, 10) : null;
  const recs = degisimRecords.filter((r) => {
    if (r.type !== type || !r.date) return false;
    if (cutoff && r.date.slice(0, 10) > cutoff) return false;
    return true;
  });
  if (!recs.length) return null;
  recs.sort((a, b) => a.date.slice(0, 10).localeCompare(b.date.slice(0, 10)));
  return recs[recs.length - 1];
}

export function getFirstRecordDate(records: DailyRecord[]): string | null {
  const dates = records
    .map((r) => (r.wellsDate || r.siloDate || r.date || '').slice(0, 10))
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
    .sort();
  return dates.length ? dates[0] : null;
}

export function getWellsBetween(
  type: DegisimType,
  toDateStr: string,
  records: DailyRecord[],
  degisimRecords: DegisimRecord[]
): number {
  const last = getLastDegisim(type, degisimRecords, toDateStr);
  const toD = new Date(`${toDateStr}T23:59:59`);
  if (!last) return getWellsUpToDate(toDateStr, records);
  const fromD = new Date(`${last.date.slice(0, 10)}T23:59:59`);
  return records.reduce((s, r) => {
    if (!r.wellsDate) return s;
    const rd = new Date(`${r.wellsDate}T12:00:00`);
    return rd > fromD && rd <= toD ? s + (Number(r.wells) || 0) : s;
  }, 0);
}

export function buildWhatsAppReportText(params: {
  specificPid?: number;
  projects: Project[];
  records: DailyRecord[];
  activeProject: Project | null;
  maint: MaintSettings;
  santral: SantralSettings;
}): string {
  const { specificPid, projects, records, activeProject, maint, santral } = params;
  const now = new Date();

  if (specificPid) {
    const p = projects.find((x) => x.id === specificPid);
    if (!p) return '';
    const comp = getCompletedWells(p.id, records);
    const rem = Math.max(0, p.wellCount - comp);
    const pct = p.wellCount > 0 ? Math.min(100, Math.round((comp / p.wellCount) * 100)) : 0;
    const siloIn = getProjectSiloIn(p.id, records);
    const used = comp * (Number(p.cementPerWell) || 0);
    const siloRem = siloIn - used;
    const eta = calcProjectETA(p.id, projects, records, maint);

    const locLine = formatProjectLocation(p, { includeCityDistrict: true });
    const lines = [
      `*DSM Proje Raporu* — ${fmtDate(now)}`,
      `*Firma:* ${p.company}`,
      ...(locLine ? [`*Konum / Parsel:* ${locLine}`] : []),
      `• İlerleme: *${comp} / ${p.wellCount} kuyu* (%${pct})`,
      `• Kalan Kuyu: ${rem} adet`,
      `• Kuyu Süresi: ~${round1(getMinutesPerWell(p.id, projects, maint))} dk (${p.cementPerWell} kg @ ${getEffectiveKgPerMin(maint, p.scRatio)} kg/dk)`,
      `• Silo Durumu: ${Math.abs(siloRem).toLocaleString('tr-TR')} kg ${siloRem < 0 ? 'eksik' : 'kalan'}`,
    ];
    if (eta && !eta.done && rem > 0) {
      lines.push(`• Tahmini Bitiş (Pompa): ${eta.dateText} (~${eta.daysLeft} iş günü)`);
      if (eta.fieldDaysLeft && eta.fieldDateText && eta.fieldAvgPerDay) {
        lines.push(
          `• Saha Temposuyla (${String(eta.fieldAvgPerDay).replace('.', ',')} kuyu/gün): ${eta.fieldDateText} (~${eta.fieldDaysLeft} iş günü)`
        );
      }
    }
    lines.push('', '_Aydın Jeoteknik DSM Takip_');
    return lines.join('\n');
  }

  const totalComp = projects.reduce((s, p) => s + getCompletedWells(p.id, records), 0);
  const todayStr = getLocalTodayStr();
  const monthPrefix = todayStr.substring(0, 7);
  const monthName = TURKISH_MONTHS[now.getMonth()];

  const monthWells = records
    .filter((r) => r.wellsDate && r.wellsDate.startsWith(monthPrefix))
    .reduce((s, r) => s + (Number(r.wells) || 0), 0);

  const todayRecs = records.filter((r) => r.wellsDate === todayStr && (Number(r.wells) || 0) > 0);
  const todayWells = todayRecs.reduce((s, r) => s + (Number(r.wells) || 0), 0);
  const todayCement = todayRecs.reduce((s, r) => {
    const p = projects.find((pr) => pr.id === r.projectId);
    return s + (Number(r.wells) || 0) * (Number(p?.cementPerWell) || 0);
  }, 0);

  const lines = [
    `*DSM Günlük Özet* — ${fmtDate(now)}`,
    `• Toplam Tamamlanan: *${totalComp} kuyu*`,
    `• Bu Ay (${monthName}): *${monthWells} kuyu*`,
    `• Bugün Yapılan: *${todayWells} kuyu* · Harcanan Çimento: *${todayCement.toLocaleString('tr-TR')} kg*`,
    '',
  ];
  if (activeProject) {
    const ac = getCompletedWells(activeProject.id, records);
    const apct = activeProject.wellCount > 0 ? Math.min(100, Math.round((ac / activeProject.wellCount) * 100)) : 0;
    const aloc = formatProjectLocation(activeProject, { compact: true });
    lines.push(
      `*Aktif Proje:* ${activeProject.company}${aloc ? ` (${aloc})` : ''} — ${ac}/${activeProject.wellCount} · %${apct}`
    );
  }
  lines.push('', '_Aydın Jeoteknik DSM Takip_');
  return lines.join('\n');
}

export interface OperatorStat {
  operator: string;
  isUnassigned: boolean;
  days: number;
  wells: number;
  meters: number;
  avgWellsPerDay: number;
  avgMetersPerDay: number;
  sharePct: number;
}

export function calcOperatorStats(
  records: DailyRecord[],
  projects: Project[],
  options?: { monthPrefix?: string; filterPid?: number | null }
): {
  stats: OperatorStat[];
  totalWells: number;
  totalMeters: number;
  totalDistinctDays: number;
} {
  const projectMap = new Map<number, Project>();
  projects.forEach((p) => projectMap.set(p.id, p));

  const monthPrefix = options?.monthPrefix || '';
  const filterPid = options?.filterPid ?? null;

  const map = new Map<
    string,
    { operator: string; isUnassigned: boolean; dates: Set<string>; wells: number; meters: number }
  >();
  const allDates = new Set<string>();
  let totalWells = 0;
  let totalMeters = 0;

  records.forEach((r) => {
    const w = Number(r.wells) || 0;
    if (w <= 0 || !r.wellsDate) return;
    if (filterPid !== null && r.projectId !== filterPid) return;
    if (monthPrefix && !r.wellsDate.startsWith(monthPrefix)) return;

    const proj = projectMap.get(r.projectId);
    const depthM = proj ? parseFloat(String(proj.depth || '').replace(',', '.')) || 0 : 0;
    const m = round1(w * depthM);

    const rawOp = (r.operator || '').trim();
    const isUnassigned = !rawOp;
    const key = rawOp || 'Belirtilmedi';

    let entry = map.get(key);
    if (!entry) {
      entry = { operator: key, isUnassigned, dates: new Set<string>(), wells: 0, meters: 0 };
      map.set(key, entry);
    }
    entry.dates.add(r.wellsDate);
    entry.wells += w;
    entry.meters = round1(entry.meters + m);

    allDates.add(r.wellsDate);
    totalWells += w;
    totalMeters = round1(totalMeters + m);
  });

  const stats: OperatorStat[] = Array.from(map.values())
    .map((e) => {
      const days = e.dates.size;
      return {
        operator: e.operator,
        isUnassigned: e.isUnassigned,
        days,
        wells: e.wells,
        meters: e.meters,
        avgWellsPerDay: days > 0 ? round1(e.wells / days) : 0,
        avgMetersPerDay: days > 0 ? round1(e.meters / days) : 0,
        sharePct: totalWells > 0 ? Math.round((e.wells / totalWells) * 100) : 0,
      };
    })
    .sort((a, b) => {
      if (a.isUnassigned !== b.isUnassigned) return a.isUnassigned ? 1 : -1;
      return b.wells - a.wells;
    });

  return {
    stats,
    totalWells,
    totalMeters,
    totalDistinctDays: allDates.size,
  };
}

export interface EfficiencySegment {
  id: 'active' | 'cement' | 'fault' | 'maint' | 'site_weather' | 'idle';
  label: string;
  days: number;
  pct: number;
  colorHex: string;
}

export const DOWNTIME_HOUR_PRESETS = [1, 2, 3, 4, 6, 8] as const;

export function formatDowntimeHours(hours?: number): string {
  const n = Number(hours);
  if (!Number.isFinite(n) || n <= 0) return '';
  const rounded = Math.round(n * 10) / 10;
  return `${rounded.toLocaleString('tr-TR', { maximumFractionDigits: 1 })} sa`;
}

/**
 * Bir duruş kaydının tam gün mü yoksa saatlik/kısmi duruş mu olduğunu belirler.
 * - O gün hiç üretim yoksa ve saat girilmemişse (veya >= 8 saat ise) → Tam Gün (1g)
 * - Saat < 8 girilmişse veya o gün üretim de yapılmışsa → Saatlik / Kısmi Duruş (1g yazılmaz)
 */
export function isFullDayDowntime(dt: DowntimeLog, hasProductionOnDate: boolean): boolean {
  if (hasProductionOnDate) return false;
  const h = Number(dt.hours);
  return !Number.isFinite(h) || h <= 0 || h >= 8;
}

export function formatDowntimeReasonValue(stat: {
  fullDays: number;
  partialHours: number;
  untimedPartials?: number;
}): string {
  const parts: string[] = [];
  if (stat.fullDays > 0) parts.push(`${stat.fullDays}g`);
  if (stat.partialHours > 0) parts.push(formatDowntimeHours(stat.partialHours));
  if (parts.length === 0 && (stat.untimedPartials || 0) > 0) {
    parts.push(`${stat.untimedPartials} kısmi`);
  }
  return parts.join(' · ') || '—';
}

export interface MonthlyEfficiencyResult {
  basisWorkDays: number;
  totalWorkDaysInMonth: number;
  isCurrentMonthPartial: boolean;
  activeDays: number;
  fullDowntimeDays: number;
  partialDowntimeDays: number;
  totalDowntimeLogs: number;
  totalDowntimeHours: number;
  partialDowntimeHours: number;
  idleDays: number;
  activePct: number;
  downtimePct: number;
  idlePct: number;
  cementDays: number;
  faultDays: number;
  maintDays: number;
  siteWeatherDays: number;
  totalWells: number;
  totalMeters: number;
  avgWellsPerActiveDay: number;
  totalSiloKg: number;
  totalSiloCount: number;
  segments: EfficiencySegment[];
  reasonBreakdown: {
    meta: DowntimeReasonMeta;
    count: number;
    fullDays: number;
    partialHours: number;
    untimedPartials: number;
    hours: number;
    pct: number;
  }[];
}

const FAULT_REASONS = new Set<DowntimeReason>([
  'breakdown',
  'pump_fault',
  'gen_fault',
  'plant_fault',
]);
const MAINT_REASONS = new Set<DowntimeReason>(['drill_weld', 'gen_maint', 'plant_maint']);

export function calcMonthlyEfficiency(params: {
  year: number;
  monthIndex: number;
  records: DailyRecord[];
  downtimeLogs: DowntimeLog[];
  projects: Project[];
  filterPid?: string;
}): MonthlyEfficiencyResult {
  const { year, monthIndex, records, downtimeLogs, projects, filterPid } = params;
  const pidNum = filterPid ? parseInt(filterPid, 10) : null;
  const monthPrefix = `${year}-${String(monthIndex + 1).padStart(2, '0')}-`;

  const projectMap = new Map<number, Project>();
  projects.forEach((p) => projectMap.set(p.id, p));

  const activeDateSet = new Set<string>();
  let totalWells = 0;
  let totalMeters = 0;
  let totalSiloKg = 0;
  let totalSiloCount = 0;
  let latestDayRecorded = 0;

  records.forEach((r) => {
    if (pidNum !== null && r.projectId !== pidNum) return;
    const proj = projectMap.get(r.projectId);
    const depthM = proj ? parseFloat(String(proj.depth || '').replace(',', '.')) || 0 : 0;

    if (r.wells && r.wellsDate && r.wellsDate.startsWith(monthPrefix)) {
      const w = Number(r.wells) || 0;
      if (w > 0) {
        activeDateSet.add(r.wellsDate);
        totalWells += w;
        totalMeters = round1(totalMeters + w * depthM);
        const dayNum = parseInt(r.wellsDate.slice(8, 10), 10) || 0;
        if (dayNum > latestDayRecorded) latestDayRecorded = dayNum;
      }
    }
    if (r.siloCement && r.siloDate && r.siloDate.startsWith(monthPrefix)) {
      totalSiloKg += Number(r.siloCement) || 0;
      totalSiloCount += 1;
    }
  });

  const downtimeByDate = new Map<string, DowntimeLog>();
  downtimeLogs.forEach((dt) => {
    if (!dt.date || !dt.date.startsWith(monthPrefix)) return;
    if (pidNum !== null && dt.projectId && dt.projectId !== pidNum) return;
    downtimeByDate.set(dt.date, dt);
    const dayNum = parseInt(dt.date.slice(8, 10), 10) || 0;
    if (dayNum > latestDayRecorded) latestDayRecorded = dayNum;
  });

  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  let totalWorkDaysInMonth = 0;
  for (let d = 1; d <= daysInMonth; d++) {
    if (new Date(year, monthIndex, d).getDay() !== 0) totalWorkDaysInMonth += 1;
  }

  // For the current month, evaluate efficiency against elapsed workdays up to today (or latest logged day)
  const now = new Date();
  const isCurrentMonth = now.getFullYear() === year && now.getMonth() === monthIndex;
  const cutoffDay = isCurrentMonth
    ? Math.min(daysInMonth, Math.max(now.getDate(), latestDayRecorded))
    : daysInMonth;

  let elapsedWorkDays = 0;
  for (let d = 1; d <= cutoffDay; d++) {
    if (new Date(year, monthIndex, d).getDay() !== 0) elapsedWorkDays += 1;
  }

  let fullDowntimeDays = 0;
  let partialDowntimeDays = 0;
  let totalDowntimeHours = 0;
  let partialDowntimeHours = 0;
  let cementDays = 0;
  let faultDays = 0;
  let maintDays = 0;
  let siteWeatherDays = 0;
  const reasonCounts = new Map<DowntimeReason, number>();
  const reasonFullDays = new Map<DowntimeReason, number>();
  const reasonPartialHours = new Map<DowntimeReason, number>();
  const reasonUntimedPartials = new Map<DowntimeReason, number>();
  const reasonHours = new Map<DowntimeReason, number>();

  downtimeByDate.forEach((dt, dateKey) => {
    const hasProd = activeDateSet.has(dateKey);
    const fullDay = isFullDayDowntime(dt, hasProd);
    const h = Number(dt.hours);
    const hasValidHours = Number.isFinite(h) && h > 0;

    reasonCounts.set(dt.reason, (reasonCounts.get(dt.reason) || 0) + 1);
    if (hasValidHours) {
      totalDowntimeHours = round1(totalDowntimeHours + h);
      reasonHours.set(dt.reason, round1((reasonHours.get(dt.reason) || 0) + h));
    }

    if (fullDay) {
      fullDowntimeDays += 1;
      reasonFullDays.set(dt.reason, (reasonFullDays.get(dt.reason) || 0) + 1);
      if (dt.reason === 'cement') cementDays += 1;
      else if (FAULT_REASONS.has(dt.reason)) faultDays += 1;
      else if (MAINT_REASONS.has(dt.reason)) maintDays += 1;
      else siteWeatherDays += 1;
    } else {
      partialDowntimeDays += 1;
      if (hasValidHours) {
        partialDowntimeHours = round1(partialDowntimeHours + h);
        reasonPartialHours.set(dt.reason, round1((reasonPartialHours.get(dt.reason) || 0) + h));
      } else {
        reasonUntimedPartials.set(dt.reason, (reasonUntimedPartials.get(dt.reason) || 0) + 1);
      }
    }
  });

  const activeDays = activeDateSet.size;
  const accountedDays = activeDays + fullDowntimeDays;
  const basisWorkDays = Math.max(elapsedWorkDays, accountedDays, 1);
  const idleDays = Math.max(0, basisWorkDays - accountedDays);

  const toPct = (n: number) => Math.round((n / basisWorkDays) * 100);
  const activePct = toPct(activeDays);
  const downtimePct = toPct(fullDowntimeDays);
  const idlePct = Math.max(0, 100 - activePct - downtimePct);

  const allSegments: EfficiencySegment[] = [
    { id: 'active', label: 'Aktif Üretim', days: activeDays, pct: activePct, colorHex: '#10D98B' },
    {
      id: 'cement',
      label: 'Çimento Bekleme',
      days: cementDays,
      pct: toPct(cementDays),
      colorHex: '#F59E0B',
    },
    {
      id: 'fault',
      label: 'Arıza',
      days: faultDays,
      pct: toPct(faultDays),
      colorHex: '#F43F5E',
    },
    {
      id: 'maint',
      label: 'Bakım & Kaynak',
      days: maintDays,
      pct: toPct(maintDays),
      colorHex: '#22D3EE',
    },
    {
      id: 'site_weather',
      label: 'Saha / Hava / Diğer',
      days: siteWeatherDays,
      pct: toPct(siteWeatherDays),
      colorHex: '#A78BFA',
    },
    { id: 'idle', label: 'Kayıtsız Boş', days: idleDays, pct: idlePct, colorHex: '#475569' },
  ];
  const segments = allSegments.filter((s) => s.days > 0);

  const totalDtLogs = downtimeByDate.size;
  const reasonBreakdown = DOWNTIME_REASONS.map((meta) => {
    const count = reasonCounts.get(meta.id) || 0;
    const fullDays = reasonFullDays.get(meta.id) || 0;
    const partialHours = reasonPartialHours.get(meta.id) || 0;
    const untimedPartials = reasonUntimedPartials.get(meta.id) || 0;
    const hours = reasonHours.get(meta.id) || 0;
    return {
      meta,
      count,
      fullDays,
      partialHours,
      untimedPartials,
      hours,
      pct: totalDtLogs > 0 ? Math.round((count / totalDtLogs) * 100) : 0,
    };
  })
    .filter((item) => item.count > 0)
    .sort((a, b) => b.fullDays - a.fullDays || b.partialHours - a.partialHours || b.count - a.count);

  return {
    basisWorkDays,
    totalWorkDaysInMonth,
    isCurrentMonthPartial: isCurrentMonth && cutoffDay < daysInMonth,
    activeDays,
    fullDowntimeDays,
    partialDowntimeDays,
    totalDowntimeLogs: totalDtLogs,
    totalDowntimeHours,
    partialDowntimeHours,
    idleDays,
    activePct,
    downtimePct,
    idlePct,
    cementDays,
    faultDays,
    maintDays,
    siteWeatherDays,
    totalWells,
    totalMeters,
    avgWellsPerActiveDay: activeDays > 0 ? round1(totalWells / activeDays) : 0,
    totalSiloKg,
    totalSiloCount,
    segments,
    reasonBreakdown,
  };
}

// Compatibility aliases used by TimerView, TimerLogsModal, and OperatorPerformance
export const todayISO = getLocalTodayStr;
export const getProjectWellsDone = getCompletedWells;
export const getProjectSiloKg = getProjectSiloIn;
export const getProjectLabel = (p: Project): string => formatProjectOptionLabel(p);
export const calcDsmMix = calcSlurryMix;
export const calcDrillingMetrics = calcDsmTechnicalMetrics;


