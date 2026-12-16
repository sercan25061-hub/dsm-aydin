import React, { useCallback, useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { useDsmStore } from '../hooks/useDsmStore';
import { AccessLogEntry, OpLogEntry } from '../types/dsm';
import { PRES_URL } from '../utils/dsmCloud';

interface AccessLogsModalProps {
  open: boolean;
  store: ReturnType<typeof useDsmStore>;
  onClose: () => void;
}

interface OnlineDevice {
  id: string;
  tag: string;
  role: string;
  ts: number;
}

const fmtHM = (ts?: number) => {
  if (!ts) return '—';
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

const dayKey = (ts: number) => {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const fmtStay = (sec?: number) => {
  const s = Math.max(1, Math.round(sec || 0));
  if (s < 60) return `${s} sn kaldı`;
  const m = Math.floor(s / 60);
  const h = Math.floor(m / 60);
  return h > 0 ? `${h} sa ${m % 60} dk kaldı` : `${m} dk kaldı`;
};

const roleMeta = (r?: string) =>
  r === 'operator'
    ? { ic: '👷', lb: 'Operatör', bg: 'rgba(16,217,139,0.16)', cl: '#10D98B' }
    : r === 'client'
      ? { ic: '🏢', lb: 'Müşteri', bg: 'rgba(192,132,252,0.16)', cl: '#C084FC' }
      : r === 'admin'
        ? { ic: '🔐', lb: 'Yönetici', bg: 'rgba(245,158,11,0.18)', cl: '#F59E0B' }
        : { ic: '👀', lb: 'İzleyici', bg: 'rgba(56,189,248,0.16)', cl: '#38BDF8' };

const actMeta = (a?: string) =>
  a === 'pin_login'
    ? { lb: 'PIN Girişi', cl: '#10D98B' }
    : a === 'leave_drilling'
      ? { lb: '⚠️ Delgi Açıkken Ayrıldı!', cl: '#FB7185' }
      : a === 'leave'
        ? { lb: 'Ayrıldı / Arka Plan', cl: '#94A3B8' }
        : a === 'logout'
          ? { lb: 'Oturum Kapattı', cl: '#F59E0B' }
          : { lb: 'Uygulamayı Açtı', cl: '#60A5FA' };

const opMeta = (k?: string) =>
  k === 'well'
    ? { ic: '🕳️', cl: '#10D98B', bg: 'rgba(16,217,139,0.14)' }
    : k === 'silo'
      ? { ic: '🚛', cl: '#38BDF8', bg: 'rgba(56,189,248,0.14)' }
      : k === 'downtime'
        ? { ic: '⏸', cl: '#F59E0B', bg: 'rgba(245,158,11,0.16)' }
        : { ic: '🗑', cl: '#FB7185', bg: 'rgba(244,63,94,0.16)' };

export const AccessLogsModal: React.FC<AccessLogsModalProps> = ({ open, store, onClose }) => {
  const [tab, setTab] = useState<'access' | 'ops'>('access');
  const [logs, setLogs] = useState<AccessLogEntry[]>([]);
  const [ops, setOps] = useState<OpLogEntry[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [online, setOnline] = useState<OnlineDevice[]>([]);
  const [loading, setLoading] = useState(false);
  const [flt, setFlt] = useState<'all' | 'operator' | 'viewer' | 'client' | 'warn'>('all');
  const [dFlt, setDFlt] = useState<'all' | 'today' | 'week'>('all');
  const [editingTag, setEditingTag] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await fetch(`${PRES_URL}.json`, { cache: 'no-store' });
      const d = r.ok ? ((await r.json()) as Record<string, unknown> | null) : null;
      if (d && typeof d === 'object') {
        const nm =
          d._names && typeof d._names === 'object'
            ? (d._names as Record<string, string>)
            : {};
        setNames(nm);

        const now = Date.now();
        const onl: OnlineDevice[] = Object.entries(d)
          .filter(
            ([k, v]) =>
              k !== '_names' &&
              k !== '_bot_cfg' &&
              k !== '_logs' &&
              k !== '_ops' &&
              !!v &&
              typeof v === 'object' &&
              typeof (v as { ts?: number }).ts === 'number' &&
              now - ((v as { ts: number }).ts || 0) < 65000
          )
          .map(([k, v]) => {
            const val = v as { tag?: string; role?: string; ts: number };
            return { id: k, tag: val.tag || '', role: val.role || 'viewer', ts: val.ts };
          });
        setOnline(onl);

        const rawL: AccessLogEntry[] =
          d._logs && typeof d._logs === 'object'
            ? Object.entries(d._logs as Record<string, unknown>)
                .map(([k, v]): AccessLogEntry | null =>
                  v && typeof v === 'object' ? { ...(v as AccessLogEntry), _id: k } : null
                )
                .filter((x): x is AccessLogEntry => x !== null)
            : [];
        rawL.sort((a, b) => (a.ts || 0) - (b.ts || 0));
        const lastOpen: Record<string, number> = {};
        rawL.forEach((x) => {
          const tk = String(x.tag || '');
          if (x.action === 'open' || x.action === 'pin_login') {
            lastOpen[tk] = x.ts;
          } else if (
            (x.action === 'leave' || x.action === 'leave_drilling' || x.action === 'logout') &&
            !x.durSec &&
            lastOpen[tk] &&
            x.ts > lastOpen[tk] &&
            x.ts - lastOpen[tk] < 21600000
          ) {
            x.durSec = Math.max(1, Math.round((x.ts - lastOpen[tk]) / 1000));
          }
        });
        rawL.reverse();
        setLogs(rawL.slice(0, 200));

        const rawO: OpLogEntry[] =
          d._ops && typeof d._ops === 'object'
            ? Object.entries(d._ops as Record<string, unknown>)
                .map(([k, v]): OpLogEntry | null =>
                  v && typeof v === 'object' ? { ...(v as OpLogEntry), _id: k } : null
                )
                .filter((x): x is OpLogEntry => x !== null)
            : [];
        rawO.sort((a, b) => (b.ts || 0) - (a.ts || 0));
        setOps(rawO.slice(0, 150));
      } else {
        setLogs([]);
        setOps([]);
        setOnline([]);
      }
    } catch {
      setLogs([]);
      setOps([]);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    if (open && store.isAdmin) {
      load();
    }
  }, [open, store.isAdmin, load]);

  if (!open || !store.isAdmin) return null;

  const isDark = store.theme === 'dark';
  const nowD = new Date();
  const todayK = dayKey(nowD.getTime());
  const yestK = dayKey(nowD.getTime() - 86400000);
  const weekAgo = nowD.getTime() - 7 * 86400000;

  const dayLabel = (k: string) => {
    if (k === todayK) return 'Bugün';
    if (k === yestK) return 'Dün';
    const p = k.split('-');
    return p.length === 3 ? `${p[2]}.${p[1]}.${p[0]}` : k;
  };

  const whoName = (tag?: string, role?: string) => {
    const rm = roleMeta(role);
    const cn = tag && names[tag] ? names[tag] : '';
    return cn ? `${cn} (#${tag})` : tag ? `${rm.lb} #${tag}` : rm.lb;
  };

  const isWarnItem = (l: AccessLogEntry) => {
    const hr = new Date(l.ts || 0).getHours();
    return l.action === 'leave_drilling' || Boolean(l.tag && !names[l.tag]) || hr < 6 || hr >= 23;
  };

  const startRename = (tag?: string) => {
    if (!tag) return;
    setEditingTag(tag);
    setEditName(names[tag] || '');
  };

  const saveRename = async () => {
    if (!editingTag) return;
    const tag = editingTag;
    const trimmed = editName.trim();
    try {
      if (trimmed) {
        await fetch(`${PRES_URL}/_names/${encodeURIComponent(tag)}.json`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(trimmed),
        });
        setNames((p) => ({ ...p, [tag]: trimmed }));
        store.notify(`#${tag} → ${trimmed} kaydedildi`);
      } else {
        await fetch(`${PRES_URL}/_names/${encodeURIComponent(tag)}.json`, { method: 'DELETE' });
        setNames((p) => {
          const cp = { ...p };
          delete cp[tag];
          return cp;
        });
        store.notify(`#${tag} ismi silindi`);
      }
      setEditingTag(null);
    } catch {
      store.notify('İsim kaydedilemedi');
    }
  };

  const matchDate = (ts: number) =>
    dFlt === 'all' ? true : dFlt === 'today' ? dayKey(ts) === todayK : ts >= weekAgo;

  const todayUnique = new Set(
    logs.filter((l) => dayKey(l.ts) === todayK).map((l) => l.tag || l._id)
  ).size;
  const warnCount = logs.filter(isWarnItem).length;
  const filteredLogs = logs.filter(
    (l) =>
      matchDate(l.ts) &&
      (flt === 'all' ? true : flt === 'warn' ? isWarnItem(l) : l.role === flt)
  );
  const filteredOps = ops.filter((o) => matchDate(o.ts));

  const groupByDay = <T extends { ts?: number }>(arr: T[]) => {
    const g: Array<{ k: string; lbl: string; items: T[] }> = [];
    let curK = '';
    arr.forEach((it) => {
      const k = dayKey(it.ts || Date.now());
      if (k !== curK) {
        curK = k;
        g.push({ k, lbl: dayLabel(k), items: [] });
      }
      g[g.length - 1].items.push(it);
    });
    return g;
  };

  const clearAll = async () => {
    const isOp = tab === 'ops';
    try {
      await fetch(`${PRES_URL}/${isOp ? '_ops' : '_logs'}.json`, { method: 'DELETE' });
      if (isOp) setOps([]);
      else setLogs([]);
      setConfirmClear(false);
      store.notify(isOp ? 'İşlem geçmişi temizlendi' : 'Giriş kayıtları temizlendi');
    } catch {
      store.notify('Silinemedi');
    }
  };

  const borderCls = isDark ? 'border-white/10' : 'border-slate-900/10';
  const subCls = isDark ? 'bg-white/[0.05]' : 'bg-slate-100';
  const mutedText = isDark ? 'text-slate-400' : 'text-slate-600';

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-2xl rounded-3xl border shadow-2xl overflow-hidden flex flex-col max-h-[84dvh] ${
          isDark
            ? 'bg-[#111528] border-white/10 text-slate-100'
            : 'bg-white border-slate-900/12 text-slate-900'
        }`}
      >
        {/* Header */}
        <div className={`flex items-center justify-between gap-2 px-4 py-3 border-b shrink-0 ${borderCls}`}>
          <div>
            <h3 className="text-sm font-extrabold">👁️ Giriş & İşlem Kayıtları</h3>
            <p className={`text-[11px] ${mutedText}`}>
              Sadece Yönetici · ✏️ ile cihaza isim verilebilir
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={load}
              className="px-3 h-8 rounded-full text-xs font-bold border border-sky-400/35 bg-sky-400/12 text-sky-400 cursor-pointer"
            >
              {loading ? '...' : '↻ Yenile'}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Kapat"
              className={`w-8 h-8 rounded-full flex items-center justify-center border cursor-pointer ${subCls} ${borderCls}`}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Inline rename bar */}
        {editingTag && (
          <div
            className={`px-4 py-2.5 border-b shrink-0 flex items-center gap-2 ${borderCls} ${
              isDark ? 'bg-sky-500/10' : 'bg-sky-50'
            }`}
          >
            <span className="text-[11px] font-bold shrink-0">Cihaz #{editingTag}:</span>
            <input
              type="text"
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              placeholder="İsim yaz (silmek için boş bırak)"
              className={`flex-1 min-w-0 px-2.5 py-1 rounded-lg border text-xs outline-none ${
                isDark
                  ? 'bg-[#0B0F1E] border-white/15 text-white'
                  : 'bg-white border-slate-300 text-slate-900'
              }`}
              autoFocus
              onKeyDown={(e) => {
                if (e.key === 'Enter') saveRename();
                if (e.key === 'Escape') setEditingTag(null);
              }}
            />
            <button
              type="button"
              onClick={saveRename}
              className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-sky-500 text-slate-950 cursor-pointer"
            >
              Kaydet
            </button>
            <button
              type="button"
              onClick={() => setEditingTag(null)}
              className={`px-2 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${mutedText}`}
            >
              İptal
            </button>
          </div>
        )}

        {/* 3 Summary Stats */}
        <div className={`grid grid-cols-3 gap-2 px-4 py-2.5 border-b shrink-0 ${borderCls}`}>
          <div className={`rounded-xl px-2.5 py-1.5 text-center border ${subCls} ${borderCls}`}>
            <div className={`text-[9px] uppercase font-bold ${mutedText}`}>Bugün Giren</div>
            <div className="text-sm font-black font-mono tabular-nums text-sky-400">
              {todayUnique} kişi
            </div>
          </div>
          <div className={`rounded-xl px-2.5 py-1.5 text-center border ${subCls} ${borderCls}`}>
            <div className={`text-[9px] uppercase font-bold ${mutedText}`}>Şu An Aktif</div>
            <div className="text-sm font-black font-mono tabular-nums text-emerald-400">
              {online.length} cihaz
            </div>
          </div>
          <div className={`rounded-xl px-2.5 py-1.5 text-center border ${subCls} ${borderCls}`}>
            <div className={`text-[9px] uppercase font-bold ${mutedText}`}>Kritik / İsimsiz</div>
            <div
              className={`text-sm font-black font-mono tabular-nums ${
                warnCount > 0 ? 'text-amber-400' : mutedText
              }`}
            >
              {warnCount}
            </div>
          </div>
        </div>

        {/* Active Online Strip */}
        {online.length > 0 && (
          <div
            className={`px-4 py-2 border-b shrink-0 flex flex-wrap items-center gap-1.5 ${borderCls} ${
              isDark ? 'bg-emerald-400/[0.06]' : 'bg-emerald-50'
            }`}
          >
            <span className="text-[10px] font-extrabold uppercase tracking-wider mr-0.5 text-emerald-400">
              🟢 Aktif:
            </span>
            {online.map((u) => {
              const rm = roleMeta(u.role);
              return (
                <button
                  key={u.id}
                  type="button"
                  onClick={() => startRename(u.tag)}
                  title="İsim vermek için dokun"
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold cursor-pointer"
                  style={{ backgroundColor: rm.bg, color: rm.cl }}
                >
                  {rm.ic} {whoName(u.tag, u.role)}
                  <span className="opacity-75">✏️</span>
                </button>
              );
            })}
          </div>
        )}

        {/* Tabs & Filters */}
        <div className={`px-4 py-2 border-b shrink-0 space-y-2 ${borderCls}`}>
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className={`inline-flex rounded-xl p-0.5 border ${subCls} ${borderCls}`}>
              <button
                type="button"
                onClick={() => {
                  setTab('access');
                  setConfirmClear(false);
                }}
                className={`px-3 py-1 rounded-lg text-[11px] font-extrabold cursor-pointer ${
                  tab === 'access' ? 'bg-sky-400 text-slate-950' : mutedText
                }`}
              >
                👁️ Giriş-Çıkış ({logs.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('ops');
                  setConfirmClear(false);
                }}
                className={`px-3 py-1 rounded-lg text-[11px] font-extrabold cursor-pointer ${
                  tab === 'ops' ? 'bg-emerald-400 text-slate-950' : mutedText
                }`}
              >
                📋 İşlemler ({ops.length})
              </button>
            </div>
            <div className="flex items-center gap-1">
              {(
                [
                  ['all', 'Tümü'],
                  ['today', 'Bugün'],
                  ['week', '7 Gün'],
                ] as const
              ).map(([k, lb]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setDFlt(k)}
                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold border cursor-pointer ${
                    dFlt === k
                      ? 'bg-sky-400/20 border-sky-400/50 text-sky-400'
                      : `${subCls} ${borderCls} ${mutedText}`
                  }`}
                >
                  {lb}
                </button>
              ))}
            </div>
          </div>

          {tab === 'access' && (
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ['all', 'Tümü'],
                  ['operator', 'Operatör'],
                  ['viewer', 'İzleyici'],
                  ['client', 'Müşteri'],
                  ['warn', `⚠️ Uyarılar (${warnCount})`],
                ] as const
              ).map(([k, lb]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setFlt(k)}
                  className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border cursor-pointer ${
                    flt === k
                      ? k === 'warn'
                        ? 'bg-amber-500/20 border-amber-500/55 text-amber-400'
                        : 'bg-sky-400/20 border-sky-400/50 text-sky-400'
                      : `${subCls} ${borderCls} ${mutedText}`
                  }`}
                >
                  {lb}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Scrollable body */}
        <div className="p-4 space-y-3 flex-1 min-h-0 overflow-y-auto">
          {tab === 'access' ? (
            loading && !logs.length ? (
              <p className={`text-center text-xs py-10 ${mutedText}`}>Kayıtlar yükleniyor...</p>
            ) : filteredLogs.length ? (
              <>
                {groupByDay(filteredLogs).map((grp) => (
                  <div key={grp.k} className="space-y-2">
                    <div
                      className={`flex items-center gap-2 text-[10px] font-extrabold uppercase tracking-wider ${mutedText}`}
                    >
                      <span>{grp.lbl}</span>
                      <span className="opacity-60">({grp.items.length})</span>
                      <div className={`flex-1 h-px ${isDark ? 'bg-white/10' : 'bg-slate-900/10'}`} />
                    </div>
                    {grp.items.map((l) => {
                      const rm = roleMeta(l.role);
                      const am = actMeta(l.action);
                      const g = l.gps;
                      const gAcc = g?.acc ?? 0;
                      const gLbl = g
                        ? gAcc > 0 && gAcc <= 150
                          ? `Tam GPS · ±${gAcc}m`
                          : gAcc > 150
                            ? `Yaklaşık · ±${(gAcc / 1000).toFixed(1).replace('.', ',')}km`
                            : 'GPS'
                        : '';
                      const unnamed = Boolean(l.tag && !names[l.tag]);
                      return (
                        <div
                          key={l._id || l.ts}
                          className={`rounded-2xl border p-3 space-y-1.5 ${subCls}`}
                          style={{
                            borderColor:
                              l.action === 'leave_drilling'
                                ? 'rgba(244,63,94,0.5)'
                                : unnamed
                                  ? 'rgba(245,158,11,0.32)'
                                  : isDark
                                    ? 'rgba(255,255,255,0.1)'
                                    : 'rgba(15,23,42,0.12)',
                          }}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span
                                className="px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0"
                                style={{ backgroundColor: rm.bg, color: rm.cl }}
                              >
                                {rm.ic} {rm.lb}
                              </span>
                              <span className="text-xs font-extrabold truncate">
                                {whoName(l.tag, l.role)}
                              </span>
                              {unnamed && (
                                <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold shrink-0 bg-amber-500/15 text-amber-400">
                                  ❓ İsimsiz
                                </span>
                              )}
                              {l.tag && (
                                <button
                                  type="button"
                                  onClick={() => startRename(l.tag)}
                                  title="Cihaza isim ver"
                                  className={`w-6 h-6 rounded-full flex items-center justify-center text-[11px] border cursor-pointer shrink-0 ${
                                    isDark
                                      ? 'bg-white/[0.06] border-white/10'
                                      : 'bg-slate-200 border-slate-300'
                                  }`}
                                >
                                  ✏️
                                </button>
                              )}
                            </div>
                            <span
                              className="text-[10px] font-bold shrink-0"
                              style={{ color: am.cl }}
                            >
                              {am.lb}
                            </span>
                          </div>

                          <div
                            className={`flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono tabular-nums ${mutedText}`}
                          >
                            <div className="flex flex-wrap items-center gap-2">
                              <span>
                                {fmtHM(l.ts)} · 📱 {l.dev || 'Cihaz'}
                                {l.detail ? ` · ${l.detail}` : ''}
                              </span>
                              {(l.durSec ?? 0) > 0 && (
                                <span className="px-2 py-0.5 rounded-full font-bold bg-purple-400/15 text-purple-400">
                                  ⏱ {fmtStay(l.durSec)}
                                </span>
                              )}
                            </div>
                            {g && g.lat && g.lng && (
                              <a
                                href={`https://maps.google.com/?q=${g.lat},${g.lng}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="px-2 py-0.5 rounded-full font-bold bg-sky-400/15 text-sky-400"
                              >
                                🗺️ {gLbl}
                              </a>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ))}

                {!confirmClear ? (
                  <button
                    type="button"
                    onClick={() => setConfirmClear(true)}
                    className="w-full py-2.5 rounded-2xl text-xs font-bold border border-rose-500/30 bg-rose-500/8 text-rose-400 cursor-pointer"
                  >
                    Giriş Kayıtlarını Temizle
                  </button>
                ) : (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={clearAll}
                      className="flex-1 py-2.5 rounded-2xl text-xs font-extrabold bg-rose-500 text-white cursor-pointer"
                    >
                      Evet, Giriş Kayıtlarını Sil
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClear(false)}
                      className={`px-4 py-2.5 rounded-2xl text-xs font-bold border cursor-pointer ${borderCls}`}
                    >
                      Vazgeç
                    </button>
                  </div>
                )}
              </>
            ) : (
              <p className={`text-center text-xs py-10 ${mutedText}`}>
                Bu filtrede giriş kaydı bulunmuyor.
              </p>
            )
          ) : filteredOps.length ? (
            <>
              {groupByDay(filteredOps).map((grp) => (
                <div key={grp.k} className="space-y-2">
                  <div
                    className={`flex items-center gap-2 text-[10px] font-extrabold uppercase tracking-wider ${mutedText}`}
                  >
                    <span>{grp.lbl}</span>
                    <span className="opacity-60">({grp.items.length})</span>
                    <div className={`flex-1 h-px ${isDark ? 'bg-white/10' : 'bg-slate-900/10'}`} />
                  </div>
                  {grp.items.map((o) => {
                    const om = opMeta(o.kind);
                    const rm = roleMeta(o.role);
                    return (
                      <div
                        key={o._id || o.ts}
                        className={`rounded-2xl border p-3 space-y-1.5 ${subCls} ${borderCls}`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className="px-2 py-0.5 rounded-full text-[10px] font-extrabold"
                            style={{ backgroundColor: om.bg, color: om.cl }}
                          >
                            {om.ic} {o.summary || 'İşlem'}
                          </span>
                          <div className="flex items-center gap-1 shrink-0">
                            <span className="text-[10px] font-bold" style={{ color: rm.cl }}>
                              {rm.ic} {whoName(o.tag, o.role)}
                            </span>
                            {o.tag && (
                              <button
                                type="button"
                                onClick={() => startRename(o.tag)}
                                title="Cihaza isim ver"
                                className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] border cursor-pointer ${
                                  isDark
                                    ? 'bg-white/[0.06] border-white/10'
                                    : 'bg-slate-200 border-slate-300'
                                }`}
                              >
                                ✏️
                              </button>
                            )}
                          </div>
                        </div>
                        <div
                          className={`flex items-center justify-between gap-2 text-[10px] font-mono tabular-nums ${mutedText}`}
                        >
                          <span className="truncate">{o.detail || '—'}</span>
                          <span className="shrink-0">
                            {fmtHM(o.ts)} · 📱 {o.dev || 'Cihaz'}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ))}

              {!confirmClear ? (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="w-full py-2.5 rounded-2xl text-xs font-bold border border-rose-500/30 bg-rose-500/8 text-rose-400 cursor-pointer"
                >
                  İşlem Geçmişini Temizle
                </button>
              ) : (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={clearAll}
                    className="flex-1 py-2.5 rounded-2xl text-xs font-extrabold bg-rose-500 text-white cursor-pointer"
                  >
                    Evet, İşlem Geçmişini Sil
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className={`px-4 py-2.5 rounded-2xl text-xs font-bold border cursor-pointer ${borderCls}`}
                  >
                    Vazgeç
                  </button>
                </div>
              )}
            </>
          ) : (
            <p className={`text-center text-xs py-10 ${mutedText}`}>
              Henüz kaydedilmiş kuyu, silobas veya duruş işlemi yok.
            </p>
          )}
        </div>
      </div>
    </div>
  );
};
