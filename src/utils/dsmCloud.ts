import { AccessLogGps, LiveTimerState, MaintSettings, ProjectPhoto, SantralSettings } from '../types/dsm';

export const FB_DB_URL = 'https://dsm-aydin-default-rtdb.firebaseio.com/dsm.json';
export const PH_URL = 'https://dsm-aydin-default-rtdb.firebaseio.com/dsm_photos';
export const LIVE_URL = 'https://dsm-aydin-default-rtdb.firebaseio.com/dsm_live_timer.json';
export const PUSH_URL = 'https://dsm-push.sercan-25061.workers.dev';
export const SUBS_URL = 'https://dsm-aydin-default-rtdb.firebaseio.com/dsm_push_subs';
export const PRES_URL = 'https://dsm-aydin-default-rtdb.firebaseio.com/dsm_presence';
export const VAPID_PUB =
  import.meta.env.VITE_VAPID_PUBLIC_KEY ||
  'BBt65xKv_2Z-FOEJykiq2aDsLei7O-P9ibxv6RwTmUEyuXzd3USwR6vCkaUzWxk5ICUkuH5jonwadR-UQf2JgN8';
export const FB_API_KEY =
  import.meta.env.VITE_FIREBASE_API_KEY || 'AIzaSyCmJQUQj0eStf-Y-AlFcBrD6J_5Lf5Y6f0';

export const DSM_DEV_ID: string = (() => {
  try {
    let d = localStorage.getItem('dsm_device_id');
    if (!d) {
      d = `dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
      localStorage.setItem('dsm_device_id', d);
    }
    return d;
  } catch {
    return 'dev_tmp';
  }
})();

export const DEV_TAG: string = String(
  (Array.from(DSM_DEV_ID).reduce((a, c) => (a * 31 + c.charCodeAt(0)) & 65535, 7) % 89) + 10
);

interface DsmWindowExt extends Window {
  _dsmGpsCache?: AccessLogGps;
  _dsmLastLive?: LiveTimerState | null;
  _dsmOpenTs?: number;
  _dsmLtIv?: number;
  _dsmPB?: number;
  _dsmPP?: number;
}

export const dsmWin = (): DsmWindowExt => window as unknown as DsmWindowExt;

export async function getFbIdToken(): Promise<string | null> {
  try {
    const raw = localStorage.getItem('dsm_fb_auth');
    if (!raw) return null;
    const a = JSON.parse(raw) as {
      idToken?: string;
      refreshToken?: string;
      exp?: number;
      email?: string;
    };
    if (!a || !a.refreshToken) return null;
    if (a.idToken && a.exp && Date.now() < a.exp) return a.idToken;
    const r = await fetch(`https://securetoken.googleapis.com/v1/token?key=${FB_API_KEY}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `grant_type=refresh_token&refresh_token=${encodeURIComponent(a.refreshToken)}`,
    });
    if (!r.ok) return null;
    const d = (await r.json()) as {
      id_token?: string;
      refresh_token?: string;
      expires_in?: string | number;
    };
    if (!d.id_token) return null;
    const next = {
      idToken: d.id_token,
      refreshToken: d.refresh_token || a.refreshToken,
      exp: Date.now() + (Number(d.expires_in) || 3600) * 1000 - 60000,
      email: a.email || '',
    };
    try {
      localStorage.setItem('dsm_fb_auth', JSON.stringify(next));
    } catch {
      // ignore
    }
    return next.idToken;
  } catch {
    return null;
  }
}

export function urlB64ToU8(b: string): Uint8Array<ArrayBuffer> {
  const p = '='.repeat((4 - (b.length % 4)) % 4);
  const s = (b + p).replace(/-/g, '+').replace(/_/g, '/');
  const r = atob(s);
  const buf = new ArrayBuffer(r.length);
  const a = new Uint8Array(buf);
  for (let i = 0; i < r.length; i++) a[i] = r.charCodeAt(i);
  return a;
}

