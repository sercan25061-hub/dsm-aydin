import React from 'react';
import { AlertTriangle, CheckCircle2, ExternalLink, Truck } from 'lucide-react';
import { Project, ThemeMode } from '../types/dsm';
import {
  buildSilobasOrderWhatsAppText,
  CementVarianceAnalysis,
  SiloOrderForecast,
} from '../utils/dsmMath';

interface SiloVisualizerProps {
  project: Project;
  company: string;
  siloGiren: number;
  usedCement: number;
  siloKalan: number;
  totalCement: number;
  remCement: number;
  lastSiloEntry: number;
  siloCount: number;
  forecast: SiloOrderForecast | null;
  variance?: CementVarianceAnalysis | null;
  theme: ThemeMode;
  isAdmin?: boolean;
}

export const SiloVisualizer: React.FC<SiloVisualizerProps> = ({
  project,
  company,
  siloGiren,
  usedCement,
  siloKalan,
  totalCement,
  remCement,
  lastSiloEntry,
  siloCount,
  forecast,
  variance,
  theme,
  isAdmin = false,
}) => {
  const isDark = theme === 'dark';
  const fillRatio = siloGiren > 0 ? Math.max(0, Math.min(1, siloKalan / siloGiren)) : 0;
  const pct = siloGiren > 0 ? Math.round(fillRatio * 100) : 0;
  const isCritical = fillRatio < 0.15 && siloGiren > 0;
  const isLow = fillRatio < 0.3 && siloGiren > 0;

  const fillColor =
    fillRatio > 0.55
      ? '#10D98B'
      : fillRatio > 0.3
        ? '#3B82F6'
        : '#F59E0B';

  const fillLight =
    fillRatio > 0.55
      ? '#6EE7B7'
      : fillRatio > 0.3
        ? '#93C5FD'
        : '#FCD34D';

  const fillDeep =
    fillRatio > 0.55
      ? '#059669'
      : fillRatio > 0.3
        ? '#1D4ED8'
        : '#D97706';

  // SVG Geometry (compact 132px industrial silo matching reference build)
  const W = 290;
  const H = 355;
  const cx = 126;
  const bodyW = 148;
  const bx = cx - bodyW / 2;
  const domeH = 26;
  const domeY = 22;
  const bodyTop = domeY + domeH;
  const bodyH = 190;
  const coneH = 68;
  const pipeW = 28;
  const pipeH = 16;
  const pipeX = cx - pipeW / 2;
  const pipeY = bodyTop + bodyH + coneH;
  const fillH = Math.round(fillRatio * bodyH);
  const fillY = bodyTop + bodyH - fillH;

  const tankBg0 = isDark ? '#0B1021' : '#E2E8F0';
  const tankBg1 = isDark ? '#121B36' : '#F1F5F9';
  const tankBg2 = isDark ? '#1A274A' : '#FFFFFF';
  const tankStroke = isDark ? 'rgba(99, 132, 204, 0.38)' : 'rgba(51, 65, 85, 0.25)';
  const tickColor = isDark ? 'rgba(148, 163, 184, 0.72)' : 'rgba(71, 85, 105, 0.75)';

  const waOrderText =
    forecast && forecast.recommendedKg > 0
      ? buildSilobasOrderWhatsAppText(project, forecast)
      : '';

  const headerBadge = forecast
    ? (() => {
        const isUrg = forecast.severity === 'urgent' || isCritical;
        const isSoon = forecast.severity === 'soon' || isLow;
        const txt =
          forecast.severity === 'done'
            ? forecast.depletionText === '—'
              ? 'Proje tamamlandı'
              : 'Proje sonuna yeter'
            : forecast.wellsLeftInSilo > 0
              ? `${forecast.wellsLeftInSilo} kuyuluk · ~${String(forecast.daysLeft ?? 0).replace('.', ',')} gün yeter`
              : forecast.depletionText || 'Siloda çimento yok';
        return { isUrg, isSoon, txt };
      })()
    : null;

  return (
    <div className="rounded-[26px] border border-slate-200 dark:border-white/[0.08] bg-white/90 dark:bg-[#0D1120]/90 backdrop-blur-xl overflow-hidden shadow-sm dark:shadow-[0_16px_48px_rgba(0,0,0,0.45)]">
      {/* Header Row with Forecast Badge & Tinted Percentage Box */}
      <div className="flex items-start justify-between gap-4 px-5 pt-5 pb-4 border-b border-slate-100 dark:border-white/[0.06]">
        <div className="min-w-0 pt-1">
          <p className="text-[11px] font-semibold tracking-[0.14em] uppercase text-[#2563EB] dark:text-[#5B8DEF]">
            Çimento Silo Durumu
          </p>
          <h3 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white leading-snug mt-1">
            {company}
          </h3>
          {headerBadge && (
            <div
              className={`mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold font-mono tabular-nums border ${
                headerBadge.isUrg
                  ? 'bg-rose-500/12 text-rose-600 dark:text-[#FF758F] border-rose-500/30'
                  : headerBadge.isSoon
                    ? 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/30'
                    : 'bg-emerald-500/12 text-emerald-700 dark:text-[#10D98B] border-emerald-500/30'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  headerBadge.isUrg
                    ? 'bg-rose-500'
                    : headerBadge.isSoon
                      ? 'bg-amber-400'
                      : 'bg-[#10D98B]'
                }`}
              />
              <span>{headerBadge.txt}</span>
            </div>
          )}
        </div>

        <div
          className={`shrink-0 rounded-2xl px-3.5 py-2.5 border text-center min-w-[90px] ${
            isCritical
              ? 'bg-rose-500/[0.08] dark:bg-rose-500/[0.12] border-rose-500/30'
              : isLow
                ? 'bg-amber-500/[0.08] dark:bg-amber-500/[0.12] border-amber-500/30'
                : 'bg-emerald-500/[0.08] dark:bg-emerald-500/[0.12] border-emerald-500/30'
          }`}
        >
          <div
            className={`font-mono text-2xl font-extrabold leading-none tabular-nums ${
              isCritical
                ? 'text-rose-600 dark:text-[#FF758F]'
                : isLow
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-emerald-600 dark:text-[#10D98B]'
            }`}
          >
            {pct}
            <span className="text-sm font-bold">%</span>
          </div>
          <p className="text-[9px] font-bold tracking-wider uppercase text-slate-500 dark:text-slate-400 mt-1">
            Doluluk
          </p>
          <div className="mt-2 px-2.5 py-1 rounded-xl bg-slate-100 dark:bg-black/35 border border-slate-200/80 dark:border-white/[0.07]">
            <div className="font-mono text-sm font-extrabold text-slate-900 dark:text-white leading-tight tabular-nums">
              {siloCount}
            </div>
            <div className="text-[9px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Silobas
            </div>
          </div>
        </div>
      </div>

      {/* Compact 2-Column Silo Stage (132px SVG + Right Metric Stack) */}
      <div className="px-3.5 py-3.5 grid grid-cols-[132px_1fr] gap-3 items-center bg-slate-50/55 dark:bg-[#0C1422]/38">
        {/* Left Column: Compact Silo SVG + Project Cement Total */}
        <div className="flex flex-col items-center justify-between gap-2 w-full">
          <div className="w-full max-w-[132px] flex justify-center">
            <svg
              width={W}
              height={H}
              viewBox={`0 0 ${W} ${H}`}
              className="max-w-full h-auto"
              role="img"
              aria-label={`Çimento silosu doluluk oranı yüzde ${pct}`}
            >
              <defs>
                <linearGradient id="dsmSiloFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={fillLight} stopOpacity="0.96" />
                  <stop offset="45%" stopColor={fillColor} stopOpacity="0.98" />
                  <stop offset="100%" stopColor={fillDeep} stopOpacity="1" />
                </linearGradient>
                <linearGradient id="dsmSiloShell" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0%" stopColor={tankBg0} />
                  <stop offset="28%" stopColor={tankBg1} />
                  <stop offset="52%" stopColor={tankBg2} />
                  <stop offset="76%" stopColor={tankBg1} />
                  <stop offset="100%" stopColor={tankBg0} />
                </linearGradient>
                <clipPath id="dsmSiloClip">
                  <polygon
                    points={`${bx},${bodyTop} ${bx + bodyW},${bodyTop} ${bx + bodyW},${bodyTop + bodyH} ${cx + pipeW / 2},${pipeY + pipeH} ${cx - pipeW / 2},${pipeY + pipeH} ${bx},${bodyTop + bodyH}`}
                  />
                </clipPath>
              </defs>

              {/* Top Hatch */}
              <rect
                x={cx - 10}
                y={domeY - 12}
                width="20"
                height="13"
                rx="3"
                fill={tankBg0}
                stroke={tankStroke}
                strokeWidth="1.4"
              />
              {/* Dome */}
              <ellipse
                cx={cx}
                cy={bodyTop}
                rx={bodyW / 2}
                ry={domeH}
                fill="url(#dsmSiloShell)"
                stroke={tankStroke}
                strokeWidth="1.5"
              />
              {/* Main Cylindrical Body */}
              <rect
                x={bx}
                y={bodyTop}
                width={bodyW}
                height={bodyH}
                fill="url(#dsmSiloShell)"
                stroke={tankStroke}
                strokeWidth="1.5"
              />

              {/* Cement Fill Level */}
              {fillH > 0 && (
                <g clipPath="url(#dsmSiloClip)">
                  <rect
                    x={bx}
                    y={fillY}
                    width={bodyW}
                    height={bodyH + coneH + pipeH + 28}
                    fill="url(#dsmSiloFill)"
                  />
                  <path
                    d={`M${bx},${fillY + 5} c${bodyW * 0.28},-10 ${bodyW * 0.72},-10 ${bodyW},0 L${bx + bodyW},${fillY} L${bx},${fillY} Z`}
                    fill={fillLight}
                    opacity="0.55"
                  />
                </g>
              )}

              {/* Outer Tank Outline + Rivet Bolts */}
              <rect
                x={bx}
                y={bodyTop}
                width={bodyW}
                height={bodyH}
                fill="none"
                stroke={tankStroke}
                strokeWidth="1.5"
              />
              {[0.12, 0.38, 0.64, 0.9].map((r) => (
                <g key={r}>
                  <circle
                    cx={bx + 7}
                    cy={bodyTop + bodyH * r}
                    r="2.6"
                    fill="none"
                    stroke={tankStroke}
                    strokeWidth="1.1"
                  />
                  <circle
                    cx={bx + bodyW - 7}
                    cy={bodyTop + bodyH * r}
                    r="2.6"
                    fill="none"
                    stroke={tankStroke}
                    strokeWidth="1.1"
                  />
                </g>
              ))}

              {/* Cone Bottom */}
              <polygon
                points={`${bx},${bodyTop + bodyH} ${bx + bodyW},${bodyTop + bodyH} ${cx + pipeW / 2},${pipeY} ${cx - pipeW / 2},${pipeY}`}
                fill="url(#dsmSiloShell)"
                stroke={tankStroke}
                strokeWidth="1.5"
              />
              {fillH > 0 && (
                <polygon
                  points={`${bx},${bodyTop + bodyH} ${bx + bodyW},${bodyTop + bodyH} ${cx + pipeW / 2},${pipeY} ${cx - pipeW / 2},${pipeY}`}
                  fill="url(#dsmSiloFill)"
                  opacity="0.92"
                />
              )}

              {/* Discharge Pipe */}
              <rect
                x={pipeX}
                y={pipeY}
                width={pipeW}
                height={pipeH}
                fill="url(#dsmSiloShell)"
                stroke={tankStroke}
                strokeWidth="1.3"
              />
              {fillH > 0 && (
                <rect
                  x={pipeX}
                  y={pipeY}
                  width={pipeW}
                  height={pipeH}
                  fill="url(#dsmSiloFill)"
                  opacity="0.85"
                />
              )}

              {/* Support Legs */}
              <line
                x1={bx + 6}
                y1={bodyTop + bodyH * 0.88}
                x2={bx - 18}
                y2={pipeY + pipeH + 14}
                stroke={tankStroke}
                strokeWidth="2.4"
                strokeLinecap="round"
              />
              <line
                x1={bx + bodyW - 6}
                y1={bodyTop + bodyH * 0.88}
                x2={bx + bodyW + 18}
                y2={pipeY + pipeH + 14}
                stroke={tankStroke}
                strokeWidth="2.4"
                strokeLinecap="round"
              />
              <line
                x1={cx - 18}
                y1={pipeY + pipeH + 4}
                x2={cx + 18}
                y2={pipeY + pipeH + 4}
                stroke={tankStroke}
                strokeWidth="2"
                strokeLinecap="round"
              />

              {/* Right Scale Ticks */}
              {[0, 0.25, 0.5, 0.75, 1].map((mark) => {
                const ly = bodyTop + bodyH - Math.round(mark * bodyH);
                const active = Math.abs(mark - fillRatio) < 0.08;
                return (
                  <g key={mark}>
                    <line
                      x1={bx + bodyW + 4}
                      y1={ly}
                      x2={bx + bodyW + 15}
                      y2={ly}
                      stroke={active ? fillColor : tankStroke}
                      strokeWidth={active ? 2 : 1}
                    />
                    <text
                      x={bx + bodyW + 20}
                      y={ly + 3.5}
                      fontSize="10.5"
                      fontWeight={active ? '700' : '500'}
                      fill={active ? fillColor : tickColor}
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {Math.round(mark * 100)}%
                    </text>
                  </g>
                );
              })}

              {/* Current Level Pointer */}
              {fillRatio > 0 && (
                <g>
                  <polygon
                    points={`${bx + bodyW + 2},${fillY} ${bx + bodyW + 10},${fillY - 4.5} ${bx + bodyW + 10},${fillY + 4.5}`}
                    fill={fillColor}
                  />
                  <text
                    x={bx + bodyW + 48}
                    y={fillY + 4}
                    fontSize="11.5"
                    fontWeight="800"
                    fill={fillColor}
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {pct}%
                  </text>
                </g>
              )}
            </svg>
          </div>

          {isCritical && (
            <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-rose-600/90 text-white text-[9px] font-extrabold uppercase tracking-wider">
              <AlertTriangle className="w-2.5 h-2.5" />
              <span>Kritik</span>
            </div>
          )}

          <div className="w-full rounded-xl px-2.5 py-2 border border-slate-900/10 dark:border-white/[0.09] bg-white dark:bg-white/[0.045] text-center font-mono tabular-nums">
            <div className="text-[9px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Proje Çimento
            </div>
            <div className="text-xs sm:text-sm font-black text-slate-900 dark:text-white mt-0.5">
              {totalCement.toLocaleString('tr-TR')}{' '}
              <span className="text-[10px] font-semibold opacity-70">kg</span>
            </div>
          </div>
        </div>

        {/* Right Column: 4 Stacked Telemetry Metric Cards */}
        <div className="space-y-1.5 font-mono tabular-nums min-w-0">
          <div className="rounded-xl px-3 py-2 border border-slate-900/10 dark:border-white/[0.09] bg-white dark:bg-white/[0.045]">
            <div className="flex items-center justify-between gap-1 text-[9px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              <span>Gelen Silobas</span>
              <span className="text-[#2563EB] dark:text-[#38BDF8]">{siloCount} sefer</span>
            </div>
            <div className="text-xs sm:text-sm font-black text-slate-900 dark:text-white mt-0.5">
              {siloGiren.toLocaleString('tr-TR')}{' '}
              <span className="text-[10px] font-semibold opacity-70">kg</span>
            </div>
            {lastSiloEntry > 0 && (
              <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                Son silobas: {lastSiloEntry.toLocaleString('tr-TR')} kg
              </div>
            )}
          </div>

          <div className="rounded-xl px-3 py-2 border border-slate-900/10 dark:border-white/[0.09] bg-white dark:bg-white/[0.045]">
            <div className="text-[9px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Harcanan
            </div>
            <div className="text-xs sm:text-sm font-black text-slate-900 dark:text-white mt-0.5">
              {usedCement.toLocaleString('tr-TR')}{' '}
              <span className="text-[10px] font-semibold opacity-70">kg</span>
            </div>
          </div>

          <div className="rounded-xl px-3 py-2 border border-slate-900/10 dark:border-white/[0.09] bg-white dark:bg-white/[0.045]">
            <div className="flex items-center justify-between gap-1 text-[9px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              <span>Siloda Kalan</span>
              <span className={siloKalan < 0 ? 'text-rose-500' : 'text-emerald-500 dark:text-[#10D98B]'}>
                %{pct}
              </span>
            </div>
            <div
              className={`text-xs sm:text-sm font-black mt-0.5 ${
                siloKalan < 0
                  ? 'text-rose-600 dark:text-[#FF5C77]'
                  : 'text-emerald-600 dark:text-[#10D98B]'
              }`}
            >
              {Math.abs(siloKalan).toLocaleString('tr-TR')}{' '}
              <span className="text-[10px] font-semibold opacity-80">
                kg{siloKalan < 0 ? ' eksik' : ''}
              </span>
            </div>
          </div>

          <div className="rounded-xl px-3 py-2 border border-slate-900/10 dark:border-white/[0.09] bg-white dark:bg-white/[0.045]">
            <div className="text-[9px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Gelecek Çimento
            </div>
            <div
              className={`text-xs sm:text-sm font-black mt-0.5 ${
                remCement < 0
                  ? 'text-rose-600 dark:text-[#FF5C77]'
                  : 'text-amber-600 dark:text-amber-400'
              }`}
            >
              {Math.abs(remCement).toLocaleString('tr-TR')}{' '}
              <span className="text-[10px] font-semibold opacity-80">
                kg{remCement < 0 ? ' fazla' : ''}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Sapma / Fire Analizi Strip */}
      {variance && variance.status !== 'no_data' && (
        <div className="px-5 py-2.5 border-t border-slate-100 dark:border-white/[0.06] flex items-center justify-between gap-3 bg-slate-50/60 dark:bg-white/[0.02]">
          <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            Çimento Sapma / Fire
          </span>
          <span
            className={`font-mono text-xs font-bold tabular-nums text-right ${
              variance.status === 'over'
                ? 'text-rose-600 dark:text-[#FF5C77]'
                : variance.status === 'under'
                  ? 'text-emerald-600 dark:text-[#10D98B]'
                  : 'text-slate-700 dark:text-slate-200'
            }`}
          >
            {variance.status === 'in_stock'
              ? variance.statusLabel
              : `${variance.varianceKg > 0 ? '+' : ''}${variance.varianceKg.toLocaleString('tr-TR')} kg (${variance.variancePct > 0 ? '+' : ''}%${variance.variancePct})`}
          </span>
        </div>
      )}

      {/* Smart Silobas Order Alert Strip (Compact Chip Layout) */}
      {forecast && (
        <div
          className={`px-5 py-4 border-t flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 ${
            forecast.severity === 'urgent'
              ? 'bg-rose-500/[0.07] dark:bg-rose-500/[0.11] border-rose-500/20'
              : forecast.severity === 'soon'
                ? 'bg-amber-500/[0.07] dark:bg-amber-500/[0.10] border-amber-500/20'
                : 'bg-slate-50/80 dark:bg-white/[0.03] border-slate-100 dark:border-white/[0.07]'
          }`}
        >
          <div className="flex items-start gap-3 min-w-0">
            <div
              className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
                forecast.severity === 'urgent'
                  ? 'bg-rose-500/15 text-rose-600 dark:text-[#FF5C77]'
                  : forecast.severity === 'soon'
                    ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                    : 'bg-emerald-500/15 text-emerald-600 dark:text-[#10D98B]'
              }`}
            >
              {forecast.severity === 'urgent' ? (
                <AlertTriangle className="w-4 h-4" />
              ) : forecast.severity === 'soon' ? (
                <Truck className="w-4 h-4" />
              ) : (
                <CheckCircle2 className="w-4 h-4" />
              )}
            </div>
            <div className="min-w-0">
              <div
                className={`text-xs font-extrabold ${
                  forecast.severity === 'urgent'
                    ? 'text-rose-700 dark:text-[#FF5C77]'
                    : forecast.severity === 'soon'
                      ? 'text-amber-800 dark:text-amber-300'
                      : 'text-emerald-700 dark:text-[#10D98B]'
                }`}
              >
                {forecast.headline}
              </div>

              {forecast.severity !== 'done' && (
                <div className="flex flex-wrap items-center gap-1.5 mt-1.5 font-mono text-[10px] font-bold tabular-nums">
                  {forecast.kgPerMin > 0 && (
                    <span className="px-2 py-0.5 rounded-full border border-slate-900/12 dark:border-white/12 bg-slate-900/[0.05] dark:bg-white/[0.06] text-slate-800 dark:text-slate-200">
                      {String(forecast.kgPerMin).replace('.', ',')} kg/dk
                    </span>
                  )}
                  {(forecast.workHoursLeft ?? 0) > 0 && (
                    <span className="px-2 py-0.5 rounded-full border border-blue-600/22 dark:border-sky-400/30 bg-blue-600/[0.08] dark:bg-sky-400/[0.12] text-blue-600 dark:text-[#38BDF8]">
                      ~{String(forecast.workHoursLeft).replace('.', ',')} saat
                    </span>
                  )}
                  {forecast.wellsLeftInSilo > 0 && (
                    <span className="px-2 py-0.5 rounded-full border border-emerald-600/22 dark:border-[#10D98B]/30 bg-emerald-600/[0.08] dark:bg-[#10D98B]/[0.12] text-emerald-600 dark:text-[#10D98B]">
                      {forecast.wellsLeftInSilo} kuyu
                    </span>
                  )}
                </div>
              )}

              {forecast.severity !== 'done' && (
                <p className="text-[11px] font-mono text-slate-600 dark:text-slate-300 mt-1.5 tabular-nums">
                  Bitiş:{' '}
                  <strong className="text-slate-900 dark:text-white">
                    {forecast.depletionText}
                  </strong>
                  {forecast.isFinalPartialSilobas
                    ? ` · Son: ${forecast.recommendedKg.toLocaleString('tr-TR')} kg`
                    : ''}
                </p>
              )}
            </div>
          </div>

          {isAdmin && forecast.recommendedKg > 0 && (
            <a
              href={`https://wa.me/?text=${encodeURIComponent(waOrderText)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 min-h-[40px] rounded-full text-xs font-bold bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-100 text-white dark:text-[#070812] whitespace-nowrap shrink-0 transition-colors shadow-sm"
            >
              <Truck className="w-3.5 h-3.5" />
              <span>Silobas Sipariş Et</span>
              <ExternalLink className="w-3 h-3 opacity-70" />
            </a>
          )}
        </div>
      )}
    </div>
  );
};
