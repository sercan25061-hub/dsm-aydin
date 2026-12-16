import React, { useEffect, useState } from 'react';
import { Project, ThemeMode } from '../types/dsm';
import { wxIcon } from '../utils/dsmCloud';

interface WeatherDay {
  date: string;
  code: number;
  tMax: number;
  tMin: number;
  rain: number;
  wind: number;
}

interface WeatherCache {
  ts: number;
  loc: string;
  days: WeatherDay[];
}

interface WeatherWidgetProps {
  project?: Project | null;
  theme: ThemeMode;
}

const TR_DAYS = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];
const TR_MONTHS = [
  'Ocak',
  'Şubat',
  'Mart',
  'Nisan',
  'Mayıs',
  'Haziran',
  'Temmuz',
  'Ağustos',
  'Eylül',
  'Ekim',
  'Kasım',
  'Aralık',
];

export const WeatherWidget: React.FC<WeatherWidgetProps> = ({ project, theme }) => {
  const isDark = theme === 'dark';
  const qName = (project?.district || project?.city || 'Karasu').trim();
  const qCity = (project?.city || 'Sakarya').trim();
  const locLabel =
    project?.district && project?.city ? `${project.district} / ${project.city}` : qName;

  const [wx, setWx] = useState<WeatherCache | null>(null);
  const [clk, setClk] = useState<Date>(() => new Date());

  useEffect(() => {
    const iv = window.setInterval(() => setClk(new Date()), 1000);
    return () => window.clearInterval(iv);
  }, []);

  useEffect(() => {
    let active = true;
    const cacheKey = `dsm_wx_${qName.toLowerCase()}`;
    try {
      const cached = JSON.parse(localStorage.getItem(cacheKey) || 'null') as WeatherCache | null;
      if (cached && Date.now() - cached.ts < 1800000 && cached.days?.length) {
        setWx(cached);
        return;
      }
    } catch {
      // ignore cache parse errors
    }

    fetch(
      `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(qName)}&count=3&language=tr&format=json`
    )
      .then((r) => (r.ok ? r.json() : null))
      .then((g) => {
        const hit =
          g?.results?.find((x: { country_code?: string }) => (x.country_code || '').toUpperCase() === 'TR') ||
          g?.results?.[0];
        if (!hit) {
          return fetch(
            `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(qCity)}&count=1&language=tr&format=json`
          )
            .then((r) => (r.ok ? r.json() : null))
            .then((g2) => g2?.results?.[0] || null);
        }
        return hit;
      })
      .then((hit) => {
        if (!hit || !active) return null;
        return fetch(
          `https://api.open-meteo.com/v1/forecast?latitude=${hit.latitude}&longitude=${hit.longitude}&daily=weathercode,temperature_2m_max,temperature_2m_min,precipitation_probability_max,windspeed_10m_max&timezone=auto&forecast_days=3`
        ).then((r) => (r.ok ? r.json() : null));
      })
      .then((fc) => {
        if (!active || !fc?.daily?.time) return;
        const days: WeatherDay[] = (fc.daily.time as string[]).map((dt, i) => ({
          date: dt,
          code: fc.daily.weathercode?.[i] ?? 0,
          tMax: Math.round(fc.daily.temperature_2m_max?.[i] ?? 0),
          tMin: Math.round(fc.daily.temperature_2m_min?.[i] ?? 0),
          rain: Math.round(fc.daily.precipitation_probability_max?.[i] ?? 0),
          wind: Math.round(fc.daily.windspeed_10m_max?.[i] ?? 0),
        }));
        const obj: WeatherCache = { ts: Date.now(), loc: locLabel, days };
        try {
          localStorage.setItem(cacheKey, JSON.stringify(obj));
        } catch {
          // ignore
        }
        setWx(obj);
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [qName, qCity, locLabel]);

  const trTarih = `${clk.getDate()} ${TR_MONTHS[clk.getMonth()]} ${clk.getFullYear()} ${TR_DAYS[clk.getDay()]}`;
  const trSaat = `${String(clk.getHours()).padStart(2, '0')}:${String(clk.getMinutes()).padStart(2, '0')}:${String(clk.getSeconds()).padStart(2, '0')}`;

  if (!wx || !wx.days?.length) {
    return (
      <div className="max-w-5xl mx-auto">
        <div
          className={`rounded-[18px] border px-4 py-2.5 flex items-center justify-between gap-2 font-mono tabular-nums ${
            isDark
              ? 'bg-[#101322] border-white/10 text-slate-100'
              : 'bg-white border-slate-900/10 text-slate-900'
          }`}
        >
          <span className="text-xs font-bold truncate">📅 {trTarih}</span>
          <span className="text-xs sm:text-sm font-black shrink-0 text-[#3B82F6]">🕒 {trSaat}</span>
        </div>
      </div>
    );
  }

  const hasRain = wx.days.some((d) => d.rain >= 50);
  const dayLbl = (i: number, dt: string) =>
    i === 0 ? 'Bugün' : i === 1 ? 'Yarın' : `${dt.slice(8, 10)}.${dt.slice(5, 7)}`;

  return (
    <div className="max-w-5xl mx-auto space-y-2.5">
      <div
        className={`rounded-[18px] border px-4 py-2.5 flex items-center justify-between gap-2 font-mono tabular-nums ${
          isDark
            ? 'bg-[#101322] border-white/10 text-slate-100'
            : 'bg-white border-slate-900/10 text-slate-900'
        }`}
      >
        <span className="text-xs font-bold truncate">📅 {trTarih}</span>
        <span className="text-xs sm:text-sm font-black shrink-0 text-[#3B82F6]">🕒 {trSaat}</span>
      </div>

      <div
        className={`rounded-[22px] border px-4 py-3 space-y-2 ${
          isDark
            ? hasRain
              ? 'bg-[#101322] border-blue-500/35 text-slate-100'
              : 'bg-[#101322] border-white/10 text-slate-100'
            : hasRain
              ? 'bg-white border-blue-500/35 text-slate-900'
              : 'bg-white border-slate-900/10 text-slate-900'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <span
            className={`text-[11px] font-bold tracking-wide ${
              isDark ? 'text-slate-400' : 'text-slate-600'
            }`}
          >
            ⛅ Şantiye Hava Durumu · {wx.loc}
          </span>
          {hasRain && (
            <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-blue-500/15 text-blue-400">
              🌧️ Yağış Uyarısı
            </span>
          )}
        </div>

        <div className="grid grid-cols-3 gap-2 font-mono tabular-nums">
          {wx.days.map((d, i) => (
            <div
              key={d.date}
              className={`rounded-xl px-2.5 py-2 border text-center ${
                d.rain >= 50
                  ? 'bg-blue-500/10 border-blue-500/30'
                  : isDark
                    ? 'bg-white/[0.04] border-white/10'
                    : 'bg-slate-100 border-slate-900/10'
              }`}
            >
              <div
                className={`text-[10px] font-bold flex items-center justify-center gap-1 ${
                  isDark ? 'text-slate-400' : 'text-slate-600'
                }`}
              >
                <span>{dayLbl(i, d.date)}</span>
                <span className="text-sm">{wxIcon(d.code)}</span>
              </div>
              <div className="text-xs font-black mt-0.5">
                {d.tMax}° /{' '}
                <span className={`font-semibold ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                  {d.tMin}°
                </span>
              </div>
              <div
                className={`text-[10px] mt-0.5 ${
                  d.rain >= 50
                    ? 'text-blue-400 font-bold'
                    : isDark
                      ? 'text-slate-400'
                      : 'text-slate-500'
                }`}
              >
                %{d.rain} · {d.wind} km/s
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