export async function subscribeWebPush(ntf?: (msg: string) => void): Promise<boolean> {
  try {
    if (
      typeof Notification === 'undefined' ||
      !('serviceWorker' in navigator) ||
      !('PushManager' in window)
    ) {
      ntf?.('Bu tarayıcıda bildirim için uygulamayı Ana Ekrana Ekleyin');
      return false;
    }
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') {
      ntf?.('Bildirim izni verilmedi');
      return false;
    }
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlB64ToU8(VAPID_PUB),
      });
    }
    const js = sub.toJSON();
    let sid = localStorage.getItem('dsm_push_sub_id');
    if (!sid) {
      sid = `d_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
      try {
        localStorage.setItem('dsm_push_sub_id', sid);
      } catch {
        // ignore
      }
    }
    const isAdminFlag = (() => {
      try {
        const a = JSON.parse(localStorage.getItem('dsm_fb_auth') || 'null') as {
          email?: string;
        } | null;
        return Boolean(a && a.email && a.email.toLowerCase() !== 'operator@dsm.aydin');
      } catch {
        return false;
      }
    })();
    const r = await fetch(`${SUBS_URL}/${encodeURIComponent(sid)}.json`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        endpoint: js.endpoint,
        keys: js.keys,
        isAdmin: isAdminFlag,
        devTag: DEV_TAG,
        updatedAt: Date.now(),
      }),
    });
    if (!r.ok) throw new Error('Kayıt hatası');
    try {
      localStorage.setItem('dsm_push_subscribed', '1');
    } catch {
      // ignore
    }
    ntf?.('Kilit ekranı bildirimleri açıldı');
    return true;
  } catch {
    ntf?.("Bildirim açılamadı (iPhone'da Ana Ekrana Ekli olmalı)");
    return false;
  }
}

export async function sendPushAlert(
  title: string,
  body: string,
  tag?: string,
  ntf?: (msg: string) => void
): Promise<void> {
  try {
    const tok = await getFbIdToken();
    if (!tok) return;
    const res = await fetch(PUSH_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tok}`,
      },
      body: JSON.stringify({ title, body, url: './', tag: tag || 'dsm-live' }),
    });
    if (ntf && res.ok) {
      const j = (await res.json().catch(() => null)) as { sent?: number } | null;
      if (j && (j.sent || 0) > 0) ntf(`Bildirim ${j.sent} cihaza gönderildi`);
    }
  } catch {
    // ignore
  }
}

export function getDsmGps(): Promise<AccessLogGps | null> {
  return new Promise((res) => {
    try {
      const c = dsmWin()._dsmGpsCache;
      if (c && c.ts && Date.now() - c.ts < 300000) {
        res(c);
        return;
      }
      if (!navigator.geolocation) {
        res(null);
        return;
      }
      let done = false;
      const tm = window.setTimeout(() => {
        if (!done) {
          done = true;
          res(null);
        }
      }, 3500);
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          if (done) return;
          done = true;
          window.clearTimeout(tm);
          const g: AccessLogGps = {
            ts: Date.now(),
            lat: Number(pos.coords.latitude.toFixed(5)),
            lng: Number(pos.coords.longitude.toFixed(5)),
            acc: Math.round(pos.coords.accuracy || 0),
          };
          dsmWin()._dsmGpsCache = g;
          res(g);
        },
        () => {
          if (!done) {
            done = true;
            window.clearTimeout(tm);
            res(null);
          }
        },
        { enableHighAccuracy: true, timeout: 3200, maximumAge: 180000 }
      );
    } catch {
      res(null);
    }
  });
}

export function dsmRoleNow(): string {
  try {
    const a = JSON.parse(localStorage.getItem('dsm_fb_auth') || 'null') as {
      email?: string;
    } | null;
    if (!a || !a.email) return 'viewer';
    return a.email.toLowerCase() === 'operator@dsm.aydin' ? 'operator' : 'admin';
  } catch {
    return 'viewer';
  }
}

