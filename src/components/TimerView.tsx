import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useDsmStore } from '../hooks/useDsmStore';
import { LiveTimerPhase, LiveTimerState, MaintSettings, Project } from '../types/dsm';
import {
  DEFAULT_OPERATOR,
  PRESET_OPERATORS,
  calcDsmMix,
  calcDrillingMetrics,
  formatDurationMinSec,
  getProjectLabel,
  getProjectSiloKg,
  getProjectWellsDone,
  todayISO,
} from '../utils/dsmMath';
import {
  DEV_TAG,
  DSM_DEV_ID,
  dsmAudio,
  dsmBeep,
  dsmSpeak,
  dsmVib,
  fmtMMSS,
  fmtSpdTr,
  nowHM,
  pumpSig,
  pushLiveTimer,
  sendAdminTg,
  sendPushAlert,
  subscribeWebPush,
} from '../utils/dsmCloud';

interface TimerViewProps {
  store: ReturnType<typeof useDsmStore>;
  initialProjectId?: number | null;
  initialDownPct?: number;
  onBack: () => void;
}

interface LiveCoreConfig {
  cPh: LiveTimerPhase;
  cElSec: number;
  cDepth: number;
  cDTot: number | null;
  cUTot: number | null;
  cBmSec: number;
  cDownPct: number;
  cUpPct: number;
  cDSpd: number | null;
  cUSpd: number | null;
  cDSpm: number | null;
  cUSpm: number | null;
  cLpm: number;
  cKpm: number;
  cTotL: number;
  cCem: number;
  cPaused: boolean;
  cProjId?: number;
  cRpm?: number;
  cBrn?: number;
  cDosage?: number;
}

