import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DailyRecord,
  DegisimRecord,
  DegisimType,
  DowntimeLog,
  DowntimeReason,
  LiveTimerState,
  MaintHistoryItem,
  MaintSettings,
  PhotosMap,
  Project,
  ProjectPhoto,
  SantralSettings,
  SyncStatus,
  ThemeMode,
  TimerLogEntry,
  UserRole,
} from '../types/dsm';
import {
  checkMaintPush,
  DEV_TAG,
  DSM_DEV_ID,
  dsmWin,
  FB_API_KEY,
  FB_DB_URL,
  getFbIdToken,
  LIVE_URL,
  logDsmOp,
  PH_URL,
  PRES_URL,
  syncPh,
} from '../utils/dsmCloud';
import {
  calcDaysBetweenDates,
  getFirstRecordDate,
  getLastDegisim,
  getLocalTodayStr,
  getWellsBetween,
  getWellsUpToDate,
  round1,
  roundHours,
  wellsToHours,
} from '../utils/dsmMath';
import { downloadBlob } from '../utils/pdfExport';

function readLS<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed === null || parsed === undefined ? fallback : (parsed as T);
  } catch {
    return fallback;
  }
}

function toSafeList<T>(val: unknown): T[] {
  if (Array.isArray(val)) return val.filter(Boolean) as T[];
  if (val && typeof val === 'object') return Object.values(val).filter(Boolean) as T[];
  return [];
}

function normalizeProjects(val: unknown): Project[] {
  return toSafeList<Partial<Project>>(val).map((p, idx) => {
    const cpw = Number(p.cementPerWell) || 0;
    const wc = Number(p.wellCount) || 0;
    return {
      id: Number(p.id) || Date.now() + idx,
      company: String(p.company || 'Adsız Proje'),
      ...(p.name ? { name: String(p.name) } : {}),
      ...(p.location ? { location: String(p.location) } : {}),
      ...(p.city ? { city: String(p.city).trim() } : {}),
      ...(p.district ? { district: String(p.district).trim() } : {}),
      ...(p.neighborhood ? { neighborhood: String(p.neighborhood).trim() } : {}),
      ...(p.ada ? { ada: String(p.ada).trim() } : {}),
      ...(p.parsel ? { parsel: String(p.parsel).trim() } : {}),
      date: String(p.date || getLocalTodayStr()),
      cementPerWell: cpw,
      wellCount: wc,
      totalCement: Number(p.totalCement) || cpw * wc,
      scRatio: p.scRatio ? String(p.scRatio) : '',
      diameter: p.diameter ? String(p.diameter) : '',
      depth: p.depth ? String(p.depth) : '',
      ...(p.wellNotes && typeof p.wellNotes === 'object' ? { wellNotes: p.wellNotes } : {}),
      createdAt: p.createdAt,
    };
  });
}

function normalizeRecords(val: unknown): DailyRecord[] {
  return toSafeList<Partial<DailyRecord>>(val).map((r, idx) => {
    const cleanOp = r.operator ? String(r.operator).trim() : '';
    return {
      id: Number(r.id) || Date.now() + idx,
      projectId: Number(r.projectId) || 0,
      wells: r.wells !== null && r.wells !== undefined ? Number(r.wells) || 0 : null,
      wellsDate: r.wellsDate ? String(r.wellsDate) : null,
      siloCement:
        r.siloCement !== null && r.siloCement !== undefined ? Number(r.siloCement) || 0 : null,
      siloDate: r.siloDate ? String(r.siloDate) : null,
      ...(cleanOp ? { operator: cleanOp } : {}),
      ...(r.addedBy ? { addedBy: String(r.addedBy) } : {}),
      date: String(r.date || r.wellsDate || r.siloDate || getLocalTodayStr()),
    };
  });
}

function normalizeDowntimeLogs(val: unknown): DowntimeLog[] {
  const validReasons = new Set<DowntimeReason>([
    'cement',
    'breakdown',
    'pump_fault',
    'drill_weld',
    'gen_maint',
    'gen_fault',
    'plant_fault',
    'plant_maint',
    'site',
    'weather',
    'other',
  ]);
  return toSafeList<Partial<DowntimeLog>>(val)
    .filter((d) => Boolean(d && d.date))
    .map((d, idx) => {
      const reason =
        d.reason && validReasons.has(d.reason as DowntimeReason)
          ? (d.reason as DowntimeReason)
          : 'other';
      const pid = Number(d.projectId);
      const hrs = Number(d.hours);
      const cleanHours =
        Number.isFinite(hrs) && hrs > 0 ? Math.min(24, Math.round(hrs * 10) / 10) : undefined;
      return {
        id: Number(d.id) || Date.now() + idx,
        date: String(d.date),
        reason,
        ...(cleanHours !== undefined ? { hours: cleanHours } : {}),
        ...(d.note ? { note: String(d.note).trim() } : {}),
        ...(pid > 0 ? { projectId: pid } : {}),
      };
    });
}

export interface AuthResult {
  ok: boolean;
  error?: string;
}

export interface DsmStore {
  projects: Project[];
  dailyRecords: DailyRecord[];
  downtimeLogs: DowntimeLog[];
  degisimRecords: DegisimRecord[];
  maintSettings: MaintSettings;
  santralSettings: SantralSettings;
  maintHistory: MaintHistoryItem[];
  timerLogs: TimerLogEntry[];
  photos: PhotosMap;
  activeProject: Project | null;
  selectedActiveProjectId: number | null;
  setSelectedActiveProjectId: (id: number | null) => void;
  theme: ThemeMode;
  toggleTheme: () => void;
  setTheme: (mode: ThemeMode) => void;
  isAdmin: boolean;
  isOperator: boolean;
  canEnterData: boolean;
  userRole: UserRole;
  adminEmail: string;
  loginWithEmail: (email: string, password: string) => Promise<AuthResult>;
  loginWithOperatorPin: (pin: string) => Promise<AuthResult>;
  loginWithPin: (emailOrPin: string, password?: string) => Promise<AuthResult>;
  loginWithFaceId: () => Promise<boolean>;
  logoutAdmin: () => void;
  hasFaceIdCred: boolean;
  toast: string | null;
  notify: (msg: string) => void;
  syncStatus: SyncStatus;
  syncError: string;
  pendingCount: number;
  isOffline: boolean;
  retrySync: () => void;
  liveTimer: LiveTimerState | null;
  setLiveTimer: (val: LiveTimerState | null) => void;
  onlineCount: number;
  addOrUpdateProject: (
    data: Omit<Project, 'id' | 'totalCement' | 'createdAt'>,
    editingId: number | null
  ) => void;
  deleteProject: (id: number) => void;
  addDailyRecord: (params: {
    projectId: number;
    wells: number;
    wellsDate: string | null;
    siloCement: number;
    siloDate: string | null;
    operator?: string;
    overwriteIds?: number[];
  }) => { duplicateIds: number[] } | { saved: true; addedHours: number; overwritten: boolean };
  updateDailyRecord: (
    id: number,
    data: {
      projectId: number;
      wells: number;
      wellsDate: string | null;
      siloCement: number;
      siloDate: string | null;
      operator?: string;
    }
  ) => void;
  deleteDailyRecord: (id: number) => void;
  saveDowntimeLog: (entry: {
    date: string;
    reason: DowntimeReason;
    hours?: number;
    note?: string;
    projectId?: number;
  }) => void;
  deleteDowntimeLog: (dateOrId: string | number) => void;
  updateMaintSettings: (next: Partial<MaintSettings>) => void;
  updateSantralSettings: (next: Partial<SantralSettings>) => void;
  completeMaintenance: (type: 'jenerator' | 'santral') => void;
  addDegisimRecord: (type: DegisimType, date: string, kece: string) => void;
  deleteDegisimRecord: (id: number) => void;
  addProjectPhotos: (pid: number, files: FileList) => void;
  deleteProjectPhoto: (pid: number, index: number) => void;
  saveWellNote: (pid: number, wellNo: number, noteTxt: string, isIssue: boolean) => void;
  upsertTimerLog: (entry: Partial<TimerLogEntry> & { id: number }) => void;
  deleteTimerLog: (id: number) => void;
  clearTimerLogs: () => void;
  exportBackup: () => void;
  importBackup: (file: File) => void;
}