export function dsmDevLabel(): string {
  const ua = navigator.userAgent || '';
  if (/iPhone/i.test(ua)) return 'iPhone';
  if (/iPad/i.test(ua)) return 'iPad';
  if (/Android/i.test(ua)) return 'Android';
  if (/Macintosh|Mac OS/i.test(ua)) return 'Mac';
  if (/Windows/i.test(ua)) return 'Windows';
  return 'Cihaz';
}

export function logDsmAccess(
  role: string,
  action: string,
  detail = '',
  useBeacon = false,
  durSec = 0
): void {
  try {
    const u = `${PRES_URL}/_logs.json`;
    const send = (g: AccessLogGps | null) => {
      const payload = {
        ts: Date.now(),
        tag: DEV_TAG,
        devId: DSM_DEV_ID,
        role: role || 'viewer',
        action: action || 'open',
        dev: dsmDevLabel(),
        detail: detail || '',
        ...(durSec > 0 ? { durSec: Math.round(durSec) } : {}),
        gps: g ? { lat: g.lat, lng: g.lng, acc: g.acc || 0 } : null,
      };
      fetch(u, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        keepalive: Boolean(useBeacon),
      }).catch(() => {});
    };
    if (useBeacon) {
      send(dsmWin()._dsmGpsCache || null);
      return;
    }
    getDsmGps().then((g) => send(g));
  } catch {
    // ignore
  }
}

export function logDsmOp(kind: string, summary: string, detail = ''): void {
  try {
    const u = `${PRES_URL}/_ops.json`;
    const payload = {
      ts: Date.now(),
      tag: DEV_TAG,
      role: dsmRoleNow(),
      dev: dsmDevLabel(),
      kind: kind || 'op',
      summary: summary || '',
      detail: detail || '',
    };
    fetch(u, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      keepalive: true,
    }).catch(() => {});
  } catch {
    // ignore
  }
}

export function sendAdminTg(text: string, useBeacon = false): void {
  try {
    const u = `${PUSH_URL}/admin-alert`;
    const fmtG = (g: AccessLogGps | null | undefined) => {
      if (!g) return '';
      const a = g.acc || 0;
      const lbl =
        a > 0 && a <= 150
          ? `Tam GPS · ±${a}m`
          : a > 150
            ? `Yaklaşık · ±${(a / 1000).toFixed(1).replace('.', ',')}km`
            : 'GPS';
      return `\n🗺️ ${lbl}: ${g.lat}, ${g.lng}\nhttps://maps.google.com/?q=${g.lat},${g.lng}`;
    };
    if (useBeacon && navigator.sendBeacon) {
      const g = dsmWin()._dsmGpsCache;
      const p = JSON.stringify({ text: text + fmtG(g) });
      navigator.sendBeacon(u, new Blob([p], { type: 'text/plain' }));
      return;
    }
    getDsmGps().then((g) => {
      const p = JSON.stringify({ text: text + fmtG(g) });
      fetch(u, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain' },
        body: p,
        keepalive: true,
      }).catch(() => {});
    });
  } catch {
    // ignore
  }
}

