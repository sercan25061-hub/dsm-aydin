import { AJ_LOGO_DATA_URI } from '../assets/ajLogoData';
import { DailyRecord, DowntimeLog, DowntimeReason, MaintSettings, Project } from '../types/dsm';
import {
  calcDsmTechnicalMetrics,
  calcMonthlyEfficiency,
  calcSlurryMix,
  DOWNTIME_REASONS,
  fmtDate,
  formatDowntimeHours,
  formatDowntimeReasonValue,
  formatDurationMinSec,
  formatProjectLocation,
  getCompletedWells,
  getDowntimeReasonMeta,
  getEffectiveKgPerMin,
  getEffectiveLiterPerMin,
  getLocalTodayStr,
  getMinutesPerWell,
  getProjectSiloIn,
  isFullDayDowntime,
  round1,
  TURKISH_DAYS_SHORT,
  wellsToHours,
} from './dsmMath';
import { downloadBlob } from './pdfExport';

const DEFAULT_MAINT: MaintSettings = {
  current: 0,
  last: 0,
  interval: 200,
  kgPerMin: 68,
};

export interface ShareCardResult {
  dataUrl: string;
  blob: Blob;
  filename: string;
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (current) lines.push(current);

  if (lines.length > maxLines) {
    lines.length = maxLines;
  }
  const lastIdx = lines.length - 1;
  if (lastIdx >= 0 && ctx.measureText(lines[lastIdx]).width > maxWidth) {
    let trimmed = lines[lastIdx];
    while (trimmed.length > 3 && ctx.measureText(`${trimmed}…`).width > maxWidth) {
      trimmed = trimmed.slice(0, -1);
    }
    lines[lastIdx] = `${trimmed}…`;
  }
  return lines;
}

function sanitizeFileSlug(name: string): string {
  return name
    .replace(/[çÇ]/g, 'c')
    .replace(/[ğĞ]/g, 'g')
    .replace(/[ıİ]/g, 'i')
    .replace(/[öÖ]/g, 'o')
    .replace(/[şŞ]/g, 's')
    .replace(/[üÜ]/g, 'u')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48) || 'Proje';
}

export async function renderProjectShareCardPNG(
  p: Project,
  records: DailyRecord[],
  maintInput?: MaintSettings,
  downPctOverride?: number
): Promise<ShareCardResult> {
  const maint = maintInput || DEFAULT_MAINT;
  const projectsList = [p];

  if (typeof document !== 'undefined' && 'fonts' in document) {
    try {
      await document.fonts.ready;
    } catch {
      // ignore font loading timeout
    }
  }

  const W = 1080;
  const H = 1350;
  const PAD = 64;
  const CONTENT_W = W - PAD * 2;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas desteklenmiyor');
  }

  // Metrics
  const comp = getCompletedWells(p.id, records);
  const rem = Math.max(0, (p.wellCount || 0) - comp);
  const pct = p.wellCount > 0 ? Math.min(100, Math.round((comp / p.wellCount) * 100)) : 0;
  const isDone = (p.wellCount || 0) > 0 && rem === 0;
  const cpw = Number(p.cementPerWell) || 0;
  const totalCement = p.totalCement || cpw * (p.wellCount || 0);
  const siloIn = getProjectSiloIn(p.id, records);
  const siloCount = records.filter((r) => r.projectId === p.id && r.siloCement && r.siloDate).length;
  const wellMins = round1(getMinutesPerWell(p.id, projectsList, maint));
  const effKgRate = getEffectiveKgPerMin(maint, p.scRatio);
  const effLiterRate = getEffectiveLiterPerMin(maint, p.scRatio);
  const slurry = calcSlurryMix(cpw, p.scRatio);
  const depthM = parseFloat(String(p.depth || '').replace(',', '.')) || 0;
  const doneMeters = round1(comp * depthM);
  const targetMeters = round1((p.wellCount || 0) * depthM);

  const tech = calcDsmTechnicalMetrics({
    diameterCm: parseFloat(String(p.diameter || '').replace(',', '.')) || 0,
    depthM,
    cementPerWellKg: cpw,
    wellCount: p.wellCount || 0,
    scRatio: p.scRatio,
    maint,
    downPctOverride,
  });

  // Smart duration (matching PDF)
  const wellDates = Array.from(
    new Set(
      records
        .filter((r) => r.projectId === p.id && (Number(r.wells) || 0) > 0 && Boolean(r.wellsDate))
        .map((r) => String(r.wellsDate))
    )
  ).sort();
  const activeWorkDays = wellDates.length;
  const lastWellDate = wellDates.length ? wellDates[wellDates.length - 1] : null;

  let durationLabel = 'İmalat Süresi';
  let durationVal = activeWorkDays > 0 ? `${activeWorkDays} iş günü` : 'Başlamadı';
  let durationSub = lastWellDate ? `Son imalat: ${fmtDate(lastWellDate)}` : `Başlangıç: ${fmtDate(p.date)}`;

  if (isDone) {
    let spanDays = activeWorkDays;
    if (p.date && lastWellDate) {
      const sDt = new Date(p.date.includes('T') ? p.date : `${p.date}T00:00:00`);
      const eDt = new Date(lastWellDate.includes('T') ? lastWellDate : `${lastWellDate}T00:00:00`);
      if (!Number.isNaN(sDt.getTime()) && !Number.isNaN(eDt.getTime())) {
        spanDays = Math.max(1, Math.round((eDt.getTime() - sDt.getTime()) / 86400000) + 1);
      }
    }
    durationLabel = 'Tamamlanma Süresi';
    durationVal = `${Math.max(1, spanDays)} gün`;
    durationSub = lastWellDate ? `Bitiş: ${fmtDate(lastWellDate)}` : `Başlangıç: ${fmtDate(p.date)}`;
  }

  // === 1. BACKGROUND ===
  const bgGrad = ctx.createLinearGradient(0, 0, W, H);
  bgGrad.addColorStop(0, '#090C15');
  bgGrad.addColorStop(0.55, '#0F1524');
  bgGrad.addColorStop(1, '#090C15');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, W, H);

  // Subtle architectural radial glow top-right
  const glow = ctx.createRadialGradient(W - 140, 120, 10, W - 140, 120, 520);
  glow.addColorStop(0, 'rgba(200, 164, 93, 0.13)');
  glow.addColorStop(1, 'rgba(200, 164, 93, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, 620);

  // Subtle bottom-left cobalt ambient
  const glow2 = ctx.createRadialGradient(140, H - 140, 20, 140, H - 140, 480);
  glow2.addColorStop(0, 'rgba(59, 130, 246, 0.11)');
  glow2.addColorStop(1, 'rgba(59, 130, 246, 0)');
  ctx.fillStyle = glow2;
  ctx.fillRect(0, H - 620, W, 620);

  // Top gold accent strip
  const goldGrad = ctx.createLinearGradient(0, 0, W, 0);
  goldGrad.addColorStop(0, '#A8823A');
  goldGrad.addColorStop(0.5, '#E2C37B');
  goldGrad.addColorStop(1, '#A8823A');
  ctx.fillStyle = goldGrad;
  ctx.fillRect(0, 0, W, 10);

  // === 2. HEADER WITH OFFICIAL LOGO ===
  const headerY = 54;
  const logoSize = 112;
  const logoImg = await loadImage(AJ_LOGO_DATA_URI);

  drawRoundedRect(ctx, PAD, headerY, logoSize, logoSize, 22);
  ctx.fillStyle = '#141519';
  ctx.fill();
  ctx.strokeStyle = 'rgba(200, 164, 93, 0.55)';
  ctx.lineWidth = 2.5;
  ctx.stroke();

  if (logoImg) {
    ctx.save();
    drawRoundedRect(ctx, PAD + 3, headerY + 3, logoSize - 6, logoSize - 6, 19);
    ctx.clip();
    ctx.drawImage(logoImg, PAD + 3, headerY + 3, logoSize - 6, logoSize - 6);
    ctx.restore();
  }

  const brandX = PAD + logoSize + 28;
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#D4B26A';
  ctx.font = '700 20px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('AYDIN JEOTEKNİK MÜHENDİSLİK', brandX, headerY + 42);

  ctx.fillStyle = '#F8FAFC';
  ctx.font = '800 32px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('DSM PROJE ÖZET RAPORU', brandX, headerY + 84);

  // Right Date
  ctx.textAlign = 'right';
  ctx.fillStyle = '#94A3B8';
  ctx.font = '600 18px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('RAPOR TARİHİ', W - PAD, headerY + 42);
  ctx.fillStyle = '#F8FAFC';
  ctx.font = '700 25px "JetBrains Mono", monospace';
  ctx.fillText(fmtDate(new Date()), W - PAD, headerY + 78);
  ctx.textAlign = 'left';

  // Divider below header
  let curY = headerY + logoSize + 34;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(PAD, curY);
  ctx.lineTo(W - PAD, curY);
  ctx.stroke();

  // === 3. PROJECT TITLE & PROGRESS BAR ===
  curY += 54;
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 46px "Plus Jakarta Sans", system-ui, sans-serif';
  const titleLines = wrapText(ctx, p.company, CONTENT_W - 180, 2);
  titleLines.forEach((line, idx) => {
    ctx.fillText(line, PAD, curY + idx * 54);
  });

  // Right status & %
  ctx.textAlign = 'right';
  ctx.fillStyle = isDone ? '#10D98B' : '#60A5FA';
  ctx.font = '800 48px "JetBrains Mono", monospace';
  ctx.fillText(`%${pct}`, W - PAD, curY + 4);
  ctx.fillStyle = isDone ? '#34D399' : '#93C5FD';
  ctx.font = '700 20px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(isDone ? 'Tamamlandı' : 'Devam Ediyor', W - PAD, curY + 36);
  ctx.textAlign = 'left';

  curY += titleLines.length * 54 + 6;
  ctx.fillStyle = '#94A3B8';
  ctx.font = '500 22px "JetBrains Mono", monospace';
  const cardLoc = formatProjectLocation(p, { compact: true });
  const subParts = [
    cardLoc || null,
    `Başlangıç: ${fmtDate(p.date)}`,
    p.diameter && p.depth ? `Ø${p.diameter} cm × ${p.depth} m` : null,
    p.scRatio ? `S/Ç ${p.scRatio}` : null,
  ].filter(Boolean);
  const subLine = wrapText(ctx, subParts.join('  ·  '), CONTENT_W, 1)[0] || subParts.join('  ·  ');
  ctx.fillText(subLine, PAD, curY);

  // Sleek Progress Bar
  curY += 26;
  const barH = 14;
  drawRoundedRect(ctx, PAD, curY, CONTENT_W, barH, 7);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.09)';
  ctx.fill();

  const fillW = Math.max(18, (CONTENT_W * pct) / 100);
  const barGrad = ctx.createLinearGradient(PAD, curY, PAD + CONTENT_W, curY);
  barGrad.addColorStop(0, isDone ? '#059669' : '#2563EB');
  barGrad.addColorStop(1, isDone ? '#10D98B' : '#38BDF8');
  drawRoundedRect(ctx, PAD, curY, fillW, barH, 7);
  ctx.fillStyle = barGrad;
  ctx.fill();

  // === 4. 2x2 KPI TILES ===
  curY += 46;
  const tileGap = 24;
  const tileW = (CONTENT_W - tileGap) / 2;
  const tileH = 172;

  const tiles: {
    label: string;
    value: string;
    sub: string;
    accent: string;
    tintBg: string;
    tintBorder: string;
  }[] = [
    {
      label: 'YAPILAN KUYU',
      value: `${comp.toLocaleString('tr-TR')} / ${(p.wellCount || 0).toLocaleString('tr-TR')}`,
      sub: rem > 0 ? `Kalan: ${rem.toLocaleString('tr-TR')} kuyu` : 'Tüm hedef kuyular tamamlandı',
      accent: '#10D98B',
      tintBg: 'rgba(16, 217, 139, 0.08)',
      tintBorder: 'rgba(16, 217, 139, 0.28)',
    },
    depthM > 0
      ? {
          label: 'TOPLAM METRAJ',
          value: `${doneMeters.toLocaleString('tr-TR', { maximumFractionDigits: 1 })} m`,
          sub: `Hedef: ${targetMeters.toLocaleString('tr-TR', { maximumFractionDigits: 1 })} m (${depthM} m/kuyu)`,
          accent: '#60A5FA',
          tintBg: 'rgba(59, 130, 246, 0.09)',
          tintBorder: 'rgba(59, 130, 246, 0.28)',
        }
      : {
          label: 'KALAN KUYU',
          value: rem > 0 ? `${rem.toLocaleString('tr-TR')} adet` : 'Tamamlandı',
          sub: `Hedef: ${(p.wellCount || 0).toLocaleString('tr-TR')} kuyu`,
          accent: rem > 0 ? '#FB7185' : '#10D98B',
          tintBg: rem > 0 ? 'rgba(244, 63, 94, 0.08)' : 'rgba(16, 217, 139, 0.08)',
          tintBorder: rem > 0 ? 'rgba(244, 63, 94, 0.28)' : 'rgba(16, 217, 139, 0.28)',
        },
    {
      label: durationLabel.toUpperCase(),
      value: durationVal,
      sub: durationSub,
      accent: isDone ? '#34D399' : '#F8FAFC',
      tintBg: 'rgba(255, 255, 255, 0.04)',
      tintBorder: 'rgba(255, 255, 255, 0.11)',
    },
    {
      label: 'KUYU SÜRESİ & HIZ',
      value: `~${wellMins.toFixed(1).replace('.', ',')} dk`,
      sub: `${effLiterRate} L/dk şerbet · ${effKgRate} kg/dk`,
      accent: '#E2C37B',
      tintBg: 'rgba(200, 164, 93, 0.08)',
      tintBorder: 'rgba(200, 164, 93, 0.28)',
    },
  ];

  tiles.forEach((tile, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const tx = PAD + col * (tileW + tileGap);
    const ty = curY + row * (tileH + tileGap);

    drawRoundedRect(ctx, tx, ty, tileW, tileH, 24);
    ctx.fillStyle = tile.tintBg;
    ctx.fill();
    ctx.strokeStyle = tile.tintBorder;
    ctx.lineWidth = 1.8;
    ctx.stroke();

    ctx.fillStyle = '#94A3B8';
    ctx.font = '700 18px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(tile.label, tx + 28, ty + 46);

    ctx.fillStyle = tile.accent;
    ctx.font = '800 44px "JetBrains Mono", monospace';
    ctx.fillText(tile.value, tx + 28, ty + 106);

    ctx.fillStyle = '#CBD5E1';
    ctx.font = '500 20px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(tile.sub, tx + 28, ty + 144);
  });

  // === 5. TECHNICAL & CEMENT SUMMARY TABLE ===
  curY += tileH * 2 + tileGap + 36;
  const rows: { label: string; value: string; accent?: string }[] = [
    {
      label: 'Kuyu Başı Çimento / Su',
      value: `${Math.round(cpw).toLocaleString('tr-TR')} kg  /  ${Math.round(slurry.waterKg).toLocaleString('tr-TR')} kg`,
    },
    {
      label: 'Kuyu Başı Şerbet / Yoğunluk',
      value: `${slurry.totalLiters.toFixed(1).replace('.', ',')} L  ·  ${slurry.densityKgPerL.toFixed(2).replace('.', ',')} kg/L`,
    },
    {
      label: 'Toplam Proje Çimentosu',
      value: `${Math.round(totalCement).toLocaleString('tr-TR')} kg (${(totalCement / 1000).toFixed(1).replace('.', ',')} ton)`,
    },
    {
      label: 'Gelen Silobas Toplamı',
      value: `${Math.round(siloIn).toLocaleString('tr-TR')} kg (${siloCount} sevkiyat)`,
      accent: '#60A5FA',
    },
  ];

  if (tech) {
    rows.push({
      label: 'Kolon Hacmi & Çimento Dozajı',
      value: `${tech.columnVolumeM3.toFixed(2).replace('.', ',')} m³  ·  ${tech.cementDosageKgPerM3.toLocaleString('tr-TR')} kg/m³`,
      accent: '#A5B4FC',
    });
    const downStr =
      tech.downSpeedMPerMin !== null
        ? `${tech.downSpeedMPerMin.toFixed(2).replace('.', ',')} m/dk`
        : 'Serbest';
    const upStr =
      tech.upSpeedMPerMin !== null
        ? `${tech.upSpeedMPerMin.toFixed(2).replace('.', ',')} m/dk`
        : 'Karıştırma';
    rows.push({
      label: `İniş / Çıkış (%${tech.downPct}/%${tech.upPct}) & BRN`,
      value: `${downStr} / ${upStr}  ·  ${formatDurationMinSec(tech.totalWellSec)}  ·  BRN ${tech.brn}`,
      accent: tech.brnStatus === 'good' ? '#10D98B' : '#FBBF24',
    });
  }

  const rowH = 58;
  const panelHeaderH = 56;
  const panelH = panelHeaderH + rows.length * rowH + 10;

  drawRoundedRect(ctx, PAD, curY, CONTENT_W, panelH, 24);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.035)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  ctx.fillStyle = '#D4B26A';
  ctx.font = '700 19px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('TEKNİK & ÇİMENTO ÖZETİ', PAD + 28, curY + 37);

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(PAD + 24, curY + panelHeaderH);
  ctx.lineTo(W - PAD - 24, curY + panelHeaderH);
  ctx.stroke();

  rows.forEach((row, idx) => {
    const ry = curY + panelHeaderH + idx * rowH;
    if (idx > 0) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(PAD + 24, ry);
      ctx.lineTo(W - PAD - 24, ry);
      ctx.stroke();
    }
    ctx.fillStyle = '#94A3B8';
    ctx.font = '600 21px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(row.label, PAD + 28, ry + 38);

    ctx.textAlign = 'right';
    ctx.fillStyle = row.accent || '#F8FAFC';
    ctx.font = '700 22px "JetBrains Mono", monospace';
    ctx.fillText(row.value, W - PAD - 28, ry + 38);
    ctx.textAlign = 'left';
  });

  // === 6. FOOTER ===
  const footerY = H - 56;
  ctx.strokeStyle = 'rgba(200, 164, 93, 0.35)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(PAD, footerY - 34);
  ctx.lineTo(W - PAD, footerY - 34);
  ctx.stroke();

  ctx.fillStyle = '#CBD5E1';
  ctx.font = '600 20px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('Aydın Jeoteknik Mühendislik Tic. Ltd. Şti.', PAD, footerY);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#D4B26A';
  ctx.font = '600 19px "JetBrains Mono", monospace';
  ctx.fillText('DSM Saha Takip Sistemi', W - PAD, footerY);
  ctx.textAlign = 'left';

  const dataUrl = canvas.toDataURL('image/png');
  const blob: Blob = await new Promise((resolve, reject) => {
    canvas.toBlob((b) => {
      if (b) resolve(b);
      else reject(new Error('PNG oluşturulamadı'));
    }, 'image/png');
  });

  return {
    dataUrl,
    blob,
    filename: `DSM_Ozet_${sanitizeFileSlug(p.company)}.png`,
  };
}