export const TimerView: React.FC<TimerViewProps> = ({
  store,
  initialProjectId,
  initialDownPct,
  onBack,
}) => {
  const isDark = store.theme === 'dark';

  const isProjDone = useCallback(
    (p?: Project | null) => {
      if (!p) return false;
      const done = getProjectWellsDone(p.id, store.dailyRecords);
      return Number(p.wellCount) > 0 && done >= Number(p.wellCount);
    },
    [store.dailyRecords]
  );

  const defaultUnfin = useMemo(() => {
    const active = store.activeProject;
    if (active && !isProjDone(active)) return active;
    const unfin = [...store.projects].reverse().find((p) => !isProjDone(p));
    return unfin || active || store.projects[store.projects.length - 1] || null;
  }, [store.activeProject, store.projects, isProjDone]);

  const [pid, setPid] = useState<number>(() => {
    const init = store.projects.find((p) => p.id === initialProjectId);
    if (init && !isProjDone(init)) return init.id;
    return defaultUnfin?.id || 0;
  });

  const [dpct, setDpct] = useState<number>(() =>
    initialDownPct !== undefined ? initialDownPct : store.maintSettings?.injectionDownPct ?? 50
  );

  const [bmSec, setBmSec] = useState<number>(() => {
    try {
      const v = Number(localStorage.getItem('dsm_timer_bottom_mix'));
      return Number.isFinite(v) && v >= 0 && v <= 60 ? v : 10;
    } catch {
      return 10;
    }
  });

  const [autoUp, setAutoUp] = useState<boolean>(() => {
    try {
      return localStorage.getItem('dsm_timer_auto_up') !== '0';
    } catch {
      return true;
    }
  });

  const [snd, setSnd] = useState<boolean>(() => {
    try {
      return localStorage.getItem('dsm_timer_sound') !== '0';
    } catch {
      return true;
    }
  });

  const [vc, setVc] = useState<boolean>(() => {
    try {
      return localStorage.getItem('dsm_timer_voice') === '1';
    } catch {
      return false;
    }
  });

  const [opName, setOpName] = useState<string>(() => {
    try {
      return localStorage.getItem('dsm_timer_operator') || DEFAULT_OPERATOR;
    } catch {
      return DEFAULT_OPERATOR;
    }
  });
  const [customOp, setCustomOp] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('dsm_timer_operator');
      return Boolean(saved && !PRESET_OPERATORS.includes(saved as (typeof PRESET_OPERATORS)[number]));
    } catch {
      return false;
    }
  });

  const [tmpD, setTmpD] = useState('');
  const [tmpDia, setTmpDia] = useState('');
  const [tmpCem, setTmpCem] = useState('');

  const [ph, setPh] = useState<LiveTimerPhase>('idle');
  const [paused, setPaused] = useState(false);
  const [elMs, setElMs] = useState(0);
  const [wellIdx, setWellIdx] = useState(1);
  const [doneCnt, setDoneCnt] = useState(0);
  const [banner, setBanner] = useState('');
  const [pumpNotice, setPumpNotice] = useState('');
  const [lockedMaint, setLockedMaint] = useState<MaintSettings>(() => store.maintSettings);
  const [pendPump, setPendPump] = useState(false);
  const [confirmRemoteStop, setConfirmRemoteStop] = useState(false);
  const [nowTick, setNowTick] = useState<number>(() => Date.now());

  const phStartRef = useRef(0);
  const pTotRef = useRef(0);
  const pStartRef = useRef(0);
  const lastMRef = useRef(-1);
  const lastCdRef = useRef(-1);
  const wlRef = useRef<{ release: () => Promise<void>; addEventListener?: (e: string, cb: () => void) => void } | null>(null);
  const bnTimerRef = useRef<number | null>(null);
  const pnTimerRef = useRef<number | null>(null);
  const wellIdxRef = useRef(1);
  const doneCntRef = useRef(0);
  const lockedMaintRef = useRef<MaintSettings>(store.maintSettings);
  const sessIdRef = useRef(0);
  const sessStartRef = useRef(0);
  const wellStartRef = useRef(0);
  const wellSecsRef = useRef<number[]>([]);
  const moveSecsRef = useRef<number[]>([]);

  const relWL = useCallback(() => {
    try {
      if (wlRef.current) {
        wlRef.current.release().catch(() => {});
        wlRef.current = null;
      }
    } catch {
      // ignore
    }
  }, []);

  const reqWL = useCallback(() => {
    try {
      const nav = navigator as Navigator & {
        wakeLock?: { request?: (t: string) => Promise<{ release: () => Promise<void>; addEventListener?: (e: string, cb: () => void) => void }> };
      };
      if (nav.wakeLock?.request && !wlRef.current) {
        nav.wakeLock
          .request('screen')
          .then((s) => {
            wlRef.current = s;
            s.addEventListener?.('release', () => {
              wlRef.current = null;
            });
          })
          .catch(() => {});
      }
    } catch {
      // ignore
    }
  }, []);

  const showBn = useCallback((msg: string) => {
    setBanner(msg);
    if (bnTimerRef.current) window.clearTimeout(bnTimerRef.current);
    bnTimerRef.current = window.setTimeout(() => setBanner(''), 4500);
  }, []);

  const showPn = useCallback((msg: string) => {
    setPumpNotice(msg);
    if (pnTimerRef.current) window.clearTimeout(pnTimerRef.current);
    pnTimerRef.current = window.setTimeout(() => setPumpNotice(''), 6000);
  }, []);

  const isRunning =
    ph === 'down' || ph === 'bottom_mix' || ph === 'up' || ph === 'wait_up' || ph === 'moving';

  useEffect(() => {
    if (!isRunning) {
      lockedMaintRef.current = store.maintSettings;
      setLockedMaint(store.maintSettings);
      setPendPump(false);
    } else if (pumpSig(store.maintSettings) !== pumpSig(lockedMaintRef.current)) {
      setPendPump(true);
    }
  }, [store.maintSettings, isRunning]);

  useEffect(() => {
    if (!isRunning) {
      const curP = store.projects.find((p) => p.id === pid);
      if (!curP || isProjDone(curP)) {
        if (defaultUnfin) setPid(defaultUnfin.id);
      }
    }
    if (initialDownPct !== undefined && !isRunning) setDpct(initialDownPct);
  }, [defaultUnfin, initialDownPct, isRunning, isProjDone, pid, store.projects]);

  const remoteLive: LiveTimerState | null =
    store.liveTimer &&
    store.liveTimer.active &&
    Date.now() - (store.liveTimer.updatedAt || 0) < 7200000
      ? store.liveTimer
      : null;

  const adoptLive = useCallback(
    (rl: LiveTimerState | null, claim: boolean) => {
      if (!rl) return;
      if (rl.projectId) setPid(rl.projectId);
      if (rl.downPct !== undefined) setDpct(rl.downPct);
      if (rl.bottomMixSec !== undefined) setBmSec(rl.bottomMixSec);
      if (rl.operator) setOpName(rl.operator);
      wellIdxRef.current = rl.wellIndex || 1;
      setWellIdx(rl.wellIndex || 1);
      doneCntRef.current = rl.completedCount || 0;
      setDoneCnt(rl.completedCount || 0);
      phStartRef.current = rl.phaseStartMs || Date.now();
      pTotRef.current = rl.pausedTotalMs || 0;
      pStartRef.current = rl.pauseStartMs || 0;
      setPaused(Boolean(rl.paused));
      setPh(rl.phase || 'down');
      if (claim && store.canEnterData) {
        const updated: LiveTimerState = { ...rl, controllerId: DSM_DEV_ID, updatedAt: Date.now() };
        store.setLiveTimer(updated);
        pushLiveTimer(updated);
      }
    },
    [store]
  );

  const isMyLive = Boolean(remoteLive && remoteLive.controllerId === DSM_DEV_ID && store.canEnterData);

  useEffect(() => {
    if (isMyLive && !isRunning && ph === 'idle') {
      adoptLive(remoteLive, false);
    }
    if (
      isRunning &&
      store.liveTimer &&
      store.liveTimer.active === false &&
      store.liveTimer.sessionId === sessIdRef.current
    ) {
      relWL();
      setPaused(false);
      setPh('done');
      store.notify('Oturum yönetici tarafından durduruldu');
    }
  }, [isMyLive, isRunning, ph, remoteLive, adoptLive, store, relWL]);

  const viewingRemote = Boolean(remoteLive && !isRunning && !isMyLive);

  useEffect(() => {
    if (!viewingRemote) return;
    const iv = window.setInterval(() => setNowTick(Date.now()), 200);
    return () => window.clearInterval(iv);
  }, [viewingRemote]);

  const proj = useMemo(
    () =>
      store.projects.find((p) => p.id === pid) ||
      store.activeProject ||
      store.projects[store.projects.length - 1] ||
      null,
    [store.projects, store.activeProject, pid]
  );

  const pDepth = parseFloat(String(proj?.depth ?? proj?.wellDepth ?? '').replace(',', '.')) || 0;
  const pDia = parseFloat(String(proj?.diameter ?? proj?.wellDiameter ?? '').replace(',', '.')) || 0;
  const pCem = parseFloat(String(proj?.cementPerWell ?? '').replace(',', '.')) || 0;
  const effDepth = pDepth > 0 ? pDepth : parseFloat(String(tmpD).replace(',', '.')) || 0;
  const effDia = pDia > 0 ? pDia : parseFloat(String(tmpDia).replace(',', '.')) || 0;
  const effCem = pCem > 0 ? pCem : parseFloat(String(tmpCem).replace(',', '.')) || 0;

  const missingFields: string[] = [];
  if (!(pDepth > 0)) missingFields.push('Derinlik (m)');
  if (!(pDia > 0)) missingFields.push('Çap (cm)');
  if (!(pCem > 0)) missingFields.push('Kuyu Başı Çimento (kg)');

  const activeMaint = isRunning ? lockedMaint : store.maintSettings;
  const mix = useMemo(
    () => (effCem > 0 ? calcDsmMix(effCem, proj?.scRatio || '1/1') : null),
    [effCem, proj?.scRatio]
  );
  const met = useMemo(
    () =>
      effDepth > 0 && effDia > 0 && effCem > 0
        ? calcDrillingMetrics({
            diameterCm: effDia,
            depthM: effDepth,
            cementPerWellKg: effCem,
            wellCount: proj?.wellCount || 1,
            scRatio: proj?.scRatio || '1/1',
            maint: activeMaint,
            downPctOverride: dpct,
          })
        : null,
    [effDia, effDepth, effCem, proj?.wellCount, proj?.scRatio, activeMaint, dpct]
  );

  const broadcast = useCallback(
    (
      ov: Partial<LiveTimerState> & {
        met?: ReturnType<typeof calcDrillingMetrics>;
        mix?: ReturnType<typeof calcDsmMix>;
      }
    ) => {
      if (!store.canEnterData) return;
      const mUse = ov.met || met;
      const mxUse = ov.mix || mix;
      const payload: LiveTimerState = {
        active: ov.active !== undefined ? ov.active : true,
        controllerId: DSM_DEV_ID,
        sessionId: ov.sessionId || sessIdRef.current || 0,
        sessionStartedAt: ov.sessionStartedAt || sessStartRef.current || Date.now(),
        startedBy: store.isAdmin ? 'Yönetici' : 'Operatör',
        projectId: proj?.id || 0,
        projectName: proj ? getProjectLabel(proj) : '',
        operator: (opName || '').trim() || DEFAULT_OPERATOR,
        wellIndex: ov.wellIndex !== undefined ? ov.wellIndex : wellIdxRef.current,
        completedCount: ov.completedCount !== undefined ? ov.completedCount : doneCntRef.current,
        phase: ov.phase || ph,
        phaseStartMs: ov.phaseStartMs !== undefined ? ov.phaseStartMs : phStartRef.current,
        paused: ov.paused !== undefined ? ov.paused : paused,
        pausedTotalMs: ov.pausedTotalMs !== undefined ? ov.pausedTotalMs : pTotRef.current,
        pauseStartMs: ov.pauseStartMs !== undefined ? ov.pauseStartMs : pStartRef.current,
        depthM: effDepth,
        diameterCm: effDia,
        cementPerWellKg: effCem,
        scRatio: proj?.scRatio || '1/1',
        downPct: mUse ? mUse.downPct : dpct,
        bottomMixSec: bmSec,
        downTotalSec: mUse ? mUse.downTotalSec : null,
        upTotalSec: mUse ? mUse.upTotalSec : null,
        downSpeedMPerMin: mUse ? mUse.downSpeedMPerMin : null,
        upSpeedMPerMin: mUse ? mUse.upSpeedMPerMin : null,
        downSecPerMeter: mUse ? mUse.downSecPerMeter : null,
        upSecPerMeter: mUse ? mUse.upSecPerMeter : null,
        effectiveLiterPerMin: mUse ? mUse.effectiveLiterPerMin : 0,
        effectiveKgPerMin: mUse ? mUse.effectiveKgPerMin : 0,
        rpm: mUse ? mUse.rpm : 40,
        bladeCount: mUse ? mUse.bladeCount : 6,
        brn: mUse ? mUse.brn : 0,
        brnLabel: mUse ? mUse.brnLabel : '',
        totalLiters: mxUse ? Math.round(mxUse.totalLiters) : 0,
        pumpNotice: ov.pumpNotice || '',
        updatedAt: Date.now(),
      };
      store.setLiveTimer(payload);
      pushLiveTimer(payload);
    },
    [store, met, mix, proj, opName, ph, paused, effDepth, effDia, effCem, dpct, bmSec]
  );

  const saveOperator = (name: string) => {
    setOpName(name);
    try {
      localStorage.setItem('dsm_timer_operator', name);
    } catch {
      // ignore
    }
  };

  const setBm = (v: number) => {
    setBmSec(v);
    try {
      localStorage.setItem('dsm_timer_bottom_mix', String(v));
    } catch {
      // ignore
    }
  };

  const toggleAuto = () => {
    setAutoUp((v) => {
      const n = !v;
      try {
        localStorage.setItem('dsm_timer_auto_up', n ? '1' : '0');
      } catch {
        // ignore
      }
      return n;
    });
  };

  const toggleSnd = () => {
    setSnd((v) => {
      const n = !v;
      try {
        localStorage.setItem('dsm_timer_sound', n ? '1' : '0');
      } catch {
        // ignore
      }
      return n;
    });
  };

  const toggleVc = () => {
    setVc((v) => {
      const n = !v;
      try {
        localStorage.setItem('dsm_timer_voice', n ? '1' : '0');
      } catch {
        // ignore
      }
      if (n) {
        dsmSpeak('Sesli koç açıldı', true);
      } else {
        try {
          window.speechSynthesis?.cancel();
        } catch {
          // ignore
        }
      }
      return n;
    });
  };

  const addOneWellAuto = useCallback(() => {
    if (!proj || !store.canEnterData) return;
    const finalOp = (opName || '').trim() || DEFAULT_OPERATOR;
    const td = todayISO();
    const ex = store.dailyRecords.find(
      (r) => r.projectId === proj.id && r.wellsDate === td && (Number(r.wells) || 0) > 0
    );
    if (ex) {
      store.updateDailyRecord(ex.id, {
        projectId: proj.id,
        wells: (Number(ex.wells) || 0) + 1,
        wellsDate: td,
        siloCement: Number(ex.siloCement) || 0,
        siloDate: ex.siloDate || null,
        operator: finalOp,
      });
    } else {
      store.addDailyRecord({
        projectId: proj.id,
        wells: 1,
        wellsDate: td,
        siloCement: 0,
        siloDate: null,
        operator: finalOp,
      });
    }
  }, [proj, store, opName]);

  const enterPhase = useCallback(
    (
      nextPh: LiveTimerPhase,
      extraOv?: Partial<LiveTimerState> & {
        met?: ReturnType<typeof calcDrillingMetrics>;
        mix?: ReturnType<typeof calcDsmMix>;
      }
    ) => {
      const now = Date.now();
      phStartRef.current = now;
      pTotRef.current = 0;
      pStartRef.current = 0;
      lastMRef.current = -1;
      lastCdRef.current = -1;
      setPaused(false);
      setElMs(0);
      setPh(nextPh);
      broadcast({
        active: true,
        phase: nextPh,
        phaseStartMs: now,
        paused: false,
        pausedTotalMs: 0,
        pauseStartMs: 0,
        ...(extraOv || {}),
      });
    },
    [broadcast]
  );

  const startSession = () => {
    if (!met || !store.canEnterData || !proj || isProjDone(proj)) {
      store.notify('Tamamlanmış projede delgi başlatılamaz');
      return;
    }
    dsmAudio();
    dsmBeep(
      [
        [660, 0.12, 0, 0.2],
        [880, 0.16, 0.13, 0.22],
      ],
      snd
    );
    dsmVib(60, snd);
    dsmSpeak(
      `1. kuyu iniş başladı.${met.downSpeedMPerMin ? ` Hedef hız dakikada ${fmtSpdTr(met.downSpeedMPerMin)} metre.` : ''}`,
      vc
    );
    lockedMaintRef.current = store.maintSettings;
    setLockedMaint(store.maintSettings);
    setPendPump(false);
    wellIdxRef.current = 1;
    setWellIdx(1);
    doneCntRef.current = 0;
    setDoneCnt(0);
    const sid = Date.now();
    sessIdRef.current = sid;
    sessStartRef.current = sid;
    wellStartRef.current = sid;
    wellSecsRef.current = [];
    moveSecsRef.current = [];
    setBanner('');
    setPumpNotice('');

    store.upsertTimerLog({
      id: sid,
      projectId: proj.id,
      projectName: getProjectLabel(proj),
      operator: (opName || '').trim() || DEFAULT_OPERATOR,
      startedBy: store.isAdmin ? 'Yönetici' : 'Operatör',
      startedAt: sid,
      endedAt: null,
      durationSec: 0,
      completedWells: 0,
      status: 'Aktif',
      depthM: effDepth,
      diameterCm: effDia,
      cementPerWellKg: effCem,
      scRatio: proj.scRatio || '1/1',
      downPct: met.downPct,
      bottomMixSec: bmSec,
      effectiveLiterPerMin: met.effectiveLiterPerMin,
      effectiveKgPerMin: met.effectiveKgPerMin,
      rpm: met.rpm,
      bladeCount: met.bladeCount,
      brn: met.brn,
      downSpeedMPerMin: met.downSpeedMPerMin,
      upSpeedMPerMin: met.upSpeedMPerMin,
      downTotalSec: met.downTotalSec,
      upTotalSec: met.upTotalSec,
    });

    enterPhase('down', {
      wellIndex: 1,
      completedCount: 0,
      sessionId: sid,
      sessionStartedAt: sid,
    });

    sendPushAlert(
      'DSM Canlı Delgi Başladı',
      `${getProjectLabel(proj)} · 1. Kuyu başladı (${(opName || '').trim() || DEFAULT_OPERATOR})`,
      'dsm-live-start',
      store.notify
    );

    if (store.isOperator) {
      sendAdminTg(
        `🟢 Operatör ${DEV_TAG} delgiye başladı (${nowHM()})\nProje: ${getProjectLabel(proj)}\nOperatör: ${(opName || '').trim() || DEFAULT_OPERATOR}\n1. Kuyu başladı`
      );
    }
  };

  const stopSession = () => {
    if (!store.canEnterData) return;
    relWL();
    setPaused(false);
    setPh('done');
    setPendPump(false);
    const now = Date.now();
    const dur = sessStartRef.current ? Math.round((now - sessStartRef.current) / 1000) : 0;
    if (sessIdRef.current) {
      store.upsertTimerLog({
        id: sessIdRef.current,
        endedAt: now,
        durationSec: dur,
        completedWells: doneCntRef.current,
        status: 'Tamamlandı',
      });
    }
    dsmSpeak(`Oturum tamamlandı. Toplam ${doneCntRef.current} kuyu kaydedildi.`, vc);
    broadcast({ active: false, phase: 'done' });
    sendPushAlert(
      'DSM Delgi Oturumu Bitti',
      `${proj ? getProjectLabel(proj) : 'Aktif Proje'} · Bu oturumda ${doneCntRef.current} kuyu tamamlandı (${(opName || '').trim() || DEFAULT_OPERATOR})`,
      'dsm-live-end'
    );
    if (store.isOperator) {
      sendAdminTg(
        `🔴 Operatör ${DEV_TAG} delgi oturumunu bitirdi (${nowHM()})\nProje: ${proj ? getProjectLabel(proj) : 'Aktif Proje'}\nYapılan: ${doneCntRef.current} kuyu`
      );
    }
  };

  const resetToIdle = () => {
    relWL();
    setPaused(false);
    setPh('idle');
    setElMs(0);
    setBanner('');
    setPumpNotice('');
    setPendPump(false);
    wellIdxRef.current = 1;
    setWellIdx(1);
    doneCntRef.current = 0;
    setDoneCnt(0);
    broadcast({ active: false, phase: 'idle', wellIndex: 1, completedCount: 0 });
  };

  const completeWellAndStartNext = useCallback(() => {
    addOneWellAuto();
    const newDone = doneCntRef.current + 1;
    const nextW = wellIdxRef.current + 1;
    const wSec = wellStartRef.current
      ? Math.max(1, Math.round((Date.now() - wellStartRef.current) / 1000))
      : 0;
    if (wSec > 0) wellSecsRef.current = [...wellSecsRef.current, wSec];
    const avgW = wellSecsRef.current.length
      ? Math.round(wellSecsRef.current.reduce((a, b) => a + b, 0) / wellSecsRef.current.length)
      : 0;
    const totM = moveSecsRef.current.reduce((a, b) => a + b, 0);
    const avgM = moveSecsRef.current.length ? Math.round(totM / moveSecsRef.current.length) : 0;

    doneCntRef.current = newDone;
    setDoneCnt(newDone);

    if (sessIdRef.current) {
      store.upsertTimerLog({
        id: sessIdRef.current,
        completedWells: newDone,
        durationSec: sessStartRef.current
          ? Math.round((Date.now() - sessStartRef.current) / 1000)
          : 0,
        avgWellSec: avgW,
        avgMoveSec: avgM,
        totalMoveSec: totM,
        moveCount: moveSecsRef.current.length,
      });
    }

    wellIdxRef.current = nextW;
    setWellIdx(nextW);

    let pMsg = '';
    let nextMaint = lockedMaintRef.current;
    let nextMet = met;
    if (pumpSig(store.maintSettings) !== pumpSig(lockedMaintRef.current)) {
      nextMaint = store.maintSettings;
      lockedMaintRef.current = nextMaint;
      setLockedMaint(nextMaint);
      setPendPump(false);
      nextMet = calcDrillingMetrics({
        diameterCm: effDia,
        depthM: effDepth,
        cementPerWellKg: effCem,
        wellCount: proj?.wellCount || 1,
        scRatio: proj?.scRatio || '1/1',
        maint: nextMaint,
        downPctOverride: dpct,
      });
      pMsg = `Pompa çalışma debisi güncellendi (${nextMet ? `${nextMet.effectiveLiterPerMin} L/dk · ${nextMet.effectiveKgPerMin} kg/dk` : ''})`;
      showPn(pMsg);
      store.notify('Pompa çalışma debisi güncellendi');
    }

    dsmBeep(
      [
        [523, 0.11, 0, 0.2],
        [659, 0.11, 0.12, 0.22],
        [784, 0.13, 0.24, 0.24],
        [1046, 0.24, 0.38, 0.25],
      ],
      snd
    );
    dsmVib([100, 50, 180], snd);
    showBn(`✓ ${newDone}. Kuyu Kaydedildi — ${nextW}. Kuyuya Geçiş Sayılıyor`);
    dsmSpeak(
      `${newDone}. kuyu tamamlandı ve kaydedildi. ${nextW}. kuyuya geçiş süresi başladı.`,
      vc
    );

    enterPhase('moving', {
      wellIndex: nextW,
      completedCount: newDone,
      met: nextMet,
      pumpNotice: pMsg,
    });

    sendPushAlert(
      `${newDone}. Kuyu Tamamlandı`,
      `${proj ? getProjectLabel(proj) : 'Aktif Proje'} · ${nextW}. Kuyuya geçildi (${(opName || '').trim() || DEFAULT_OPERATOR})`,
      'dsm-live-well'
    );

    if (store.isOperator) {
      sendAdminTg(
        `✅ Operatör ${DEV_TAG} ${newDone}. kuyuyu tamamladı (${nowHM()})\nProje: ${proj ? getProjectLabel(proj) : 'Aktif Proje'}\nOperatör: ${(opName || '').trim() || DEFAULT_OPERATOR}\n${nextW}. kuyuya geçildi`
      );
    }

    if (proj && effCem > 0) {
      const sg = getProjectSiloKg(proj.id, store.dailyRecords);
      const dk = getProjectWellsDone(proj.id, store.dailyRecords) + 1;
      const rk = Math.round(sg - dk * effCem);
      const sp = sg > 0 ? Math.round((rk / sg) * 100) : 100;
      if (sg > 0 && sp < 20) {
        const sk = `dsm_tg_silo_${proj.id}_${sg}`;
        if (!localStorage.getItem(sk)) {
          try {
            localStorage.setItem(sk, '1');
          } catch {
            // ignore
          }
          sendAdminTg(
            `⚠️ Silo Kritik Uyarı (${nowHM()})\nProje: ${getProjectLabel(proj)}\nSiloda Kalan: ${rk.toLocaleString('tr-TR')} kg (%${Math.max(0, sp)})\nSilobas siparişi zamanı!`
          );
        }
      }
    }
  }, [
    addOneWellAuto,
    store,
    effDia,
    effDepth,
    effCem,
    proj,
    dpct,
    met,
    snd,
    vc,
    opName,
    showPn,
    showBn,
    enterPhase,
  ]);

  const advancePhase = useCallback(() => {
    if (ph === 'down') {
      if (bmSec > 0) {
        dsmBeep(
          [
            [523, 0.14, 0, 0.22],
            [659, 0.16, 0.15, 0.22],
          ],
          snd
        );
        dsmVib([80, 50, 80], snd);
        dsmSpeak(`Tabana ulaşıldı. ${bmSec} saniye dip karıştırma başlıyor.`, vc);
        enterPhase('bottom_mix');
      } else {
        dsmBeep(
          [
            [587, 0.13, 0, 0.22],
            [784, 0.13, 0.14, 0.24],
            [1046, 0.2, 0.28, 0.25],
          ],
          snd
        );
        dsmVib([120, 60, 120, 60, 180], snd);
        showBn('DİP KARIŞTIRMA BİTTİ — ÇIKIŞA GEÇ');
        enterPhase(autoUp ? 'up' : 'wait_up');
      }
    } else if (ph === 'bottom_mix') {
      dsmBeep(
        [
          [587, 0.13, 0, 0.22],
          [784, 0.13, 0.14, 0.24],
          [1046, 0.2, 0.28, 0.25],
        ],
        snd
      );
      dsmVib([120, 60, 120, 60, 180], snd);
      showBn('DİP KARIŞTIRMA BİTTİ — ÇIKIŞA GEÇ');
      dsmSpeak('Dip karıştırma bitti, çıkışa geçin.', vc);
      enterPhase(autoUp ? 'up' : 'wait_up');
    } else if (ph === 'wait_up') {
      dsmBeep(
        [
          [784, 0.12, 0, 0.2],
          [1046, 0.16, 0.13, 0.22],
        ],
        snd
      );
      dsmVib(60, snd);
      enterPhase('up');
    } else if (ph === 'moving') {
      const mSec = Math.max(
        1,
        Math.round((Date.now() - phStartRef.current - pTotRef.current) / 1000)
      );
      moveSecsRef.current = [...moveSecsRef.current, mSec];
      const totM = moveSecsRef.current.reduce((a, b) => a + b, 0);
      const avgM = Math.round(totM / moveSecsRef.current.length);
      const avgW = wellSecsRef.current.length
        ? Math.round(wellSecsRef.current.reduce((a, b) => a + b, 0) / wellSecsRef.current.length)
        : 0;
      if (sessIdRef.current) {
        store.upsertTimerLog({
          id: sessIdRef.current,
          avgWellSec: avgW,
          avgMoveSec: avgM,
          totalMoveSec: totM,
          moveCount: moveSecsRef.current.length,
        });
      }
      wellStartRef.current = Date.now();
      dsmBeep(
        [
          [660, 0.12, 0, 0.2],
          [880, 0.16, 0.13, 0.22],
        ],
        snd
      );
      dsmVib(60, snd);
      showBn(`${wellIdxRef.current}. Kuyu İniş Başladı (Geçiş: ${fmtMMSS(mSec)})`);
      dsmSpeak(`${wellIdxRef.current}. kuyu iniş başladı.`, vc);
      enterPhase('down');
    } else if (ph === 'up') {
      completeWellAndStartNext();
    }
  }, [ph, bmSec, autoUp, snd, vc, enterPhase, showBn, completeWellAndStartNext, store]);

  const togglePause = () => {
    if (paused) {
      pTotRef.current += Math.max(0, Date.now() - pStartRef.current);
      pStartRef.current = 0;
      setPaused(false);
      broadcast({ paused: false, pausedTotalMs: pTotRef.current, pauseStartMs: 0 });
      dsmSpeak('Delgi devam ediyor.', vc);
      if (store.isOperator) {
        sendAdminTg(
          `▶ Operatör ${DEV_TAG} delgiye devam etti (${nowHM()}) · ${wellIdxRef.current}. Kuyu`
        );
      }
    } else {
      const now = Date.now();
      pStartRef.current = now;
      setPaused(true);
      broadcast({ paused: true, pauseStartMs: now });
      dsmSpeak('Delgi duraklatıldı.', vc);
      if (store.isOperator) {
        sendAdminTg(
          `⏸ Operatör ${DEV_TAG} delgiyi duraklattı (${nowHM()}) · ${wellIdxRef.current}. Kuyu`
        );
      }
    }
  };

  useEffect(() => {
    const active = !paused && isRunning;
    if (active) reqWL();
    else relWL();
    const onVis = () => {
      if (document.visibilityState === 'visible' && active) reqWL();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      relWL();
    };
  }, [paused, isRunning, reqWL, relWL]);

  useEffect(() => {
    if (paused || (ph !== 'down' && ph !== 'bottom_mix' && ph !== 'up' && ph !== 'moving')) return;
    const tick = () => {
      const ms = Math.max(0, Date.now() - phStartRef.current - pTotRef.current);
      setElMs(ms);
      const s = ms / 1000;
      if (ph === 'down' && met && met.downTotalSec !== null && met.downTotalSec > 0) {
        const prog = Math.min(1, s / met.downTotalSec);
        const curM = Math.floor(prog * met.depthM);
        if (curM >= 1 && curM < Math.ceil(met.depthM) && curM !== lastMRef.current) {
          lastMRef.current = curM;
          dsmBeep([[740, 0.06, 0, 0.12]], snd);
          dsmVib(30, snd);
          dsmSpeak(`${curM} metre`, vc);
        }
        if (s >= met.downTotalSec) {
          advancePhase();
        }
      } else if (ph === 'bottom_mix') {
        const rem = Math.ceil(bmSec - s);
        if (rem >= 1 && rem <= 3 && rem !== lastCdRef.current) {
          lastCdRef.current = rem;
          dsmBeep([[880, 0.08, 0, 0.2]], snd);
          dsmVib(45, snd);
          dsmSpeak(String(rem), vc);
        }
        if (s >= bmSec) {
          advancePhase();
        }
      } else if (ph === 'up' && met && met.upTotalSec !== null && met.upTotalSec > 0) {
        const prog = Math.min(1, s / met.upTotalSec);
        const upM = Math.floor(prog * met.depthM);
        if (upM >= 1 && upM < Math.ceil(met.depthM) && upM !== lastMRef.current) {
          lastMRef.current = upM;
          dsmBeep([[880, 0.06, 0, 0.12]], snd);
          dsmVib(30, snd);
          const remM = Math.max(1, Math.round(met.depthM - upM));
          if (remM % 2 === 0 || remM === 1) dsmSpeak(`Kalan ${remM} metre`, vc);
        }
        if (s >= met.upTotalSec) {
          advancePhase();
        }
      }
    };
    tick();
    const iv = window.setInterval(tick, 100);
    const onVis = () => {
      if (document.visibilityState === 'visible') tick();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.clearInterval(iv);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [paused, ph, met, bmSec, snd, vc, advancePhase]);

  const panelBg = isDark ? '#111528' : '#FFFFFF';
  const subBg = isDark ? 'rgba(255,255,255,0.05)' : '#F1F5F9';
  const bdCol = isDark ? 'rgba(255,255,255,0.1)' : 'rgba(15,23,42,0.12)';
  const txtMain = isDark ? '#F8FAFC' : '#0F172A';
  const txtSub = isDark ? '#94A3B8' : '#475569';

  const renderLiveCore = (cfg: LiveCoreConfig) => {
    const {
      cPh,
      cElSec,
      cDepth,
      cDTot,
      cUTot,
      cBmSec,
      cDownPct,
      cUpPct,
      cDSpd,
      cUSpd,
      cDSpm,
      cUSpm,
      cLpm,
      cTotL,
      cCem,
      cPaused,
      cProjId,
      cRpm,
      cBrn,
      cDosage,
    } = cfg;

    const dProg = cPh === 'down' ? (cDTot ? Math.min(1, cElSec / cDTot) : 0.5) : 1;
    const uProg = cPh === 'up' ? (cUTot ? Math.min(1, cElSec / cUTot) : 0.5) : 0;
    const bDep =
      cPh === 'down'
        ? cDTot
          ? dProg * cDepth
          : 0
        : cPh === 'bottom_mix' || cPh === 'wait_up'
          ? cDepth
          : cPh === 'up'
            ? cUTot
              ? Math.max(0, cDepth * (1 - uProg))
              : cDepth
            : 0;

    const frac =
      cPh === 'down'
        ? ((cDownPct || 0) / 100) * (cDTot ? dProg : 0)
        : cPh === 'bottom_mix' || cPh === 'wait_up'
          ? (cDownPct || 0) / 100
          : (cDownPct || 0) / 100 + ((cUpPct || 0) / 100) * (cUTot ? uProg : 0);

    const pL = Math.round((cTotL || 0) * frac);
    const pKg = Math.round((cCem || 0) * frac);
    const dT = cDTot || 0;
    const uT = cUTot || 0;
    const totTarget = dT + (cBmSec || 0) + uT;
    const totRem =
      cPh === 'down'
        ? Math.max(0, dT - cElSec + (cBmSec || 0) + uT)
        : cPh === 'bottom_mix'
          ? Math.max(0, cBmSec - cElSec + uT)
          : cPh === 'wait_up'
            ? uT
            : Math.max(0, uT - cElSec);
    const totEl = Math.max(0, totTarget - totRem);

    const svgH = 184;
    const topY = 14;
    const botY = 172;
    const colH = botY - topY;
    const bitY = cDepth > 0 ? topY + (bDep / cDepth) * colH : topY;

    const ticks: number[] = [];
    if (cDepth > 0) {
      const step = cDepth <= 10 ? 2 : cDepth <= 20 ? 4 : 5;
      for (let m = 0; m <= cDepth; m += step) ticks.push(m);
      if (ticks[ticks.length - 1] !== cDepth) ticks.push(cDepth);
    }

    const phCol =
      cPh === 'down'
        ? '#38BDF8'
        : cPh === 'up'
          ? '#10D98B'
          : cPh === 'moving'
            ? '#A855F7'
            : '#F59E0B';
    const phLbl =
      cPh === 'down'
        ? '▼ İNİŞ'
        : cPh === 'bottom_mix'
          ? '⟳ DİP KARIŞIM'
          : cPh === 'wait_up'
            ? '✓ ÇIKIŞA HAZIR'
            : cPh === 'moving'
              ? '🚶 KUYU GEÇİŞİ'
              : '▲ ÇIKIŞ';

    const bigVal =
      cPh === 'bottom_mix'
        ? `${Math.max(0, Math.ceil(cBmSec - cElSec))}`
        : cPh === 'wait_up'
          ? 'HAZIR'
          : cPh === 'moving'
            ? fmtMMSS(cElSec)
            : bDep.toFixed(1).replace('.', ',');
    const bigUnit = cPh === 'bottom_mix' ? 'sn' : cPh === 'wait_up' || cPh === 'moving' ? '' : 'm';

    const stSt = (act: boolean, dn: boolean): React.CSSProperties =>
      act
        ? { backgroundColor: `${phCol}22`, borderColor: phCol, color: phCol, fontWeight: 900 }
        : dn
          ? {
              backgroundColor: 'rgba(16,217,139,0.12)',
              borderColor: 'rgba(16,217,139,0.35)',
              color: '#10D98B',
              fontWeight: 700,
            }
          : {
              backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : 'rgba(15,23,42,0.03)',
              borderColor: bdCol,
              color: txtSub,
              fontWeight: 600,
            };

    const renderLedBar = (rat: number, col: string, wCol: string) => (
      <div className="flex gap-[2px] h-[5px] mt-1.5">
        {Array.from({ length: 14 }, (_, i) => {
          const on = i < Math.round(Math.max(0, Math.min(1, rat)) * 14);
          return (
            <div
              key={i}
              className="flex-1 rounded-[1.5px]"
              style={{
                backgroundColor: !on
                  ? isDark
                    ? 'rgba(255,255,255,0.09)'
                    : 'rgba(15,23,42,0.1)'
                  : i >= 11
                    ? wCol
                    : col,
              }}
            />
          );
        })}
      </div>
    );

    const curSpd = cPh === 'down' ? Number(cDSpd) || 0 : cPh === 'up' ? Number(cUSpd) || 0 : 0;
    const rpmV = Math.round(cRpm ?? met?.rpm ?? 35);
    const brnV = Math.round(cBrn ?? met?.brn ?? 480);
    const dosV = Math.round(cDosage ?? met?.cementDosageKgPerM3 ?? 0);

    const sg = cProjId ? getProjectSiloKg(cProjId, store.dailyRecords) : 0;
    const doneW = cProjId ? getProjectWellsDone(cProjId, store.dailyRecords) : 0;
    const usedLive = Math.round(doneW * (cCem || 0) + pKg);
    const liveK = Math.round(sg - usedLive);
    const sPct = sg > 0 ? Math.max(0, Math.min(100, Math.round((liveK / sg) * 100))) : 0;
    const wLeft = cCem > 0 ? Math.max(0, Math.floor(liveK / cCem)) : 0;
    const sCol = sPct < 15 ? '#FB7185' : sPct < 30 ? '#F59E0B' : '#10D98B';

    return (
      <div className="space-y-3">
        <div
          className="rounded-2xl p-3 border"
          style={{ backgroundColor: subBg, borderColor: `${phCol}55` }}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div
                className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-[11px] font-black tracking-wider uppercase"
                style={{ backgroundColor: `${phCol}22`, color: phCol }}
              >
                {phLbl}
              </div>
              <div
                className="font-mono font-black tracking-tight tabular-nums mt-1 flex items-baseline gap-1"
                style={{ fontSize: 'clamp(2.2rem, 10vw, 2.8rem)', lineHeight: 1, color: phCol }}
              >
                {bigVal}
                {bigUnit && (
                  <span style={{ fontSize: '1.15rem', color: txtSub }}>{bigUnit}</span>
                )}
              </div>
            </div>
            <div className="text-right shrink-0">
              <div
                className="text-[9px] font-bold uppercase tracking-wider"
                style={{ color: cPaused ? '#F59E0B' : txtSub }}
              >
                {cPaused
                  ? '⏸ DURAKLATILDI'
                  : cPh === 'moving'
                    ? 'MAKİNE YÜRÜYÜŞÜ'
                    : 'KALAN SÜRE'}
              </div>
              <div
                className="font-mono font-black tracking-tight tabular-nums mt-0.5"
                style={{
                  fontSize: 'clamp(1.85rem, 8.5vw, 2.35rem)',
                  lineHeight: 1.05,
                  color: cPh === 'bottom_mix' || cPh === 'wait_up' ? '#F59E0B' : txtMain,
                }}
              >
                {cPh === 'moving'
                  ? 'HAZIR'
                  : totTarget > 0
                    ? fmtMMSS(totRem)
                    : fmtMMSS(cElSec)}
              </div>
              <div
                className="text-[10px] font-mono tabular-nums mt-0.5"
                style={{ color: txtSub }}
              >
                {cPh === 'moving'
                  ? 'Konumlanınca yeni kuyuyu başlat'
                  : `Geçen: ${fmtMMSS(totEl)} · Hedef ${fmtMMSS(totTarget)}`}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-1.5 mt-2.5 text-[10px] text-center font-mono">
            <div className="py-1 rounded-lg border" style={stSt(cPh === 'down', cPh !== 'down')}>
              1. İNİŞ
            </div>
            <div
              className="py-1 rounded-lg border"
              style={stSt(cPh === 'bottom_mix' || cPh === 'wait_up', cPh === 'up')}
            >
              2. DİP KARIŞIM
            </div>
            <div className="py-1 rounded-lg border" style={stSt(cPh === 'up', false)}>
              3. ÇIKIŞ
            </div>
          </div>
        </div>

        {/* Drill Soil Column SVG + Bauer LED Metrics */}
        <div
          className="grid items-center gap-2.5"
          style={{ gridTemplateColumns: '114px 1fr' }}
        >
          <div className="flex justify-center">
            <svg viewBox={`0 0 114 ${svgH}`} width={114} height={svgH} className="overflow-visible">
              <line
                x1={26}
                y1={topY}
                x2={108}
                y2={topY}
                stroke={txtSub}
                strokeWidth={1.2}
                strokeDasharray="3 3"
              />
              <rect
                x={44}
                y={topY}
                width={44}
                height={colH}
                rx={8}
                fill={isDark ? 'rgba(255,255,255,0.04)' : 'rgba(15,23,42,0.05)'}
                stroke={bdCol}
                strokeWidth={1.4}
              />
              {cPh === 'down' && (
                <rect
                  x={45}
                  y={topY}
                  width={42}
                  height={Math.max(4, bitY - topY)}
                  rx={7}
                  fill="rgba(59,130,246,0.34)"
                />
              )}
              {(cPh === 'bottom_mix' || cPh === 'wait_up') && (
                <rect
                  x={45}
                  y={topY}
                  width={42}
                  height={colH}
                  rx={7}
                  fill="rgba(245,158,11,0.28)"
                />
              )}
              {cPh === 'up' && (
                <>
                  <rect
                    x={45}
                    y={topY}
                    width={42}
                    height={colH}
                    rx={7}
                    fill="rgba(59,130,246,0.18)"
                  />
                  <rect
                    x={45}
                    y={bitY}
                    width={42}
                    height={Math.max(4, botY - bitY)}
                    rx={7}
                    fill="rgba(16,217,139,0.44)"
                  />
                </>
              )}
              <line
                x1={66}
                y1={2}
                x2={66}
                y2={Math.max(8, bitY - 24)}
                stroke={isDark ? '#CBD5E1' : '#475569'}
                strokeWidth={4.5}
                strokeLinecap="round"
              />
              <g transform={`translate(66,${bitY})`}>
                <rect
                  x={-5}
                  y={-34}
                  width={10}
                  height={7}
                  rx={1.5}
                  fill={isDark ? '#94A3B8' : '#64748B'}
                  stroke={isDark ? '#E2E8F0' : '#334155'}
                  strokeWidth={0.8}
                />
                <rect
                  x={-3.2}
                  y={-28}
                  width={6.4}
                  height={26}
                  rx={1.5}
                  fill={isDark ? '#E2E8F0' : '#64748B'}
                />
                <rect
                  x={-4.2}
                  y={-3}
                  width={8.4}
                  height={6}
                  rx={1.5}
                  fill={isDark ? '#94A3B8' : '#475569'}
                />
                <g
                  className={
                    !cPaused && (cPh === 'down' || cPh === 'up')
                      ? 'dsm-spin'
                      : !cPaused && cPh === 'bottom_mix'
                        ? 'dsm-spin-fast'
                        : ''
                  }
                >
                  <rect
                    x={-17}
                    y={-26}
                    width={34}
                    height={4}
                    rx={1.5}
                    fill={isDark ? '#CBD5E1' : '#475569'}
                  />
                  <polygon
                    points="-9,-18 9,-15 9,-12 -9,-15"
                    fill={isDark ? '#94A3B8' : '#475569'}
                  />
                  <path
                    d="M-20,-9 Q-11,-14 -3,-9 L-3,-3 L-20,-3 Z M3,-9 Q11,-14 20,-9 L20,-3 L3,-3 Z"
                    fill={isDark ? '#CBD5E1' : '#475569'}
                    stroke={isDark ? '#F8FAFC' : '#1E293B'}
                    strokeWidth={0.7}
                  />
                  {[-17, -13, -9, -5, 5, 9, 13, 17].map((tx) => (
                    <polygon
                      key={tx}
                      points={`${tx - 1.6},-3 ${tx + 1.6},-3 ${tx},1.5`}
                      fill="#EF4444"
                    />
                  ))}
                  <circle cx={-5.5} cy={1.5} r={1.7} fill="#EF4444" />
                  <circle cx={5.5} cy={1.5} r={1.7} fill="#EF4444" />
                </g>
                <polygon points="-4,3 4,3 0,8.5" fill="#EF4444" />
                {cPh === 'bottom_mix' && !cPaused && (
                  <circle
                    cx={0}
                    cy={-4}
                    r={23}
                    fill="none"
                    stroke="#F59E0B"
                    strokeWidth={2}
                    strokeDasharray="6 5"
                    className="animate-spin"
                  />
                )}
              </g>
              {ticks.map((m) => {
                const ty = topY + (m / cDepth) * colH;
                return (
                  <g key={m}>
                    <line x1={36} y1={ty} x2={42} y2={ty} stroke={txtSub} strokeWidth={1} />
                    <text
                      x={33}
                      y={ty + 3}
                      textAnchor="end"
                      fontSize={9}
                      fontFamily="monospace"
                      fill={txtSub}
                    >
                      {m}m
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          <div className="space-y-2 font-mono tabular-nums min-w-0">
            <div
              className="rounded-2xl px-3 py-2 border"
              style={{ backgroundColor: subBg, borderColor: bdCol }}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-[9px] font-bold tracking-wider" style={{ color: txtSub }}>
                  HEDEF HIZ
                </span>
                <span className="text-[10px]" style={{ color: txtSub }}>
                  {cPh === 'down' && cDSpm !== null
                    ? `${cDSpm} sn/m`
                    : cPh === 'up' && cUSpm !== null
                      ? `${cUSpm} sn/m`
                      : `${cLpm} L/dk`}
                </span>
              </div>
              <div className="flex items-baseline justify-between gap-1 mt-0.5">
                <span
                  className="text-sm font-black"
                  style={{
                    color: cPh === 'bottom_mix' || cPh === 'wait_up' ? '#F59E0B' : '#4ADE80',
                  }}
                >
                  {cPh === 'down'
                    ? cDSpd !== null
                      ? `${Number(cDSpd).toFixed(2).replace('.', ',')} m/dk`
                      : 'Serbest'
                    : cPh === 'up'
                      ? cUSpd !== null
                        ? `${Number(cUSpd).toFixed(2).replace('.', ',')} m/dk`
                        : 'Karıştırma'
                      : 'Taban'}
                </span>
                <span className="text-[10px] font-bold text-amber-400">
                  {rpmV} RPM · {brnV}
                </span>
              </div>
              {renderLedBar(curSpd > 0 ? Math.min(1, curSpd / 1.6) : 0.18, '#22C55E', '#EF4444')}
            </div>

            <div
              className="rounded-2xl px-3 py-2 border"
              style={{ backgroundColor: subBg, borderColor: bdCol }}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-[9px] font-bold tracking-wider" style={{ color: txtSub }}>
                  TEORİK ŞERBET
                </span>
                <span className="text-[10px] text-cyan-400">{Math.round(cLpm || 0)} L/dk</span>
              </div>
              <div className="text-sm font-black mt-0.5">
                {pL.toLocaleString('tr-TR')}{' '}
                <span className="text-[10px] font-normal" style={{ color: txtSub }}>
                  / {(cTotL || 0).toLocaleString('tr-TR')} L
                </span>
              </div>
              {renderLedBar(cTotL > 0 ? pL / cTotL : 0, '#22D3EE', '#10D98B')}
            </div>

            <div
              className="rounded-2xl px-3 py-2 border"
              style={{ backgroundColor: subBg, borderColor: bdCol }}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-[9px] font-bold tracking-wider" style={{ color: txtSub }}>
                  TEORİK ÇİMENTO
                </span>
                {dosV > 0 && <span className="text-[10px] text-amber-400">{dosV} kg/m³</span>}
              </div>
              <div className="text-sm font-black mt-0.5">
                {pKg.toLocaleString('tr-TR')}{' '}
                <span className="text-[10px] font-normal" style={{ color: txtSub }}>
                  / {(cCem || 0).toLocaleString('tr-TR')} kg
                </span>
              </div>
              {renderLedBar(cCem > 0 ? pKg / cCem : 0, '#FACC15', '#10D98B')}
            </div>
          </div>
        </div>

        {/* Live Silo Remaining Strip */}
        {Boolean(cProjId) && (
          <div
            className="rounded-2xl p-2.5 border font-mono tabular-nums space-y-2"
            style={{
              backgroundColor: subBg,
              borderColor: sPct < 30 && sg > 0 ? `${sCol}55` : bdCol,
            }}
          >
            <div className="grid grid-cols-2 gap-2">
              <div>
                <div
                  className="text-[9px] font-bold uppercase tracking-wider"
                  style={{ color: txtSub }}
                >
                  Harcanan
                </div>
                <div className="text-xs font-black mt-0.5" style={{ color: txtMain }}>
                  {usedLive.toLocaleString('tr-TR')} kg
                </div>
                <div className="text-[10px]" style={{ color: txtSub }}>
                  {doneW} kuyu yapıldı
                </div>
              </div>
              <div className="text-right">
                <div
                  className="text-[9px] font-bold uppercase tracking-wider"
                  style={{ color: sCol }}
                >
                  Siloda Kalan (%{sPct})
                </div>
                <div className="text-xs font-black mt-0.5" style={{ color: sCol }}>
                  {liveK.toLocaleString('tr-TR')} kg
                </div>
                <div className="text-[10px]" style={{ color: txtSub }}>
                  ~{wLeft} kuyu yapılır
                </div>
              </div>
            </div>
            <div
              className="w-full h-1.5 rounded-full overflow-hidden"
              style={{
                backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.08)',
              }}
            >
              <div
                className="h-full rounded-full transition-all"
                style={{ width: `${sPct}%`, backgroundColor: sCol }}
              />
            </div>
          </div>
        )}
      </div>
    );
  };

  // REMOTE LIVE VIEWER MODE
  if (viewingRemote && remoteLive) {
    const rl = remoteLive;
    const rElSec = rl.phaseStartMs
      ? Math.max(
          0,
          ((rl.paused ? (rl.pauseStartMs ?? nowTick) : nowTick) -
            rl.phaseStartMs -
            (rl.pausedTotalMs || 0)) /
            1000
        )
      : 0;
    const rProjDone = getProjectWellsDone(rl.projectId, store.dailyRecords);

    const handleAdminRemoteStop = () => {
      const now = Date.now();
      const dur = rl.sessionStartedAt ? Math.round((now - rl.sessionStartedAt) / 1000) : 0;
      if (rl.sessionId) {
        store.upsertTimerLog({
          id: rl.sessionId,
          projectId: rl.projectId,
          projectName: rl.projectName,
          operator: rl.operator,
          startedBy: rl.startedBy || 'Operatör',
          startedAt: rl.sessionStartedAt || now,
          endedAt: now,
          durationSec: dur,
          completedWells: rl.completedCount || 0,
          status: 'Yönetici İptal Etti',
        });
      }
      const stopped: LiveTimerState = { ...rl, active: false, phase: 'done', updatedAt: now };
      store.setLiveTimer(stopped);
      pushLiveTimer(stopped);
      setConfirmRemoteStop(false);
      store.notify('Canlı delgi yönetici tarafından durduruldu');
    };

    return (
      <div className="max-w-2xl mx-auto space-y-3 pb-6" style={{ color: txtMain }}>
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 px-3.5 h-9 rounded-full text-xs font-bold border cursor-pointer"
            style={{ backgroundColor: panelBg, borderColor: bdCol, color: txtMain }}
          >
            ← Özet&apos;e Dön
          </button>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => subscribeWebPush(store.notify)}
              className="px-2.5 h-9 rounded-full text-[11px] font-bold border cursor-pointer"
              style={{ backgroundColor: panelBg, borderColor: bdCol, color: txtMain }}
            >
              🔔 Bildirim Aç
            </button>
            <div className="inline-flex items-center gap-1.5 px-3 h-9 rounded-full text-xs font-black border border-emerald-400/40 bg-emerald-400/15 text-emerald-400">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse inline-block" />
              <span>CANLI</span>
            </div>
          </div>
        </div>

        <div
          className="rounded-[22px] border p-3.5 space-y-2.5"
          style={{ backgroundColor: panelBg, borderColor: bdCol }}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-widest text-emerald-400">
                SAHADA AKTİF DELGİ
              </p>
              <h1 className="text-base sm:text-lg font-extrabold truncate mt-0.5">
                {rl.projectName || 'Aktif Proje'}
              </h1>
            </div>
            <span
              className="px-3 py-1 rounded-full text-xs font-bold border shrink-0"
              style={{ backgroundColor: subBg, borderColor: bdCol, color: txtMain }}
            >
              Op: {rl.operator || DEFAULT_OPERATOR}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2 text-center font-mono tabular-nums">
            <div className="rounded-2xl p-2 border bg-blue-500/10 border-blue-500/30">
              <div className="text-[10px] font-bold text-blue-400">AKTİF KUYU</div>
              <div className="text-lg font-black">{rl.wellIndex || 1}. Kuyu</div>
            </div>
            <div className="rounded-2xl p-2 border bg-emerald-400/10 border-emerald-400/30">
              <div className="text-[10px] font-bold text-emerald-400">BU OTURUM</div>
              <div className="text-lg font-black">{rl.completedCount || 0} Kuyu</div>
            </div>
            <div
              className="rounded-2xl p-2 border"
              style={{ backgroundColor: subBg, borderColor: bdCol }}
            >
              <div className="text-[10px] font-bold" style={{ color: txtSub }}>
                PROJE TOPLAM
              </div>
              <div className="text-lg font-black">{rProjDone} Kuyu</div>
            </div>
          </div>

          {rl.pumpNotice && (
            <div className="rounded-xl px-3 py-2 text-xs font-bold text-center border bg-blue-500/12 border-blue-500/35 text-blue-400">
              ⚡ {rl.pumpNotice}
            </div>
          )}
        </div>

        <div
          className="rounded-[24px] border p-4"
          style={{ backgroundColor: panelBg, borderColor: '#10D98B' }}
        >
          {renderLiveCore({
            cPh: rl.phase || 'down',
            cElSec: rElSec,
            cDepth: rl.depthM || 0,
            cDTot: rl.downTotalSec ?? null,
            cUTot: rl.upTotalSec ?? null,
            cBmSec: rl.bottomMixSec || 10,
            cDownPct: rl.downPct ?? 50,
            cUpPct: 100 - (rl.downPct ?? 50),
            cDSpd: rl.downSpeedMPerMin ?? null,
            cUSpd: rl.upSpeedMPerMin ?? null,
            cDSpm: rl.downSecPerMeter ?? null,
            cUSpm: rl.upSecPerMeter ?? null,
            cLpm: rl.effectiveLiterPerMin || 0,
            cKpm: rl.effectiveKgPerMin || 0,
            cTotL: rl.totalLiters || 0,
            cCem: rl.cementPerWellKg || 0,
            cPaused: Boolean(rl.paused),
            cProjId: rl.projectId,
            cRpm: rl.rpm,
            cBrn: rl.brn,
          })}
        </div>

        {store.isAdmin ? (
          !confirmRemoteStop ? (
            <button
              type="button"
              onClick={() => setConfirmRemoteStop(true)}
              className="w-full py-3 rounded-2xl text-xs font-extrabold border border-rose-500/45 bg-rose-500/14 text-rose-400 cursor-pointer"
            >
              ■ Delgiyi İptal Et / Durdur (Yönetici)
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleAdminRemoteStop}
                className="flex-1 py-3 rounded-2xl text-xs font-extrabold bg-rose-500 text-white cursor-pointer"
              >
                Evet, Delgiyi Durdur
              </button>
              <button
                type="button"
                onClick={() => setConfirmRemoteStop(false)}
                className="px-4 py-3 rounded-2xl text-xs font-bold border cursor-pointer"
                style={{ borderColor: bdCol, color: txtMain }}
              >
                Vazgeç
              </button>
            </div>
          )
        ) : (
          <p className="text-center text-[11px] font-medium py-1" style={{ color: txtSub }}>
            Canlı izleme modu · Durdurma yetkisi sadece yöneticidedir
          </p>
        )}
      </div>
    );
  }

  // GUEST WITH NO ACTIVE LIVE SESSION
  if (!store.canEnterData && !viewingRemote) {
    return (
      <div className="max-w-2xl mx-auto space-y-3 pb-6" style={{ color: txtMain }}>
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 px-3.5 h-9 rounded-full text-xs font-bold border cursor-pointer"
          style={{ backgroundColor: panelBg, borderColor: bdCol, color: txtMain }}
        >
          ← Özet&apos;e Dön
        </button>
        <div
          className="rounded-[24px] border p-6 text-center space-y-2"
          style={{ backgroundColor: panelBg, borderColor: bdCol }}
        >
          <div className="text-3xl">⏱</div>
          <h2 className="text-base font-extrabold">Şu Anda Aktif Canlı Delgi Yok</h2>
          <p className="text-xs" style={{ color: txtSub }}>
            Yönetici sahada Canlı Kronometre&apos;yi başlattığında kaçıncı kuyuda olunduğu, kaç
            kuyu yapıldığı ve canlı derinlik burada otomatik görünecektir.
          </p>
          <button
            type="button"
            onClick={() => subscribeWebPush(store.notify)}
            className="mt-2 inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full text-xs font-extrabold bg-blue-500 text-white cursor-pointer"
          >
            🔔 Kilit Ekranı Bildirimlerini Aç
          </button>
        </div>
      </div>
    );
  }

  const dTot = met?.downTotalSec ?? null;
  const uTot = met?.upTotalSec ?? null;
  const targetTotalSec = (dTot || 0) + bmSec + (uTot || 0);
  const accent =
    ph === 'down'
      ? '#3B82F6'
      : ph === 'bottom_mix' || ph === 'wait_up'
        ? '#F59E0B'
        : ph === 'up' || ph === 'done'
          ? '#10D98B'
          : '#3B82F6';
  const brnCol =
    met?.brnStatus === 'good'
      ? '#10D98B'
      : met?.brnStatus === 'borderline'
        ? '#F59E0B'
        : '#FB7185';
  const projTotalDone = proj ? getProjectWellsDone(proj.id, store.dailyRecords) : 0;

  return (
    <div className="max-w-2xl mx-auto space-y-3 pb-6" style={{ color: txtMain }}>
      {/* Top Action Row */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => {
            relWL();
            onBack();
          }}
          className="inline-flex items-center gap-1.5 px-3.5 h-9 rounded-full text-xs font-bold border cursor-pointer"
          style={{ backgroundColor: panelBg, borderColor: bdCol, color: txtMain }}
        >
          ← Özet&apos;e Dön
        </button>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={toggleVc}
            title={vc ? 'Sesli Koç Açık (Kapat)' : 'Sesli Koç Kapalı (Aç)'}
            className="px-3 h-9 rounded-full text-xs font-bold border cursor-pointer"
            style={{
              backgroundColor: vc ? 'rgba(59,130,246,0.16)' : panelBg,
              borderColor: vc ? 'rgba(59,130,246,0.4)' : bdCol,
              color: vc ? '#60A5FA' : txtSub,
            }}
          >
            {vc ? '🗣️ Sesli Koç' : '🗣️ Koç Kapalı'}
          </button>
          <button
            type="button"
            onClick={toggleSnd}
            className="px-2.5 h-9 rounded-full text-xs font-bold border cursor-pointer"
            style={{
              backgroundColor: snd ? 'rgba(16,217,139,0.15)' : panelBg,
              borderColor: snd ? 'rgba(16,217,139,0.35)' : bdCol,
              color: snd ? '#10D98B' : txtSub,
            }}
          >
            {snd ? '🔊 Bip' : '🔇'}
          </button>
        </div>
      </div>

      {/* Project & BRN Calibration Card */}
      <div
        className="rounded-[22px] border p-3.5 space-y-2.5"
        style={{ backgroundColor: panelBg, borderColor: bdCol }}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            <p
              className="text-[10px] font-bold uppercase tracking-widest"
              style={{ color: isRunning ? '#10D98B' : '#3B82F6' }}
            >
              {isRunning ? 'CANLI YAYIN AKTİF' : 'CANLI KUYU KRONOMETRESİ'}
            </p>
            <h1 className="text-base sm:text-lg font-extrabold truncate mt-0.5">
              {proj ? getProjectLabel(proj) : 'Aktif Proje Yok'}
            </h1>
          </div>
          {!isRunning && ph !== 'done' && store.projects.length > 1 && (
            <select
              value={pid}
              onChange={(e) => setPid(Number(e.target.value))}
              aria-label="Proje seç"
              className="max-w-[165px] px-2.5 py-1.5 rounded-xl border text-xs font-bold outline-none"
              style={{ backgroundColor: subBg, borderColor: bdCol, color: txtMain }}
            >
              {store.projects.map((p) => (
                <option key={p.id} value={p.id} disabled={isProjDone(p)}>
                  {getProjectLabel(p)}
                  {isProjDone(p) ? ' (Bitti)' : ''}
                </option>
              ))}
            </select>
          )}
        </div>

        {/* Top Start Drilling Button */}
        {ph === 'idle' && met && (
          <button
            type="button"
            disabled={(customOp && !opName.trim()) || !proj || isProjDone(proj)}
            onClick={startSession}
            className="w-full py-4 rounded-2xl text-base font-black tracking-wide shadow-lg cursor-pointer disabled:opacity-50"
            style={{
              backgroundColor: '#3B82F6',
              color: '#FFFFFF',
              boxShadow: '0 10px 28px rgba(59,130,246,0.4)',
            }}
          >
            {!proj || isProjDone(proj)
              ? 'Tamamlanmış Projede Delgi Başlatılamaz'
              : `▶ Delgiyi Başlat (1. Kuyu · ${(opName || '').trim() || DEFAULT_OPERATOR})`}
          </button>
        )}

        {/* Active Well Counter Strip */}
        {isRunning && (
          <div className="grid grid-cols-3 gap-2 text-center font-mono tabular-nums">
            <div className="rounded-2xl p-2 border bg-blue-500/10 border-blue-500/30">
              <div className="text-[10px] font-bold text-blue-400">AKTİF KUYU</div>
              <div className="text-lg font-black">{wellIdx}. Kuyu</div>
            </div>
            <div className="rounded-2xl p-2 border bg-emerald-400/10 border-emerald-400/30">
              <div className="text-[10px] font-bold text-emerald-400">BU OTURUM</div>
              <div className="text-lg font-black">{doneCnt} Kuyu</div>
            </div>
            <div
              className="rounded-2xl p-2 border"
              style={{ backgroundColor: subBg, borderColor: bdCol }}
            >
              <div className="text-[10px] font-bold" style={{ color: txtSub }}>
                OPERATÖR
              </div>
              <div className="text-xs font-black truncate mt-1">
                {(opName || '').trim() || DEFAULT_OPERATOR}
              </div>
            </div>
          </div>
        )}

        {/* BRN & Calibration Badges */}
        {met && (
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono tabular-nums">
            <span
              className="px-2.5 py-1 rounded-xl border font-bold"
              style={{ backgroundColor: subBg, borderColor: bdCol, color: txtMain }}
            >
              {effDepth} m · Ø{effDia} cm
            </span>
            <span
              className="px-2.5 py-1 rounded-xl border font-bold text-blue-400"
              style={{ backgroundColor: subBg, borderColor: bdCol }}
            >
              {met.effectiveLiterPerMin} L/dk ({met.effectiveKgPerMin} kg/dk)
            </span>
            <span
              className="px-2.5 py-1 rounded-xl border font-bold"
              style={{ backgroundColor: subBg, borderColor: bdCol, color: txtSub }}
            >
              {met.rpm} RPM · {met.bladeCount} Bıçak
            </span>
            <span
              className="px-2.5 py-1 rounded-xl border font-bold"
              style={{
                backgroundColor: `${brnCol}18`,
                borderColor: `${brnCol}44`,
                color: brnCol,
              }}
            >
              BRN {met.brn} ({met.brnLabel})
            </span>
          </div>
        )}

        {/* Pre-start Settings */}
        {!isRunning && ph !== 'done' && (
          <div className="space-y-2.5 pt-2 border-t" style={{ borderColor: bdCol }}>
            <div>
              <span
                className="block text-[10px] font-bold uppercase tracking-wider mb-1"
                style={{ color: txtSub }}
              >
                Operatör Seçimi (Delgiye Başlamadan)
              </span>
              <div className="flex flex-wrap gap-1.5">
                {PRESET_OPERATORS.map((op) => {
                  const sel = !customOp && opName === op;
                  return (
                    <button
                      key={op}
                      type="button"
                      onClick={() => {
                        setCustomOp(false);
                        saveOperator(op);
                      }}
                      className="px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer"
                      style={{
                        backgroundColor: sel ? '#3B82F6' : subBg,
                        borderColor: sel ? '#3B82F6' : bdCol,
                        color: sel ? '#FFFFFF' : txtMain,
                      }}
                    >
                      {op}
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => {
                    setCustomOp(true);
                    setOpName('');
                  }}
                  className="px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer"
                  style={{
                    backgroundColor: customOp ? '#3B82F6' : subBg,
                    borderColor: customOp ? '#3B82F6' : bdCol,
                    color: customOp ? '#FFFFFF' : txtMain,
                  }}
                >
                  Diğer...
                </button>
              </div>
              {customOp && (
                <input
                  type="text"
                  placeholder="Operatör adı yazın..."
                  value={opName}
                  onChange={(ev) => saveOperator(ev.target.value)}
                  className="mt-1.5 w-full px-3 py-2 rounded-xl border text-xs font-semibold outline-none"
                  style={{ backgroundColor: subBg, borderColor: bdCol, color: txtMain }}
                />
              )}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div
                className="rounded-xl border p-2"
                style={{ backgroundColor: subBg, borderColor: bdCol }}
              >
                <span
                  className="block text-[10px] font-bold uppercase tracking-wider mb-1"
                  style={{ color: txtSub }}
                >
                  Dönüş Hızı (RPM)
                </span>
                <div className="flex items-center justify-between gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      store.updateMaintSettings({
                        rpm: Math.max(10, (Number(store.maintSettings?.rpm) || met?.rpm || 35) - 1),
                      })
                    }
                    className="w-8 h-8 rounded-lg border text-sm font-black cursor-pointer"
                    style={{ backgroundColor: panelBg, borderColor: bdCol, color: txtMain }}
                  >
                    −
                  </button>
                  <span className="text-xs font-mono font-black tabular-nums">
                    {Number(store.maintSettings?.rpm) || met?.rpm || 35} RPM
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      store.updateMaintSettings({
                        rpm: Math.min(120, (Number(store.maintSettings?.rpm) || met?.rpm || 35) + 1),
                      })
                    }
                    className="w-8 h-8 rounded-lg border text-sm font-black cursor-pointer"
                    style={{ backgroundColor: panelBg, borderColor: bdCol, color: txtMain }}
                  >
                    +
                  </button>
                </div>
              </div>

              <div
                className="rounded-xl border p-2"
                style={{ backgroundColor: subBg, borderColor: bdCol }}
              >
                <span
                  className="block text-[10px] font-bold uppercase tracking-wider mb-1"
                  style={{ color: txtSub }}
                >
                  Bıçak / Kanat Sayısı
                </span>
                <div className="flex items-center justify-between gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      store.updateMaintSettings({
                        bladeCount: Math.max(
                          2,
                          (Number(store.maintSettings?.bladeCount) || met?.bladeCount || 6) - 1
                        ),
                      })
                    }
                    className="w-8 h-8 rounded-lg border text-sm font-black cursor-pointer"
                    style={{ backgroundColor: panelBg, borderColor: bdCol, color: txtMain }}
                  >
                    −
                  </button>
                  <span className="text-xs font-mono font-black tabular-nums">
                    {Number(store.maintSettings?.bladeCount) || met?.bladeCount || 6} Bıçak
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      store.updateMaintSettings({
                        bladeCount: Math.min(
                          12,
                          (Number(store.maintSettings?.bladeCount) || met?.bladeCount || 6) + 1
                        ),
                      })
                    }
                    className="w-8 h-8 rounded-lg border text-sm font-black cursor-pointer"
                    style={{ backgroundColor: panelBg, borderColor: bdCol, color: txtMain }}
                  >
                    +
                  </button>
                </div>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <span
                  className="text-[10px] font-bold uppercase tracking-wider"
                  style={{ color: txtSub }}
                >
                  İniş / Çıkış Enjeksiyon (Değişim Ayarı)
                </span>
                <span className="text-[11px] font-mono font-bold text-blue-400">
                  %{dpct} / %{100 - dpct}
                </span>
              </div>
              <div className="grid grid-cols-7 gap-1">
                {[30, 40, 50, 60, 70, 100, 0].map((pct) => {
                  const act = dpct === pct;
                  return (
                    <button
                      key={pct}
                      type="button"
                      onClick={() => setDpct(pct)}
                      className="py-1.5 rounded-lg text-[10px] font-mono font-bold border cursor-pointer"
                      style={{
                        backgroundColor: act ? '#3B82F6' : subBg,
                        borderColor: act ? '#3B82F6' : bdCol,
                        color: act ? '#FFFFFF' : txtMain,
                      }}
                    >
                      {pct}/{100 - pct}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex items-center gap-1 flex-wrap">
                <span className="text-[10px] font-bold mr-1" style={{ color: txtSub }}>
                  Dip Karıştırma:
                </span>
                {[0, 5, 10, 15, 20].map((s2) => {
                  const act = bmSec === s2;
                  return (
                    <button
                      key={s2}
                      type="button"
                      onClick={() => setBm(s2)}
                      className="px-2 py-1 rounded-lg text-[10px] font-mono font-bold border cursor-pointer"
                      style={{
                        backgroundColor: act ? '#F59E0B' : subBg,
                        borderColor: act ? '#F59E0B' : bdCol,
                        color: act ? '#070812' : txtMain,
                      }}
                    >
                      {s2} sn
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                onClick={toggleAuto}
                className="px-2.5 py-1 rounded-lg text-[10px] font-bold border cursor-pointer"
                style={{
                  backgroundColor: autoUp ? 'rgba(16,217,139,0.14)' : subBg,
                  borderColor: autoUp ? 'rgba(16,217,139,0.35)' : bdCol,
                  color: autoUp ? '#10D98B' : txtSub,
                }}
              >
                {autoUp ? 'Çıkış: Otomatik' : 'Çıkış: Manuel Onay'}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Notices */}
      {pendPump && isRunning && (
        <div className="rounded-2xl px-3.5 py-2.5 text-xs font-bold text-center border bg-amber-500/14 border-amber-500/40 text-amber-400">
          ⚡ Yeni pompa debisi algılandı — bu kuyu tamamlanınca otomatik uygulanacak
        </div>
      )}
      {pumpNotice && (
        <div className="rounded-2xl px-3.5 py-2.5 text-xs font-black text-center border bg-blue-500/16 border-blue-500/45 text-blue-400">
          ✓ {pumpNotice}
        </div>
      )}
      {banner && (
        <div className="rounded-2xl px-4 py-2.5 text-center text-xs font-black tracking-wide uppercase shadow-lg bg-amber-500 text-slate-950">
          {banner}
        </div>
      )}

      {/* Missing Project Fields Inline Override */}
      {missingFields.length > 0 && !isRunning && ph !== 'done' && (
        <div className="rounded-2xl border p-3 space-y-2 bg-amber-500/10 border-amber-500/35">
          <p className="text-xs font-bold text-amber-400">
            Eksik proje bilgisi: {missingFields.join(', ')}. Geçici değer girerek hemen
            başlatabilirsin:
          </p>
          <div className="grid grid-cols-3 gap-2">
            {!(pDepth > 0) && (
              <div>
                <label className="block text-[10px] font-semibold mb-0.5" style={{ color: txtSub }}>
                  Derinlik (m)
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  placeholder="9"
                  value={tmpD}
                  onChange={(ev) => setTmpD(ev.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-xl border text-xs font-mono font-bold outline-none"
                  style={{ backgroundColor: panelBg, borderColor: bdCol, color: txtMain }}
                />
              </div>
            )}
            {!(pDia > 0) && (
              <div>
                <label className="block text-[10px] font-semibold mb-0.5" style={{ color: txtSub }}>
                  Çap (cm)
                </label>
                <input
                  type="number"
                  inputMode="numeric"
                  placeholder="60"
                  value={tmpDia}
                  onChange={(ev) => setTmpDia(ev.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-xl border text-xs font-mono font-bold outline-none"
                  style={{ backgroundColor: panelBg, borderColor: bdCol, color: txtMain }}
                />
              </div>
            )}
            {!(pCem > 0) && (
              <div>
                <label className="block text-[10px] font-semibold mb-0.5" style={{ color: txtSub }}>
                  Çimento (kg)
                </label>
                <input
                  type="number"
                  inputMode="numeric"
                  placeholder="950"
                  value={tmpCem}
                  onChange={(ev) => setTmpCem(ev.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-xl border text-xs font-mono font-bold outline-none"
                  style={{ backgroundColor: panelBg, borderColor: bdCol, color: txtMain }}
                />
              </div>
            )}
          </div>
        </div>
      )}

      {/* Main Live Chronometer Card */}
      {met ? (
        <div
          className="rounded-[24px] border p-4 space-y-4"
          style={{
            backgroundColor: panelBg,
            borderColor: ph === 'idle' ? bdCol : accent,
            boxShadow: isRunning
              ? `0 0 0 1px ${accent}44, 0 16px 40px rgba(0,0,0,0.35)`
              : 'none',
          }}
        >
          {ph === 'idle' && (
            <div className="space-y-3">
              <div className="grid grid-cols-3 gap-2 text-center font-mono tabular-nums">
                <div className="rounded-2xl p-2.5 border bg-blue-500/8 border-blue-500/25">
                  <div className="text-[10px] font-bold text-blue-400">İNİŞ (%{met.downPct})</div>
                  <div className="text-sm font-black mt-0.5">
                    {dTot !== null ? fmtMMSS(dTot) : 'Serbest'}
                  </div>
                  <div className="text-[10px] mt-0.5" style={{ color: txtSub }}>
                    {met.downSpeedMPerMin !== null
                      ? `${met.downSpeedMPerMin.toFixed(2).replace('.', ',')} m/dk`
                      : 'Manuel'}
                  </div>
                </div>

                <div className="rounded-2xl p-2.5 border bg-amber-500/8 border-amber-500/25">
                  <div className="text-[10px] font-bold text-amber-400">DİP KARIŞ.</div>
                  <div className="text-sm font-black mt-0.5">
                    {bmSec > 0 ? fmtMMSS(bmSec) : 'Kapalı'}
                  </div>
                  <div className="text-[10px] mt-0.5" style={{ color: txtSub }}>
                    {effDepth} m taban
                  </div>
                </div>

                <div className="rounded-2xl p-2.5 border bg-emerald-400/8 border-emerald-400/25">
                  <div className="text-[10px] font-bold text-emerald-400">
                    ÇIKIŞ (%{met.upPct})
                  </div>
                  <div className="text-sm font-black mt-0.5">
                    {uTot !== null ? fmtMMSS(uTot) : 'Serbest'}
                  </div>
                  <div className="text-[10px] mt-0.5" style={{ color: txtSub }}>
                    {met.upSpeedMPerMin !== null
                      ? `${met.upSpeedMPerMin.toFixed(2).replace('.', ',')} m/dk`
                      : 'Manuel'}
                  </div>
                </div>
              </div>

              <div
                className="flex items-center justify-between px-3.5 py-2.5 rounded-2xl border font-mono text-xs tabular-nums"
                style={{ backgroundColor: subBg, borderColor: bdCol }}
              >
                <span style={{ color: txtSub }}>
                  1 Kuyu Hedef:{' '}
                  <strong style={{ color: txtMain }}>
                    {formatDurationMinSec(targetTotalSec)}
                  </strong>
                </span>
                <span style={{ color: txtSub }}>
                  {effCem.toLocaleString('tr-TR')} kg ·{' '}
                  {mix ? Math.round(mix.totalLiters).toLocaleString('tr-TR') : 0} L
                </span>
              </div>

              <p className="text-[11px] text-center" style={{ color: txtSub }}>
                1. kuyu bitince otomatik kaydedilip 2. kuyuya geçer · Diğer kullanıcılar canlı
                izleyebilir
              </p>
            </div>
          )}

          {isRunning && (
            <div className="space-y-4">
              {renderLiveCore({
                cPh: ph,
                cElSec: elMs / 1000,
                cDepth: effDepth,
                cDTot: dTot,
                cUTot: uTot,
                cBmSec: bmSec,
                cDownPct: met.downPct,
                cUpPct: met.upPct,
                cDSpd: met.downSpeedMPerMin,
                cUSpd: met.upSpeedMPerMin,
                cDSpm: met.downSecPerMeter,
                cUSpm: met.upSecPerMeter,
                cLpm: met.effectiveLiterPerMin,
                cKpm: met.effectiveKgPerMin,
                cTotL: mix ? Math.round(mix.totalLiters) : 0,
                cCem: effCem,
                cPaused: paused,
                cProjId: proj?.id,
              })}

              {store.canEnterData ? (
                ph === 'wait_up' ? (
                  <div className="space-y-2 pt-2">
                    <button
                      type="button"
                      onClick={advancePhase}
                      className="w-full py-3.5 rounded-2xl text-sm font-black tracking-wide shadow-lg bg-emerald-400 text-slate-950 cursor-pointer"
                    >
                      ▶ ÇIKIŞA BAŞLA
                    </button>
                    <button
                      type="button"
                      onClick={stopSession}
                      className="w-full py-2.5 rounded-2xl text-xs font-bold border border-rose-500/35 bg-rose-500/12 text-rose-400 cursor-pointer"
                    >
                      ■ Oturumu Bitir
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2 pt-2">
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={togglePause}
                        className="py-3 rounded-2xl text-xs font-black border cursor-pointer"
                        style={{
                          backgroundColor: paused ? '#3B82F6' : subBg,
                          borderColor: paused ? '#3B82F6' : bdCol,
                          color: paused ? '#FFFFFF' : txtMain,
                        }}
                      >
                        {paused ? '▶ Devam Et' : '⏸ Duraklat'}
                      </button>
                      <button
                        type="button"
                        onClick={advancePhase}
                        className="py-3 rounded-2xl text-xs font-black cursor-pointer text-slate-950"
                        style={{
                          backgroundColor: ph === 'bottom_mix' ? '#10D98B' : '#F59E0B',
                        }}
                      >
                        {ph === 'bottom_mix'
                          ? 'Hemen Çıkışa Geç'
                          : ph === 'moving'
                            ? `▶ ${wellIdx}. Kuyuyu Başlat`
                            : ph === 'up'
                              ? `${wellIdx}. Kuyuyu Bitir → Geçiş`
                              : 'Sonraki Aşama →'}
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={stopSession}
                      className="w-full py-2.5 rounded-2xl text-xs font-bold border border-rose-500/35 bg-rose-500/12 text-rose-400 cursor-pointer"
                    >
                      ■ Oturumu Bitir (Canlı Yayını Kapat)
                    </button>
                  </div>
                )
              ) : (
                <div
                  className="rounded-2xl border px-3.5 py-2.5 text-center text-xs font-bold"
                  style={{ backgroundColor: subBg, borderColor: bdCol, color: txtSub }}
                >
                  🔒 Delgi devam ediyor · Durdurma ve iptal yetkisi sadece yöneticidedir
                </div>
              )}
            </div>
          )}

          {ph === 'done' && (
            <div className="space-y-4 text-center">
              <div className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full text-xs font-black uppercase bg-emerald-400/16 text-emerald-400">
                ✓ OTURUM TAMAMLANDI
              </div>
              <div className="grid grid-cols-2 gap-2.5 font-mono tabular-nums">
                <div
                  className="rounded-2xl p-3 border"
                  style={{ backgroundColor: subBg, borderColor: bdCol }}
                >
                  <div className="text-[10px]" style={{ color: txtSub }}>
                    BU OTURUMDA KAYDEDİLEN
                  </div>
                  <div className="text-xl font-black mt-0.5 text-emerald-400">{doneCnt} Kuyu</div>
                </div>
                <div
                  className="rounded-2xl p-3 border"
                  style={{ backgroundColor: subBg, borderColor: bdCol }}
                >
                  <div className="text-[10px]" style={{ color: txtSub }}>
                    PROJE TOPLAMI
                  </div>
                  <div className="text-xl font-black mt-0.5">{projTotalDone} Kuyu</div>
                </div>
              </div>
              <p className="text-xs" style={{ color: txtSub }}>
                Operatör:{' '}
                <strong style={{ color: txtMain }}>
                  {(opName || '').trim() || DEFAULT_OPERATOR}
                </strong>
              </p>
              <button
                type="button"
                onClick={resetToIdle}
                className="w-full py-3.5 rounded-2xl text-sm font-black bg-blue-500 text-white cursor-pointer"
              >
                Yeni Oturum Başlat
              </button>
            </div>
          )}
        </div>
      ) : (
        <div
          className="rounded-2xl border p-6 text-center text-xs"
          style={{ backgroundColor: panelBg, borderColor: bdCol, color: txtSub }}
        >
          Kronometreyi başlatmak için yukarıdaki eksik derinlik, çap ve çimento bilgilerini girin.
        </div>
      )}
    </div>
  );
};