export function nowHM(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function checkMaintPush(g?: MaintSettings, s?: SantralSettings): void {
  try {
    if (g && g.interval > 0 && g.current - g.last >= g.interval) {
      const k = `dsm_mp_gen_${g.last}_${g.interval}`;
      if (!localStorage.getItem(k)) {
        localStorage.setItem(k, '1');
        sendPushAlert(
          '🔧 Jeneratör Bakım Zamanı!',
          `Jeneratör ${g.current} saat oldu (Son bakım: ${g.last}h · Aralık: ${g.interval}h)`,
          'dsm-maint-gen'
        );
      }
    }
    if (s && s.interval > 0 && s.current - s.last >= s.interval) {
      const k = `dsm_mp_san_${s.last}_${s.interval}`;
      if (!localStorage.getItem(k)) {
        localStorage.setItem(k, '1');
        sendPushAlert(
          '🔧 Santral Bakım Zamanı!',
          `Santral ${s.current} saat oldu (Son bakım: ${s.last}h · Aralık: ${s.interval}h)`,
          'dsm-maint-san'
        );
      }
    }
  } catch {
    // ignore
  }
}

export async function pushLiveTimer(data: LiveTimerState): Promise<void> {
  try {
    const tok = await getFbIdToken();
    if (!tok) return;
    await fetch(`${LIVE_URL}?auth=${encodeURIComponent(tok)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
  } catch {
    // ignore
  }
}

export function pumpSig(m?: MaintSettings): string {
  return `${m?.pumpRateMode || 'kg'}|${m?.kgPerMin || 68}|${m?.literPerMin || ''}|${m?.rpm || 40}|${m?.bladeCount || 6}|${m?.injectionDownPct ?? 50}`;
}

export async function syncPh(pid: number, arr: ProjectPhoto[]): Promise<void> {
  try {
    const tok = await getFbIdToken();
    if (!tok) return;
    const u = `${PH_URL}/${encodeURIComponent(String(pid))}.json?auth=${encodeURIComponent(tok)}`;
    await fetch(
      u,
      arr && arr.length
        ? { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(arr) }
        : { method: 'DELETE' }
    );
  } catch {
    // ignore
  }
}

// Audio, Haptics, Voice & Formatting Helpers for Live Timer & Weather
let _dsmAc: AudioContext | null = null;

export function dsmAudio(): AudioContext | null {
  try {
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    if (!_dsmAc) _dsmAc = new Ctor();
    if (_dsmAc.state === 'suspended') _dsmAc.resume().catch(() => {});
    return _dsmAc;
  } catch {
    return null;
  }
}

export function dsmBeep(
  seq: Array<[number, number, number?, number?]>,
  enabled: boolean
): void {
  if (!enabled) return;
  try {
    const ac = dsmAudio();
    if (!ac) return;
    const t = ac.currentTime;
    seq.forEach(([freq, dur, delay, vol]) => {
      const o = ac.createOscillator();
      const g = ac.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(freq, t + (delay || 0));
      g.gain.setValueAtTime(vol || 0.18, t + (delay || 0));
      g.gain.exponentialRampToValueAtTime(0.001, t + (delay || 0) + dur);
      o.connect(g);
      g.connect(ac.destination);
      o.start(t + (delay || 0));
      o.stop(t + (delay || 0) + dur + 0.02);
    });
  } catch {
    // ignore
  }
}

export function dsmVib(pat: number | number[], enabled: boolean): void {
  if (!enabled) return;
  try {
    if (navigator.vibrate) navigator.vibrate(pat);
  } catch {
    // ignore
  }
}

export function dsmSpeak(txt: string, en: boolean): void {
  if (!en) return;
  try {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const ss = window.speechSynthesis;
    ss.cancel();
    const u = new SpeechSynthesisUtterance(String(txt));
    u.lang = 'tr-TR';
    u.rate = 1.02;
    u.pitch = 1;
    const vs = ss.getVoices ? ss.getVoices() : [];
    const tr = vs.find((v) => v.lang && v.lang.toLowerCase().startsWith('tr'));
    if (tr) u.voice = tr;
    ss.speak(u);
  } catch {
    // ignore
  }
}

export function fmtSpdTr(v: number | null | undefined): string {
  return v !== null && v !== undefined
    ? String(Number(v).toFixed(1)).replace('.', ', ').replace(', 0', '')
    : '';
}

export function fmtMMSS(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

export function wxIcon(code: number): string {
  if (code === 0) return '☀️';
  if (code <= 3) return '⛅';
  if (code <= 48) return '🌫️';
  if (code <= 67) return '🌧️';
  if (code <= 77) return '❄️';
  if (code <= 82) return '🌦️';
  return '⛈️';
}