export async function shareOrDownloadCardPNG(
  result: ShareCardResult,
  title: string,
  onDone?: (msg: string) => void,
  forceDownload = false
): Promise<void> {
  if (!forceDownload && typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      const file = new File([result.blob], result.filename, { type: 'image/png' });
      if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title,
        });
        onDone?.('Görsel kart paylaşıldı');
        return;
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      // Fall through to direct download
    }
  }
  downloadBlob(result.filename, result.blob, onDone, 'Görsel Kart (PNG)');
}

export interface MonthlyCalendarPngParams {
  year: number;
  monthIndex: number;
  monthName: string;
  scopeLabel: string;
  projects: Project[];
  records: DailyRecord[];
  downtimeLogs?: DowntimeLog[];
  filterPid?: string;
}

export async function renderMonthlyCalendarPNG(
  params: MonthlyCalendarPngParams
): Promise<ShareCardResult> {
  const { year, monthIndex, monthName, scopeLabel, projects, records, downtimeLogs, filterPid } =
    params;

  if (typeof document !== 'undefined' && 'fonts' in document) {
    try {
      await document.fonts.ready;
    } catch {
      // ignore font loading timeout
    }
  }

  const projectMap = new Map<number, Project>();
  projects.forEach((p) => projectMap.set(p.id, p));

  const pidNum = filterPid ? parseInt(filterPid, 10) : null;
  const monthPrefix = `${year}-${String(monthIndex + 1).padStart(2, '0')}-`;

  interface DayAgg {
    wells: number;
    meters: number;
    siloKg: number;
  }

  const dayMap = new Map<string, DayAgg>();
  const projSummaryMap = new Map<string, { wells: number; meters: number }>();

  const getDay = (key: string): DayAgg => {
    let entry = dayMap.get(key);
    if (!entry) {
      entry = { wells: 0, meters: 0, siloKg: 0 };
      dayMap.set(key, entry);
    }
    return entry;
  };

  let totalWells = 0;
  let totalMeters = 0;
  let totalSiloKg = 0;
  let totalSiloCount = 0;

  records.forEach((r) => {
    if (pidNum !== null && r.projectId !== pidNum) return;
    const proj = projectMap.get(r.projectId);
    const depthM = proj ? parseFloat(String(proj.depth || '').replace(',', '.')) || 0 : 0;

    if (r.wells && r.wellsDate && r.wellsDate.startsWith(monthPrefix)) {
      const w = Number(r.wells) || 0;
      const m = round1(w * depthM);
      const d = getDay(r.wellsDate);
      d.wells += w;
      d.meters = round1(d.meters + m);
      totalWells += w;
      totalMeters = round1(totalMeters + m);

      const pName = proj ? proj.company : 'Diğer';
      const cur = projSummaryMap.get(pName) || { wells: 0, meters: 0 };
      cur.wells += w;
      cur.meters = round1(cur.meters + m);
      projSummaryMap.set(pName, cur);
    }

    if (r.siloCement && r.siloDate && r.siloDate.startsWith(monthPrefix)) {
      const kg = Number(r.siloCement) || 0;
      const d = getDay(r.siloDate);
      d.siloKg += kg;
      totalSiloKg += kg;
      totalSiloCount += 1;
    }
  });

  let activeWellDays = 0;
  let maxDayWells = 0;
  dayMap.forEach((d) => {
    if (d.wells > 0) {
      activeWellDays += 1;
      if (d.wells > maxDayWells) maxDayWells = d.wells;
    }
  });

  const firstDayJs = new Date(year, monthIndex, 1).getDay();
  const leadingBlanks = (firstDayJs + 6) % 7;
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();

  let workDaysInMonth = 0;
  for (let d = 1; d <= daysInMonth; d++) {
    if (new Date(year, monthIndex, d).getDay() !== 0) workDaysInMonth += 1;
  }
  const emptyWorkDays = Math.max(0, workDaysInMonth - activeWellDays);
  const avgWells = activeWellDays > 0 ? round1(totalWells / activeWellDays) : 0;
  const avgMeters = activeWellDays > 0 ? round1(totalMeters / activeWellDays) : 0;

  const downtimeByDate = new Map<string, DowntimeLog>();
  const downtimeReasonCounts = new Map<DowntimeReason, number>();
  const downtimeReasonFullDays = new Map<DowntimeReason, number>();
  const downtimeReasonPartialHours = new Map<DowntimeReason, number>();
  const downtimeReasonUntimedPartials = new Map<DowntimeReason, number>();
  let fullDowntimeDaysCount = 0;

  (downtimeLogs || []).forEach((dt) => {
    if (!dt.date || !dt.date.startsWith(monthPrefix)) return;
    if (pidNum !== null && dt.projectId && dt.projectId !== pidNum) return;
    downtimeByDate.set(dt.date, dt);
  });
  downtimeByDate.forEach((dt, dateKey) => {
    const hasProd = (dayMap.get(dateKey)?.wells || 0) > 0;
    const fullDay = isFullDayDowntime(dt, hasProd);
    const h = Number(dt.hours);
    const hasValidHours = Number.isFinite(h) && h > 0;

    downtimeReasonCounts.set(dt.reason, (downtimeReasonCounts.get(dt.reason) || 0) + 1);
    if (fullDay) {
      fullDowntimeDaysCount += 1;
      downtimeReasonFullDays.set(dt.reason, (downtimeReasonFullDays.get(dt.reason) || 0) + 1);
    } else if (hasValidHours) {
      downtimeReasonPartialHours.set(
        dt.reason,
        round1((downtimeReasonPartialHours.get(dt.reason) || 0) + h)
      );
    } else {
      downtimeReasonUntimedPartials.set(
        dt.reason,
        (downtimeReasonUntimedPartials.get(dt.reason) || 0) + 1
      );
    }
  });
  const downtimeSummaryEntries = DOWNTIME_REASONS.map((r) => ({
    meta: r,
    count: downtimeReasonCounts.get(r.id) || 0,
    fullDays: downtimeReasonFullDays.get(r.id) || 0,
    partialHours: downtimeReasonPartialHours.get(r.id) || 0,
    untimedPartials: downtimeReasonUntimedPartials.get(r.id) || 0,
  })).filter((item) => item.count > 0);

  const totalCells = Math.ceil((leadingBlanks + daysInMonth) / 7) * 7;
  const numRows = totalCells / 7;

  const W = 1080;
  const PAD = 54;
  const CONTENT_W = W - PAD * 2;
  const CELL_GAP = 12;
  const CELL_H = 112;
  const gridHeight = numRows * CELL_H + (numRows - 1) * CELL_GAP;

  const projSummaryEntries = Array.from(projSummaryMap.entries())
    .sort((a, b) => b[1].wells - a[1].wells)
    .slice(0, 4);
  const projStripH = projSummaryEntries.length > 0 ? 70 : 0;
  const downtimeStripH = downtimeSummaryEntries.length > 0 ? 70 : 0;

  const H = 480 + gridHeight + projStripH + downtimeStripH + 110;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas desteklenmiyor');

  // === 1. BACKGROUND ===
  const bgGrad = ctx.createLinearGradient(0, 0, W, H);
  bgGrad.addColorStop(0, '#090C15');
  bgGrad.addColorStop(0.55, '#0F1524');
  bgGrad.addColorStop(1, '#090C15');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, W, H);

  const glow = ctx.createRadialGradient(W - 140, 120, 10, W - 140, 120, 480);
  glow.addColorStop(0, 'rgba(200, 164, 93, 0.13)');
  glow.addColorStop(1, 'rgba(200, 164, 93, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, 560);

  // Top gold bar
  const goldGrad = ctx.createLinearGradient(0, 0, W, 0);
  goldGrad.addColorStop(0, '#A8823A');
  goldGrad.addColorStop(0.5, '#E2C37B');
  goldGrad.addColorStop(1, '#A8823A');
  ctx.fillStyle = goldGrad;
  ctx.fillRect(0, 0, W, 10);

  // === 2. HEADER ===
  const headerY = 46;
  const logoSize = 96;
  const logoImg = await loadImage(AJ_LOGO_DATA_URI);

  drawRoundedRect(ctx, PAD, headerY, logoSize, logoSize, 20);
  ctx.fillStyle = '#141519';
  ctx.fill();
  ctx.strokeStyle = 'rgba(200, 164, 93, 0.55)';
  ctx.lineWidth = 2.2;
  ctx.stroke();

  if (logoImg) {
    ctx.save();
    drawRoundedRect(ctx, PAD + 3, headerY + 3, logoSize - 6, logoSize - 6, 17);
    ctx.clip();
    ctx.drawImage(logoImg, PAD + 3, headerY + 3, logoSize - 6, logoSize - 6);
    ctx.restore();
  }

  const brandX = PAD + logoSize + 24;
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#D4B26A';
  ctx.font = '700 18px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('AYDIN JEOTEKNİK MÜHENDİSLİK', brandX, headerY + 32);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 36px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(`${monthName} ${year} Çalışma Takvimi`, brandX, headerY + 76);

  // Right Scope Label
  ctx.textAlign = 'right';
  ctx.fillStyle = '#94A3B8';
  ctx.font = '600 16px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('KAPSAM', W - PAD, headerY + 32);

  ctx.fillStyle = '#E2E8F0';
  ctx.font = '700 20px "Plus Jakarta Sans", system-ui, sans-serif';
  const scopeClipped = wrapText(ctx, scopeLabel, 260, 1)[0] || scopeLabel;
  ctx.fillText(scopeClipped, W - PAD, headerY + 66);
  ctx.textAlign = 'left';

  // === 3. 4 MONTHLY KPI CARDS ===
  let curY = headerY + logoSize + 34;
  const kpiGap = 16;
  const kpiW = (CONTENT_W - kpiGap * 3) / 4;
  const kpiH = 132;

  const kpis = [
    {
      label: 'ÇALIŞMA GÜNÜ',
      value: `${activeWellDays} / ${workDaysInMonth}`,
      sub:
        fullDowntimeDaysCount > 0
          ? `Boş: ${emptyWorkDays} · Duruş: ${fullDowntimeDaysCount}g`
          : `Boş gün: ${emptyWorkDays}`,
      accent: '#F8FAFC',
      bg: 'rgba(255, 255, 255, 0.045)',
      border: 'rgba(255, 255, 255, 0.11)',
    },
    {
      label: 'AYLIK KUYU',
      value: `${totalWells.toLocaleString('tr-TR')} adet`,
      sub: `Ort. ${avgWells.toLocaleString('tr-TR', { maximumFractionDigits: 1 })} kuyu/gün`,
      accent: '#10D98B',
      bg: 'rgba(16, 217, 139, 0.08)',
      border: 'rgba(16, 217, 139, 0.28)',
    },
    {
      label: 'AYLIK METRAJ',
      value: `${totalMeters.toLocaleString('tr-TR', { maximumFractionDigits: 1 })} m`,
      sub: `Ort. ${avgMeters.toLocaleString('tr-TR', { maximumFractionDigits: 1 })} m/gün`,
      accent: '#60A5FA',
      bg: 'rgba(59, 130, 246, 0.09)',
      border: 'rgba(59, 130, 246, 0.28)',
    },
    {
      label: 'GELEN SİLOBAS',
      value: `${round1(totalSiloKg / 1000).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} ton`,
      sub: `${totalSiloCount} sevkiyat`,
      accent: '#E2C37B',
      bg: 'rgba(200, 164, 93, 0.08)',
      border: 'rgba(200, 164, 93, 0.28)',
    },
  ];

  kpis.forEach((k, idx) => {
    const kx = PAD + idx * (kpiW + kpiGap);
    drawRoundedRect(ctx, kx, curY, kpiW, kpiH, 20);
    ctx.fillStyle = k.bg;
    ctx.fill();
    ctx.strokeStyle = k.border;
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.fillStyle = '#94A3B8';
    ctx.font = '700 15px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(k.label, kx + 20, curY + 34);

    ctx.fillStyle = k.accent;
    ctx.font = '800 31px "JetBrains Mono", monospace';
    ctx.fillText(k.value, kx + 20, curY + 80);

    ctx.fillStyle = '#CBD5E1';
    ctx.font = '500 16px "Plus Jakarta Sans", system-ui, sans-serif';
    const subClip = wrapText(ctx, k.sub, kpiW - 40, 1)[0] || k.sub;
    ctx.fillText(subClip, kx + 20, curY + 110);
  });

  // === 4. CALENDAR PANEL ===
  curY += kpiH + 28;
  const calPanelPad = 22;
  const calPanelH = 44 + gridHeight + calPanelPad * 2 + 34;

  drawRoundedRect(ctx, PAD, curY, CONTENT_W, calPanelH, 26);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.03)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  const innerW = CONTENT_W - calPanelPad * 2;
  const innerCellW = (innerW - CELL_GAP * 6) / 7;
  const gridStartX = PAD + calPanelPad;
  const weekdayY = curY + calPanelPad + 22;

  const weekdays = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];
  ctx.textAlign = 'center';
  weekdays.forEach((dayLabel, i) => {
    const cx = gridStartX + i * (innerCellW + CELL_GAP) + innerCellW / 2;
    ctx.fillStyle = i === 6 ? '#FB7185' : '#94A3B8';
    ctx.font = '700 18px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(dayLabel, cx, weekdayY);
  });
  ctx.textAlign = 'left';

  const gridStartY = curY + calPanelPad + 44;

  for (let i = 0; i < totalCells; i++) {
    const col = i % 7;
    const row = Math.floor(i / 7);
    const dayNum = i - leadingBlanks + 1;
    const cx = gridStartX + col * (innerCellW + CELL_GAP);
    const cy = gridStartY + row * (CELL_H + CELL_GAP);

    if (dayNum < 1 || dayNum > daysInMonth) continue;

    const dateKey = `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
    const agg = dayMap.get(dateKey);
    const wells = agg?.wells || 0;
    const meters = agg?.meters || 0;
    const siloKg = agg?.siloKg || 0;
    const dtLog = downtimeByDate.get(dateKey);
    const dtMeta = dtLog ? getDowntimeReasonMeta(dtLog.reason) : null;
    const isSunday = col === 6;

    // Cell fill based on intensity / downtime
    let cellFill = 'rgba(255, 255, 255, 0.025)';
    let cellBorder = 'rgba(255, 255, 255, 0.07)';
    if (wells > 0) {
      const ratio = maxDayWells > 0 ? wells / maxDayWells : 1;
      if (ratio >= 0.75) {
        cellFill = 'rgba(16, 217, 139, 0.24)';
        cellBorder = 'rgba(16, 217, 139, 0.52)';
      } else if (ratio >= 0.4) {
        cellFill = 'rgba(16, 217, 139, 0.14)';
        cellBorder = 'rgba(16, 217, 139, 0.34)';
      } else {
        cellFill = 'rgba(16, 217, 139, 0.08)';
        cellBorder = 'rgba(16, 217, 139, 0.22)';
      }
    } else if (dtMeta) {
      cellFill = dtMeta.canvasFill;
      cellBorder = dtMeta.canvasBorder;
    } else if (siloKg > 0) {
      cellFill = 'rgba(59, 130, 246, 0.09)';
      cellBorder = 'rgba(59, 130, 246, 0.32)';
    }

    drawRoundedRect(ctx, cx, cy, innerCellW, CELL_H, 16);
    ctx.fillStyle = cellFill;
    ctx.fill();
    ctx.strokeStyle = cellBorder;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Day number
    ctx.fillStyle = isSunday && wells === 0 && !dtMeta ? '#64748B' : '#E2E8F0';
    ctx.font = '700 19px "JetBrains Mono", monospace';
    const dayStr = String(dayNum);
    ctx.fillText(dayStr, cx + 13, cy + 28);

    // Partial-day downtime dot next to day number when wells also exist
    if (wells > 0 && dtMeta) {
      const dotX = cx + 13 + ctx.measureText(dayStr).width + 10;
      ctx.beginPath();
      ctx.arc(dotX, cy + 21, 5, 0, Math.PI * 2);
      ctx.fillStyle = dtMeta.colorHex;
      ctx.fill();
    }

    // Silobas tag top-right
    if (siloKg > 0) {
      const tonStr = `+${round1(siloKg / 1000).toLocaleString('tr-TR', { maximumFractionDigits: 0 })}t`;
      ctx.textAlign = 'right';
      ctx.fillStyle = '#60A5FA';
      ctx.font = '700 14px "JetBrains Mono", monospace';
      ctx.fillText(tonStr, cx + innerCellW - 10, cy + 27);
      ctx.textAlign = 'left';
    }

    if (wells > 0) {
      ctx.fillStyle = '#10D98B';
      ctx.font = '800 26px "JetBrains Mono", monospace';
      ctx.fillText(`${wells} k`, cx + 13, cy + 70);

      if (meters > 0) {
        ctx.fillStyle = '#CBD5E1';
        ctx.font = '600 16px "JetBrains Mono", monospace';
        ctx.fillText(`${Math.round(meters).toLocaleString('tr-TR')} m`, cx + 13, cy + 96);
      }
    } else if (dtMeta) {
      ctx.fillStyle = dtMeta.colorHex;
      ctx.font = '700 18px "Plus Jakarta Sans", system-ui, sans-serif';
      const dtTitle = wrapText(ctx, dtMeta.shortLabel, innerCellW - 22, 1)[0] || dtMeta.shortLabel;
      ctx.fillText(dtTitle, cx + 13, cy + 68);

      if (dtLog?.hours) {
        const hrsText = formatDowntimeHours(dtLog.hours);
        const subLine = dtLog.note ? `${hrsText} · ${dtLog.note}` : hrsText;
        ctx.fillStyle = '#CBD5E1';
        ctx.font = '600 14px "JetBrains Mono", monospace';
        const noteClip = wrapText(ctx, subLine, innerCellW - 22, 1)[0] || subLine;
        ctx.fillText(noteClip, cx + 13, cy + 94);
      } else if (dtLog?.note) {
        ctx.fillStyle = '#CBD5E1';
        ctx.font = '500 13px "Plus Jakarta Sans", system-ui, sans-serif';
        const noteClip = wrapText(ctx, dtLog.note, innerCellW - 22, 1)[0] || dtLog.note;
        ctx.fillText(noteClip, cx + 13, cy + 94);
      } else if (siloKg > 0) {
        ctx.fillStyle = '#93C5FD';
        ctx.font = '600 14px "Plus Jakarta Sans", system-ui, sans-serif';
        ctx.fillText('Silobas', cx + 13, cy + 94);
      }
    } else if (siloKg > 0) {
      ctx.fillStyle = '#93C5FD';
      ctx.font = '600 15px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.fillText('Silobas', cx + 13, cy + 78);
    } else {
      ctx.fillStyle = 'rgba(148, 163, 184, 0.25)';
      ctx.font = '600 18px "JetBrains Mono", monospace';
      ctx.fillText('—', cx + 13, cy + 84);
    }
  }

  // Legend inside bottom of calendar panel
  const legendY = gridStartY + gridHeight + 32;
  const legendItems = [
    { label: 'Boş gün', fill: 'rgba(255,255,255,0.04)', border: 'rgba(255,255,255,0.14)' },
    { label: 'Normal üretim', fill: 'rgba(16,217,139,0.14)', border: 'rgba(16,217,139,0.38)' },
    { label: 'Yoğun üretim', fill: 'rgba(16,217,139,0.28)', border: 'rgba(16,217,139,0.55)' },
    { label: '+t Silobas', fill: 'rgba(59,130,246,0.16)', border: 'rgba(59,130,246,0.45)' },
    { label: 'Duruş / Bekleme', fill: 'rgba(245,158,11,0.18)', border: 'rgba(245,158,11,0.52)' },
  ];
  let lx = gridStartX;
  legendItems.forEach((item) => {
    drawRoundedRect(ctx, lx, legendY - 14, 16, 16, 4);
    ctx.fillStyle = item.fill;
    ctx.fill();
    ctx.strokeStyle = item.border;
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.fillStyle = '#94A3B8';
    ctx.font = '600 15px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(item.label, lx + 23, legendY - 1);
    lx += ctx.measureText(item.label).width + 44;
  });

  // === 5. OPTIONAL ACTIVE SITES & DOWNTIME STRIPS ===
  curY += calPanelH + 20;
  if (projSummaryEntries.length > 0) {
    drawRoundedRect(ctx, PAD, curY, CONTENT_W, 56, 16);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.035)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    const summaryStr = projSummaryEntries
      .map(
        ([name, s]) =>
          `${name}: ${s.wells} kuyu${s.meters > 0 ? ` (${Math.round(s.meters).toLocaleString('tr-TR')} m)` : ''}`
      )
      .join('   ·   ');

    ctx.fillStyle = '#D4B26A';
    ctx.font = '700 15px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText('ŞANTİYELER', PAD + 20, curY + 34);

    ctx.fillStyle = '#E2E8F0';
    ctx.font = '600 16px "JetBrains Mono", monospace';
    const clippedProj = wrapText(ctx, summaryStr, CONTENT_W - 160, 1)[0] || summaryStr;
    ctx.fillText(clippedProj, PAD + 140, curY + 34);
    curY += 70;
  }

  if (downtimeSummaryEntries.length > 0) {
    drawRoundedRect(ctx, PAD, curY, CONTENT_W, 56, 16);
    ctx.fillStyle = 'rgba(245, 158, 11, 0.08)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.28)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    const dtSummaryStr = downtimeSummaryEntries
      .map((item) => `${item.meta.label}: ${formatDowntimeReasonValue(item)}`)
      .join('   ·   ');

    ctx.fillStyle = '#F59E0B';
    ctx.font = '700 15px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText('DURUŞLAR', PAD + 20, curY + 34);

    ctx.fillStyle = '#FDE68A';
    ctx.font = '600 16px "JetBrains Mono", monospace';
    const clippedDt = wrapText(ctx, dtSummaryStr, CONTENT_W - 160, 1)[0] || dtSummaryStr;
    ctx.fillText(clippedDt, PAD + 140, curY + 34);
  }

  // === 6. FOOTER ===
  const footerY = H - 36;
  ctx.strokeStyle = 'rgba(200, 164, 93, 0.35)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(PAD, footerY - 30);
  ctx.lineTo(W - PAD, footerY - 30);
  ctx.stroke();

  ctx.fillStyle = '#CBD5E1';
  ctx.font = '600 18px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('Aydın Jeoteknik Mühendislik Tic. Ltd. Şti.', PAD, footerY);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#D4B26A';
  ctx.font = '600 17px "JetBrains Mono", monospace';
  ctx.fillText(`Rapor: ${fmtDate(new Date())}`, W - PAD, footerY);
  ctx.textAlign = 'left';

  const dataUrl = canvas.toDataURL('image/png');
  const blob: Blob = await new Promise((resolve, reject) => {
    canvas.toBlob((b) => {
      if (b) resolve(b);
      else reject(new Error('PNG oluşturulamadı'));
    }, 'image/png');
  });

  const slugMonth = sanitizeFileSlug(`${year}_${String(monthIndex + 1).padStart(2, '0')}_${monthName}`);
  return {
    dataUrl,
    blob,
    filename: `DSM_Takvim_${slugMonth}.png`,
  };
}

export interface DailyEveningCardParams {
  dateStr?: string;
  projects: Project[];
  records: DailyRecord[];
  activeProject: Project | null;
  maintInput?: MaintSettings;
  downtimeLogs?: DowntimeLog[];
}

export async function renderDailyEveningCardPNG(
  params: DailyEveningCardParams
): Promise<ShareCardResult> {
  const { projects, records, activeProject } = params;
  const maint = params.maintInput || DEFAULT_MAINT;
  const dateStr = params.dateStr || getLocalTodayStr();
  const dayDowntime = (params.downtimeLogs || []).find((d) => d.date === dateStr) || null;
  const dayDowntimeMeta = dayDowntime ? getDowntimeReasonMeta(dayDowntime.reason) : null;

  if (typeof document !== 'undefined' && 'fonts' in document) {
    try {
      await document.fonts.ready;
    } catch {
      // ignore
    }
  }

  const projectMap = new Map<number, Project>();
  projects.forEach((p) => projectMap.set(p.id, p));

  // Aggregate that day's activity across all projects
  const dayWellRecs = records.filter((r) => r.wellsDate === dateStr && (Number(r.wells) || 0) > 0);
  const daySiloRecs = records.filter(
    (r) => r.siloDate === dateStr && (Number(r.siloCement) || 0) > 0
  );

  // Pick focus project: activeProject, or project worked on that day, or latest project
  const focusProject =
    (dayWellRecs.length ? projectMap.get(dayWellRecs[0].projectId) : null) ||
    activeProject ||
    projects[projects.length - 1] ||
    null;

  const todayWellsTotal = dayWellRecs.reduce((s, r) => s + (Number(r.wells) || 0), 0);
  const todaySiloTotal = daySiloRecs.reduce((s, r) => s + (Number(r.siloCement) || 0), 0);
  const todaySiloCount = daySiloRecs.length;

  let todayMetersTotal = 0;
  let todayTheoryCement = 0;
  let todayWorkHours = 0;

  const perProjToday = new Map<number, { company: string; wells: number; meters: number; siloKg: number }>();

  dayWellRecs.forEach((r) => {
    const p = projectMap.get(r.projectId);
    const w = Number(r.wells) || 0;
    const depthM = p ? parseFloat(String(p.depth || '').replace(',', '.')) || 0 : 0;
    const m = round1(w * depthM);
    const cpw = p ? Number(p.cementPerWell) || 0 : 0;
    todayMetersTotal = round1(todayMetersTotal + m);
    todayTheoryCement += w * cpw;
    todayWorkHours += wellsToHours(w, r.projectId, projects, maint);

    const cur = perProjToday.get(r.projectId) || {
      company: p ? p.company : 'Proje',
      wells: 0,
      meters: 0,
      siloKg: 0,
    };
    cur.wells += w;
    cur.meters = round1(cur.meters + m);
    perProjToday.set(r.projectId, cur);
  });

  daySiloRecs.forEach((r) => {
    const p = projectMap.get(r.projectId);
    const cur = perProjToday.get(r.projectId) || {
      company: p ? p.company : 'Proje',
      wells: 0,
      meters: 0,
      siloKg: 0,
    };
    cur.siloKg += Number(r.siloCement) || 0;
    perProjToday.set(r.projectId, cur);
  });

  // Focus project overall status
  const fpComp = focusProject ? getCompletedWells(focusProject.id, records) : 0;
  const fpTarget = focusProject ? focusProject.wellCount || 0 : 0;
  const fpRem = Math.max(0, fpTarget - fpComp);
  const fpPct = fpTarget > 0 ? Math.min(100, Math.round((fpComp / fpTarget) * 100)) : 0;
  const fpCpw = focusProject ? Number(focusProject.cementPerWell) || 0 : 0;
  const fpTotalCement = focusProject
    ? focusProject.totalCement || fpCpw * fpTarget
    : 0;
  const fpSiloIn = focusProject ? getProjectSiloIn(focusProject.id, records) : 0;
  const fpUsedTheory = fpComp * fpCpw;
  const fpSiloRem = Math.max(0, fpSiloIn - fpUsedTheory);
  const fpSiloWellsLeft = fpCpw > 0 ? Math.floor(fpSiloRem / fpCpw) : 0;
  const fpDepthM = focusProject
    ? parseFloat(String(focusProject.depth || '').replace(',', '.')) || 0
    : 0;
  const fpDoneMeters = round1(fpComp * fpDepthM);
  const fpTargetMeters = round1(fpTarget * fpDepthM);

  const dtObj = new Date(`${dateStr}T00:00:00`);
  const dayOfWeekName = !Number.isNaN(dtObj.getTime())
    ? TURKISH_DAYS_SHORT[dtObj.getDay()]
    : '';

  const W = 1080;
  const H = 1350;
  const PAD = 64;
  const CONTENT_W = W - PAD * 2;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas desteklenmiyor');

  // === 1. BACKGROUND ===
  const bgGrad = ctx.createLinearGradient(0, 0, W, H);
  bgGrad.addColorStop(0, '#090C15');
  bgGrad.addColorStop(0.55, '#101627');
  bgGrad.addColorStop(1, '#080B13');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, W, H);

  const glow = ctx.createRadialGradient(W - 150, 140, 10, W - 150, 140, 500);
  glow.addColorStop(0, 'rgba(200, 164, 93, 0.14)');
  glow.addColorStop(1, 'rgba(200, 164, 93, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, 620);

  const glow2 = ctx.createRadialGradient(140, H - 180, 20, 140, H - 180, 480);
  glow2.addColorStop(0, 'rgba(16, 217, 139, 0.10)');
  glow2.addColorStop(1, 'rgba(16, 217, 139, 0)');
  ctx.fillStyle = glow2;
  ctx.fillRect(0, H - 640, W, 640);

  const goldGrad = ctx.createLinearGradient(0, 0, W, 0);
  goldGrad.addColorStop(0, '#A8823A');
  goldGrad.addColorStop(0.5, '#E2C37B');
  goldGrad.addColorStop(1, '#A8823A');
  ctx.fillStyle = goldGrad;
  ctx.fillRect(0, 0, W, 10);

  // === 2. HEADER ===
  const headerY = 54;
  const logoSize = 108;
  const logoImg = await loadImage(AJ_LOGO_DATA_URI);

  drawRoundedRect(ctx, PAD, headerY, logoSize, logoSize, 22);
  ctx.fillStyle = '#141519';
  ctx.fill();
  ctx.strokeStyle = 'rgba(200, 164, 93, 0.55)';
  ctx.lineWidth = 2.4;
  ctx.stroke();

  if (logoImg) {
    ctx.save();
    drawRoundedRect(ctx, PAD + 3, headerY + 3, logoSize - 6, logoSize - 6, 19);
    ctx.clip();
    ctx.drawImage(logoImg, PAD + 3, headerY + 3, logoSize - 6, logoSize - 6);
    ctx.restore();
  }

  const brandX = PAD + logoSize + 26;
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#D4B26A';
  ctx.font = '700 19px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('AYDIN JEOTEKNİK MÜHENDİSLİK', brandX, headerY + 40);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 34px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('GÜNLÜK ŞANTİYE RAPORU', brandX, headerY + 84);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#94A3B8';
  ctx.font = '600 17px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(dayOfWeekName ? `TARİH · ${dayOfWeekName.toUpperCase()}` : 'TARİH', W - PAD, headerY + 40);
  ctx.fillStyle = '#F8FAFC';
  ctx.font = '700 26px "JetBrains Mono", monospace';
  ctx.fillText(fmtDate(dateStr), W - PAD, headerY + 78);
  ctx.textAlign = 'left';

  let curY = headerY + logoSize + 34;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(PAD, curY);
  ctx.lineTo(W - PAD, curY);
  ctx.stroke();

  // === 3. ACTIVE SITE HERO & PROGRESS ===
  curY += 50;
  if (focusProject) {
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 44px "Plus Jakarta Sans", system-ui, sans-serif';
    const titleLines = wrapText(ctx, focusProject.company, CONTENT_W - 180, 2);
    titleLines.forEach((l, i) => ctx.fillText(l, PAD, curY + i * 50));

    ctx.textAlign = 'right';
    ctx.fillStyle = fpPct >= 100 ? '#10D98B' : '#60A5FA';
    ctx.font = '800 48px "JetBrains Mono", monospace';
    ctx.fillText(`%${fpPct}`, W - PAD, curY + 4);
    ctx.fillStyle = '#94A3B8';
    ctx.font = '600 19px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText('Genel İlerleme', W - PAD, curY + 36);
    ctx.textAlign = 'left';

    curY += titleLines.length * 50 + 8;
    ctx.fillStyle = '#94A3B8';
    ctx.font = '600 20px "JetBrains Mono", monospace';
    const fpLoc = formatProjectLocation(focusProject, { compact: true });
    const eveningSub = [
      fpLoc || null,
      `${fpComp} / ${fpTarget} kuyu`,
      `Kalan: ${fpRem}`,
      fpDepthM > 0 ? `${fpDoneMeters.toLocaleString('tr-TR', { maximumFractionDigits: 1 })} m` : null,
    ]
      .filter(Boolean)
      .join('  ·  ');
    const eveningSubClip = wrapText(ctx, eveningSub, CONTENT_W, 1)[0] || eveningSub;
    ctx.fillText(eveningSubClip, PAD, curY);

    curY += 24;
    drawRoundedRect(ctx, PAD, curY, CONTENT_W, 14, 7);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.09)';
    ctx.fill();

    const fillW = Math.max(16, (CONTENT_W * fpPct) / 100);
    const bGrad = ctx.createLinearGradient(PAD, curY, PAD + CONTENT_W, curY);
    bGrad.addColorStop(0, '#2563EB');
    bGrad.addColorStop(1, '#10D98B');
    drawRoundedRect(ctx, PAD, curY, fillW, 14, 7);
    ctx.fillStyle = bGrad;
    ctx.fill();
    curY += 48;
  } else {
    curY += 16;
  }

  // === 4. TODAY'S 4 BIG KPI TILES ===
  const tileGap = 24;
  const tileW = (CONTENT_W - tileGap) / 2;
  const tileH = 186;

  const tiles = [
    {
      label: 'GÜNÜN KUYU ÜRETİMİ',
      value: todayWellsTotal > 0 ? `+${todayWellsTotal} adet` : '0 adet',
      sub:
        todayWellsTotal > 0
          ? `Teorik çimento: ${Math.round(todayTheoryCement).toLocaleString('tr-TR')} kg`
          : dayDowntimeMeta
            ? `Duruş: ${dayDowntimeMeta.label}`
            : 'Bu tarihte kuyu girişi yok',
      accent:
        todayWellsTotal > 0
          ? '#10D98B'
          : dayDowntimeMeta
            ? dayDowntimeMeta.colorHex
            : '#94A3B8',
      bg:
        todayWellsTotal > 0
          ? 'rgba(16, 217, 139, 0.10)'
          : dayDowntimeMeta
            ? dayDowntimeMeta.canvasFill
            : 'rgba(255, 255, 255, 0.035)',
      border:
        todayWellsTotal > 0
          ? 'rgba(16, 217, 139, 0.34)'
          : dayDowntimeMeta
            ? dayDowntimeMeta.canvasBorder
            : 'rgba(255, 255, 255, 0.1)',
    },
    {
      label: 'GÜNÜN METRAJI',
      value:
        todayMetersTotal > 0
          ? `${todayMetersTotal.toLocaleString('tr-TR', { maximumFractionDigits: 1 })} m`
          : todayWellsTotal > 0
            ? `~${round1(todayWorkHours).toLocaleString('tr-TR')} saat`
            : '0 m',
      sub:
        fpDepthM > 0
          ? `Proje toplam: ${fpDoneMeters.toLocaleString('tr-TR', { maximumFractionDigits: 1 })} / ${fpTargetMeters.toLocaleString('tr-TR', { maximumFractionDigits: 1 })} m`
          : `Tahmini çalışma: ~${round1(todayWorkHours).toLocaleString('tr-TR')} saat`,
      accent: '#60A5FA',
      bg: 'rgba(59, 130, 246, 0.09)',
      border: 'rgba(59, 130, 246, 0.3)',
    },
    {
      label: 'BUGÜN GELEN SİLOBAS',
      value:
        todaySiloTotal > 0
          ? `+${Math.round(todaySiloTotal).toLocaleString('tr-TR')} kg`
          : 'Giriş yok',
      sub:
        todaySiloCount > 0
          ? `${todaySiloCount} sevkiyat (${round1(todaySiloTotal / 1000).toLocaleString('tr-TR')} ton)`
          : 'Gün içinde sevkiyat yapılmadı',
      accent: todaySiloTotal > 0 ? '#93C5FD' : '#94A3B8',
      bg: 'rgba(255, 255, 255, 0.04)',
      border: 'rgba(255, 255, 255, 0.11)',
    },
    {
      label: 'SİLODA KALAN (TAHMİNİ)',
      value: `${Math.round(fpSiloRem).toLocaleString('tr-TR')} kg`,
      sub:
        fpCpw > 0
          ? fpSiloWellsLeft > 0
            ? `~${fpSiloWellsLeft} kuyu için yeterli`
            : 'Yeni silobas sevkiyatı planlayın'
          : `Toplam gelen: ${Math.round(fpSiloIn).toLocaleString('tr-TR')} kg`,
      accent: fpSiloRem > 0 ? '#E2C37B' : '#FB7185',
      bg: fpSiloRem > 0 ? 'rgba(200, 164, 93, 0.09)' : 'rgba(244, 63, 94, 0.09)',
      border: fpSiloRem > 0 ? 'rgba(200, 164, 93, 0.3)' : 'rgba(244, 63, 94, 0.3)',
    },
  ];

  tiles.forEach((t, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const tx = PAD + col * (tileW + tileGap);
    const ty = curY + row * (tileH + tileGap);

    drawRoundedRect(ctx, tx, ty, tileW, tileH, 24);
    ctx.fillStyle = t.bg;
    ctx.fill();
    ctx.strokeStyle = t.border;
    ctx.lineWidth = 1.8;
    ctx.stroke();

    ctx.fillStyle = '#94A3B8';
    ctx.font = '700 18px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(t.label, tx + 28, ty + 46);

    ctx.fillStyle = t.accent;
    ctx.font = '800 44px "JetBrains Mono", monospace';
    ctx.fillText(t.value, tx + 28, ty + 112);

    ctx.fillStyle = '#CBD5E1';
    ctx.font = '500 19px "Plus Jakarta Sans", system-ui, sans-serif';
    const subClip = wrapText(ctx, t.sub, tileW - 56, 1)[0] || t.sub;
    ctx.fillText(subClip, tx + 28, ty + 154);
  });

  // === 5. DAILY BREAKDOWN / SITE SUMMARY PANEL ===
  curY += tileH * 2 + tileGap + 36;
  const summaryRows: { left: string; right: string; color?: string }[] = [];

  if (dayDowntimeMeta) {
    const hrsStr = formatDowntimeHours(dayDowntime?.hours);
    const details = [hrsStr, dayDowntime?.note].filter(Boolean).join(' · ');
    summaryRows.push({
      left: 'Duruş / Bekleme Kaydı',
      right: details ? `${dayDowntimeMeta.label} (${details})` : dayDowntimeMeta.label,
      color: dayDowntimeMeta.colorHex,
    });
  }

  if (perProjToday.size > 1) {
    Array.from(perProjToday.values())
      .slice(0, 4)
      .forEach((item) => {
        const parts = [
          item.wells > 0 ? `+${item.wells} kuyu` : null,
          item.meters > 0 ? `${item.meters.toLocaleString('tr-TR')} m` : null,
          item.siloKg > 0 ? `+${Math.round(item.siloKg).toLocaleString('tr-TR')} kg` : null,
        ].filter(Boolean);
        summaryRows.push({
          left: item.company,
          right: parts.join(' · '),
          color: '#10D98B',
        });
      });
  } else if (focusProject) {
    summaryRows.push({
      left: 'Günlük Tahmini Çalışma Süresi',
      right:
        todayWorkHours > 0
          ? `~${round1(todayWorkHours).toLocaleString('tr-TR')} saat (${todayWellsTotal} kuyu)`
          : 'Kayıt yok',
    });
    summaryRows.push({
      left: 'Proje Toplam Çimento Girişi',
      right: `${Math.round(fpSiloIn).toLocaleString('tr-TR')} / ${Math.round(fpTotalCement).toLocaleString('tr-TR')} kg`,
      color: '#60A5FA',
    });
    summaryRows.push({
      left: 'Kuyu Başı Dozaj & Hız',
      right: `${Math.round(fpCpw).toLocaleString('tr-TR')} kg/kuyu · ~${round1(getMinutesPerWell(focusProject.id, projects, maint)).toLocaleString('tr-TR')} dk/kuyu`,
    });
    if (focusProject.diameter || focusProject.depth || focusProject.scRatio) {
      summaryRows.push({
        left: 'Teknik Parametreler',
        right: [
          focusProject.diameter ? `Ø${focusProject.diameter} cm` : null,
          focusProject.depth ? `${focusProject.depth} m` : null,
          focusProject.scRatio ? `S/Ç ${focusProject.scRatio}` : null,
        ]
          .filter(Boolean)
          .join('  ·  '),
      });
    }
  }

  if (summaryRows.length > 0) {
    const visibleRows = summaryRows.slice(0, 5);
    const rowH = visibleRows.length >= 5 ? 52 : 60;
    const panelHeadH = 54;
    const panelH = panelHeadH + visibleRows.length * rowH + 10;

    drawRoundedRect(ctx, PAD, curY, CONTENT_W, panelH, 24);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.035)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.fillStyle = '#D4B26A';
    ctx.font = '700 18px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(
      perProjToday.size > 1 ? 'BUGÜN ÇALIŞILAN ŞANTİYELER' : 'ŞANTİYE DURUM ÖZETİ',
      PAD + 28,
      curY + 35
    );

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(PAD + 24, curY + panelHeadH);
    ctx.lineTo(W - PAD - 24, curY + panelHeadH);
    ctx.stroke();

    const textOffsetY = Math.round(rowH * 0.66);
    visibleRows.forEach((row, idx) => {
      const ry = curY + panelHeadH + idx * rowH;
      if (idx > 0) {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(PAD + 24, ry);
        ctx.lineTo(W - PAD - 24, ry);
        ctx.stroke();
      }
      ctx.fillStyle = '#94A3B8';
      ctx.font = '600 20px "Plus Jakarta Sans", system-ui, sans-serif';
      const lClip = wrapText(ctx, row.left, CONTENT_W * 0.44, 1)[0] || row.left;
      ctx.fillText(lClip, PAD + 28, ry + textOffsetY);

      ctx.textAlign = 'right';
      ctx.fillStyle = row.color || '#F8FAFC';
      ctx.font = '700 21px "JetBrains Mono", monospace';
      const rClip = wrapText(ctx, row.right, CONTENT_W * 0.52, 1)[0] || row.right;
      ctx.fillText(rClip, W - PAD - 28, ry + textOffsetY);
      ctx.textAlign = 'left';
    });
  }

  // === 6. FOOTER ===
  const footerY = H - 52;
  ctx.strokeStyle = 'rgba(200, 164, 93, 0.35)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(PAD, footerY - 32);
  ctx.lineTo(W - PAD, footerY - 32);
  ctx.stroke();

  ctx.fillStyle = '#CBD5E1';
  ctx.font = '600 20px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('Aydın Jeoteknik Mühendislik Tic. Ltd. Şti.', PAD, footerY);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#D4B26A';
  ctx.font = '600 19px "JetBrains Mono", monospace';
  ctx.fillText('Günlük Akşam Raporu', W - PAD, footerY);
  ctx.textAlign = 'left';

  const dataUrl = canvas.toDataURL('image/png');
  const blob: Blob = await new Promise((resolve, reject) => {
    canvas.toBlob((b) => {
      if (b) resolve(b);
      else reject(new Error('PNG oluşturulamadı'));
    }, 'image/png');
  });

  return {
    dataUrl,
    blob,
    filename: `DSM_Gunluk_Rapor_${dateStr}.png`,
  };
}

export async function renderOperatorFieldCardPNG(
  p: Project,
  maintInput?: MaintSettings,
  downPctOverride?: number
): Promise<ShareCardResult> {
  const maint = maintInput || DEFAULT_MAINT;

  if (typeof document !== 'undefined' && 'fonts' in document) {
    try {
      await document.fonts.ready;
    } catch {
      // ignore
    }
  }

  const cpw = Number(p.cementPerWell) || 0;
  const diameterCm = parseFloat(String(p.diameter || '').replace(',', '.')) || 0;
  const depthM = parseFloat(String(p.depth || '').replace(',', '.')) || 0;
  const slurry = calcSlurryMix(cpw, p.scRatio);
  const effKgRate = getEffectiveKgPerMin(maint, p.scRatio);
  const effLiterRate = getEffectiveLiterPerMin(maint, p.scRatio);
  const wellMins = round1(getMinutesPerWell(p.id, [p], maint));

  const tech = calcDsmTechnicalMetrics({
    diameterCm,
    depthM,
    cementPerWellKg: cpw,
    wellCount: p.wellCount || 0,
    scRatio: p.scRatio,
    maint,
    downPctOverride,
  });

  const W = 1080;
  const H = 1350;
  const PAD = 60;
  const CONTENT_W = W - PAD * 2;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas desteklenmiyor');

  // === 1. BACKGROUND ===
  const bgGrad = ctx.createLinearGradient(0, 0, W, H);
  bgGrad.addColorStop(0, '#090C15');
  bgGrad.addColorStop(0.5, '#0F1626');
  bgGrad.addColorStop(1, '#090C15');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, W, H);

  const glow = ctx.createRadialGradient(220, 440, 20, 220, 440, 460);
  glow.addColorStop(0, 'rgba(59, 130, 246, 0.12)');
  glow.addColorStop(1, 'rgba(59, 130, 246, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 120, W, 720);

  const goldGrad = ctx.createLinearGradient(0, 0, W, 0);
  goldGrad.addColorStop(0, '#A8823A');
  goldGrad.addColorStop(0.5, '#E2C37B');
  goldGrad.addColorStop(1, '#A8823A');
  ctx.fillStyle = goldGrad;
  ctx.fillRect(0, 0, W, 10);

  // === 2. HEADER ===
  const headerY = 50;
  const logoSize = 100;
  const logoImg = await loadImage(AJ_LOGO_DATA_URI);

  drawRoundedRect(ctx, PAD, headerY, logoSize, logoSize, 20);
  ctx.fillStyle = '#141519';
  ctx.fill();
  ctx.strokeStyle = 'rgba(200, 164, 93, 0.55)';
  ctx.lineWidth = 2.4;
  ctx.stroke();

  if (logoImg) {
    ctx.save();
    drawRoundedRect(ctx, PAD + 3, headerY + 3, logoSize - 6, logoSize - 6, 17);
    ctx.clip();
    ctx.drawImage(logoImg, PAD + 3, headerY + 3, logoSize - 6, logoSize - 6);
    ctx.restore();
  }

  const brandX = PAD + logoSize + 24;
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#D4B26A';
  ctx.font = '700 18px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('AYDIN JEOTEKNİK MÜHENDİSLİK', brandX, headerY + 36);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 34px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('OPERATÖR SAHA KARTI', brandX, headerY + 80);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#94A3B8';
  ctx.font = '600 16px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('ENJEKSİYON PAYI', W - PAD, headerY + 36);
  ctx.fillStyle = '#E2C37B';
  ctx.font = '800 28px "JetBrains Mono", monospace';
  ctx.fillText(
    tech ? `%${tech.downPct} / %${tech.upPct}` : `S/Ç ${p.scRatio || '1/1'}`,
    W - PAD,
    headerY + 76
  );
  ctx.textAlign = 'left';

  // Project Name Strip
  let curY = headerY + logoSize + 30;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(PAD, curY);
  ctx.lineTo(W - PAD, curY);
  ctx.stroke();

  curY += 46;
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 40px "Plus Jakarta Sans", system-ui, sans-serif';
  const companyLine = wrapText(ctx, p.company, CONTENT_W, 1)[0] || p.company;
  ctx.fillText(companyLine, PAD, curY);

  curY += 34;
  ctx.fillStyle = '#94A3B8';
  ctx.font = '600 20px "JetBrains Mono", monospace';
  const opLoc = formatProjectLocation(p, { compact: true });
  const specSummary = [
    opLoc || null,
    diameterCm > 0 ? `Ø${diameterCm} cm` : null,
    depthM > 0 ? `${depthM} m` : null,
    `S/Ç ${p.scRatio || '1/1'}`,
    `${effLiterRate} L/dk (${effKgRate} kg/dk)`,
  ]
    .filter(Boolean)
    .join('  ·  ');
  const specClip = wrapText(ctx, specSummary, CONTENT_W, 1)[0] || specSummary;
  ctx.fillText(specClip, PAD, curY);

  // === 3. HERO SPLIT: LEFT SCHEMATIC COLUMN DIAGRAM + RIGHT MIX SPECS ===
  curY += 30;
  const splitGap = 24;
  const diagramW = 350;
  const specsW = CONTENT_W - diagramW - splitGap;
  const heroH = 446;

  // Left: Technical DSM Column Cross-Section
  drawRoundedRect(ctx, PAD, curY, diagramW, heroH, 24);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.035)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  ctx.fillStyle = '#D4B26A';
  ctx.font = '700 16px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('DSM KOLON KESİTİ', PAD + 22, curY + 34);

  // Ground surface line
  const groundY = curY + 94;
  const colCenterX = PAD + diagramW / 2 - 18;
  const colW = 112;
  const colH = 264;
  const colX = colCenterX - colW / 2;

  ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(PAD + 24, groundY);
  ctx.lineTo(PAD + diagramW - 24, groundY);
  ctx.stroke();

  // Soil hatch lines below ground
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.18)';
  ctx.lineWidth = 1.2;
  for (let hx = PAD + 30; hx < PAD + diagramW - 28; hx += 18) {
    ctx.beginPath();
    ctx.moveTo(hx, groundY);
    ctx.lineTo(hx - 8, groundY + 10);
    ctx.stroke();
  }

  // Diameter dimension line above column
  const dimTopY = groundY - 24;
  ctx.strokeStyle = '#60A5FA';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(colX, dimTopY);
  ctx.lineTo(colX + colW, dimTopY);
  ctx.moveTo(colX, dimTopY - 6);
  ctx.lineTo(colX, dimTopY + 6);
  ctx.moveTo(colX + colW, dimTopY - 6);
  ctx.lineTo(colX + colW, dimTopY + 6);
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#93C5FD';
  ctx.font = '700 18px "JetBrains Mono", monospace';
  ctx.fillText(diameterCm > 0 ? `Ø${diameterCm} cm` : 'DSM', colCenterX, dimTopY - 8);
  ctx.textAlign = 'left';

  // DSM Column Body
  const colGrad = ctx.createLinearGradient(colX, groundY, colX + colW, groundY);
  colGrad.addColorStop(0, 'rgba(59, 130, 246, 0.20)');
  colGrad.addColorStop(0.5, 'rgba(16, 217, 139, 0.24)');
  colGrad.addColorStop(1, 'rgba(59, 130, 246, 0.18)');
  drawRoundedRect(ctx, colX, groundY, colW, colH, 10);
  ctx.fillStyle = colGrad;
  ctx.fill();
  ctx.strokeStyle = 'rgba(16, 217, 139, 0.65)';
  ctx.lineWidth = 2.2;
  ctx.stroke();

  // Central Kelly/Auger Shaft
  ctx.fillStyle = 'rgba(226, 232, 240, 0.78)';
  ctx.fillRect(colCenterX - 5, groundY - 6, 10, colH - 12);

  // Mixing Blade Tiers inside column
  const bladeTiers = [groundY + colH - 96, groundY + colH - 64, groundY + colH - 32];
  bladeTiers.forEach((by, bIdx) => {
    ctx.fillStyle = bIdx === 2 ? '#E2C37B' : 'rgba(226, 232, 240, 0.85)';
    ctx.fillRect(colX + 10, by, colW - 20, 8);
  });

  // Down arrow (blue) left of column, Up arrow (emerald) inside/right
  const arrowLeftX = colX - 24;
  ctx.strokeStyle = '#60A5FA';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(arrowLeftX, groundY + 34);
  ctx.lineTo(arrowLeftX, groundY + colH - 34);
  ctx.moveTo(arrowLeftX - 7, groundY + colH - 46);
  ctx.lineTo(arrowLeftX, groundY + colH - 34);
  ctx.lineTo(arrowLeftX + 7, groundY + colH - 46);
  ctx.stroke();

  // Depth dimension line right of column
  const dimRightX = colX + colW + 26;
  ctx.strokeStyle = '#10D98B';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(dimRightX, groundY);
  ctx.lineTo(dimRightX, groundY + colH);
  ctx.moveTo(dimRightX - 6, groundY);
  ctx.lineTo(dimRightX + 6, groundY);
  ctx.moveTo(dimRightX - 6, groundY + colH);
  ctx.lineTo(dimRightX + 6, groundY + colH);
  ctx.stroke();

  ctx.fillStyle = '#10D98B';
  ctx.font = '800 20px "JetBrains Mono", monospace';
  ctx.fillText(depthM > 0 ? `${depthM} m` : '—', dimRightX + 10, groundY + colH / 2 + 7);

  // Bottom caption inside diagram box
  ctx.textAlign = 'center';
  ctx.fillStyle = '#CBD5E1';
  ctx.font = '700 17px "JetBrains Mono", monospace';
  ctx.fillText(
    tech
      ? `Hacim: ${tech.columnVolumeM3.toFixed(2).replace('.', ',')} m³  ·  ${tech.cementDosageKgPerM3} kg/m³`
      : `Kuyu Başı: ${Math.round(cpw).toLocaleString('tr-TR')} kg`,
    PAD + diagramW / 2,
    curY + heroH - 28
  );
  ctx.textAlign = 'left';

  // Right: 4 Mix & Dosage Cards stacked cleanly (2x2 grid)
  const specX = PAD + diagramW + splitGap;
  const sGap = 18;
  const sW = (specsW - sGap) / 2;
  const sH = (heroH - sGap) / 2;

  const mixCards = [
    {
      label: 'KUYU BAŞI ÇİMENTO',
      value: `${Math.round(cpw).toLocaleString('tr-TR')} kg`,
      sub: tech ? `${tech.cementPerMeterKg.toLocaleString('tr-TR')} kg / metre` : `S/Ç: ${p.scRatio || '1/1'}`,
      accent: '#FFFFFF',
      bg: 'rgba(255, 255, 255, 0.045)',
      border: 'rgba(255, 255, 255, 0.11)',
    },
    {
      label: 'KUYU BAŞI SU',
      value: `${Math.round(slurry.waterKg).toLocaleString('tr-TR')} kg`,
      sub: `Oran: S/Ç ${p.scRatio || '1/1'}`,
      accent: '#93C5FD',
      bg: 'rgba(59, 130, 246, 0.08)',
      border: 'rgba(59, 130, 246, 0.28)',
    },
    {
      label: 'KUYU BAŞI ŞERBET',
      value: `${slurry.totalLiters.toFixed(1).replace('.', ',')} L`,
      sub: tech
        ? `${tech.slurryPerMeterL.toLocaleString('tr-TR')} L/m · ${slurry.densityKgPerL.toFixed(2).replace('.', ',')} kg/L`
        : `Yoğunluk: ${slurry.densityKgPerL.toFixed(2).replace('.', ',')} kg/L`,
      accent: '#38BDF8',
      bg: 'rgba(6, 182, 212, 0.09)',
      border: 'rgba(6, 182, 212, 0.30)',
    },
    {
      label: 'POMPA DEBİSİ',
      value: `${effLiterRate} L/dk`,
      sub: `${effKgRate} kg/dk çimento`,
      accent: '#E2C37B',
      bg: 'rgba(200, 164, 93, 0.08)',
      border: 'rgba(200, 164, 93, 0.30)',
    },
  ];

  mixCards.forEach((mc, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const mx = specX + col * (sW + sGap);
    const my = curY + row * (sH + sGap);

    drawRoundedRect(ctx, mx, my, sW, sH, 22);
    ctx.fillStyle = mc.bg;
    ctx.fill();
    ctx.strokeStyle = mc.border;
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.fillStyle = '#94A3B8';
    ctx.font = '700 16px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(mc.label, mx + 22, my + 44);

    ctx.fillStyle = mc.accent;
    ctx.font = '800 38px "JetBrains Mono", monospace';
    ctx.fillText(mc.value, mx + 22, my + 116);

    ctx.fillStyle = '#CBD5E1';
    ctx.font = '600 17px "JetBrains Mono", monospace';
    const subC = wrapText(ctx, mc.sub, sW - 44, 1)[0] || mc.sub;
    ctx.fillText(subC, mx + 22, my + 168);
  });

  // === 4. OPERATOR SPEED & DURATION PANEL ===
  curY += heroH + 28;
  const speedGap = 22;
  const speedW = (CONTENT_W - speedGap) / 2;
  const speedH = 224;

  // Descent Box
  drawRoundedRect(ctx, PAD, curY, speedW, speedH, 24);
  ctx.fillStyle = 'rgba(59, 130, 246, 0.10)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(59, 130, 246, 0.36)';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = '#93C5FD';
  ctx.font = '700 19px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(
    tech ? `İNİŞ HIZI (%${tech.downPct} ENJEKSİYON)` : 'İNİŞ HIZI',
    PAD + 28,
    curY + 44
  );

  ctx.fillStyle = '#60A5FA';
  ctx.font = '800 54px "JetBrains Mono", monospace';
  ctx.fillText(
    tech && tech.downSpeedMPerMin !== null
      ? `${tech.downSpeedMPerMin.toFixed(2).replace('.', ',')} m/dk`
      : tech
        ? 'Enjeksiyonsuz'
        : '—',
    PAD + 28,
    curY + 118
  );

  ctx.fillStyle = '#E2E8F0';
  ctx.font = '600 21px "JetBrains Mono", monospace';
  ctx.fillText(
    tech && tech.downSecPerMeter !== null
      ? `1 metre ≈ ${tech.downSecPerMeter} saniye`
      : 'Serbest iniş',
    PAD + 28,
    curY + 160
  );

  ctx.fillStyle = '#BFDBFE';
  ctx.font = '800 22px "JetBrains Mono", monospace';
  ctx.fillText(
    tech && tech.downTotalSec !== null
      ? `Toplam İniş: ${formatDurationMinSec(tech.downTotalSec)}`
      : 'Derinlik / çap girilmedi',
    PAD + 28,
    curY + 198
  );

  // Withdrawal Box
  const upX = PAD + speedW + speedGap;
  drawRoundedRect(ctx, upX, curY, speedW, speedH, 24);
  ctx.fillStyle = 'rgba(16, 217, 139, 0.10)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(16, 217, 139, 0.36)';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = '#6EE7B7';
  ctx.font = '700 19px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(
    tech ? `ÇIKIŞ HIZI (%${tech.upPct} ENJEKSİYON)` : 'ÇIKIŞ HIZI',
    upX + 28,
    curY + 44
  );

  ctx.fillStyle = '#10D98B';
  ctx.font = '800 54px "JetBrains Mono", monospace';
  ctx.fillText(
    tech && tech.upSpeedMPerMin !== null
      ? `${tech.upSpeedMPerMin.toFixed(2).replace('.', ',')} m/dk`
      : tech
        ? 'Enjeksiyonsuz'
        : '—',
    upX + 28,
    curY + 118
  );

  ctx.fillStyle = '#E2E8F0';
  ctx.font = '600 21px "JetBrains Mono", monospace';
  ctx.fillText(
    tech && tech.upSecPerMeter !== null
      ? `1 metre ≈ ${tech.upSecPerMeter} saniye`
      : 'Karıştırma çıkışı',
    upX + 28,
    curY + 160
  );

  ctx.fillStyle = '#A7F3D0';
  ctx.font = '800 22px "JetBrains Mono", monospace';
  ctx.fillText(
    tech && tech.upTotalSec !== null
      ? `Toplam Çıkış: ${formatDurationMinSec(tech.upTotalSec)}`
      : 'Derinlik / çap girilmedi',
    upX + 28,
    curY + 198
  );

  // === 5. TOTAL WELL DURATION BAR ===
  curY += speedH + 22;
  drawRoundedRect(ctx, PAD, curY, CONTENT_W, 84, 20);
  ctx.fillStyle = 'rgba(200, 164, 93, 0.11)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(200, 164, 93, 0.38)';
  ctx.lineWidth = 1.8;
  ctx.stroke();

  ctx.fillStyle = '#F8FAFC';
  ctx.font = '800 24px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(
    depthM > 0 ? `TOPLAM KUYU SÜRESİ (${depthM} m İniş + Çıkış)` : 'TOPLAM KUYU SÜRESİ',
    PAD + 28,
    curY + 51
  );

  ctx.textAlign = 'right';
  ctx.fillStyle = '#E2C37B';
  ctx.font = '800 32px "JetBrains Mono", monospace';
  ctx.fillText(
    tech
      ? `${formatDurationMinSec(tech.totalWellSec)}  (${tech.totalSecPerMeter} sn/m)`
      : `~${wellMins.toFixed(1).replace('.', ',')} dk`,
    W - PAD - 28,
    curY + 53
  );
  ctx.textAlign = 'left';

  // === 6. BRN STRIP ===
  curY += 104;
  if (tech) {
    const brnColor =
      tech.brnStatus === 'good'
        ? '#10D98B'
        : tech.brnStatus === 'borderline'
          ? '#FBBF24'
          : '#FB7185';
    const brnBg =
      tech.brnStatus === 'good'
        ? 'rgba(16, 217, 139, 0.08)'
        : tech.brnStatus === 'borderline'
          ? 'rgba(245, 158, 11, 0.09)'
          : 'rgba(244, 63, 94, 0.09)';
    const brnBorder =
      tech.brnStatus === 'good'
        ? 'rgba(16, 217, 139, 0.32)'
        : tech.brnStatus === 'borderline'
          ? 'rgba(245, 158, 11, 0.35)'
          : 'rgba(244, 63, 94, 0.35)';

    drawRoundedRect(ctx, PAD, curY, CONTENT_W, 88, 20);
    ctx.fillStyle = brnBg;
    ctx.fill();
    ctx.strokeStyle = brnBorder;
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.fillStyle = brnColor;
    ctx.font = '800 24px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(
      `BRN Karışım İndeksi: ${tech.brn} devir/m  (${tech.brnLabel})`,
      PAD + 28,
      curY + 38
    );

    ctx.fillStyle = '#CBD5E1';
    ctx.font = '600 18px "JetBrains Mono", monospace';
    ctx.fillText(
      `T = ΣM × N × dk/m  |  ${tech.bladeCount} bıçak × ${tech.rpm} RPM × ${tech.totalMinPerMeter.toFixed(2).replace('.', ',')} dk/m`,
      PAD + 28,
      curY + 70
    );
  }

  // === 7. FOOTER ===
  const footerY = H - 46;
  ctx.strokeStyle = 'rgba(200, 164, 93, 0.35)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(PAD, footerY - 30);
  ctx.lineTo(W - PAD, footerY - 30);
  ctx.stroke();

  ctx.fillStyle = '#CBD5E1';
  ctx.font = '600 19px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('Aydın Jeoteknik Mühendislik Tic. Ltd. Şti.', PAD, footerY);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#D4B26A';
  ctx.font = '600 18px "JetBrains Mono", monospace';
  ctx.fillText(`Operatör Talimat Kartı · ${fmtDate(new Date())}`, W - PAD, footerY);
  ctx.textAlign = 'left';

  const dataUrl = canvas.toDataURL('image/png');
  const blob: Blob = await new Promise((resolve, reject) => {
    canvas.toBlob((b) => {
      if (b) resolve(b);
      else reject(new Error('PNG oluşturulamadı'));
    }, 'image/png');
  });

  return {
    dataUrl,
    blob,
    filename: `DSM_Operator_Karti_${sanitizeFileSlug(p.company)}.png`,
  };
}

export async function renderMonthlyEfficiencyPNG(
  params: MonthlyCalendarPngParams
): Promise<ShareCardResult> {
  const { year, monthIndex, monthName, scopeLabel, projects, records, downtimeLogs, filterPid } =
    params;

  if (typeof document !== 'undefined' && 'fonts' in document) {
    try {
      await document.fonts.ready;
    } catch {
      // ignore
    }
  }

  const eff = calcMonthlyEfficiency({
    year,
    monthIndex,
    records,
    downtimeLogs: downtimeLogs || [],
    projects,
    filterPid,
  });

  const W = 1080;
  const H = 1350;
  const PAD = 60;
  const CONTENT_W = W - PAD * 2;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas desteklenmiyor');

  // === 1. BACKGROUND ===
  const bgGrad = ctx.createLinearGradient(0, 0, W, H);
  bgGrad.addColorStop(0, '#090C15');
  bgGrad.addColorStop(0.55, '#101627');
  bgGrad.addColorStop(1, '#080B13');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, W, H);

  const glow = ctx.createRadialGradient(W - 140, 140, 10, W - 140, 140, 500);
  glow.addColorStop(0, 'rgba(200, 164, 93, 0.14)');
  glow.addColorStop(1, 'rgba(200, 164, 93, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, 620);

  const glow2 = ctx.createRadialGradient(140, H - 160, 20, 140, H - 160, 480);
  glow2.addColorStop(0, 'rgba(16, 217, 139, 0.10)');
  glow2.addColorStop(1, 'rgba(16, 217, 139, 0)');
  ctx.fillStyle = glow2;
  ctx.fillRect(0, H - 640, W, 640);

  const goldGrad = ctx.createLinearGradient(0, 0, W, 0);
  goldGrad.addColorStop(0, '#A8823A');
  goldGrad.addColorStop(0.5, '#E2C37B');
  goldGrad.addColorStop(1, '#A8823A');
  ctx.fillStyle = goldGrad;
  ctx.fillRect(0, 0, W, 10);

  // === 2. HEADER ===
  const headerY = 50;
  const logoSize = 104;
  const logoImg = await loadImage(AJ_LOGO_DATA_URI);

  drawRoundedRect(ctx, PAD, headerY, logoSize, logoSize, 22);
  ctx.fillStyle = '#141519';
  ctx.fill();
  ctx.strokeStyle = 'rgba(200, 164, 93, 0.55)';
  ctx.lineWidth = 2.4;
  ctx.stroke();

  if (logoImg) {
    ctx.save();
    drawRoundedRect(ctx, PAD + 3, headerY + 3, logoSize - 6, logoSize - 6, 19);
    ctx.clip();
    ctx.drawImage(logoImg, PAD + 3, headerY + 3, logoSize - 6, logoSize - 6);
    ctx.restore();
  }

  const brandX = PAD + logoSize + 24;
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#D4B26A';
  ctx.font = '700 18px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('AYDIN JEOTEKNİK MÜHENDİSLİK', brandX, headerY + 36);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 34px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('VERİMLİLİK & DURUŞ ANALİZİ', brandX, headerY + 80);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#94A3B8';
  ctx.font = '600 16px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('DÖNEM', W - PAD, headerY + 36);
  ctx.fillStyle = '#F8FAFC';
  ctx.font = '800 24px "JetBrains Mono", monospace';
  ctx.fillText(`${monthName} ${year}`, W - PAD, headerY + 74);
  ctx.textAlign = 'left';

  let curY = headerY + logoSize + 30;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(PAD, curY);
  ctx.lineTo(W - PAD, curY);
  ctx.stroke();

  // === 3. HERO EFFICIENCY BANNER + STACKED BAR ===
  curY += 36;
  const heroH = 210;
  drawRoundedRect(ctx, PAD, curY, CONTENT_W, heroH, 26);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.11)';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  ctx.fillStyle = '#94A3B8';
  ctx.font = '700 17px "Plus Jakarta Sans", system-ui, sans-serif';
  const scopeTitle = `AKTİF SAHA VERİMLİLİĞİ  ·  ${scopeLabel.toUpperCase()}`;
  const scopeClip = wrapText(ctx, scopeTitle, CONTENT_W - 220, 1)[0] || scopeTitle;
  ctx.fillText(scopeClip, PAD + 28, curY + 42);

  ctx.fillStyle = '#10D98B';
  ctx.font = '800 58px "JetBrains Mono", monospace';
  ctx.fillText(`%${eff.activePct}`, PAD + 28, curY + 106);

  ctx.fillStyle = '#CBD5E1';
  ctx.font = '600 20px "Plus Jakarta Sans", system-ui, sans-serif';
  const basisLabel = eff.isCurrentMonthPartial
    ? `Geçen ${eff.basisWorkDays} iş günü bazında (${eff.activeDays} gün aktif üretim)`
    : `${eff.basisWorkDays} iş günü bazında (${eff.activeDays} gün aktif üretim)`;
  ctx.fillText(basisLabel, PAD + 195, curY + 86);

  ctx.fillStyle = '#94A3B8';
  ctx.font = '600 18px "JetBrains Mono", monospace';
  ctx.fillText(
    `${eff.totalWells.toLocaleString('tr-TR')} kuyu  ·  ${eff.totalMeters.toLocaleString('tr-TR', { maximumFractionDigits: 1 })} m  ·  Ort. ${eff.avgWellsPerActiveDay} kuyu/gün`,
    PAD + 195,
    curY + 116
  );

  // Stacked Horizontal Bar
  const barX = PAD + 28;
  const barY = curY + 146;
  const barW = CONTENT_W - 56;
  const barH = 22;

  ctx.save();
  drawRoundedRect(ctx, barX, barY, barW, barH, 11);
  ctx.clip();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.fillRect(barX, barY, barW, barH);

  let segX = barX;
  eff.segments.forEach((seg, idx) => {
    const segW =
      idx === eff.segments.length - 1
        ? Math.max(0, barX + barW - segX)
        : Math.round((barW * seg.days) / eff.basisWorkDays);
    if (segW > 0) {
      ctx.fillStyle = seg.colorHex;
      ctx.fillRect(segX, barY, segW, barH);
      segX += segW;
    }
  });
  ctx.restore();

  // Legend below bar
  let legX = barX;
  const legY = barY + 46;
  eff.segments.slice(0, 5).forEach((seg) => {
    ctx.beginPath();
    ctx.arc(legX + 6, legY - 5, 5.5, 0, Math.PI * 2);
    ctx.fillStyle = seg.colorHex;
    ctx.fill();

    ctx.fillStyle = '#CBD5E1';
    ctx.font = '600 15px "Plus Jakarta Sans", system-ui, sans-serif';
    const text = `${seg.label} %${seg.pct}`;
    ctx.fillText(text, legX + 18, legY);
    legX += ctx.measureText(text).width + 34;
  });

  // === 4. 4 CATEGORY KPI TILES ===
  curY += heroH + 24;
  const tileGap = 18;
  const tileW = (CONTENT_W - tileGap * 3) / 4;
  const tileH = 148;
  const faultMaintDays = eff.faultDays + eff.maintDays;
  const faultMaintPct = Math.round((faultMaintDays / eff.basisWorkDays) * 100);
  const cementPct = Math.round((eff.cementDays / eff.basisWorkDays) * 100);

  const tiles = [
    {
      label: 'AKTİF ÜRETİM',
      val: `${eff.activeDays} gün`,
      sub: `%${eff.activePct} oran`,
      accent: '#10D98B',
      bg: 'rgba(16, 217, 139, 0.09)',
      border: 'rgba(16, 217, 139, 0.3)',
    },
    {
      label: 'ÇİMENTO BEK.',
      val: `${eff.cementDays} gün`,
      sub: `%${cementPct} oran`,
      accent: '#F59E0B',
      bg: 'rgba(245, 158, 11, 0.09)',
      border: 'rgba(245, 158, 11, 0.3)',
    },
    {
      label: 'ARIZA / BAKIM',
      val: `${faultMaintDays} gün`,
      sub: `%${faultMaintPct} oran`,
      accent: '#FB7185',
      bg: 'rgba(244, 63, 94, 0.09)',
      border: 'rgba(244, 63, 94, 0.3)',
    },
    {
      label: 'BOŞ İŞ GÜNÜ',
      val: `${eff.idleDays} gün`,
      sub: `%${eff.idlePct} kayıtsız`,
      accent: '#CBD5E1',
      bg: 'rgba(255, 255, 255, 0.04)',
      border: 'rgba(255, 255, 255, 0.12)',
    },
  ];

  tiles.forEach((t, i) => {
    const tx = PAD + i * (tileW + tileGap);
    drawRoundedRect(ctx, tx, curY, tileW, tileH, 22);
    ctx.fillStyle = t.bg;
    ctx.fill();
    ctx.strokeStyle = t.border;
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.fillStyle = '#94A3B8';
    ctx.font = '700 15px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(t.label, tx + 20, curY + 38);

    ctx.fillStyle = t.accent;
    ctx.font = '800 36px "JetBrains Mono", monospace';
    ctx.fillText(t.val, tx + 20, curY + 90);

    ctx.fillStyle = '#CBD5E1';
    ctx.font = '600 16px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(t.sub, tx + 20, curY + 124);
  });

  // === 5. DOWNTIME REASON BREAKDOWN PANEL ===
  curY += tileH + 26;
  const maxReasons = Math.min(6, Math.max(1, eff.reasonBreakdown.length));
  const rowH = 62;
  const dtPanelH = 62 + maxReasons * rowH + 18;

  drawRoundedRect(ctx, PAD, curY, CONTENT_W, dtPanelH, 24);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.035)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  ctx.fillStyle = '#D4B26A';
  ctx.font = '700 18px "Plus Jakarta Sans", system-ui, sans-serif';
  const dtTotalSummary =
    eff.fullDowntimeDays > 0 || eff.partialDowntimeHours > 0
      ? formatDowntimeReasonValue({
          fullDays: eff.fullDowntimeDays,
          partialHours: eff.partialDowntimeHours,
        }).toLocaleUpperCase('tr-TR')
      : '';
  ctx.fillText(
    `DURUŞ SEBEBİ DAĞILIMI (${eff.totalDowntimeLogs} KAYIT${dtTotalSummary ? ` · ${dtTotalSummary}` : ''})`,
    PAD + 28,
    curY + 40
  );

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(PAD + 24, curY + 58);
  ctx.lineTo(W - PAD - 24, curY + 58);
  ctx.stroke();

  if (eff.reasonBreakdown.length === 0) {
    ctx.fillStyle = '#94A3B8';
    ctx.font = '600 20px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText('Bu ay kaydedilmiş duruş veya arıza kaydı bulunmuyor.', PAD + 28, curY + 106);
  } else {
    eff.reasonBreakdown.slice(0, 6).forEach((item, idx) => {
      const ry = curY + 62 + idx * rowH;
      const trackX = PAD + 300;
      const trackW = CONTENT_W - 530;

      ctx.beginPath();
      ctx.arc(PAD + 36, ry + 32, 6, 0, Math.PI * 2);
      ctx.fillStyle = item.meta.colorHex;
      ctx.fill();

      ctx.fillStyle = '#F8FAFC';
      ctx.font = '700 20px "Plus Jakarta Sans", system-ui, sans-serif';
      const labelClip = wrapText(ctx, item.meta.label, 232, 1)[0] || item.meta.label;
      ctx.fillText(labelClip, PAD + 54, ry + 39);

      // Bar track
      drawRoundedRect(ctx, trackX, ry + 24, trackW, 14, 7);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
      ctx.fill();

      const fillW = Math.max(12, Math.round((trackW * item.pct) / 100));
      drawRoundedRect(ctx, trackX, ry + 24, fillW, 14, 7);
      ctx.fillStyle = item.meta.colorHex;
      ctx.fill();

      ctx.textAlign = 'right';
      ctx.fillStyle = item.meta.colorHex;
      ctx.font = '800 19px "JetBrains Mono", monospace';
      const rightLabel = `${formatDowntimeReasonValue(item)} (%${item.pct})`;
      ctx.fillText(rightLabel, W - PAD - 28, ry + 39);
      ctx.textAlign = 'left';
    });
  }

  // === 6. MONTHLY PRODUCTION SUMMARY STRIP ===
  curY += dtPanelH + 22;
  const prodH = 92;
  if (curY + prodH < H - 96) {
    drawRoundedRect(ctx, PAD, curY, CONTENT_W, prodH, 22);
    ctx.fillStyle = 'rgba(59, 130, 246, 0.08)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(59, 130, 246, 0.28)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    const cols = [
      { label: 'AYLIK KUYU', val: `${eff.totalWells.toLocaleString('tr-TR')} adet`, color: '#10D98B' },
      {
        label: 'AYLIK METRAJ',
        val: `${eff.totalMeters.toLocaleString('tr-TR', { maximumFractionDigits: 1 })} m`,
        color: '#60A5FA',
      },
      {
        label: 'GÜNLÜK ORT.',
        val: `${eff.avgWellsPerActiveDay.toLocaleString('tr-TR')} kuyu/g`,
        color: '#F8FAFC',
      },
      {
        label: 'GELEN SİLOBAS',
        val: `${round1(eff.totalSiloKg / 1000).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} ton (${eff.totalSiloCount})`,
        color: '#E2C37B',
      },
    ];
    const cw = CONTENT_W / 4;
    cols.forEach((c, i) => {
      const cx = PAD + i * cw + 24;
      ctx.fillStyle = '#94A3B8';
      ctx.font = '700 14px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.fillText(c.label, cx, curY + 34);

      ctx.fillStyle = c.color;
      ctx.font = '800 22px "JetBrains Mono", monospace';
      const vClip = wrapText(ctx, c.val, cw - 32, 1)[0] || c.val;
      ctx.fillText(vClip, cx, curY + 68);
    });
  }

  // === 7. FOOTER ===
  const footerY = H - 46;
  ctx.strokeStyle = 'rgba(200, 164, 93, 0.35)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(PAD, footerY - 30);
  ctx.lineTo(W - PAD, footerY - 30);
  ctx.stroke();

  ctx.fillStyle = '#CBD5E1';
  ctx.font = '600 19px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('Aydın Jeoteknik Mühendislik Tic. Ltd. Şti.', PAD, footerY);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#D4B26A';
  ctx.font = '600 18px "JetBrains Mono", monospace';
  ctx.fillText(`Rapor: ${fmtDate(new Date())}`, W - PAD, footerY);
  ctx.textAlign = 'left';

  const dataUrl = canvas.toDataURL('image/png');
  const blob: Blob = await new Promise((resolve, reject) => {
    canvas.toBlob((b) => {
      if (b) resolve(b);
      else reject(new Error('PNG oluşturulamadı'));
    }, 'image/png');
  });

  const slugMonth = sanitizeFileSlug(`${year}_${String(monthIndex + 1).padStart(2, '0')}_${monthName}`);
  return {
    dataUrl,
    blob,
    filename: `DSM_Verimlilik_${slugMonth}.png`,
  };
}