export function useDsmStore(): DsmStore {
  const [projects, setProjects] = useState<Project[]>(() =>
    normalizeProjects(readLS<unknown>('dsm_projects', []))
  );
  const [dailyRecords, setDailyRecords] = useState<DailyRecord[]>(() =>
    normalizeRecords(readLS<unknown>('dsm_records', []))
  );
  const [downtimeLogs, setDowntimeLogs] = useState<DowntimeLog[]>(() =>
    normalizeDowntimeLogs(readLS<unknown>('dsm_downtime', []))
  );
  const [degisimRecords, setDegisimRecords] = useState<DegisimRecord[]>(() =>
    toSafeList<DegisimRecord>(readLS<unknown>('dsm_degisim', []))
  );
  const [maintSettings, setMaintSettings] = useState<MaintSettings>(() => {
    const saved = readLS<Partial<MaintSettings>>('dsm_maint', {});
    const literVal = Number(saved?.literPerMin);
    const rpmVal = Number(saved?.rpm);
    const bladeVal = Number(saved?.bladeCount);
    const downVal = saved?.injectionDownPct;
    return {
      current: Number(saved?.current) || 0,
      last: Number(saved?.last) || 0,
      interval: Number(saved?.interval) || 200,
      kgPerMin: Number(saved?.kgPerMin) || 68,
      pumpRateMode: saved?.pumpRateMode === 'liter' ? 'liter' : 'kg',
      ...(literVal > 0 ? { literPerMin: literVal } : {}),
      ...(rpmVal > 0 ? { rpm: rpmVal } : {}),
      ...(bladeVal > 0 ? { bladeCount: Math.round(bladeVal) } : {}),
      ...(typeof downVal === 'number' && Number.isFinite(downVal) && downVal >= 0 && downVal <= 100
        ? { injectionDownPct: Math.round(downVal) }
        : {}),
      ...(saved?.workStart ? { workStart: String(saved.workStart) } : {}),
      ...(saved?.lunchStart ? { lunchStart: String(saved.lunchStart) } : {}),
      ...(saved?.lunchEnd ? { lunchEnd: String(saved.lunchEnd) } : {}),
      ...(saved?.workEnd ? { workEnd: String(saved.workEnd) } : {}),
      ...(saved?.workSunday !== undefined ? { workSunday: Boolean(saved.workSunday) } : {}),
    };
  });
  const [santralSettings, setSantralSettings] = useState<SantralSettings>(() => {
    const saved = readLS<Partial<SantralSettings>>('dsm_santral', {});
    return {
      current: Number(saved?.current) || 0,
      last: Number(saved?.last) || 0,
      interval: Number(saved?.interval) || 200,
    };
  });
  const [maintHistory, setMaintHistory] = useState<MaintHistoryItem[]>(() =>
    toSafeList<MaintHistoryItem>(readLS<unknown>('dsm_mhist', []))
  );
  const [timerLogs, setTimerLogs] = useState<TimerLogEntry[]>(() =>
    toSafeList<TimerLogEntry>(readLS<unknown>('dsm_timer_logs', []))
  );
  const [photos, setPhotos] = useState<PhotosMap>(() => {
    const raw = readLS<unknown>('dsm_photos', {});
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as PhotosMap) : {};
  });

  const [selectedActiveProjectId, setSelectedActiveProjectIdState] = useState<number | null>(() => {
    const raw = localStorage.getItem('dsm_active_proj');
    const parsed = raw ? parseInt(raw, 10) : NaN;
    return Number.isFinite(parsed) ? parsed : null;
  });

  const [theme, setThemeState] = useState<ThemeMode>(() => {
    const saved = localStorage.getItem('dsm_theme');
    return saved === 'light' || saved === 'dark' ? saved : 'dark';
  });

  const [isLoggedIn, setIsLoggedIn] = useState<boolean>(() => {
    try {
      const a = JSON.parse(localStorage.getItem('dsm_fb_auth') || 'null') as {
        refreshToken?: string;
      } | null;
      return Boolean(a && a.refreshToken);
    } catch {
      return false;
    }
  });
  const [adminEmail, setAdminEmail] = useState<string>(() => {
    try {
      const a = JSON.parse(localStorage.getItem('dsm_fb_auth') || 'null') as {
        email?: string;
      } | null;
      return a?.email || '';
    } catch {
      return '';
    }
  });

  const [toast, setToast] = useState<string | null>(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>(() => {
    try {
      return localStorage.getItem('dsm_dirty_sync') === '1' ? 'pending' : 'synced';
    } catch {
      return 'synced';
    }
  });
  const [syncError, setSyncError] = useState<string>('');
  const [pendingCount, setPendingCount] = useState<number>(() => {
    try {
      const n = Number(localStorage.getItem('dsm_pending_cnt') || 0);
      return n > 0 ? n : localStorage.getItem('dsm_dirty_sync') === '1' ? 1 : 0;
    } catch {
      return 0;
    }
  });
  const [isOffline, setIsOffline] = useState<boolean>(
    () => typeof navigator !== 'undefined' && !navigator.onLine
  );
  const [liveTimer, setLiveTimerState] = useState<LiveTimerState | null>(null);
  const [onlineCount, setOnlineCount] = useState<number>(1);

  const pendRef = useRef<number>(0);
  const toastTimerRef = useRef<number | null>(null);
  const lastNormalizedRef = useRef<string | null>(null);
  const saveSeqRef = useRef<number>(0);
  const inFlightPutRef = useRef<boolean>(false);
  const lastUpdatedAtRef = useRef<number>(
    (() => {
      try {
        const raw = Number(localStorage.getItem('dsm_updated_at'));
        return Number.isFinite(raw) && raw > 0 ? raw : 0;
      } catch {
        return 0;
      }
    })()
  );

  const stateRef = useRef({
    projects,
    dailyRecords,
    downtimeLogs,
    degisimRecords,
    maintSettings,
    santralSettings,
    maintHistory,
    timerLogs,
  });
  stateRef.current = {
    projects,
    dailyRecords,
    downtimeLogs,
    degisimRecords,
    maintSettings,
    santralSettings,
    maintHistory,
    timerLogs,
  };

  const notify = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2800);
  }, []);

  const setLiveTimer = useCallback((val: LiveTimerState | null) => {
    dsmWin()._dsmLastLive = val;
    setLiveTimerState(val);
  }, []);

  // Theme application
  const applyThemeDom = useCallback((mode: ThemeMode) => {
    if (mode === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
    localStorage.setItem('dsm_theme', mode);
    const meta = document.getElementById('meta-theme-color');
    if (meta) meta.setAttribute('content', mode === 'dark' ? '#070812' : '#F3F5FA');
  }, []);

  useEffect(() => {
    applyThemeDom(theme);
  }, [theme, applyThemeDom]);

  // Live timer polling, Presence heartbeat, Cloud photo fetch
  useEffect(() => {
    let active = true;

    const pullLt = () => {
      fetch(LIVE_URL, { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (!active) return;
          const next = d && typeof d === 'object' ? (d as LiveTimerState) : null;
          dsmWin()._dsmLastLive = next;
          setLiveTimerState(next);
        })
        .catch(() => {});
    };
    pullLt();
    const ltIv = window.setInterval(pullLt, 4000);

    const beat = () => {
      const role = (() => {
        try {
          const a = JSON.parse(localStorage.getItem('dsm_fb_auth') || 'null') as {
            email?: string;
          } | null;
          if (!a || !a.email) return 'viewer';
          return a.email.toLowerCase() === 'operator@dsm.aydin' ? 'operator' : 'admin';
        } catch {
          return 'viewer';
        }
      })();
      fetch(`${PRES_URL}/${encodeURIComponent(DSM_DEV_ID)}.json`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ts: Date.now(), tag: DEV_TAG, role }),
      }).catch(() => {});
    };

    const pullP = () => {
      fetch(`${PRES_URL}.json`, { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (!active || !d || typeof d !== 'object') return;
          const now = Date.now();
          const c = Object.values(d as Record<string, { ts?: number }>).filter(
            (v) => v && typeof v.ts === 'number' && now - v.ts < 65000
          ).length;
          setOnlineCount(Math.max(1, c));
        })
        .catch(() => {});
    };
    beat();
    pullP();
    const bIv = window.setInterval(beat, 25000);
    const pIv = window.setInterval(pullP, 15000);

    const onPageHide = () => {
      try {
        fetch(`${PRES_URL}/${encodeURIComponent(DSM_DEV_ID)}.json`, {
          method: 'DELETE',
          keepalive: true,
        });
      } catch {
        // ignore
      }
    };
    window.addEventListener('pagehide', onPageHide);

    fetch(`${PH_URL}.json`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!active || !d || typeof d !== 'object') return;
        const norm: PhotosMap = {};
        Object.keys(d as Record<string, unknown>).forEach((k2) => {
          const v = (d as Record<string, unknown>)[k2];
          const arr = Array.isArray(v)
            ? (v.filter(Boolean) as ProjectPhoto[])
            : v && typeof v === 'object'
              ? (Object.values(v).filter(Boolean) as ProjectPhoto[])
              : [];
          if (arr.length) norm[Number(k2)] = arr;
        });
        setPhotos((prev) => {
          const next = { ...prev, ...norm };
          try {
            localStorage.setItem('dsm_photos', JSON.stringify(next));
          } catch {
            // ignore
          }
          return next;
        });
      })
      .catch(() => {});

    return () => {
      active = false;
      window.clearInterval(ltIv);
      window.clearInterval(bIv);
      window.clearInterval(pIv);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, []);

  const setTheme = useCallback(
    (mode: ThemeMode) => {
      setThemeState(mode);
      notify(mode === 'light' ? 'Gündüz (Saha) modu aktif' : 'Karanlık (Gece) modu aktif');
    },
    [notify]
  );

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => {
      const next: ThemeMode = prev === 'dark' ? 'light' : 'dark';
      notify(next === 'light' ? 'Gündüz (Saha) modu aktif' : 'Karanlık (Gece) modu aktif');
      return next;
    });
  }, [notify]);

  const setSelectedActiveProjectId = useCallback((id: number | null) => {
    setSelectedActiveProjectIdState(id);
    if (id) localStorage.setItem('dsm_active_proj', String(id));
    else localStorage.removeItem('dsm_active_proj');
  }, []);

  // Persist to localStorage & Firebase RTDB safely with Auth token & offline retry queue
  const persistSnapshot = useCallback(
    (snap: {
      projects: Project[];
      dailyRecords: DailyRecord[];
      downtimeLogs?: DowntimeLog[];
      degisimRecords: DegisimRecord[];
      maintSettings: MaintSettings;
      santralSettings: SantralSettings;
      maintHistory: MaintHistoryItem[];
      timerLogs?: TimerLogEntry[];
    }) => {
      const nextDowntime = snap.downtimeLogs ?? stateRef.current.downtimeLogs;
      const nextTimerLogs = snap.timerLogs ?? stateRef.current.timerLogs ?? [];
      const fullSnap = {
        projects: snap.projects,
        dailyRecords: snap.dailyRecords,
        downtimeLogs: nextDowntime,
        degisimRecords: snap.degisimRecords,
        maintSettings: snap.maintSettings,
        santralSettings: snap.santralSettings,
        maintHistory: snap.maintHistory,
        timerLogs: nextTimerLogs,
      };
      stateRef.current = fullSnap;

      const seq = ++saveSeqRef.current;
      const updatedAt = Math.max(Date.now(), lastUpdatedAtRef.current + 1);
      lastUpdatedAtRef.current = updatedAt;

      const normalizedCore = JSON.stringify({
        projects: fullSnap.projects,
        records: fullSnap.dailyRecords,
        downtime: fullSnap.downtimeLogs,
        degisim: fullSnap.degisimRecords,
        maint: fullSnap.maintSettings,
        santral: fullSnap.santralSettings,
        maintHistory: fullSnap.maintHistory,
        timerLogs: fullSnap.timerLogs,
      });
      lastNormalizedRef.current = normalizedCore;

      try {
        localStorage.setItem('dsm_projects', JSON.stringify(fullSnap.projects));
        localStorage.setItem('dsm_records', JSON.stringify(fullSnap.dailyRecords));
        localStorage.setItem('dsm_downtime', JSON.stringify(fullSnap.downtimeLogs));
        localStorage.setItem('dsm_degisim', JSON.stringify(fullSnap.degisimRecords));
        localStorage.setItem('dsm_maint', JSON.stringify(fullSnap.maintSettings));
        localStorage.setItem('dsm_santral', JSON.stringify(fullSnap.santralSettings));
        localStorage.setItem('dsm_mhist', JSON.stringify(fullSnap.maintHistory));
        localStorage.setItem('dsm_timer_logs', JSON.stringify(fullSnap.timerLogs));
        localStorage.setItem('dsm_updated_at', String(updatedAt));
        localStorage.setItem('dsm_dirty_sync', '1');
      } catch {
        // Storage quota ignored
      }

      const payload = JSON.stringify({
        projects: fullSnap.projects,
        records: fullSnap.dailyRecords,
        downtime: fullSnap.downtimeLogs,
        degisim: fullSnap.degisimRecords,
        maint: fullSnap.maintSettings,
        santral: fullSnap.santralSettings,
        maintHistory: fullSnap.maintHistory,
        timerLogs: fullSnap.timerLogs,
        updatedAt,
      });

      const payloadBytes =
        typeof TextEncoder !== 'undefined'
          ? new TextEncoder().encode(payload).length
          : payload.length * 2;

      inFlightPutRef.current = true;
      setSyncStatus((prev) => (prev === 'pending' ? 'pending' : 'syncing'));
      getFbIdToken()
        .then((tok) => {
          const url = tok ? `${FB_DB_URL}?auth=${encodeURIComponent(tok)}` : FB_DB_URL;
          return fetch(url, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: payload,
            ...(payloadBytes < 60000 ? { keepalive: true } : {}),
          });
        })
        .then((res) => {
          if (!res.ok) {
            throw new Error(res.status === 401 ? 'Yetki gerekli (giriş yapın)' : `HTTP ${res.status}`);
          }
          if (seq === saveSeqRef.current) {
            const flushed =
              pendRef.current ||
              Number(
                (() => {
                  try {
                    return localStorage.getItem('dsm_pending_cnt') || 0;
                  } catch {
                    return 0;
                  }
                })()
              );
            try {
              localStorage.removeItem('dsm_dirty_sync');
              localStorage.removeItem('dsm_pending_cnt');
            } catch {
              // ignore
            }
            pendRef.current = 0;
            setPendingCount(0);
            setSyncError('');
            setSyncStatus('synced');
            if (flushed > 0) notify(`✓ ${flushed} bekleyen kayıt buluta aktarıldı`);
          }
        })
        .catch((err) => {
          if (seq === saveSeqRef.current) {
            const nxt = (pendRef.current || 0) + 1;
            pendRef.current = nxt;
            setPendingCount(nxt);
            try {
              localStorage.setItem('dsm_pending_cnt', String(nxt));
            } catch {
              // ignore
            }
            setSyncError(err instanceof Error ? err.message : 'Bağlantı hatası');
            setSyncStatus('pending');
          }
        })
        .finally(() => {
          if (seq === saveSeqRef.current) {
            inFlightPutRef.current = false;
          }
        });
    },
    [notify]
  );

  useEffect(() => {
    pendRef.current = pendingCount;
  }, [pendingCount]);

  // Offline / online queue flush
  useEffect(() => {
    const onOn = () => {
      setIsOffline(false);
      let dirty = false;
      try {
        dirty =
          localStorage.getItem('dsm_dirty_sync') === '1' ||
          Number(localStorage.getItem('dsm_pending_cnt') || 0) > 0;
      } catch {
        // ignore
      }
      if (dirty && !inFlightPutRef.current) persistSnapshot(stateRef.current);
    };
    const onOff = () => {
      setIsOffline(true);
      notify('📡 İnternet kesildi — kayıtlar kuyrukta saklanacak');
    };
    window.addEventListener('online', onOn);
    window.addEventListener('offline', onOff);
    const iv = window.setInterval(() => {
      if (navigator.onLine && !inFlightPutRef.current) {
        let dirty = false;
        try {
          dirty =
            localStorage.getItem('dsm_dirty_sync') === '1' ||
            Number(localStorage.getItem('dsm_pending_cnt') || 0) > 0;
        } catch {
          // ignore
        }
        if (dirty) persistSnapshot(stateRef.current);
      }
    }, 12000);
    return () => {
      window.removeEventListener('online', onOn);
      window.removeEventListener('offline', onOff);
      window.clearInterval(iv);
    };
  }, [persistSnapshot, notify]);

  // Firebase RTDB polling
  useEffect(() => {
    let active = true;

    const hasPendingLocalSync = (): boolean => {
      try {
        return localStorage.getItem('dsm_dirty_sync') === '1';
      } catch {
        return false;
      }
    };

    const poll = () => {
      if (!active || inFlightPutRef.current) return;

      if (hasPendingLocalSync()) {
        persistSnapshot(stateRef.current);
        return;
      }

      const reqSeq = saveSeqRef.current;
      fetch(FB_DB_URL, { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (
            !active ||
            !data ||
            reqSeq !== saveSeqRef.current ||
            inFlightPutRef.current ||
            hasPendingLocalSync()
          ) {
            return;
          }

          const remoteUpdatedAt = Number(data.updatedAt) || 0;
          if (
            remoteUpdatedAt > 0 &&
            lastUpdatedAtRef.current > 0 &&
            remoteUpdatedAt < lastUpdatedAtRef.current
          ) {
            return;
          }

          const np: Project[] = normalizeProjects(data.projects);
          const nr: DailyRecord[] = normalizeRecords(data.records);
          const ndt: DowntimeLog[] =
            data.downtime !== undefined
              ? normalizeDowntimeLogs(data.downtime)
              : remoteUpdatedAt > 0
                ? []
                : stateRef.current.downtimeLogs;
          const nd: DegisimRecord[] = toSafeList<DegisimRecord>(data.degisim);
          const fbLiter = Number(data.maint?.literPerMin);
          const fbRpm = Number(data.maint?.rpm);
          const fbBlade = Number(data.maint?.bladeCount);
          const fbDown = data.maint?.injectionDownPct;
          const prevMaint = stateRef.current.maintSettings;
          const nm: MaintSettings = {
            current: Number(data.maint?.current) || 0,
            last: Number(data.maint?.last) || 0,
            interval: Number(data.maint?.interval) || 200,
            kgPerMin: Number(data.maint?.kgPerMin) || prevMaint.kgPerMin || 68,
            pumpRateMode:
              data.maint?.pumpRateMode === 'liter'
                ? 'liter'
                : data.maint?.pumpRateMode === 'kg'
                  ? 'kg'
                  : prevMaint.pumpRateMode || 'kg',
            ...(fbLiter > 0
              ? { literPerMin: fbLiter }
              : prevMaint.literPerMin
                ? { literPerMin: prevMaint.literPerMin }
                : {}),
            ...(fbRpm > 0 ? { rpm: fbRpm } : prevMaint.rpm ? { rpm: prevMaint.rpm } : {}),
            ...(fbBlade > 0
              ? { bladeCount: Math.round(fbBlade) }
              : prevMaint.bladeCount
                ? { bladeCount: prevMaint.bladeCount }
                : {}),
            ...(typeof fbDown === 'number' && Number.isFinite(fbDown) && fbDown >= 0 && fbDown <= 100
              ? { injectionDownPct: Math.round(fbDown) }
              : prevMaint.injectionDownPct !== undefined
                ? { injectionDownPct: prevMaint.injectionDownPct }
                : {}),
            ...(data.maint?.workStart
              ? { workStart: String(data.maint.workStart) }
              : prevMaint.workStart
                ? { workStart: prevMaint.workStart }
                : {}),
            ...(data.maint?.lunchStart
              ? { lunchStart: String(data.maint.lunchStart) }
              : prevMaint.lunchStart
                ? { lunchStart: prevMaint.lunchStart }
                : {}),
            ...(data.maint?.lunchEnd
              ? { lunchEnd: String(data.maint.lunchEnd) }
              : prevMaint.lunchEnd
                ? { lunchEnd: prevMaint.lunchEnd }
                : {}),
            ...(data.maint?.workEnd
              ? { workEnd: String(data.maint.workEnd) }
              : prevMaint.workEnd
                ? { workEnd: prevMaint.workEnd }
                : {}),
            ...(data.maint?.workSunday !== undefined
              ? { workSunday: Boolean(data.maint.workSunday) }
              : prevMaint.workSunday !== undefined
                ? { workSunday: Boolean(prevMaint.workSunday) }
                : {}),
          };
          const ns: SantralSettings = {
            current: Number(data.santral?.current) || 0,
            last: Number(data.santral?.last) || 0,
            interval: Number(data.santral?.interval) || 200,
          };
          const nh: MaintHistoryItem[] = toSafeList<MaintHistoryItem>(data.maintHistory);
          const ntl: TimerLogEntry[] =
            data.timerLogs !== undefined
              ? toSafeList<TimerLogEntry>(data.timerLogs)
              : stateRef.current.timerLogs || [];

          if (np.length === 0 && nr.length === 0 && stateRef.current.projects.length > 0) {
            persistSnapshot(stateRef.current);
            return;
          }

          const normalizedCore = JSON.stringify({
            projects: np,
            records: nr,
            downtime: ndt,
            degisim: nd,
            maint: nm,
            santral: ns,
            maintHistory: nh,
            timerLogs: ntl,
          });
          if (remoteUpdatedAt > lastUpdatedAtRef.current) {
            lastUpdatedAtRef.current = remoteUpdatedAt;
            try {
              localStorage.setItem('dsm_updated_at', String(remoteUpdatedAt));
            } catch {
              // ignore
            }
          }
          if (normalizedCore === lastNormalizedRef.current) return;
          lastNormalizedRef.current = normalizedCore;

          stateRef.current = {
            projects: np,
            dailyRecords: nr,
            downtimeLogs: ndt,
            degisimRecords: nd,
            maintSettings: nm,
            santralSettings: ns,
            maintHistory: nh,
            timerLogs: ntl,
          };

          setProjects(np);
          setDailyRecords(nr);
          setDowntimeLogs(ndt);
          setDegisimRecords(nd);
          setMaintSettings(nm);
          setSantralSettings(ns);
          setMaintHistory(nh);
          setTimerLogs(ntl);

          try {
            localStorage.setItem('dsm_projects', JSON.stringify(np));
            localStorage.setItem('dsm_records', JSON.stringify(nr));
            localStorage.setItem('dsm_downtime', JSON.stringify(ndt));
            localStorage.setItem('dsm_degisim', JSON.stringify(nd));
            localStorage.setItem('dsm_maint', JSON.stringify(nm));
            localStorage.setItem('dsm_santral', JSON.stringify(ns));
            localStorage.setItem('dsm_mhist', JSON.stringify(nh));
            localStorage.setItem('dsm_timer_logs', JSON.stringify(ntl));
          } catch {
            // ignore
          }
        })
        .catch(() => {
          // Offline or unreachable
        });
    };

    const handleResumeSync = () => {
      if (document.visibilityState === 'hidden') return;
      poll();
    };

    poll();
    const timer = window.setInterval(poll, 5000);
    window.addEventListener('online', poll);
    document.addEventListener('visibilitychange', handleResumeSync);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('online', poll);
      document.removeEventListener('visibilitychange', handleResumeSync);
    };
  }, [persistSnapshot]);

  const activeProject = useMemo(() => {
    if (!projects.length) return null;
    if (selectedActiveProjectId) {
      const found = projects.find((p) => p.id === selectedActiveProjectId);
      if (found) return found;
    }
    return projects[projects.length - 1];
  }, [projects, selectedActiveProjectId]);

  // Firebase Auth (Email/Password + Operator PIN)
  const loginWithEmail = useCallback(
    async (emailInput: string, passwordInput?: string): Promise<AuthResult> => {
      const em = String(emailInput || '').trim();
      const pw = String(passwordInput || '');
      if (!em || !pw) return { ok: false, error: 'E-posta ve şifre girin.' };
      try {
        const res = await fetch(
          `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${FB_API_KEY}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: em, password: pw, returnSecureToken: true }),
          }
        );
        const data = (await res.json().catch(() => ({}))) as {
          idToken?: string;
          refreshToken?: string;
          expiresIn?: string | number;
          email?: string;
          error?: { message?: string };
        };
        if (!res.ok || !data.idToken) {
          const code = data?.error?.message || '';
          const msg =
            code.includes('INVALID_LOGIN_CREDENTIALS') ||
            code.includes('INVALID_PASSWORD') ||
            code.includes('EMAIL_NOT_FOUND')
              ? 'E-posta veya şifre hatalı.'
              : code.includes('INVALID_EMAIL')
                ? 'Geçersiz e-posta adresi.'
                : code.includes('TOO_MANY_ATTEMPTS')
                  ? 'Çok fazla deneme, biraz bekleyin.'
                  : 'Giriş yapılamadı.';
          return { ok: false, error: msg };
        }
        const authObj = {
          idToken: data.idToken,
          refreshToken: data.refreshToken || '',
          exp: Date.now() + (Number(data.expiresIn) || 3600) * 1000 - 60000,
          email: data.email || em,
        };
        try {
          localStorage.setItem('dsm_fb_auth', JSON.stringify(authObj));
          localStorage.setItem('dsm_fb_email', authObj.email);
          localStorage.setItem('dsm_admin', '1');
        } catch {
          // ignore
        }
        setIsLoggedIn(true);
        setAdminEmail(authObj.email);
        notify(
          authObj.email.toLowerCase() === 'operator@dsm.aydin'
            ? 'Operatör girişi yapıldı'
            : 'Yönetici girişi yapıldı'
        );
        try {
          if (localStorage.getItem('dsm_dirty_sync') === '1') {
            persistSnapshot(stateRef.current);
          }
        } catch {
          // ignore
        }
        return { ok: true };
      } catch {
        return { ok: false, error: 'Bağlantı hatası, interneti kontrol edin.' };
      }
    },
    [notify, persistSnapshot]
  );

  const loginWithOperatorPin = useCallback(
    async (pin: string): Promise<AuthResult> => {
      const p = String(pin || '').trim();
      if (p.length < 4) return { ok: false, error: 'En az 4 haneli PIN girin.' };
      return loginWithEmail('operator@dsm.aydin', `dsm_op_${p}`);
    },
    [loginWithEmail]
  );

  const loginWithFaceId = useCallback(async (): Promise<boolean> => false, []);

  const logoutAdmin = useCallback(() => {
    setIsLoggedIn(false);
    setAdminEmail('');
    try {
      localStorage.removeItem('dsm_fb_auth');
      localStorage.removeItem('dsm_admin');
    } catch {
      // ignore
    }
    notify('Oturum kapatıldı');
  }, [notify]);

  const isOperator = isLoggedIn && adminEmail.toLowerCase() === 'operator@dsm.aydin';
  const isAdmin = isLoggedIn && !isOperator;
  const canEnterData = isLoggedIn;
  const userRole: UserRole = !isLoggedIn ? 'guest' : isOperator ? 'operator' : 'admin';

  // Project CRUD
  const addOrUpdateProject = useCallback(
    (data: Omit<Project, 'id' | 'totalCement' | 'createdAt'>, editingId: number | null) => {
      const cur = stateRef.current;
      let nextProjects: Project[];
      if (editingId) {
        nextProjects = cur.projects.map((p) =>
          p.id === editingId
            ? {
                ...p,
                ...data,
                totalCement: data.cementPerWell * data.wellCount,
              }
            : p
        );
        notify('Proje güncellendi');
      } else {
        const newId = Date.now();
        const created: Project = {
          id: newId,
          ...data,
          totalCement: data.cementPerWell * data.wellCount,
          createdAt: new Date().toISOString(),
        };
        nextProjects = [...cur.projects, created];
        setSelectedActiveProjectId(newId);
        notify('Yeni proje eklendi');
      }
      setProjects(nextProjects);
      persistSnapshot({ ...cur, projects: nextProjects });
    },
    [notify, persistSnapshot, setSelectedActiveProjectId]
  );

  const deleteProject = useCallback(
    (id: number) => {
      const cur = stateRef.current;
      const nextProjects = cur.projects.filter((p) => p.id !== id);
      const nextRecords = cur.dailyRecords.filter((r) => r.projectId !== id);
      const nextDowntime = cur.downtimeLogs.filter((d) => d.projectId !== id);
      if (selectedActiveProjectId === id) {
        setSelectedActiveProjectId(null);
      }
      setProjects(nextProjects);
      setDailyRecords(nextRecords);
      setDowntimeLogs(nextDowntime);
      setPhotos((prev) => {
        if (!(id in prev)) return prev;
        const next = { ...prev };
        delete next[id];
        try {
          localStorage.setItem('dsm_photos', JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });
      syncPh(id, []);
      persistSnapshot({
        ...cur,
        projects: nextProjects,
        dailyRecords: nextRecords,
        downtimeLogs: nextDowntime,
      });
      notify('Proje silindi');
    },
    [notify, persistSnapshot, selectedActiveProjectId, setSelectedActiveProjectId]
  );

  // Daily Record CRUD
  const addDailyRecord = useCallback(
    (params: {
      projectId: number;
      wells: number;
      wellsDate: string | null;
      siloCement: number;
      siloDate: string | null;
      operator?: string;
      overwriteIds?: number[];
    }) => {
      const cur = stateRef.current;
      const { projectId, wells, wellsDate, siloCement, siloDate, operator, overwriteIds } = params;

      const matchesIncoming = (r: DailyRecord): boolean => {
        if (r.projectId !== projectId) return false;
        if (wells > 0 && r.wellsDate === wellsDate && (r.wells || 0) > 0) return true;
        if (siloCement > 0 && r.siloDate === siloDate && (r.siloCement || 0) > 0) return true;
        return false;
      };

      if (overwriteIds === undefined) {
        const dupIds = cur.dailyRecords.filter(matchesIncoming).map((r) => r.id);
        if (dupIds.length > 0) {
          return { duplicateIds: dupIds };
        }
      }

      const nextMaint = { ...cur.maintSettings };
      const nextSantral = { ...cur.santralSettings };
      let overwritten = false;

      let mergedWells = wells;
      let mergedWellsDate = wells > 0 ? wellsDate : null;
      let mergedSilo = siloCement;
      let mergedSiloDate = siloCement > 0 ? siloDate : null;
      let mergedOp = wells > 0 && operator ? operator.trim() : '';

      let oldWellsTotalH = 0;
      let nextRecords: DailyRecord[] = [...cur.dailyRecords];

      if (overwriteIds && overwriteIds.length > 0) {
        const targetIdSet = new Set(overwriteIds);
        const targets = cur.dailyRecords.filter((r) => targetIdSet.has(r.id));

        if (targets.length === 1) {
          const delRec = targets[0];
          const prevW = Number(delRec.wells) || 0;
          if (prevW > 0) {
            oldWellsTotalH += wellsToHours(prevW, delRec.projectId, cur.projects, nextMaint);
          }
          if (mergedWells <= 0 && prevW > 0) {
            mergedWells = prevW;
            mergedWellsDate = delRec.wellsDate || null;
            mergedOp = delRec.operator || '';
          }
          if (mergedSilo <= 0 && (Number(delRec.siloCement) || 0) > 0) {
            mergedSilo = Number(delRec.siloCement) || 0;
            mergedSiloDate = delRec.siloDate || null;
          }
          nextRecords = cur.dailyRecords.filter((r) => r.id !== delRec.id);
          overwritten = true;
        } else if (targets.length > 1) {
          nextRecords = [];
          cur.dailyRecords.forEach((r) => {
            if (!targetIdSet.has(r.id)) {
              nextRecords.push(r);
              return;
            }
            const stripWells = wells > 0 && r.wellsDate === wellsDate && (r.wells || 0) > 0;
            const stripSilo = siloCement > 0 && r.siloDate === siloDate && (r.siloCement || 0) > 0;
            if (stripWells) {
              oldWellsTotalH += wellsToHours(Number(r.wells) || 0, r.projectId, cur.projects, nextMaint);
            }
            const remainWells = stripWells ? null : r.wells;
            const remainWellsDate = stripWells ? null : r.wellsDate;
            const remainSilo = stripSilo ? null : r.siloCement;
            const remainSiloDate = stripSilo ? null : r.siloDate;
            if ((remainWells || 0) > 0 || (remainSilo || 0) > 0) {
              const kept: DailyRecord = {
                ...r,
                wells: remainWells,
                wellsDate: remainWells ? remainWellsDate : null,
                siloCement: remainSilo,
                siloDate: remainSilo ? remainSiloDate : null,
              };
              if (stripWells) delete kept.operator;
              nextRecords.push(kept);
            }
          });
          overwritten = true;
        }
      }

      const newRec: DailyRecord = {
        id: Date.now(),
        projectId,
        wells: mergedWells || null,
        wellsDate: mergedWells ? mergedWellsDate : null,
        siloCement: mergedSilo || null,
        siloDate: mergedSilo ? mergedSiloDate : null,
        ...(mergedOp ? { operator: mergedOp } : {}),
        addedBy: isOperator ? 'operator' : 'admin',
        date: new Date().toISOString(),
      };
      nextRecords.push(newRec);

      const newWellsTotalH =
        mergedWells > 0 ? wellsToHours(mergedWells, projectId, cur.projects, nextMaint) : 0;
      const diffH = newWellsTotalH - oldWellsTotalH;
      if (diffH !== 0) {
        nextMaint.current = roundHours(nextMaint.current + diffH);
        nextSantral.current = roundHours(nextSantral.current + diffH);
      }
      const addedHours = diffH > 0 ? round1(diffH) : 0;

      setDailyRecords(nextRecords);
      setMaintSettings(nextMaint);
      setSantralSettings(nextSantral);
      persistSnapshot({
        ...cur,
        dailyRecords: nextRecords,
        maintSettings: nextMaint,
        santralSettings: nextSantral,
      });

      const projName = cur.projects.find((p) => p.id === projectId)?.company || `Proje #${projectId}`;
      if (wells > 0) {
        logDsmOp('well', `+${wells} kuyu (${projName})`, `${wellsDate || ''} ${mergedOp ? `· ${mergedOp}` : ''}`.trim());
      }
      if (siloCement > 0) {
        logDsmOp('silo', `+${siloCement.toLocaleString('tr-TR')} kg silobas (${projName})`, siloDate || '');
      }
      if (diffH > 0) checkMaintPush(nextMaint, nextSantral);

      notify(
        `Kayıt ${overwritten ? 'güncellendi' : 'eklendi'}${addedHours > 0 ? ` (+${addedHours}h)` : ''}`
      );
      return { saved: true as const, addedHours, overwritten };
    },
    [isOperator, notify, persistSnapshot]
  );

  const updateDailyRecord = useCallback(
    (
      id: number,
      data: {
        projectId: number;
        wells: number;
        wellsDate: string | null;
        siloCement: number;
        siloDate: string | null;
        operator?: string;
      }
    ) => {
      const cur = stateRef.current;
      const idx = cur.dailyRecords.findIndex((r) => r.id === id);
      if (idx === -1) return;

      const existing = cur.dailyRecords[idx];
      const nextMaint = { ...cur.maintSettings };
      const nextSantral = { ...cur.santralSettings };

      const oldH = wellsToHours(existing.wells || 0, existing.projectId, cur.projects, nextMaint);
      const newH = wellsToHours(data.wells || 0, data.projectId, cur.projects, nextMaint);
      const diffH = newH - oldH;
      if (diffH !== 0) {
        nextMaint.current = roundHours(nextMaint.current + diffH);
        nextSantral.current = roundHours(nextSantral.current + diffH);
      }

      const cleanOp = data.wells > 0 && data.operator ? data.operator.trim() : '';
      const nextRecords = cur.dailyRecords.map((r) => {
        if (r.id !== id) return r;
        const updated: DailyRecord = {
          ...r,
          projectId: data.projectId,
          wells: data.wells || null,
          wellsDate: data.wells ? data.wellsDate : null,
          siloCement: data.siloCement || null,
          siloDate: data.siloCement ? data.siloDate : null,
        };
        if (cleanOp) {
          updated.operator = cleanOp;
        } else {
          delete updated.operator;
        }
        return updated;
      });

      setDailyRecords(nextRecords);
      setMaintSettings(nextMaint);
      setSantralSettings(nextSantral);
      persistSnapshot({
        ...cur,
        dailyRecords: nextRecords,
        maintSettings: nextMaint,
        santralSettings: nextSantral,
      });
      if (diffH > 0) checkMaintPush(nextMaint, nextSantral);
      notify('Kayıt güncellendi');
    },
    [notify, persistSnapshot]
  );

  const deleteDailyRecord = useCallback(
    (id: number) => {
      const cur = stateRef.current;
      const delRec = cur.dailyRecords.find((r) => r.id === id);
      const nextMaint = { ...cur.maintSettings };
      const nextSantral = { ...cur.santralSettings };

      if (delRec && delRec.wells && delRec.wells > 0) {
        const subH = wellsToHours(delRec.wells, delRec.projectId, cur.projects, nextMaint);
        nextMaint.current = roundHours(nextMaint.current - subH);
        nextSantral.current = roundHours(nextSantral.current - subH);
      }

      const nextRecords = cur.dailyRecords.filter((r) => r.id !== id);
      setDailyRecords(nextRecords);
      setMaintSettings(nextMaint);
      setSantralSettings(nextSantral);
      persistSnapshot({
        ...cur,
        dailyRecords: nextRecords,
        maintSettings: nextMaint,
        santralSettings: nextSantral,
      });
      logDsmOp('delete', 'Kayıt silindi', delRec ? `${delRec.wells || 0} kuyu · ${delRec.siloCement || 0} kg` : '');
      notify('Kayıt silindi');
    },
    [notify, persistSnapshot]
  );

  // Maintenance settings
  const updateMaintSettings = useCallback(
    (next: Partial<MaintSettings>) => {
      const cur = stateRef.current;
      const prev = cur.maintSettings;
      const nextLiter =
        next.literPerMin !== undefined && next.literPerMin > 0 ? next.literPerMin : prev.literPerMin;
      const nextRpm = next.rpm !== undefined && next.rpm > 0 ? next.rpm : prev.rpm;
      const nextBlade =
        next.bladeCount !== undefined && next.bladeCount > 0
          ? Math.round(next.bladeCount)
          : prev.bladeCount;
      const nextDown =
        next.injectionDownPct !== undefined &&
        Number.isFinite(next.injectionDownPct) &&
        next.injectionDownPct >= 0 &&
        next.injectionDownPct <= 100
          ? Math.round(next.injectionDownPct)
          : prev.injectionDownPct;
      const merged: MaintSettings = {
        current: next.current !== undefined ? roundHours(next.current) : prev.current,
        last: next.last !== undefined ? roundHours(next.last) : prev.last,
        interval: next.interval !== undefined ? Math.max(1, next.interval) : prev.interval,
        kgPerMin: next.kgPerMin !== undefined && next.kgPerMin > 0 ? next.kgPerMin : prev.kgPerMin,
        pumpRateMode: next.pumpRateMode ?? prev.pumpRateMode ?? 'kg',
        ...(nextLiter && nextLiter > 0 ? { literPerMin: nextLiter } : {}),
        ...(nextRpm && nextRpm > 0 ? { rpm: nextRpm } : {}),
        ...(nextBlade && nextBlade > 0 ? { bladeCount: nextBlade } : {}),
        ...(nextDown !== undefined ? { injectionDownPct: nextDown } : {}),
        ...(next.workStart ?? prev.workStart ? { workStart: String(next.workStart ?? prev.workStart) } : {}),
        ...(next.lunchStart ?? prev.lunchStart ? { lunchStart: String(next.lunchStart ?? prev.lunchStart) } : {}),
        ...(next.lunchEnd ?? prev.lunchEnd ? { lunchEnd: String(next.lunchEnd ?? prev.lunchEnd) } : {}),
        ...(next.workEnd ?? prev.workEnd ? { workEnd: String(next.workEnd ?? prev.workEnd) } : {}),
        ...(next.workSunday !== undefined || prev.workSunday !== undefined
          ? { workSunday: Boolean(next.workSunday !== undefined ? next.workSunday : prev.workSunday) }
          : {}),
      };
      setMaintSettings(merged);
      persistSnapshot({ ...cur, maintSettings: merged });
    },
    [persistSnapshot]
  );

  const updateSantralSettings = useCallback(
    (next: Partial<SantralSettings>) => {
      const cur = stateRef.current;
      const merged: SantralSettings = {
        current: next.current !== undefined ? roundHours(next.current) : cur.santralSettings.current,
        last: next.last !== undefined ? roundHours(next.last) : cur.santralSettings.last,
        interval: next.interval !== undefined ? Math.max(1, next.interval) : cur.santralSettings.interval,
      };
      setSantralSettings(merged);
      persistSnapshot({ ...cur, santralSettings: merged });
    },
    [persistSnapshot]
  );

  const completeMaintenance = useCallback(
    (type: 'jenerator' | 'santral') => {
      const cur = stateRef.current;
      const isJen = type === 'jenerator';
      const hour = isJen ? cur.maintSettings.current : cur.santralSettings.current;
      const nextMaint = isJen ? { ...cur.maintSettings, last: hour } : cur.maintSettings;
      const nextSantral = !isJen ? { ...cur.santralSettings, last: hour } : cur.santralSettings;
      const nextHistory: MaintHistoryItem[] = [
        { id: Date.now(), type, date: getLocalTodayStr(), hour },
        ...cur.maintHistory,
      ];

      setMaintSettings(nextMaint);
      setSantralSettings(nextSantral);
      setMaintHistory(nextHistory);
      persistSnapshot({
        ...cur,
        maintSettings: nextMaint,
        santralSettings: nextSantral,
        maintHistory: nextHistory,
      });
      notify(`${isJen ? 'Jeneratör' : 'Santral'} bakımı kaydedildi (${hour}h)`);
    },
    [notify, persistSnapshot]
  );

  // Seal replacements
  const addDegisimRecord = useCallback(
    (type: DegisimType, date: string, kece: string) => {
      const cur = stateRef.current;
      const last = getLastDegisim(type, cur.degisimRecords, date);
      const refDate = last ? last.date : getFirstRecordDate(cur.dailyRecords);
      const gunSure = refDate ? calcDaysBetweenDates(refDate, date) : null;

      const rec: DegisimRecord = {
        id: Date.now(),
        type,
        date,
        kuyuOAnda: getWellsUpToDate(date, cur.dailyRecords),
        toplamHedef: cur.projects.reduce((s, p) => s + p.wellCount, 0),
        kullanimKuyu: getWellsBetween(type, date, cur.dailyRecords, cur.degisimRecords),
        gunSure,
        kece: kece.trim(),
      };
      const nextDegisim = [...cur.degisimRecords, rec];
      setDegisimRecords(nextDegisim);
      persistSnapshot({ ...cur, degisimRecords: nextDegisim });
      notify('Keçe değişim kaydı eklendi');
    },
    [notify, persistSnapshot]
  );

  const deleteDegisimRecord = useCallback(
    (id: number) => {
      const cur = stateRef.current;
      const nextDegisim = cur.degisimRecords.filter((r) => r.id !== id);
      setDegisimRecords(nextDegisim);
      persistSnapshot({ ...cur, degisimRecords: nextDegisim });
      notify('Değişim kaydı silindi');
    },
    [notify, persistSnapshot]
  );

  // Photos (with canvas compression + Firebase RTDB sync)
  const addProjectPhotos = useCallback(
    (pid: number, files: FileList) => {
      const fileArr = Array.from(files);
      if (!fileArr.length) return;
      Promise.all(
        fileArr.map(
          (file) =>
            new Promise<ProjectPhoto>((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => {
                const rawUrl = String(reader.result || '');
                const img = new Image();
                img.onload = () => {
                  try {
                    const maxDim = 1280;
                    const scale = Math.min(1, maxDim / Math.max(img.width, img.height, 1));
                    const canvas = document.createElement('canvas');
                    canvas.width = Math.max(1, Math.round(img.width * scale));
                    canvas.height = Math.max(1, Math.round(img.height * scale));
                    const ctx = canvas.getContext('2d');
                    if (ctx) {
                      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
                      resolve({
                        data: canvas.toDataURL('image/jpeg', 0.65),
                        date: new Date().toISOString(),
                        name: file.name,
                      });
                    } else {
                      resolve({ data: rawUrl, date: new Date().toISOString(), name: file.name });
                    }
                  } catch {
                    resolve({ data: rawUrl, date: new Date().toISOString(), name: file.name });
                  }
                };
                img.onerror = () =>
                  resolve({ data: rawUrl, date: new Date().toISOString(), name: file.name });
                img.src = rawUrl;
              };
              reader.onerror = reject;
              reader.readAsDataURL(file);
            })
        )
      )
        .then((loaded) => {
          let cachedLocally = true;
          let nextArr: ProjectPhoto[] | null = null;
          setPhotos((prev) => {
            const arr = [...(prev[pid] || []), ...loaded];
            nextArr = arr;
            const next = { ...prev, [pid]: arr };
            try {
              localStorage.setItem('dsm_photos', JSON.stringify(next));
            } catch {
              cachedLocally = false;
            }
            return next;
          });
          if (nextArr) syncPh(pid, nextArr);
          notify(
            cachedLocally
              ? `${loaded.length} fotoğraf eklendi ve buluta gönderildi`
              : `${loaded.length} fotoğraf buluta gönderildi (yerel önbellek dolu)`
          );
        })
        .catch(() => notify('Fotoğraf yüklenemedi'));
    },
    [notify]
  );

  const deleteProjectPhoto = useCallback(
    (pid: number, index: number) => {
      let nextArr: ProjectPhoto[] | null = null;
      setPhotos((prev) => {
        const list = [...(prev[pid] || [])];
        list.splice(index, 1);
        nextArr = list;
        const next = { ...prev, [pid]: list };
        try {
          localStorage.setItem('dsm_photos', JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });
      if (nextArr !== null) syncPh(pid, nextArr);
      notify('Fotoğraf silindi');
    },
    [notify]
  );

  // Well Notes
  const saveWellNote = useCallback(
    (pid: number, wellNo: number, noteTxt: string, isIssue: boolean) => {
      const cur = stateRef.current;
      const nextProjects = cur.projects.map((p) => {
        if (p.id !== pid) return p;
        const wn = { ...(p.wellNotes || {}) };
        const clean = (noteTxt || '').trim();
        if (!clean && !isIssue) {
          delete wn[String(wellNo)];
        } else {
          wn[String(wellNo)] = { note: clean, issue: Boolean(isIssue), updatedAt: Date.now() };
        }
        return { ...p, wellNotes: wn };
      });
      setProjects(nextProjects);
      persistSnapshot({ ...cur, projects: nextProjects });
      notify(`K-${String(wellNo).padStart(2, '0')} notu kaydedildi`);
    },
    [notify, persistSnapshot]
  );

  // Timer Logs
  const upsertTimerLog = useCallback(
    (entry: Partial<TimerLogEntry> & { id: number }) => {
      const cur = stateRef.current;
      const existing = cur.timerLogs || [];
      const idx = existing.findIndex((x) => x.id === entry.id);
      const next =
        idx >= 0
          ? existing.map((x, ii) => (ii === idx ? { ...x, ...entry } : x))
          : [entry as TimerLogEntry, ...existing].slice(0, 100);
      setTimerLogs(next);
      persistSnapshot({ ...cur, timerLogs: next });
    },
    [persistSnapshot]
  );

  const deleteTimerLog = useCallback(
    (tid: number) => {
      const cur = stateRef.current;
      const next = (cur.timerLogs || []).filter((x) => x.id !== tid);
      setTimerLogs(next);
      persistSnapshot({ ...cur, timerLogs: next });
      notify('Kronometre kaydı silindi');
    },
    [notify, persistSnapshot]
  );

  const clearTimerLogs = useCallback(() => {
    const cur = stateRef.current;
    setTimerLogs([]);
    persistSnapshot({ ...cur, timerLogs: [] });
    notify('Kronometre geçmişi temizlendi');
  }, [notify, persistSnapshot]);

  // Downtime / Stoppage Logs
  const saveDowntimeLog = useCallback(
    (entry: {
      date: string;
      reason: DowntimeReason;
      hours?: number;
      note?: string;
      projectId?: number;
    }) => {
      const cur = stateRef.current;
      const cleanNote = entry.note ? entry.note.trim() : '';
      const rawHours = Number(entry.hours);
      const cleanHours =
        Number.isFinite(rawHours) && rawHours > 0
          ? Math.min(24, Math.round(rawHours * 10) / 10)
          : undefined;
      const gp = entry.projectId || 0;
      const existing = cur.downtimeLogs.find(
        (d) => d.date === entry.date && (d.projectId || 0) === gp
      );
      const nextLog: DowntimeLog = {
        id: existing ? existing.id : Date.now(),
        date: entry.date,
        reason: entry.reason,
        ...(cleanHours !== undefined ? { hours: cleanHours } : {}),
        ...(cleanNote ? { note: cleanNote } : {}),
        ...(entry.projectId ? { projectId: entry.projectId } : {}),
      };
      const nextLogs = existing
        ? cur.downtimeLogs.map((d) => (d.id === existing.id ? nextLog : d))
        : [...cur.downtimeLogs, nextLog];

      setDowntimeLogs(nextLogs);
      persistSnapshot({ ...cur, downtimeLogs: nextLogs });
      logDsmOp(
        'downtime',
        `Duruş: ${nextLog.reason || 'Bekleme'}${nextLog.hours ? ` (${nextLog.hours} sa)` : ''}`,
        `${nextLog.date || ''}${nextLog.note ? ` · ${nextLog.note}` : ''}`
      );
      notify(existing ? 'Duruş kaydı güncellendi' : 'Duruş kaydı eklendi');
    },
    [notify, persistSnapshot]
  );

  const deleteDowntimeLog = useCallback(
    (dateOrId: string | number) => {
      const cur = stateRef.current;
      const nextLogs =
        typeof dateOrId === 'number'
          ? cur.downtimeLogs.filter((d) => d.id !== dateOrId)
          : cur.downtimeLogs.filter((d) => d.date !== dateOrId);
      setDowntimeLogs(nextLogs);
      persistSnapshot({ ...cur, downtimeLogs: nextLogs });
      logDsmOp('delete', 'Duruş kaydı silindi', '');
      notify('Duruş kaydı silindi');
    },
    [notify, persistSnapshot]
  );

  // Backup Export / Import
  const exportBackup = useCallback(() => {
    const cur = stateRef.current;
    const data = {
      version: 6,
      exportedAt: new Date().toISOString(),
      projects: cur.projects,
      dailyRecords: cur.dailyRecords,
      downtimeLogs: cur.downtimeLogs,
      degisimRecords: cur.degisimRecords,
      maintSettings: cur.maintSettings,
      santralSettings: cur.santralSettings,
      maintHistory: cur.maintHistory,
      timerLogs: cur.timerLogs,
      photos,
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const filename = `DSM_Yedek_${new Date().toLocaleDateString('tr-TR').replace(/\./g, '-')}.json`;
    downloadBlob(filename, blob, notify, 'Yedek');
  }, [notify, photos]);

  const importBackup = useCallback(
    (file: File) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        try {
          const data = JSON.parse(String(e.target?.result || ''));
          if (!Array.isArray(data.projects) || !Array.isArray(data.dailyRecords)) {
            notify('Geçersiz yedek dosyası');
            return;
          }
          const nextProjects: Project[] = normalizeProjects(data.projects);
          const nextRecords: DailyRecord[] = normalizeRecords(data.dailyRecords);
          const nextDowntime: DowntimeLog[] = normalizeDowntimeLogs(data.downtimeLogs || []);
          const nextDegisim: DegisimRecord[] = data.degisimRecords || [];
          const importedLiter = Number(data.maintSettings?.literPerMin);
          const importedRpm = Number(data.maintSettings?.rpm);
          const importedBlade = Number(data.maintSettings?.bladeCount);
          const importedDown = data.maintSettings?.injectionDownPct;
          const nextMaint: MaintSettings = {
            current: Number(data.maintSettings?.current) || 0,
            last: Number(data.maintSettings?.last) || 0,
            interval: Number(data.maintSettings?.interval) || 200,
            kgPerMin: Number(data.maintSettings?.kgPerMin) || 68,
            pumpRateMode: data.maintSettings?.pumpRateMode === 'liter' ? 'liter' : 'kg',
            ...(importedLiter > 0 ? { literPerMin: importedLiter } : {}),
            ...(importedRpm > 0 ? { rpm: importedRpm } : {}),
            ...(importedBlade > 0 ? { bladeCount: Math.round(importedBlade) } : {}),
            ...(typeof importedDown === 'number' &&
            Number.isFinite(importedDown) &&
            importedDown >= 0 &&
            importedDown <= 100
              ? { injectionDownPct: Math.round(importedDown) }
              : {}),
          };
          const nextSantral: SantralSettings = {
            current: Number(data.santralSettings?.current) || 0,
            last: Number(data.santralSettings?.last) || 0,
            interval: Number(data.santralSettings?.interval) || 200,
          };
          const nextHist: MaintHistoryItem[] = data.maintHistory || [];
          const nextTLogs: TimerLogEntry[] = data.timerLogs || stateRef.current.timerLogs || [];

          setProjects(nextProjects);
          setDailyRecords(nextRecords);
          setDowntimeLogs(nextDowntime);
          setDegisimRecords(nextDegisim);
          setMaintSettings(nextMaint);
          setSantralSettings(nextSantral);
          setMaintHistory(nextHist);
          setTimerLogs(nextTLogs);

          if (data.photos) {
            setPhotos(data.photos);
            try {
              localStorage.setItem('dsm_photos', JSON.stringify(data.photos));
            } catch {
              // ignore
            }
          }

          persistSnapshot({
            projects: nextProjects,
            dailyRecords: nextRecords,
            downtimeLogs: nextDowntime,
            degisimRecords: nextDegisim,
            maintSettings: nextMaint,
            santralSettings: nextSantral,
            maintHistory: nextHist,
            timerLogs: nextTLogs,
          });
          notify(`Veriler yüklendi (${nextProjects.length} proje)`);
        } catch {
          notify('Dosya okunamadı');
        }
      };
      reader.readAsText(file);
    },
    [notify, persistSnapshot]
  );

  const retrySync = useCallback(() => {
    persistSnapshot(stateRef.current);
  }, [persistSnapshot]);

  return {
    projects,
    dailyRecords,
    downtimeLogs,
    degisimRecords,
    maintSettings,
    santralSettings,
    maintHistory,
    timerLogs,
    photos,
    activeProject,
    selectedActiveProjectId,
    setSelectedActiveProjectId,
    theme,
    toggleTheme,
    setTheme,
    isAdmin,
    isOperator,
    canEnterData,
    userRole,
    adminEmail,
    loginWithEmail,
    loginWithOperatorPin,
    loginWithPin: loginWithEmail,
    loginWithFaceId,
    logoutAdmin,
    hasFaceIdCred: false,
    toast,
    notify,
    syncStatus,
    syncError,
    pendingCount,
    isOffline,
    retrySync,
    liveTimer,
    setLiveTimer,
    onlineCount,
    addOrUpdateProject,
    deleteProject,
    addDailyRecord,
    updateDailyRecord,
    deleteDailyRecord,
    saveDowntimeLog,
    deleteDowntimeLog,
    updateMaintSettings,
    updateSantralSettings,
    completeMaintenance,
    addDegisimRecord,
    deleteDegisimRecord,
    addProjectPhotos,
    deleteProjectPhoto,
    saveWellNote,
    upsertTimerLog,
    deleteTimerLog,
    clearTimerLogs,
    exportBackup,
    importBackup,
  };
}
