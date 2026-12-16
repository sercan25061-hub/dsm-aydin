import React from 'react';

interface InclinometerBullseyeProps {
  incX: number;
  incY: number;
  maxToleranceDeg?: number;
  compact?: boolean;
}

/**
 * Jean Lutz DIALOG MX4 style green bullseye X/Y mast inclinometer
 * with concentric degree rings, crosshair reticle, and text-first status readout.
 */
export const InclinometerBullseye: React.FC<InclinometerBullseyeProps> = ({
  incX,
  incY,
  maxToleranceDeg = 1.2,
  compact = false,
}) => {
  const totalDeg = Math.hypot(incX, incY);
  const maxRange = 2.0; // Outer ring = 2.0 degrees
  const clampedX = Math.max(-maxRange, Math.min(maxRange, incX));
  const clampedY = Math.max(-maxRange, Math.min(maxRange, incY));

  const cx = 60;
  const cy = 60;
  const radius = 48;

  const dotX = cx + (clampedX / maxRange) * radius;
  const dotY = cy - (clampedY / maxRange) * radius;

  const isDanger = totalDeg > maxToleranceDeg;
  const isWarn = !isDanger && totalDeg > maxToleranceDeg * 0.72;

  const dotColor = isDanger ? '#F43F5E' : isWarn ? '#F59E0B' : '#22C55E';
  const statusGlyph = isDanger ? '✖' : isWarn ? '▲' : '●';
  const statusLabel = isDanger ? 'Tolerans Dışı' : isWarn ? 'Sınıra Yakın' : 'Şakül Uygun';
  const statusClass = isDanger
    ? 'text-rose-400'
    : isWarn
      ? 'text-amber-400'
      : 'text-emerald-400';

  return (
    <div className="flex flex-col items-center">
      <div className={`relative ${compact ? 'w-28 h-28' : 'w-32 h-32'}`}>
        <svg viewBox="0 0 120 120" className="w-full h-full">
          {/* Dark radar backdrop */}
          <circle cx={cx} cy={cy} r={radius + 4} fill="#070B12" stroke="#1E293B" strokeWidth="1.2" />

          {/* Concentric rings: 0.5°, 1.0°, 1.5°, 2.0° */}
          {[0.25, 0.5, 0.75, 1].map((frac, idx) => (
            <circle
              key={frac}
              cx={cx}
              cy={cy}
              r={radius * frac}
              fill="none"
              stroke={idx === 1 ? '#16A34A' : '#14532D'}
              strokeWidth={idx === 1 ? '1' : '0.7'}
              strokeDasharray={idx === 1 ? undefined : '2 2'}
            />
          ))}

          {/* Tolerance circle */}
          <circle
            cx={cx}
            cy={cy}
            r={(Math.min(maxToleranceDeg, maxRange) / maxRange) * radius}
            fill="none"
            stroke={isDanger ? '#F43F5E' : '#22C55E'}
            strokeWidth="1"
            strokeOpacity="0.65"
          />

          {/* Crosshair gridlines */}
          <line x1={cx - radius} y1={cy} x2={cx + radius} y2={cy} stroke="#166534" strokeWidth="0.8" />
          <line x1={cx} y1={cy - radius} x2={cx} y2={cy + radius} stroke="#166534" strokeWidth="0.8" />

          {/* Axis signs */}
          <text x={cx} y="9" textAnchor="middle" fill="#64748B" fontSize="6.5" fontFamily="monospace">
            +Y
          </text>
          <text x={cx} y="116" textAnchor="middle" fill="#64748B" fontSize="6.5" fontFamily="monospace">
            -Y
          </text>
          <text x="115" y={cy + 2.5} textAnchor="end" fill="#64748B" fontSize="6.5" fontFamily="monospace">
            +X
          </text>
          <text x="5" y={cy + 2.5} textAnchor="start" fill="#64748B" fontSize="6.5" fontFamily="monospace">
            -X
          </text>

          {/* Vector line from center to tilt point */}
          <line
            x1={cx}
            y1={cy}
            x2={dotX}
            y2={dotY}
            stroke={dotColor}
            strokeWidth="1.2"
            strokeOpacity="0.7"
          />

          {/* Live tilt crosshair marker */}
          <circle cx={dotX} cy={dotY} r="5.5" fill={dotColor} fillOpacity="0.22" />
          <circle cx={dotX} cy={dotY} r="3" fill={dotColor} stroke="#FFFFFF" strokeWidth="0.9" />
        </svg>
      </div>

      {/* Numeric X / Y readouts */}
      <div className="w-full grid grid-cols-2 gap-2 mt-2 text-center font-mono tabular-nums">
        <div className="rounded-lg bg-[#0E1525] border border-slate-800 py-1.5 px-2">
          <div className="text-[10px] text-slate-400">Eğim X</div>
          <div className="text-xs font-bold text-slate-100">
            {incX >= 0 ? '+' : ''}
            {incX.toFixed(2).replace('.', ',')}°
          </div>
        </div>
        <div className="rounded-lg bg-[#0E1525] border border-slate-800 py-1.5 px-2">
          <div className="text-[10px] text-slate-400">Eğim Y</div>
          <div className="text-xs font-bold text-slate-100">
            {incY >= 0 ? '+' : ''}
            {incY.toFixed(2).replace('.', ',')}°
          </div>
        </div>
      </div>

      <div className={`mt-2 text-[11px] font-mono font-semibold flex items-center gap-1.5 ${statusClass}`}>
        <span>{statusGlyph}</span>
        <span>{statusLabel}</span>
        <span className="text-slate-500">·</span>
        <span className="tabular-nums">{totalDeg.toFixed(2).replace('.', ',')}°</span>
      </div>
    </div>
  );
};
