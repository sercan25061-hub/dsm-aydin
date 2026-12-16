import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Compass,
  Copy,
  Download,
  Droplets,
  Gauge,
  Pause,
  Play,
  Plus,
  Radio,
  RotateCcw,
  ShieldAlert,
  Timer,
  Trash2,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { DsmStore } from '../hooks/useDsmStore';
import {
  CompletedWellLog,
  GmtcntLivePacket,
  KellerTracePoint,
  LiveDrillPhase,
} from '../types/dsm';
import {
  calcDsmTechnicalMetrics,
  calcSlurryMix,
  formatDurationMinSec,
  formatProjectAdaParsel,
  formatProjectLocation,
  formatProjectOptionLabel,
  getCompletedWells,
  getLocalTodayStr,
  getProjectSiloIn,
  round1,
} from '../utils/dsmMath';
import { exportKellerWellLogPDF } from '../utils/pdfExport';

const LIVE_TELEMETRY_URL = 'https://dsm-aydin-default-rtdb.firebaseio.com/dsm_live.json';
const LS_BOTTOM_MIX_KEY = 'dsm_live_bottom_mix_sec';
const LS_WELL_LOGS_KEY = 'dsm_keller_logs';

type LiveMode = 'sim' | 'live';
type SimScenario = 'normal' | 'hard_layer' | 'tilt';
type SimSpeed = 1 | 5 | 15;

interface LiveAlertItem {
  id: string;
  time: string;
  level: 'info' | 'warn' | 'danger' | 'ok';
  message: string;
}

interface LiveTelemetryState {
  phase: LiveDrillPhase;
  depthM: number;
  speedMMin: number;
  augerRpm: number;
  flowLpm: number;
  dosageKgM3: number;
  brn: number;
  di: number;
  incX: number;
  incY: number;
  autoMode: boolean;
  pumpedSlurryL: number;
  pumpedCementKg: number;
  elapsedSec: number;
  phaseRemainingSec: number;
  bottomMixRemSec: number;
}

interface LiveDrillingViewProps {
  store: DsmStore;
}

const SPLIT_OPTIONS = [100, 80, 70, 60, 50, 40, 30];
const BOTTOM_MIX_OPTIONS = [0, 5, 10, 15, 20];

function formatClockTime(d: Date): string {
  return d.toLocaleTimeString('tr-TR', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function loadSavedWellLogs(): CompletedWellLog[] {
  try {
    const raw = localStorage.getItem(LS_WELL_LOGS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CompletedWellLog[]).slice(0, 25) : [];
  } catch {
    return [];
  }
}

function saveWellLogs(logs: CompletedWellLog[]): void {
  try {
    localStorage.setItem(LS_WELL_LOGS_KEY, JSON.stringify(logs.slice(0, 25)));
  } catch {
    // ignore storage quota errors
  }
}

function playBeep(freq: number, durationMs: number, type: OscillatorType = 'sine', gainVal = 0.12): void {
  try {
    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, ctx.currentTime);
    gain.gain.setValueAtTime(gainVal, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + durationMs / 1000);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + durationMs / 1000);
    window.setTimeout(() => {
      ctx.close().catch(() => {});
    }, durationMs + 120);
  } catch {
    // ignore WebAudio restrictions
  }
}

function speakTr(text: string): void {
  try {
    if (!('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'tr-TR';
    utter.rate = 1.05;
    window.speechSynthesis.speak(utter);
  } catch {
    // ignore TTS failures
  }
}

export const LiveDrillingView: React.FC<LiveDrillingViewProps> = ({ store }) => {
  const {
    projects,
    dailyRecords,
    activeProject,
    maintSettings,
    isAdmin,
    notify,
    addDailyRecord,
    updateDailyRecord,
  } = store;

  // Mode & Configuration
  const [mode, setMode] = useState<LiveMode>('sim');
  const [selectedPid, setSelectedPid] = useState<number | null>(() => activeProject?.id ?? null);
  const [scenario, setScenario] = useState<SimScenario>('normal');
  const [simSpeed, setSimSpeed] = useState<SimSpeed>(1);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const [downPct, setDownPct] = useState<number>(() => maintSettings.injectionDownPct ?? 70);
  const [bottomMixSec, setBottomMixSec] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem(LS_BOTTOM_MIX_KEY));
      if (Number.isFinite(saved) && saved >= 0 && saved <= 60) return Math.round(saved);
    } catch {
      // ignore
    }
    return 10;
  });
  const [showGatewayInfo, setShowGatewayInfo] = useState(false);

  // Selected project resolution
  const project = useMemo(() => {
    if (selectedPid !== null) {
      const found = projects.find((p) => p.id === selectedPid);
      if (found) return found;
    }
    return activeProject ?? projects[projects.length - 1] ?? null;
  }, [selectedPid, projects, activeProject]);

  // Sync project if activeProject changes while idle
  const [isRunning, setIsRunning] = useState(false);
  useEffect(() => {
    if (!isRunning && activeProject && selectedPid === null) {
      setSelectedPid(activeProject.id);
    }
  }, [activeProject, isRunning, selectedPid]);

  // Real project metrics with clean fallback if project has no diameter/depth
  const completedCount = useMemo(
    () => (project ? getCompletedWells(project.id, dailyRecords) : 0),
    [project, dailyRecords]
  );

  const [wellNumber, setWellNumber] = useState<number>(() => Math.max(1, completedCount + 1));
  const lastProjIdRef = useRef<number | null>(project?.id ?? null);
  useEffect(() => {
    if ((project?.id ?? null) !== lastProjIdRef.current) {
      lastProjIdRef.current = project?.id ?? null;
      setWellNumber(Math.max(1, completedCount + 1));
    }
  }, [project?.id, completedCount]);

  const designParams = useMemo(() => {
    const diameterCm = Math.max(30, Number(project?.diameter) || 60);
    const targetDepthM = Math.max(2, Number(project?.depth) || 8);
    const cementPerWellKg = Math.max(100, Number(project?.cementPerWell) || 900);
    const scRatioNum = Number(String(project?.scRatio || '1').replace(',', '.')) || 1;
    const slurry = calcSlurryMix(cementPerWellKg, project?.scRatio || '1');
    const tech = calcDsmTechnicalMetrics({
      diameterCm,
      depthM: targetDepthM,
      cementPerWellKg,
      wellCount: project?.wellCount || 1,
      scRatio: project?.scRatio || '1',
      maint: maintSettings,
      downPctOverride: downPct,
    });

    const columnVolM3 = Math.PI * Math.pow(diameterCm / 200, 2) * targetDepthM;
    const targetDosage = tech?.cementDosageKgPerM3 ?? Math.round(cementPerWellKg / Math.max(0.1, columnVolM3));
    const flowLpm = tech?.effectiveLiterPerMin ?? 110;
    const kgPerMin = tech?.effectiveKgPerMin ?? (maintSettings.kgPerMin || 68);
    const nominalRpm = tech?.rpm ?? (maintSettings.rpm || 45);
    const bladeCount = tech?.bladeCount ?? (maintSettings.bladeCount || 6);
    const downSpeed = tech?.downSpeedMPerMin ?? 2.2;
    const upSpeed = tech?.upSpeedMPerMin ?? 3.6;
    const downDurSec = tech?.downTotalSec ?? Math.round((targetDepthM / downSpeed) * 60);
    const upDurSec = tech?.upTotalSec ?? Math.round((targetDepthM / upSpeed) * 60);

    return {
      diameterCm,
      targetDepthM,
      cementPerWellKg,
      scRatioNum,
      totalSlurryL: Math.round(slurry.totalLiters),
      columnVolM3,
      targetDosage,
      flowLpm: round1(flowLpm),
      kgPerMin: round1(kgPerMin),
      nominalRpm,
      bladeCount,
      downSpeed,
      upSpeed,
      downDurSec,
      upDurSec,
      targetBrn: tech?.brn ?? 420,
      hasProjectDims: Boolean(Number(project?.diameter) > 0 && Number(project?.depth) > 0),
    };
  }, [project, maintSettings, downPct]);

  // Project Silo Status
  const projectSiloInfo = useMemo(() => {
    if (!project) return null;
    const siloIn = getProjectSiloIn(project.id, dailyRecords);
    const used = completedCount * project.cementPerWell;
    const remainingKg = siloIn - used;
    const estWells =
      project.cementPerWell > 0 ? Math.max(0, Math.floor(remainingKg / project.cementPerWell)) : 0;
    return { siloIn, remainingKg, estWells };
  }, [project, dailyRecords, completedCount]);

  // Live Telemetry & Trace State
  const [telemetry, setTelemetry] = useState<LiveTelemetryState>(() => ({
    phase: 'idle',
    depthM: 0,
    speedMMin: 0,
    augerRpm: 0,
    flowLpm: 0,
    dosageKgM3: 0,
    brn: 0,
    di: 0,
    incX: 0,
    incY: 0,
    autoMode: true,
    pumpedSlurryL: 0,
    pumpedCementKg: 0,
    elapsedSec: 0,
    phaseRemainingSec: 0,
    bottomMixRemSec: bottomMixSec,
  }));
  const [trace, setTrace] = useState<KellerTracePoint[]>([]);
  const [alerts, setAlerts] = useState<LiveAlertItem[]>([]);
  const [completedLogs, setCompletedLogs] = useState<CompletedWellLog[]>(loadSavedWellLogs);
  const [selectedLogId, setSelectedLogId] = useState<string | null>(null);

  // Live 4G connection state
  const [liveConnStatus, setLiveConnStatus] = useState<'idle' | 'waiting' | 'online' | 'error'>('idle');
  const [lastLiveTs, setLastLiveTs] = useState<number | null>(null);

  // Mutable refs for crisp high-frequency simulation loop
  const simStateRef = useRef<LiveTelemetryState>(telemetry);
  const traceRef = useRef<KellerTracePoint[]>([]);
  const wellStartClockRef = useRef<string>(formatClockTime(new Date()));
  const maxIncRef = useRef<number>(0);
  const lastMeterAlertRef = useRef<number>(0);
  const lastBottomCountdownRef = useRef<number>(-1);
  const hardAlertFiredRef = useRef<boolean>(false);
  const tiltAlertFiredRef = useRef<boolean>(false);
  const lastTraceDepthRef = useRef<number>(-1);
  const livePrevPhaseRef = useRef<LiveDrillPhase>('idle');
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);

  const pushAlert = useCallback((level: LiveAlertItem['level'], message: string) => {
    const item: LiveAlertItem = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      time: formatClockTime(new Date()),
      level,
      message,
    };
    setAlerts((prev) => [item, ...prev].slice(0, 30));
  }, []);

  // Persist bottomMixSec preference
  const handleSelectBottomMix = (sec: number) => {
    setBottomMixSec(sec);
    try {
      localStorage.setItem(LS_BOTTOM_MIX_KEY, String(sec));
    } catch {
      // ignore
    }
    if (!isRunning && telemetry.phase === 'idle') {
      setTelemetry((prev) => ({ ...prev, bottomMixRemSec: sec }));
    }
  };

  // Screen Wake Lock while actively drilling/simulating
  useEffect(() => {
    const active = isRunning || (mode === 'live' && liveConnStatus === 'online');
    if (!active) {
      if (wakeLockRef.current) {
        wakeLockRef.current.release().catch(() => {});
        wakeLockRef.current = null;
      }
      return;
    }
    let cancelled = false;
    const nav = navigator as unknown as {
      wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
    };
    if (nav.wakeLock?.request) {
      nav.wakeLock
        .request('screen')
        .then((sentinel) => {
          if (cancelled) {
            sentinel.release().catch(() => {});
          } else {
            wakeLockRef.current = sentinel;
          }
        })
        .catch(() => {});
    }
    return () => {
      cancelled = true;
      if (wakeLockRef.current) {
        wakeLockRef.current.release().catch(() => {});
        wakeLockRef.current = null;
      }
    };
  }, [isRunning, mode, liveConnStatus]);

  // Finalize completed well into log list
  const finalizeCompletedWell = useCallback(
    (finalState: LiveTelemetryState, finalTrace: KellerTracePoint[], srcMode: LiveMode) => {
      const validDosages = finalTrace.filter((p) => p.dosage > 0).map((p) => p.dosage);
      const validBrns = finalTrace.filter((p) => p.brn > 0).map((p) => p.brn);
      const avgDosage = validDosages.length
        ? Math.round(validDosages.reduce((a, b) => a + b, 0) / validDosages.length)
        : designParams.targetDosage;
      const avgBrn = validBrns.length
        ? Math.round(validBrns.reduce((a, b) => a + b, 0) / validBrns.length)
        : designParams.targetBrn;
      const maxDepthM = finalTrace.length
        ? Math.max(...finalTrace.map((p) => p.depth), designParams.targetDepthM)
        : designParams.targetDepthM;

      const log: CompletedWellLog = {
        id: `well-${Date.now()}`,
        wellNumber,
        projectId: project?.id ?? null,
        projectName: project?.company || 'Aydın Jeoteknik DSM',
        projectLocation: project ? formatProjectLocation(project) : undefined,
        projectAdaParsel: project ? formatProjectAdaParsel(project) : undefined,
        mode: srcMode,
        diameterCm: designParams.diameterCm,
        targetDepthM: designParams.targetDepthM,
        maxDepthM: Math.round(maxDepthM * 100) / 100,
        scRatio: designParams.scRatioNum,
        targetDosageKgM3: designParams.targetDosage,
        avgDosageKgM3: avgDosage,
        avgBrn,
        totalCementKg: Math.round(
          finalState.pumpedCementKg > 20 ? finalState.pumpedCementKg : designParams.cementPerWellKg
        ),
        totalSlurryL: Math.round(
          finalState.pumpedSlurryL > 20 ? finalState.pumpedSlurryL : designParams.totalSlurryL
        ),
        downPct,
        bottomMixSec,
        durationSec: Math.max(1, Math.round(finalState.elapsedSec)),
        maxInclinationDeg: Math.round(maxIncRef.current * 100) / 100,
        startedAt: wellStartClockRef.current,
        finishedAt: formatClockTime(new Date()),
        dateStr: getLocalTodayStr(),
        trace: finalTrace.slice(0, 320),
        savedToRecord: false,
      };

      setCompletedLogs((prev) => {
        const next = [log, ...prev].slice(0, 25);
        saveWellLogs(next);
        return next;
      });
      setSelectedLogId(log.id);
      setWellNumber((n) => n + 1);
      pushAlert(
        'ok',
        `Kuyu #${log.wellNumber} tamamlandı (${log.maxDepthM.toFixed(2)} m · ${log.totalCementKg} kg çimento · ${formatDurationMinSec(log.durationSec)}).`
      );
      if (soundEnabled) {
        playBeep(880, 140, 'triangle', 0.14);
        window.setTimeout(() => playBeep(1174, 240, 'triangle', 0.14), 170);
        speakTr(`Kuyu ${log.wellNumber} tamamlandı.`);
      }
    },
    [wellNumber, project, designParams, downPct, bottomMixSec, pushAlert, soundEnabled]
  );

  // Reset Simulation
  const resetSimulation = useCallback(() => {
    setIsRunning(false);
    const fresh: LiveTelemetryState = {
      phase: 'idle',
      depthM: 0,
      speedMMin: 0,
      augerRpm: 0,
      flowLpm: 0,
      dosageKgM3: 0,
      brn: 0,
      di: 0,
      incX: 0,
      incY: 0,
      autoMode: true,
      pumpedSlurryL: 0,
      pumpedCementKg: 0,
      elapsedSec: 0,
      phaseRemainingSec: 0,
      bottomMixRemSec: bottomMixSec,
    };
    simStateRef.current = fresh;
    traceRef.current = [];
    maxIncRef.current = 0;
    lastMeterAlertRef.current = 0;
    lastBottomCountdownRef.current = -1;
    hardAlertFiredRef.current = false;
    tiltAlertFiredRef.current = false;
    lastTraceDepthRef.current = -1;
    setTelemetry(fresh);
    setTrace([]);
    setSelectedLogId(null);
  }, [bottomMixSec]);

  // Start / Resume Simulation
  const handleStartOrToggleSim = () => {
    if (mode !== 'sim') setMode('sim');
    if (isRunning) {
      setIsRunning(false);
      pushAlert('info', 'Kuyu delgi sayacı duraklatıldı.');
      return;
    }

    if (simStateRef.current.phase === 'idle' || simStateRef.current.phase === 'done') {
      wellStartClockRef.current = formatClockTime(new Date());
      maxIncRef.current = 0;
      lastMeterAlertRef.current = 0;
      lastBottomCountdownRef.current = -1;
      hardAlertFiredRef.current = false;
      tiltAlertFiredRef.current = false;
      lastTraceDepthRef.current = -1;
      traceRef.current = [];
      setTrace([]);
      setSelectedLogId(null);

      const initialDown: LiveTelemetryState = {
        phase: 'down',
        depthM: 0,
        speedMMin: designParams.downSpeed,
        augerRpm: designParams.nominalRpm,
        flowLpm: downPct > 0 ? designParams.flowLpm : 0,
        dosageKgM3: designParams.targetDosage,
        brn: designParams.targetBrn,
        di: 26,
        incX: 0.08,
        incY: -0.05,
        autoMode: true,
        pumpedSlurryL: 0,
        pumpedCementKg: 0,
        elapsedSec: 0,
        phaseRemainingSec: designParams.downDurSec,
        bottomMixRemSec: bottomMixSec,
      };
      simStateRef.current = initialDown;
      setTelemetry(initialDown);
      pushAlert(
        'info',
        `Kuyu #${wellNumber} iniş başladı — Hedef ${designParams.targetDepthM} m · Dip karıştırma ${bottomMixSec} sn.`
      );
      if (soundEnabled) {
        playBeep(660, 140, 'sine', 0.12);
        speakTr(`Kuyu ${wellNumber} iniş başladı.`);
      }
    }
    setIsRunning(true);
  };

  // Simulation Tick Loop (100ms UI interval)
  useEffect(() => {
    if (mode !== 'sim' || !isRunning) return;

    const timer = window.setInterval(() => {
      const dt = 0.1 * simSpeed; // simulated seconds per tick
      const s = { ...simStateRef.current };
      const targetD = designParams.targetDepthM;
      const colAreaM2 = Math.PI * Math.pow(designParams.diameterCm / 200, 2);

      // Compute scenario-specific soil/inclination effects
      const depthRatio = targetD > 0 ? s.depthM / targetD : 0;
      const inHardZone = scenario === 'hard_layer' && depthRatio >= 0.44 && depthRatio <= 0.68;
      const inTiltZone = scenario === 'tilt' && depthRatio >= 0.34 && depthRatio <= 0.78;

      const jitter = Math.sin(s.elapsedSec * 2.3) * 0.04 + Math.cos(s.elapsedSec * 5.1) * 0.025;

      // Inclination X/Y
      let incX = 0.12 + Math.sin(s.elapsedSec * 0.7) * 0.14;
      let incY = -0.08 + Math.cos(s.elapsedSec * 0.6) * 0.12;
      if (inTiltZone) {
        const bell = Math.sin(((depthRatio - 0.34) / 0.44) * Math.PI);
        incX = 0.25 + bell * 1.48;
        incY = -0.18 + bell * 0.42;
      }
      const totalInc = Math.hypot(incX, incY);
      if (totalInc > maxIncRef.current) maxIncRef.current = totalInc;

      if (totalInc > 1.2 && !tiltAlertFiredRef.current) {
        tiltAlertFiredRef.current = true;
        pushAlert(
          'danger',
          `EĞİM UYARISI: Şakül sapması ${totalInc.toFixed(2)}° (Limit 1.20°) — Mast hizasını düzeltin!`
        );
        if (soundEnabled) {
          playBeep(420, 260, 'sawtooth', 0.14);
          speakTr('Dikkat! Eğim toleransı aşıldı.');
        }
      }

      // Auger RPM & Drilling Index
      let rpm = designParams.nominalRpm + Math.sin(s.elapsedSec * 1.4) * 1.6;
      let di = 28 + depthRatio * 18 + Math.sin(depthRatio * 14) * 6;
      if (inHardZone) {
        rpm = Math.max(24, designParams.nominalRpm * 0.62 + Math.sin(s.elapsedSec * 3) * 1.5);
        di = 82 + Math.sin(s.elapsedSec * 4) * 8;
        if (!hardAlertFiredRef.current) {
          hardAlertFiredRef.current = true;
          pushAlert(
            'warn',
            `SERT TABAKA (${s.depthM.toFixed(1)} m): Burgu devri ${Math.round(rpm)} RPM düştü, DI ${Math.round(di)}.`
          );
          if (soundEnabled) {
            playBeep(520, 220, 'square', 0.1);
            speakTr('Sert tabaka algılandı, burgu devri düştü.');
          }
        }
      }

      s.elapsedSec += dt;
      s.incX = Math.round(incX * 100) / 100;
      s.incY = Math.round(incY * 100) / 100;
      s.augerRpm = Math.round(rpm);
      s.di = Math.min(100, Math.max(5, Math.round(di)));

      const kgPerLiter =
        designParams.totalSlurryL > 0 ? designParams.cementPerWellKg / designParams.totalSlurryL : 0.75;

      if (s.phase === 'down') {
        const speedFactor = inHardZone ? 0.64 : 1 + jitter;
        const curSpeed = Math.max(0.45, designParams.downSpeed * speedFactor);
        const stepM = (curSpeed / 60) * dt;
        s.depthM = Math.min(targetD, s.depthM + stepM);
        s.speedMMin = Math.round(curSpeed * 100) / 100;

        const isInjectingDown = downPct > 0;
        const curFlow = isInjectingDown
          ? designParams.flowLpm * (inHardZone ? 0.85 : 1 + jitter * 0.5)
          : 0;
        s.flowLpm = round1(curFlow);

        const pumpedL = (curFlow / 60) * dt;
        s.pumpedSlurryL += pumpedL;
        s.pumpedCementKg += pumpedL * kgPerLiter;

        // Instantaneous dosage contribution scaled to full well equivalence for Keller profile readability
        const shareFactor = downPct > 0 ? 100 / downPct : 0;
        const instKgPerM = curSpeed > 0 ? (curFlow * kgPerLiter) / curSpeed : 0;
        const instDosage = colAreaM2 > 0 ? (instKgPerM / colAreaM2) * (downPct / 100 > 0 ? shareFactor * (downPct / 100) : 1) : 0;
        // More clearly: actual kg/m3 pumped during descent adjusted so trace reflects real kg/m3 target with realistic variations
        s.dosageKgM3 = isInjectingDown
          ? Math.round(
              Math.max(
                80,
                designParams.targetDosage * (downPct / 100) * (designParams.downSpeed / curSpeed) * (curFlow / Math.max(1, designParams.flowLpm)) +
                  (instDosage > 0 ? 0 : 0)
              )
            )
          : 0;
        // Also compute BRN on descent: blades * rpm / speed
        s.brn = Math.round((designParams.bladeCount * s.augerRpm) / Math.max(0.25, curSpeed));

        const remM = Math.max(0, targetD - s.depthM);
        s.phaseRemainingSec = Math.round((remM / Math.max(0.2, curSpeed)) * 60);

        // Meter milestone beep
        const wholeM = Math.floor(s.depthM);
        if (wholeM > lastMeterAlertRef.current && wholeM < targetD) {
          lastMeterAlertRef.current = wholeM;
          if (soundEnabled && simSpeed === 1) {
            playBeep(740, 60, 'sine', 0.05);
          }
        }

        // Sample trace every ~0.2m
        if (s.depthM - lastTraceDepthRef.current >= 0.18 || s.depthM >= targetD) {
          lastTraceDepthRef.current = s.depthM;
          traceRef.current = [
            ...traceRef.current,
            {
              depth: Math.round(s.depthM * 100) / 100,
              dosage: isInjectingDown
                ? Math.round(designParams.targetDosage * (0.94 + (designParams.downSpeed / curSpeed - 1) * 0.25 + jitter))
                : 0,
              brn: s.brn,
              di: s.di,
              speed: s.speedMMin,
              rpm: s.augerRpm,
              flow: s.flowLpm,
              phase: 'down',
              elapsedSec: Math.round(s.elapsedSec),
            },
          ];
          setTrace(traceRef.current);
        }

        // Transition at target depth
        if (s.depthM >= targetD) {
          s.depthM = targetD;
          if (bottomMixSec > 0) {
            s.phase = 'bottom_mix';
            s.bottomMixRemSec = bottomMixSec;
            s.phaseRemainingSec = bottomMixSec;
            s.speedMMin = 0;
            lastBottomCountdownRef.current = bottomMixSec;
            pushAlert(
              'warn',
              `Dip noktaya ulaşıldı (${targetD.toFixed(1)} m) — ${bottomMixSec} sn dip karıştırma başladı.`
            );
            if (soundEnabled) {
              playBeep(784, 160, 'triangle', 0.13);
              speakTr(`Dip karıştırma başladı, ${bottomMixSec} saniye.`);
            }
          } else {
            s.phase = 'up';
            s.phaseRemainingSec = designParams.upDurSec;
            lastTraceDepthRef.current = targetD + 1;
            pushAlert('ok', `Dip noktaya ulaşıldı — Çıkışa geçildi.`);
            if (soundEnabled) {
              playBeep(920, 180, 'triangle', 0.14);
              speakTr('Çıkışa geç.');
            }
          }
        }
      } else if (s.phase === 'bottom_mix') {
        s.depthM = targetD;
        s.speedMMin = 0;
        s.bottomMixRemSec = Math.max(0, s.bottomMixRemSec - dt);
        s.phaseRemainingSec = Math.ceil(s.bottomMixRemSec);
        // Gentle circulation flow during bottom mix (or 25% maintenance flow)
        const mixFlow = round1(designParams.flowLpm * 0.25);
        s.flowLpm = mixFlow;
        const pumpedL = (mixFlow / 60) * dt;
        s.pumpedSlurryL += pumpedL;
        s.pumpedCementKg += pumpedL * kgPerLiter;
        s.brn = Math.round(designParams.bladeCount * s.augerRpm * 0.5);

        // 3-2-1 audio countdown before withdrawal
        const secCeil = Math.ceil(s.bottomMixRemSec);
        if (secCeil <= 3 && secCeil >= 1 && secCeil !== lastBottomCountdownRef.current) {
          lastBottomCountdownRef.current = secCeil;
          if (soundEnabled) {
            playBeep(680 + (4 - secCeil) * 90, 90, 'sine', 0.1);
          }
        }

        if (s.bottomMixRemSec <= 0) {
          s.phase = 'up';
          s.bottomMixRemSec = 0;
          s.phaseRemainingSec = designParams.upDurSec;
          lastTraceDepthRef.current = targetD + 1;
          pushAlert('ok', `Dip karıştırma bitti — Çıkışa geçildi (Hedef hız ${designParams.upSpeed} m/dk).`);
          if (soundEnabled) {
            playBeep(988, 220, 'triangle', 0.15);
            speakTr('Dip karıştırma bitti, çıkışa geç.');
          }
        }
      } else if (s.phase === 'up') {
        const upPct = 100 - downPct;
        const isInjectingUp = upPct > 0;
        const curSpeed = Math.max(0.5, designParams.upSpeed * (1 + jitter * 0.8));
        const stepM = (curSpeed / 60) * dt;
        s.depthM = Math.max(0, s.depthM - stepM);
        s.speedMMin = Math.round(curSpeed * 100) / 100;

        const curFlow = isInjectingUp ? designParams.flowLpm * (1 + jitter * 0.4) : 0;
        s.flowLpm = round1(curFlow);
        const pumpedL = (curFlow / 60) * dt;
        s.pumpedSlurryL += pumpedL;
        s.pumpedCementKg += pumpedL * kgPerLiter;

        const totalBrnAtDepth = Math.round(
          designParams.targetBrn * (0.96 + (s.augerRpm / Math.max(1, designParams.nominalRpm) - 1) * 0.5 + jitter)
        );
        s.brn = Math.max(180, totalBrnAtDepth);
        s.dosageKgM3 = Math.round(
          designParams.targetDosage * (0.98 + jitter * 0.9)
        );
        // Slightly lower DI on withdrawal (already mixed column)
        s.di = Math.max(12, Math.round(s.di * 0.62));
        s.phaseRemainingSec = Math.round((s.depthM / Math.max(0.2, curSpeed)) * 60);

        if (lastTraceDepthRef.current - s.depthM >= 0.18 || s.depthM <= 0) {
          lastTraceDepthRef.current = s.depthM;
          traceRef.current = [
            ...traceRef.current,
            {
              depth: Math.round(s.depthM * 100) / 100,
              dosage: s.dosageKgM3,
              brn: s.brn,
              di: s.di,
              speed: s.speedMMin,
              rpm: s.augerRpm,
              flow: s.flowLpm,
              phase: 'up',
              elapsedSec: Math.round(s.elapsedSec),
            },
          ];
          setTrace(traceRef.current);
        }

        if (s.depthM <= 0) {
          s.depthM = 0;
          s.phase = 'done';
          s.speedMMin = 0;
          s.augerRpm = 0;
          s.flowLpm = 0;
          s.phaseRemainingSec = 0;
          simStateRef.current = s;
          setTelemetry(s);
          setIsRunning(false);
          finalizeCompletedWell(s, traceRef.current, 'sim');
          return;
        }
      }

      simStateRef.current = s;
      setTelemetry(s);
    }, 100);

    return () => window.clearInterval(timer);
  }, [
    mode,
    isRunning,
    simSpeed,
    scenario,
    designParams,
    downPct,
    bottomMixSec,
    soundEnabled,
    pushAlert,
    finalizeCompletedWell,
  ]);

  // Live 4G Firebase RTDB Polling (GMTCNT → Firebase)
  useEffect(() => {
    if (mode !== 'live') {
      setLiveConnStatus('idle');
      return;
    }

    let cancelled = false;
    setLiveConnStatus('waiting');

    const poll = async () => {
      try {
        const res = await fetch(LIVE_TELEMETRY_URL, { cache: 'no-store' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const raw = (await res.json()) as GmtcntLivePacket | null;
        if (cancelled) return;

        if (!raw || typeof raw !== 'object') {
          setLiveConnStatus('waiting');
          return;
        }

        const tsNum = Number(raw.ts) || 0;
        const tsMs = tsNum > 0 && tsNum < 1e12 ? tsNum * 1000 : tsNum;
        const ageMs = tsMs > 0 ? Date.now() - tsMs : Infinity;
        setLastLiveTs(tsMs > 0 ? tsMs : null);

        if (ageMs > 20_000) {
          setLiveConnStatus('waiting');
        } else {
          setLiveConnStatus('online');
        }

        const depthM = Math.max(0, Number(raw.depth_m) || 0);
        const speedMMin = Math.max(0, Number(raw.speed_m_min) || 0);
        const augerRpm = Math.max(0, Number(raw.auger_rpm) || 0);
        const flowLpm = Math.max(0, Number(raw.flow_lpm) || 0);
        const dosageKgM3 = Math.max(0, Number(raw.dosage_kg_m3) || 0);
        const brn = Math.max(0, Number(raw.brn) || 0);
        const di = Math.min(100, Math.max(0, Number(raw.di) || 0));
        const incX = Number(raw.inc_x) || 0;
        const incY = Number(raw.inc_y) || 0;
        const pumpedSlurryL = Math.max(0, Number(raw.pumped_slurry_l) || 0);
        const pumpedCementKg = Math.max(0, Number(raw.pumped_cement_kg) || 0);
        const phase: LiveDrillPhase =
          raw.phase === 'down' ||
          raw.phase === 'bottom_mix' ||
          raw.phase === 'up' ||
          raw.phase === 'done'
            ? raw.phase
            : 'idle';

        if (raw.well_no && Number(raw.well_no) > 0) {
          setWellNumber(Math.round(Number(raw.well_no)));
        }

        const totalInc = Math.hypot(incX, incY);
        if (totalInc > maxIncRef.current) maxIncRef.current = totalInc;

        const targetD = Number(raw.target_depth_m) || designParams.targetDepthM;
        const phaseRem =
          phase === 'bottom_mix'
            ? Math.max(0, Math.round(Number(raw.bottom_mix_rem_s) || 0))
            : phase === 'down' && speedMMin > 0.1
              ? Math.round((Math.max(0, targetD - depthM) / speedMMin) * 60)
              : phase === 'up' && speedMMin > 0.1
                ? Math.round((depthM / speedMMin) * 60)
                : 0;

        // Detect transitions for live trace capture
        const prevPhase = livePrevPhaseRef.current;
        if (prevPhase !== phase) {
          if (phase === 'down' && (prevPhase === 'idle' || prevPhase === 'done')) {
            wellStartClockRef.current = formatClockTime(new Date());
            traceRef.current = [];
            maxIncRef.current = totalInc;
            setTrace([]);
            pushAlert('info', `Canlı GMTCNT: Kuyu #${raw.well_no || wellNumber} iniş başladı.`);
          } else if (phase === 'bottom_mix') {
            pushAlert('warn', `Canlı GMTCNT: Dip karıştırma aşamasına geçildi.`);
            if (soundEnabled) playBeep(784, 150, 'triangle', 0.12);
          } else if (phase === 'up') {
            pushAlert('ok', `Canlı GMTCNT: Çıkış aşamasına geçildi.`);
            if (soundEnabled) playBeep(940, 180, 'triangle', 0.13);
          } else if (phase === 'done' && traceRef.current.length >= 3) {
            const doneState: LiveTelemetryState = {
              phase: 'done',
              depthM,
              speedMMin: 0,
              augerRpm: 0,
              flowLpm: 0,
              dosageKgM3,
              brn,
              di,
              incX,
              incY,
              autoMode: raw.auto_mode !== false,
              pumpedSlurryL,
              pumpedCementKg,
              elapsedSec: simStateRef.current.elapsedSec,
              phaseRemainingSec: 0,
              bottomMixRemSec: 0,
            };
            finalizeCompletedWell(doneState, traceRef.current, 'live');
          }
          livePrevPhaseRef.current = phase;
        }

        if (phase === 'down' || phase === 'up' || phase === 'bottom_mix') {
          const nextElapsed = simStateRef.current.elapsedSec + 2;
          const pt: KellerTracePoint = {
            depth: Math.round(depthM * 100) / 100,
            dosage: Math.round(dosageKgM3),
            brn: Math.round(brn),
            di: Math.round(di),
            speed: Math.round(speedMMin * 100) / 100,
            rpm: Math.round(augerRpm),
            flow: round1(flowLpm),
            phase,
            elapsedSec: nextElapsed,
          };
          traceRef.current = [...traceRef.current, pt].slice(-320);
          setTrace(traceRef.current);
        }

        const nextState: LiveTelemetryState = {
          phase,
          depthM: Math.round(depthM * 100) / 100,
          speedMMin: Math.round(speedMMin * 100) / 100,
          augerRpm: Math.round(augerRpm),
          flowLpm: round1(flowLpm),
          dosageKgM3: Math.round(dosageKgM3),
          brn: Math.round(brn),
          di: Math.round(di),
          incX: Math.round(incX * 100) / 100,
          incY: Math.round(incY * 100) / 100,
          autoMode: raw.auto_mode !== false,
          pumpedSlurryL: Math.round(pumpedSlurryL),
          pumpedCementKg: Math.round(pumpedCementKg),
          elapsedSec:
            phase === 'idle' ? 0 : simStateRef.current.elapsedSec + (ageMs <= 20_000 ? 2 : 0),
          phaseRemainingSec: phaseRem,
          bottomMixRemSec: Math.max(0, Math.round(Number(raw.bottom_mix_rem_s) || 0)),
        };
        simStateRef.current = nextState;
        setTelemetry(nextState);
      } catch {
        if (!cancelled) setLiveConnStatus('error');
      }
    };

    poll();
    const id = window.setInterval(poll, 2000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [mode, designParams.targetDepthM, wellNumber, soundEnabled, pushAlert, finalizeCompletedWell]);

  // Add +1 completed well directly to today's project record (Admin only)
  const handleAddWellToToday = (log: CompletedWellLog) => {
    if (!isAdmin) {
      notify('Kuyu eklemek için yönetici girişi gereklidir.');
      return;
    }
    const targetProjectId = log.projectId ?? project?.id ?? null;
    if (!targetProjectId) {
      notify('Kayıt eklenecek proje seçili değil.');
      return;
    }

    const todayStr = getLocalTodayStr();
    const existingToday = dailyRecords.filter(
      (r) => r.projectId === targetProjectId && r.wellsDate === todayStr && (r.wells || 0) > 0
    );

    if (existingToday.length === 1) {
      const rec = existingToday[0];
      updateDailyRecord(rec.id, {
        projectId: rec.projectId,
        wells: (rec.wells || 0) + 1,
        wellsDate: rec.wellsDate,
        siloCement: rec.siloCement || 0,
        siloDate: rec.siloDate,
        operator: rec.operator,
      });
    } else if (existingToday.length > 1) {
      const totalToday = existingToday.reduce((sum, r) => sum + (r.wells || 0), 0);
      addDailyRecord({
        projectId: targetProjectId,
        wells: totalToday + 1,
        wellsDate: todayStr,
        siloCement: 0,
        siloDate: null,
        overwriteIds: existingToday.map((r) => r.id),
      });
    } else {
      addDailyRecord({
        projectId: targetProjectId,
        wells: 1,
        wellsDate: todayStr,
        siloCement: 0,
        siloDate: null,
      });
    }

    setCompletedLogs((prev) => {
      const next = prev.map((l) => (l.id === log.id ? { ...l, savedToRecord: true } : l));
      saveWellLogs(next);
      return next;
    });
    notify(`Kuyu #${log.wellNumber} bugünkü proje kaydına (+1 kuyu) eklendi.`);
  };

  const handleDeleteLog = (logId: string) => {
    setCompletedLogs((prev) => {
      const next = prev.filter((l) => l.id !== logId);
      saveWellLogs(next);
      return next;
    });
    if (selectedLogId === logId) setSelectedLogId(null);
  };

  // Active trace for chart: if viewing a completed log while idle, show that log's trace; otherwise show live trace
  const inspectedLog = useMemo(
    () => (selectedLogId ? completedLogs.find((l) => l.id === selectedLogId) ?? null : null),
    [selectedLogId, completedLogs]
  );

  const chartTrace = useMemo(() => {
    if (isRunning || telemetry.phase === 'down' || telemetry.phase === 'bottom_mix' || telemetry.phase === 'up') {
      return trace;
    }
    if (inspectedLog) return inspectedLog.trace;
    return trace;
  }, [isRunning, telemetry.phase, trace, inspectedLog]);

  const chartTargetDepth = inspectedLog && !isRunning && telemetry.phase === 'idle'
    ? inspectedLog.targetDepthM
    : designParams.targetDepthM;

  const chartTargetDosage = inspectedLog && !isRunning && telemetry.phase === 'idle'
    ? inspectedLog.targetDosageKgM3
    : designParams.targetDosage;

  // Derived visual indicators
  const totalIncDeg = Math.hypot(telemetry.incX, telemetry.incY);
  const incStatus: 'ok' | 'warn' | 'danger' =
    totalIncDeg > 1.2 ? 'danger' : totalIncDeg > 0.75 ? 'warn' : 'ok';

  const phaseMeta = useMemo(() => {
    switch (telemetry.phase) {
      case 'down':
        return {
          label: 'İNİŞ — DELGİ & ENJEKSİYON',
          short: 'İniş',
          badge: 'bg-blue-500/15 text-blue-600 dark:text-blue-400 border-blue-500/30',
          dot: 'bg-blue-500 animate-pulse',
        };
      case 'bottom_mix':
        return {
          label: `DİP KARIŞTIRMA (${Math.ceil(telemetry.bottomMixRemSec)} sn)`,
          short: 'Dip Karıştırma',
          badge: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/40',
          dot: 'bg-amber-500 animate-ping',
        };
      case 'up':
        return {
          label: 'ÇIKIŞ — KARIŞTIRMA & ENJEKSİYON',
          short: 'Çıkış',
          badge: 'bg-emerald-500/15 text-emerald-700 dark:text-[#10D98B] border-emerald-500/35',
          dot: 'bg-emerald-500 animate-pulse',
        };
      case 'done':
        return {
          label: 'KUYU TAMAMLANDI',
          short: 'Tamamlandı',
          badge: 'bg-emerald-500/20 text-emerald-700 dark:text-[#10D98B] border-emerald-500/40',
          dot: 'bg-emerald-500',
        };
      default:
        return {
          label: 'HAZIR — BAŞLAMAYA BEKLİYOR',
          short: 'Hazır',
          badge: 'bg-slate-500/10 text-slate-600 dark:text-slate-300 border-slate-500/25',
          dot: 'bg-slate-400',
        };
    }
  }, [telemetry.phase, telemetry.bottomMixRemSec]);

  // SVG Geometry for Keller Depth Profile
  const kellerSvg = useMemo(() => {
    const W = 540;
    const H = 360;
    const padTop = 26;
    const padBottom = 34;
    const depthAxisX = 42;
    const leftX = depthAxisX;
    const leftW = 304;
    const gap = 22;
    const rightX = leftX + leftW + gap;
    const rightW = W - rightX - 16; // 156
    const plotH = H - padTop - padBottom; // 300

    const maxDepth = Math.max(chartTargetDepth, 2);
    const maxDosage = Math.max(600, Math.ceil((chartTargetDosage * 1.45) / 100) * 100);
    const maxBrn = 800;

    const yOf = (d: number) => padTop + (Math.min(Math.max(d, 0), maxDepth) / maxDepth) * plotH;
    const xDosage = (v: number) => leftX + (Math.min(Math.max(v, 0), maxDosage) / maxDosage) * leftW;
    const xBrn = (v: number) => leftX + (Math.min(Math.max(v, 0), maxBrn) / maxBrn) * leftW;
    const xDi = (v: number) => rightX + (Math.min(Math.max(v, 0), 100) / 100) * rightW;

    const downPts = chartTrace.filter((p) => p.phase === 'down');
    const upPts = chartTrace.filter((p) => p.phase === 'up');

    const toPolyline = (pts: KellerTracePoint[], xFn: (p: KellerTracePoint) => number) =>
      pts.map((p) => `${xFn(p).toFixed(1)},${yOf(p.depth).toFixed(1)}`).join(' ');

    const stepM = maxDepth > 14 ? 2 : 1;
    const ticks: number[] = [];
    for (let m = 0; m <= Math.ceil(maxDepth); m += stepM) {
      ticks.push(Math.min(m, maxDepth));
    }

    return {
      W,
      H,
      padTop,
      plotH,
      leftX,
      leftW,
      rightX,
      rightW,
      maxDepth,
      maxDosage,
      yOf,
      xDosage,
      xBrn,
      xDi,
      ticks,
      targetLineX: xDosage(chartTargetDosage),
      downDosageLine: toPolyline(downPts, (p) => xDosage(p.dosage)),
      upDosageLine: toPolyline(upPts, (p) => xDosage(p.dosage)),
      brnLine: toPolyline(upPts.length >= 2 ? upPts : downPts, (p) => xBrn(p.brn)),
      downDiLine: toPolyline(downPts, (p) => xDi(p.di)),
      upDiLine: toPolyline(upPts, (p) => xDi(p.di)),
    };
  }, [chartTrace, chartTargetDepth, chartTargetDosage]);

  const sampleGatewayJson = useMemo(
    () =>
      JSON.stringify(
        {
          ts: Date.now(),
          projectId: project?.id ?? 1,
          well_no: wellNumber,
          phase: 'down',
          depth_m: 4.65,
          target_depth_m: designParams.targetDepthM,
          speed_m_min: designParams.downSpeed,
          auger_rpm: designParams.nominalRpm,
          flow_lpm: designParams.flowLpm,
          dosage_kg_m3: designParams.targetDosage,
          brn: designParams.targetBrn,
          di: 38,
          inc_x: 0.18,
          inc_y: -0.12,
          auto_mode: true,
          pumped_slurry_l: Math.round(designParams.totalSlurryL * 0.45),
          pumped_cement_kg: Math.round(designParams.cementPerWellKg * 0.45),
          bottom_mix_rem_s: 0,
        },
        null,
        2
      ),
    [project?.id, wellNumber, designParams]
  );

  const handleCopyText = (text: string, label: string) => {
    if (navigator.clipboard?.writeText) {
      navigator.clipboard
        .writeText(text)
        .then(() => notify(`${label} kopyalandı.`))
        .catch(() => notify('Kopyalama başarısız.'));
    }
  };

  // Column visual depth fraction
  const depthFrac = Math.min(1, Math.max(0, telemetry.depthM / Math.max(0.5, designParams.targetDepthM)));

  return (
    <div className="space-y-5">
      {/* Top Header & Mode Switcher */}
      <div className="rounded-[24px] bg-white/95 dark:bg-[#11121B]/95 border border-slate-200 dark:border-white/[0.08] p-4 sm:p-5 shadow-xs">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-[#3B82F6]/12 text-[#2563EB] dark:text-[#60A5FA] border border-[#3B82F6]/25">
                <Radio className="w-3.5 h-3.5" />
                GMTCNT PLC · DSM Telemetri
              </span>
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold border ${phaseMeta.badge}`}
              >
                <span className={`w-2 h-2 rounded-full ${phaseMeta.dot}`} />
                {phaseMeta.label}
              </span>
            </div>
            <h1 className="text-xl sm:text-2xl font-black tracking-tight text-slate-900 dark:text-white mt-2">
              Canlı Delgi &amp; Keller Logu
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Kuyu iniş/çıkış kronometresi, {bottomMixSec} sn dip karıştırma sayacı, canlı dozaj/BRN derinlik profili ve A4 kuyu logu PDF çıktısı.
            </p>
          </div>

          {/* Mode Toggle + Sound */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="inline-flex items-center p-1 rounded-full bg-slate-100 dark:bg-white/[0.05] border border-slate-200 dark:border-white/[0.08]">
              <button
                type="button"
                onClick={() => setMode('sim')}
                className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition-all cursor-pointer ${
                  mode === 'sim'
                    ? 'bg-slate-900 dark:bg-white text-white dark:text-[#070812] shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Sayaç &amp; Simülasyon
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsRunning(false);
                  setMode('live');
                }}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-bold transition-all cursor-pointer ${
                  mode === 'live'
                    ? 'bg-[#10D98B] text-[#052E1C] shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Wifi className="w-3.5 h-3.5" />
                Canlı 4G (GMTCNT)
              </button>
            </div>

            <button
              type="button"
              onClick={() => setSoundEnabled((v) => !v)}
              title={soundEnabled ? 'Sesli uyarıları kapat' : 'Sesli uyarıları aç'}
              className={`inline-flex items-center gap-1.5 px-3 h-9 rounded-full text-xs font-semibold border transition-colors cursor-pointer ${
                soundEnabled
                  ? 'bg-amber-500/12 border-amber-500/30 text-amber-700 dark:text-amber-300'
                  : 'bg-slate-100 dark:bg-white/[0.05] border-slate-200 dark:border-white/[0.08] text-slate-500'
              }`}
            >
              {soundEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{soundEnabled ? 'Ses Açık' : 'Sessiz'}</span>
            </button>
          </div>
        </div>

        {/* Project & Drilling Parameters Control Strip */}
        <div className="mt-4 pt-4 border-t border-slate-200/80 dark:border-white/[0.07] grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
          {/* Project Select */}
          <div className="space-y-1">
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Aktif Proje
            </label>
            <select
              value={project?.id ?? ''}
              disabled={isRunning}
              onChange={(e) => {
                const id = Number(e.target.value) || null;
                setSelectedPid(id);
                resetSimulation();
              }}
              className="w-full rounded-xl border border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-white/[0.05] px-3 py-2 text-xs font-semibold text-slate-900 dark:text-white disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-[#3B82F6]"
            >
              {projects.length === 0 && <option value="">Varsayılan (Ø60 cm × 8 m)</option>}
              {projects
                .slice()
                .reverse()
                .map((p) => (
                  <option key={p.id} value={p.id} className="text-slate-900 bg-white">
                    {formatProjectOptionLabel(p)}
                  </option>
                ))}
            </select>
            {project && !designParams.hasProjectDims && (
              <p className="text-[10px] text-amber-600 dark:text-amber-400">
                Projede çap/derinlik girilmemiş · Ø{designParams.diameterCm} cm × {designParams.targetDepthM} m varsayıldı.
              </p>
            )}
          </div>

          {/* Well No & Summary */}
          <div className="space-y-1">
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Kuyu No &amp; Kolon Tasarımı
            </label>
            <div className="flex items-center gap-2">
              <div className="flex items-center rounded-xl border border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-white/[0.05] px-2.5 py-1.5">
                <span className="text-xs font-bold text-slate-400 mr-1">#</span>
                <input
                  type="number"
                  min={1}
                  value={wellNumber}
                  disabled={isRunning}
                  onChange={(e) => setWellNumber(Math.max(1, parseInt(e.target.value, 10) || 1))}
                  className="w-14 bg-transparent font-mono text-xs font-bold text-slate-900 dark:text-white focus:outline-none tabular-nums"
                />
              </div>
              <div className="text-[11px] font-mono text-slate-600 dark:text-slate-300 leading-tight tabular-nums">
                <div>
                  Ø{designParams.diameterCm} cm × {designParams.targetDepthM} m
                </div>
                <div className="text-slate-400">
                  {designParams.cementPerWellKg} kg · S/Ç {designParams.scRatioNum}
                </div>
              </div>
            </div>
          </div>

          {/* Injection Split Selector */}
          <div className="space-y-1">
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              İniş / Çıkış Enjeksiyon (%{downPct} / %{100 - downPct})
            </label>
            <div className="flex flex-wrap gap-1">
              {SPLIT_OPTIONS.map((pct) => (
                <button
                  key={pct}
                  type="button"
                  disabled={isRunning}
                  onClick={() => setDownPct(pct)}
                  className={`px-2 py-1.5 rounded-lg text-[11px] font-mono font-bold transition-colors cursor-pointer disabled:opacity-50 ${
                    downPct === pct
                      ? 'bg-[#3B82F6] text-white'
                      : 'bg-slate-100 dark:bg-white/[0.06] text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-white/[0.12]'
                  }`}
                >
                  {pct}/{100 - pct}
                </button>
              ))}
            </div>
          </div>

          {/* Bottom Mixing Duration Selector (default 10s) */}
          <div className="space-y-1">
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Dip Karıştırma Süresi
            </label>
            <div className="flex flex-wrap gap-1">
              {BOTTOM_MIX_OPTIONS.map((sec) => (
                <button
                  key={sec}
                  type="button"
                  disabled={isRunning}
                  onClick={() => handleSelectBottomMix(sec)}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-mono font-bold transition-colors cursor-pointer disabled:opacity-50 ${
                    bottomMixSec === sec
                      ? 'bg-amber-500 text-slate-950'
                      : 'bg-slate-100 dark:bg-white/[0.06] text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-white/[0.12]'
                  }`}
                >
                  {sec} sn
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Action Bar: Simulation Controls OR Live 4G Connection Bar */}
        {mode === 'sim' ? (
          <div className="mt-4 pt-3.5 border-t border-slate-200/80 dark:border-white/[0.07] flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleStartOrToggleSim}
                className={`inline-flex items-center gap-2 px-5 py-2.5 min-h-[42px] rounded-full text-xs font-bold shadow-sm transition-all cursor-pointer ${
                  isRunning
                    ? 'bg-amber-500 hover:bg-amber-600 text-slate-950'
                    : 'bg-[#10D98B] hover:bg-[#0EC27C] text-[#052E1C]'
                }`}
              >
                {isRunning ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                <span>
                  {isRunning
                    ? 'Duraklat'
                    : telemetry.phase === 'idle' || telemetry.phase === 'done'
                      ? 'Kuyuya Başla'
                      : 'Devam Et'}
                </span>
              </button>

              <button
                type="button"
                onClick={resetSimulation}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[42px] rounded-full text-xs font-semibold bg-slate-100 hover:bg-slate-200 dark:bg-white/[0.06] dark:hover:bg-white/[0.12] text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-white/[0.08] cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Sıfırla</span>
              </button>
            </div>

            {/* Scenario & Time Speed */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center rounded-full bg-slate-100 dark:bg-white/[0.05] p-0.5 border border-slate-200 dark:border-white/[0.08]">
                {(
                  [
                    { id: 'normal', label: 'Normal Delgi' },
                    { id: 'hard_layer', label: 'Sert Zemin' },
                    { id: 'tilt', label: 'Eğim Sapması' },
                  ] as Array<{ id: SimScenario; label: string }>
                ).map((sc) => (
                  <button
                    key={sc.id}
                    type="button"
                    onClick={() => setScenario(sc.id)}
                    className={`px-3 py-1.5 rounded-full text-[11px] font-semibold transition-colors cursor-pointer ${
                      scenario === sc.id
                        ? sc.id === 'normal'
                          ? 'bg-[#3B82F6] text-white'
                          : sc.id === 'hard_layer'
                            ? 'bg-amber-500 text-slate-950'
                            : 'bg-rose-500 text-white'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {sc.label}
                  </button>
                ))}
              </div>

              <div className="inline-flex items-center rounded-full bg-slate-100 dark:bg-white/[0.05] p-0.5 border border-slate-200 dark:border-white/[0.08]">
                {(
                  [
                    { val: 1, label: '1x Gerçek' },
                    { val: 5, label: '5x' },
                    { val: 15, label: '15x Test' },
                  ] as Array<{ val: SimSpeed; label: string }>
                ).map((sp) => (
                  <button
                    key={sp.val}
                    type="button"
                    onClick={() => setSimSpeed(sp.val)}
                    className={`px-2.5 py-1.5 rounded-full text-[11px] font-mono font-bold transition-colors cursor-pointer ${
                      simSpeed === sp.val
                        ? 'bg-slate-900 dark:bg-white text-white dark:text-[#070812]'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {sp.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="mt-4 pt-3.5 border-t border-slate-200/80 dark:border-white/[0.07] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                {liveConnStatus === 'online' ? (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold bg-emerald-500/15 text-emerald-700 dark:text-[#10D98B] border border-emerald-500/35">
                    <Wifi className="w-3.5 h-3.5" />
                    GMTCNT 4G Kutu Çevrimiçi
                  </span>
                ) : liveConnStatus === 'error' ? (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/35">
                    <WifiOff className="w-3.5 h-3.5" />
                    Bağlantı Hatası — Yeniden deneniyor
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/35">
                    <Radio className="w-3.5 h-3.5 animate-pulse" />
                    GMTCNT 4G Veri Paketi Bekleniyor...
                  </span>
                )}
                {lastLiveTs && (
                  <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                    Son paket: {formatClockTime(new Date(lastLiveTs))}
                  </span>
                )}
              </div>

              <button
                type="button"
                onClick={() => setShowGatewayInfo((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold bg-slate-100 hover:bg-slate-200 dark:bg-white/[0.06] dark:hover:bg-white/[0.12] text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-white/[0.08] cursor-pointer"
              >
                <span>4G Kutu Bağlantı &amp; JSON Şeması</span>
                {showGatewayInfo ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>
            </div>

            {showGatewayInfo && (
              <div className="rounded-2xl bg-slate-50 dark:bg-black/30 border border-slate-200 dark:border-white/[0.08] p-3.5 space-y-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-bold text-slate-800 dark:text-slate-100">
                      GMTCNT PLC → 4G Gateway HTTP PUT Adresi
                    </p>
                    <p className="font-mono text-[11px] text-[#2563EB] dark:text-[#60A5FA] break-all mt-0.5">
                      {LIVE_TELEMETRY_URL}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleCopyText(LIVE_TELEMETRY_URL, 'Firebase canlı adres')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-white/[0.08] border border-slate-200 dark:border-white/[0.1] text-[11px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                    >
                      <Copy className="w-3 h-3" />
                      URL Kopyala
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCopyText(sampleGatewayJson, 'Örnek JSON paketi')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-white/[0.08] border border-slate-200 dark:border-white/[0.1] text-[11px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                    >
                      <Copy className="w-3 h-3" />
                      JSON Kopyala
                    </button>
                  </div>
                </div>
                <pre className="p-3 rounded-xl bg-slate-900 text-emerald-300 font-mono text-[11px] overflow-x-auto leading-relaxed">
                  {sampleGatewayJson}
                </pre>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Prominent Live Phase / Chronometer Banner (Operator-Friendly) */}
      {(telemetry.phase === 'down' || telemetry.phase === 'bottom_mix' || telemetry.phase === 'up') && (
        <div
          className={`rounded-[22px] p-4 sm:p-5 border flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
            telemetry.phase === 'bottom_mix'
              ? 'bg-amber-500/12 border-amber-500/40'
              : telemetry.phase === 'up'
                ? 'bg-emerald-500/12 border-emerald-500/35'
                : 'bg-blue-500/12 border-blue-500/35'
          }`}
        >
          <div className="flex items-center gap-3.5">
            <div
              className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 ${
                telemetry.phase === 'bottom_mix'
                  ? 'bg-amber-500 text-slate-950'
                  : telemetry.phase === 'up'
                    ? 'bg-emerald-500 text-white'
                    : 'bg-[#3B82F6] text-white'
              }`}
            >
              {telemetry.phase === 'down' ? (
                <ArrowDown className="w-6 h-6 animate-bounce" />
              ) : telemetry.phase === 'up' ? (
                <ArrowUp className="w-6 h-6 animate-bounce" />
              ) : (
                <Timer className="w-6 h-6 animate-spin" />
              )}
            </div>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                {telemetry.phase === 'down'
                  ? `İniş Aşaması · Hedef ${designParams.downSpeed} m/dk`
                  : telemetry.phase === 'bottom_mix'
                    ? 'Dip Karıştırma Aktif — Çıkışa Hazırlan'
                    : `Çıkış Aşaması · Hedef ${designParams.upSpeed} m/dk`}
              </p>
              <p className="text-xl sm:text-2xl font-black font-mono tabular-nums text-slate-900 dark:text-white leading-tight mt-0.5">
                {telemetry.phase === 'bottom_mix'
                  ? `Dip Karıştırma — ${Math.ceil(telemetry.bottomMixRemSec)} sn kaldı`
                  : `${telemetry.phase === 'down' ? 'İniş' : 'Çıkış'} — ${telemetry.depthM.toFixed(2)} m · kalan ${formatDurationMinSec(telemetry.phaseRemainingSec)}`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-4 font-mono tabular-nums">
            <div className="text-right">
              <div className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">
                Geçen Süre
              </div>
              <div className="text-lg font-black text-slate-900 dark:text-white">
                {formatDurationMinSec(Math.round(telemetry.elapsedSec))}
              </div>
            </div>
            <div className="text-right">
              <div className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">
                Basılan Çimento
              </div>
              <div className="text-lg font-black text-emerald-700 dark:text-[#10D98B]">
                {Math.round(telemetry.pumpedCementKg)} kg
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Main 2-Column Cockpit: Left = Column + Live Gauges, Right = Keller Chart + Alerts */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* LEFT COLUMN (5 cols): Live Column Visualizer + Telemetry KPIs + Inclination */}
        <div className="xl:col-span-5 space-y-4">
          {/* Column Cross-Section + Depth/Inclination Panel */}
          <div className="rounded-[24px] bg-white/95 dark:bg-[#11121B]/95 border border-slate-200 dark:border-white/[0.08] p-4 sm:p-5 shadow-xs">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Activity className="w-4 h-4 text-[#3B82F6]" />
                Canlı Kolon &amp; Şakül İzleme
              </h2>
              <span className="text-[11px] font-mono font-bold text-slate-500 dark:text-slate-400 tabular-nums">
                {telemetry.autoMode ? 'OTO MOD' : 'MANUEL'}
              </span>
            </div>

            <div className="grid grid-cols-12 gap-3 items-stretch">
              {/* Animated Vertical DSM Column SVG */}
              <div className="col-span-6 rounded-2xl bg-slate-50 dark:bg-black/30 border border-slate-200/80 dark:border-white/[0.06] p-2.5 flex flex-col items-center justify-center">
                <svg viewBox="0 0 150 280" className="w-full max-w-[155px] h-[255px]">
                  {/* Ground line */}
                  <line x1="12" y1="24" x2="142" y2="24" stroke="#64748B" strokeWidth="1.5" strokeDasharray="3 2" />
                  <text x="14" y="18" fontSize="8.5" fill="#64748B" fontWeight="700">
                    ZEMİN 0.0 m
                  </text>

                  {/* Soil Column Borehole Frame */}
                  <rect
                    x="54"
                    y="24"
                    width="48"
                    height="232"
                    rx="4"
                    fill="rgba(148,163,184,0.12)"
                    stroke="rgba(148,163,184,0.35)"
                    strokeWidth="1"
                  />

                  {/* Depth Ticks */}
                  {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
                    const ty = 24 + frac * 232;
                    const mVal = (designParams.targetDepthM * frac).toFixed(1);
                    return (
                      <g key={frac}>
                        <line x1="48" y1={ty} x2="54" y2={ty} stroke="#94A3B8" strokeWidth="1" />
                        <text x="44" y={ty + 3} fontSize="8" textAnchor="end" fill="#94A3B8" fontFamily="monospace">
                          {mVal}m
                        </text>
                      </g>
                    );
                  })}

                  {/* Treated Column Fill */}
                  {telemetry.phase === 'down' && depthFrac > 0 && (
                    <rect
                      x="55"
                      y="24"
                      width="46"
                      height={depthFrac * 232}
                      rx="3"
                      fill="rgba(59,130,246,0.32)"
                    />
                  )}
                  {telemetry.phase === 'bottom_mix' && (
                    <>
                      <rect x="55" y="24" width="46" height="232" rx="3" fill="rgba(59,130,246,0.28)" />
                      <rect x="55" y="226" width="46" height="30" rx="3" fill="rgba(245,158,11,0.58)" />
                    </>
                  )}
                  {(telemetry.phase === 'up' || telemetry.phase === 'done') && (
                    <>
                      <rect x="55" y="24" width="46" height="232" rx="3" fill="rgba(59,130,246,0.18)" />
                      <rect
                        x="55"
                        y={24 + depthFrac * 232}
                        width="46"
                        height={Math.max(0, (1 - depthFrac) * 232)}
                        rx="3"
                        fill="rgba(16,217,139,0.48)"
                      />
                    </>
                  )}

                  {/* Kelly Bar Shaft */}
                  <line
                    x1="78"
                    y1="8"
                    x2="78"
                    y2={24 + depthFrac * 232}
                    stroke="#CBD5E1"
                    strokeWidth="5"
                    strokeLinecap="round"
                  />

                  {/* Mixing Bit / Auger Head at Current Depth */}
                  <g transform={`translate(78, ${24 + depthFrac * 232})`}>
                    <rect
                      x="-20"
                      y="-7"
                      width="40"
                      height="5"
                      rx="2"
                      fill={
                        telemetry.phase === 'bottom_mix'
                          ? '#F59E0B'
                          : telemetry.phase === 'up'
                            ? '#10D98B'
                            : '#3B82F6'
                      }
                    />
                    <rect
                      x="-22"
                      y="1"
                      width="44"
                      height="5"
                      rx="2"
                      fill={
                        telemetry.phase === 'bottom_mix'
                          ? '#FBBF24'
                          : telemetry.phase === 'up'
                            ? '#34D399'
                            : '#60A5FA'
                      }
                    />
                    <polygon points="-7,7 7,7 0,14" fill="#94A3B8" />
                  </g>

                  {/* Target Depth Bottom Label */}
                  <text x="78" y="272" fontSize="8.5" textAnchor="middle" fill="#64748B" fontWeight="700">
                    HEDEF {designParams.targetDepthM.toFixed(1)} m · Ø{designParams.diameterCm}
                  </text>
                </svg>
              </div>

              {/* Right Mini Stack: Live Depth Readout + Bullseye Inclination + Silo */}
              <div className="col-span-6 flex flex-col justify-between gap-2.5">
                {/* Big Depth Box */}
                <div className="rounded-2xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/[0.07] p-3">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Anlık Derinlik
                  </div>
                  <div className="text-3xl font-black font-mono tabular-nums text-slate-900 dark:text-white leading-none mt-1">
                    {telemetry.depthM.toFixed(2)}
                    <span className="text-sm font-bold text-slate-400 ml-1">m</span>
                  </div>
                  <div className="mt-2 h-1.5 rounded-full bg-slate-200 dark:bg-white/[0.08] overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-150 ${
                        telemetry.phase === 'bottom_mix'
                          ? 'bg-amber-500'
                          : telemetry.phase === 'up'
                            ? 'bg-[#10D98B]'
                            : 'bg-[#3B82F6]'
                      }`}
                      style={{ width: `${Math.round(depthFrac * 100)}%` }}
                    />
                  </div>
                </div>

                {/* 2D Şakül / Inclination Bullseye */}
                <div
                  className={`rounded-2xl border p-3 flex items-center gap-3 ${
                    incStatus === 'danger'
                      ? 'bg-rose-500/12 border-rose-500/40'
                      : incStatus === 'warn'
                        ? 'bg-amber-500/10 border-amber-500/35'
                        : 'bg-slate-50 dark:bg-white/[0.04] border-slate-200/80 dark:border-white/[0.07]'
                  }`}
                >
                  <svg viewBox="0 0 64 64" className="w-14 h-14 shrink-0">
                    <circle cx="32" cy="32" r="28" fill="none" stroke="rgba(148,163,184,0.35)" strokeWidth="1.2" />
                    <circle cx="32" cy="32" r="16" fill="none" stroke="rgba(16,217,139,0.4)" strokeWidth="1" strokeDasharray="2 2" />
                    <line x1="4" y1="32" x2="60" y2="32" stroke="rgba(148,163,184,0.25)" strokeWidth="1" />
                    <line x1="32" y1="4" x2="32" y2="60" stroke="rgba(148,163,184,0.25)" strokeWidth="1" />
                    <circle
                      cx={32 + Math.max(-24, Math.min(24, telemetry.incX * 13))}
                      cy={32 + Math.max(-24, Math.min(24, telemetry.incY * 13))}
                      r="4.8"
                      fill={incStatus === 'danger' ? '#F43F5E' : incStatus === 'warn' ? '#F59E0B' : '#10D98B'}
                    />
                  </svg>
                  <div className="min-w-0">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1">
                      <Compass className="w-3 h-3" />
                      Şakül Eğimi
                    </div>
                    <div
                      className={`text-lg font-black font-mono tabular-nums leading-tight ${
                        incStatus === 'danger'
                          ? 'text-rose-600 dark:text-rose-400'
                          : incStatus === 'warn'
                            ? 'text-amber-600 dark:text-amber-300'
                            : 'text-emerald-700 dark:text-[#10D98B]'
                      }`}
                    >
                      {totalIncDeg.toFixed(2)}°
                    </div>
                    <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                      X:{telemetry.incX.toFixed(1)}° Y:{telemetry.incY.toFixed(1)}°
                    </div>
                  </div>
                </div>

                {/* Active Project Silo Mini Card */}
                {projectSiloInfo && (
                  <div className="rounded-2xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/[0.07] p-3">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Proje Silo Bakiyesi
                    </div>
                    <div className="flex items-baseline justify-between mt-0.5">
                      <span
                        className={`text-sm font-black font-mono tabular-nums ${
                          projectSiloInfo.remainingKg < 0
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-slate-900 dark:text-white'
                        }`}
                      >
                        {Math.round(projectSiloInfo.remainingKg).toLocaleString('tr-TR')} kg
                      </span>
                      <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                        ~{projectSiloInfo.estWells} kuyu
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* 6 Telemetry Metric Cards (GMTCNT PLC Data Only) */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            <div className="rounded-2xl bg-white/95 dark:bg-[#11121B]/95 border border-slate-200 dark:border-white/[0.08] p-3.5">
              <div className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400 flex items-center gap-1">
                <Gauge className="w-3 h-3 text-[#3B82F6]" />
                İlerleme Hızı
              </div>
              <div className="text-xl font-black font-mono tabular-nums text-slate-900 dark:text-white mt-1">
                {telemetry.speedMMin.toFixed(2)}
                <span className="text-[11px] font-semibold text-slate-400 ml-1">m/dk</span>
              </div>
              <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                Hedef {telemetry.phase === 'up' ? designParams.upSpeed : designParams.downSpeed} m/dk
              </div>
            </div>

            <div
              className={`rounded-2xl border p-3.5 ${
                telemetry.augerRpm > 0 && telemetry.augerRpm < 32
                  ? 'bg-amber-500/10 border-amber-500/40'
                  : 'bg-white/95 dark:bg-[#11121B]/95 border-slate-200 dark:border-white/[0.08]'
              }`}
            >
              <div className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">
                Burgu Devri
              </div>
              <div className="text-xl font-black font-mono tabular-nums text-slate-900 dark:text-white mt-1">
                {telemetry.augerRpm}
                <span className="text-[11px] font-semibold text-slate-400 ml-1">RPM</span>
              </div>
              <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                {designParams.bladeCount} kanat · Nom. {designParams.nominalRpm}
              </div>
            </div>

            <div className="rounded-2xl bg-white/95 dark:bg-[#11121B]/95 border border-slate-200 dark:border-white/[0.08] p-3.5">
              <div className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400 flex items-center gap-1">
                <Droplets className="w-3 h-3 text-cyan-500" />
                Şerbet Debisi
              </div>
              <div className="text-xl font-black font-mono tabular-nums text-slate-900 dark:text-white mt-1">
                {telemetry.flowLpm.toFixed(0)}
                <span className="text-[11px] font-semibold text-slate-400 ml-1">L/dk</span>
              </div>
              <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                Top. {Math.round(telemetry.pumpedSlurryL)} L
              </div>
            </div>

            <div className="rounded-2xl bg-white/95 dark:bg-[#11121B]/95 border border-slate-200 dark:border-white/[0.08] p-3.5">
              <div className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">
                Çimento Dozajı
              </div>
              <div className="text-xl font-black font-mono tabular-nums text-emerald-700 dark:text-[#10D98B] mt-1">
                {telemetry.dosageKgM3}
                <span className="text-[11px] font-semibold text-slate-400 ml-1">kg/m³</span>
              </div>
              <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                Hedef {designParams.targetDosage} kg/m³
              </div>
            </div>

            <div className="rounded-2xl bg-white/95 dark:bg-[#11121B]/95 border border-slate-200 dark:border-white/[0.08] p-3.5">
              <div className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">
                BRN Karıştırma
              </div>
              <div className="text-xl font-black font-mono tabular-nums text-indigo-600 dark:text-indigo-400 mt-1">
                {telemetry.brn}
                <span className="text-[11px] font-semibold text-slate-400 ml-1">d/m</span>
              </div>
              <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                EN 14679 min. 360
              </div>
            </div>

            <div
              className={`rounded-2xl border p-3.5 ${
                telemetry.di >= 70
                  ? 'bg-rose-500/10 border-rose-500/35'
                  : 'bg-white/95 dark:bg-[#11121B]/95 border-slate-200 dark:border-white/[0.08]'
              }`}
            >
              <div className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">
                Delgi İndeksi (DI)
              </div>
              <div className="text-xl font-black font-mono tabular-nums text-amber-600 dark:text-amber-400 mt-1">
                {telemetry.di}
                <span className="text-[11px] font-semibold text-slate-400 ml-1">/100</span>
              </div>
              <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                {telemetry.di >= 70 ? 'Sert tabaka' : telemetry.di >= 40 ? 'Orta zemin' : 'Yumuşak'}
              </div>
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN (7 cols): Live Keller Dual-Panel Depth Chart + Alerts */}
        <div className="xl:col-span-7 space-y-4">
          {/* Keller-Style Depth Profile Chart */}
          <div className="rounded-[24px] bg-white/95 dark:bg-[#11121B]/95 border border-slate-200 dark:border-white/[0.08] p-4 sm:p-5 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  Keller Tipi Canlı Derinlik Profili
                  {inspectedLog && !isRunning && telemetry.phase === 'idle'
                    ? ` · Kuyu #${inspectedLog.wellNumber}`
                    : ` · Kuyu #${wellNumber}`}
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  İniş ve çıkış izleri çakışmadan ayrı renklerle çizilir.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-0.5 bg-[#3B82F6] inline-block" />
                  İniş Dozaj
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-0.5 bg-[#10D98B] inline-block" />
                  Çıkış Dozaj
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-0.5 bg-indigo-400 inline-block" />
                  BRN
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-0.5 bg-amber-500 inline-block" />
                  Delgi İndeksi
                </span>
              </div>
            </div>

            <div className="rounded-2xl bg-slate-50 dark:bg-black/35 border border-slate-200/80 dark:border-white/[0.07] p-2 overflow-x-auto">
              <svg
                viewBox={`0 0 ${kellerSvg.W} ${kellerSvg.H}`}
                className="w-full min-w-[440px] h-auto"
              >
                {/* Left Panel Background */}
                <rect
                  x={kellerSvg.leftX}
                  y={kellerSvg.padTop}
                  width={kellerSvg.leftW}
                  height={kellerSvg.plotH}
                  fill="rgba(148,163,184,0.05)"
                  stroke="rgba(148,163,184,0.28)"
                  strokeWidth="1"
                />
                {/* Right Panel Background + Hard Layer Tint */}
                <rect
                  x={kellerSvg.rightX}
                  y={kellerSvg.padTop}
                  width={kellerSvg.rightW}
                  height={kellerSvg.plotH}
                  fill="rgba(148,163,184,0.05)"
                  stroke="rgba(148,163,184,0.28)"
                  strokeWidth="1"
                />
                <rect
                  x={kellerSvg.rightX + kellerSvg.rightW * 0.7}
                  y={kellerSvg.padTop}
                  width={kellerSvg.rightW * 0.3}
                  height={kellerSvg.plotH}
                  fill="rgba(244,63,94,0.09)"
                />

                {/* Panel Titles */}
                <text
                  x={kellerSvg.leftX + kellerSvg.leftW / 2}
                  y="15"
                  textAnchor="middle"
                  fontSize="10"
                  fontWeight="700"
                  fill="#94A3B8"
                >
                  DOZAJ (kg/m³) &amp; BRN (0–800)
                </text>
                <text
                  x={kellerSvg.rightX + kellerSvg.rightW / 2}
                  y="15"
                  textAnchor="middle"
                  fontSize="10"
                  fontWeight="700"
                  fill="#94A3B8"
                >
                  DELGİ İNDEKSİ (0–100)
                </text>

                {/* Horizontal Depth Gridlines */}
                {kellerSvg.ticks.map((m) => {
                  const gy = kellerSvg.yOf(m);
                  return (
                    <g key={m}>
                      <line
                        x1={kellerSvg.leftX}
                        y1={gy}
                        x2={kellerSvg.leftX + kellerSvg.leftW}
                        y2={gy}
                        stroke="rgba(148,163,184,0.2)"
                        strokeWidth="0.8"
                      />
                      <line
                        x1={kellerSvg.rightX}
                        y1={gy}
                        x2={kellerSvg.rightX + kellerSvg.rightW}
                        y2={gy}
                        stroke="rgba(148,163,184,0.2)"
                        strokeWidth="0.8"
                      />
                      <text
                        x={kellerSvg.leftX - 6}
                        y={gy + 3.5}
                        textAnchor="end"
                        fontSize="9.5"
                        fontFamily="monospace"
                        fill="#94A3B8"
                      >
                        {m.toFixed(0)}m
                      </text>
                    </g>
                  );
                })}

                {/* Vertical Scale Ticks Left Panel */}
                {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
                  const gx = kellerSvg.leftX + kellerSvg.leftW * frac;
                  const val = Math.round(kellerSvg.maxDosage * frac);
                  return (
                    <g key={frac}>
                      {frac > 0 && frac < 1 && (
                        <line
                          x1={gx}
                          y1={kellerSvg.padTop}
                          x2={gx}
                          y2={kellerSvg.padTop + kellerSvg.plotH}
                          stroke="rgba(148,163,184,0.16)"
                          strokeWidth="0.8"
                        />
                      )}
                      <text
                        x={gx}
                        y={kellerSvg.padTop + kellerSvg.plotH + 15}
                        textAnchor="middle"
                        fontSize="9"
                        fontFamily="monospace"
                        fill="#94A3B8"
                      >
                        {val}
                      </text>
                    </g>
                  );
                })}

                {/* Vertical Scale Ticks Right Panel */}
                {[0, 35, 70, 100].map((mark) => {
                  const gx = kellerSvg.rightX + (mark / 100) * kellerSvg.rightW;
                  return (
                    <g key={mark}>
                      {mark > 0 && mark < 100 && (
                        <line
                          x1={gx}
                          y1={kellerSvg.padTop}
                          x2={gx}
                          y2={kellerSvg.padTop + kellerSvg.plotH}
                          stroke="rgba(148,163,184,0.2)"
                          strokeDasharray="3 3"
                          strokeWidth="0.8"
                        />
                      )}
                      <text
                        x={gx}
                        y={kellerSvg.padTop + kellerSvg.plotH + 15}
                        textAnchor="middle"
                        fontSize="9"
                        fontFamily="monospace"
                        fill="#94A3B8"
                      >
                        {mark}
                      </text>
                    </g>
                  );
                })}

                {/* Target Dosage Dashed Reference */}
                <line
                  x1={kellerSvg.targetLineX}
                  y1={kellerSvg.padTop}
                  x2={kellerSvg.targetLineX}
                  y2={kellerSvg.padTop + kellerSvg.plotH}
                  stroke="#C8A45D"
                  strokeWidth="1.4"
                  strokeDasharray="5 4"
                />
                <text
                  x={Math.min(kellerSvg.targetLineX + 4, kellerSvg.leftX + kellerSvg.leftW - 44)}
                  y={kellerSvg.padTop + 12}
                  fontSize="8.5"
                  fontWeight="700"
                  fill="#C8A45D"
                >
                  Hedef {chartTargetDosage}
                </text>

                {/* Traces: Left Panel */}
                {kellerSvg.downDosageLine && (
                  <polyline
                    fill="none"
                    stroke="#3B82F6"
                    strokeWidth="2.2"
                    strokeLinejoin="round"
                    points={kellerSvg.downDosageLine}
                  />
                )}
                {kellerSvg.upDosageLine && (
                  <polyline
                    fill="none"
                    stroke="#10D98B"
                    strokeWidth="2.5"
                    strokeLinejoin="round"
                    points={kellerSvg.upDosageLine}
                  />
                )}
                {kellerSvg.brnLine && (
                  <polyline
                    fill="none"
                    stroke="#818CF8"
                    strokeWidth="1.6"
                    strokeDasharray="4 2"
                    strokeLinejoin="round"
                    points={kellerSvg.brnLine}
                  />
                )}

                {/* Traces: Right Panel */}
                {kellerSvg.downDiLine && (
                  <polyline
                    fill="none"
                    stroke="#F59E0B"
                    strokeWidth="2.2"
                    strokeLinejoin="round"
                    points={kellerSvg.downDiLine}
                  />
                )}
                {kellerSvg.upDiLine && (
                  <polyline
                    fill="none"
                    stroke="#94A3B8"
                    strokeWidth="1.4"
                    strokeDasharray="3 2"
                    strokeLinejoin="round"
                    points={kellerSvg.upDiLine}
                  />
                )}

                {/* Active Live Depth Crosshair */}
                {(telemetry.phase === 'down' ||
                  telemetry.phase === 'bottom_mix' ||
                  telemetry.phase === 'up') && (
                  <line
                    x1={kellerSvg.leftX}
                    y1={kellerSvg.yOf(telemetry.depthM)}
                    x2={kellerSvg.rightX + kellerSvg.rightW}
                    y2={kellerSvg.yOf(telemetry.depthM)}
                    stroke={telemetry.phase === 'bottom_mix' ? '#F59E0B' : '#38BDF8'}
                    strokeWidth="1.2"
                    strokeDasharray="2 2"
                  />
                )}

                {/* Empty Hint */}
                {chartTrace.length === 0 && (
                  <text
                    x={kellerSvg.leftX + kellerSvg.leftW / 2}
                    y={kellerSvg.padTop + kellerSvg.plotH / 2}
                    textAnchor="middle"
                    fontSize="11"
                    fill="#94A3B8"
                  >
                    Delgi başladığında derinlik profili canlı çizilir
                  </text>
                )}
              </svg>
            </div>
          </div>

          {/* Live Alerts / Event Feed */}
          <div className="rounded-[24px] bg-white/95 dark:bg-[#11121B]/95 border border-slate-200 dark:border-white/[0.08] p-4 shadow-xs">
            <div className="flex items-center justify-between mb-2.5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                <ShieldAlert className="w-3.5 h-3.5 text-amber-500" />
                Canlı Olay &amp; Uyarı Akışı
              </h3>
              {alerts.length > 0 && (
                <button
                  type="button"
                  onClick={() => setAlerts([])}
                  className="text-[11px] font-semibold text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                >
                  Temizle
                </button>
              )}
            </div>
            {alerts.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-2">
                Henüz bir olay kaydı yok. Kuyu başlatıldığında faz geçişleri, dip karıştırma ve zemin/eğim uyarıları burada görünür.
              </p>
            ) : (
              <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                {alerts.map((a) => (
                  <div
                    key={a.id}
                    className={`flex items-start gap-2 px-3 py-2 rounded-xl text-xs border ${
                      a.level === 'danger'
                        ? 'bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-300'
                        : a.level === 'warn'
                          ? 'bg-amber-500/10 border-amber-500/30 text-amber-800 dark:text-amber-300'
                          : a.level === 'ok'
                            ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-800 dark:text-[#10D98B]'
                            : 'bg-slate-50 dark:bg-white/[0.04] border-slate-200/80 dark:border-white/[0.07] text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <span className="font-mono text-[10px] opacity-75 shrink-0 mt-0.5">{a.time}</span>
                    <span className="font-medium leading-snug">{a.message}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Completed Wells & Keller A4 PDF Archive */}
      <div className="rounded-[24px] bg-white/95 dark:bg-[#11121B]/95 border border-slate-200 dark:border-white/[0.08] p-4 sm:p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-[#10D98B]" />
              Tamamlanan Kuyu Logları ({completedLogs.length})
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Bir satıra tıklayarak profilini grafikte inceleyebilir, resmi A4 Keller PDF indirebilir veya bugünkü proje kaydına ekleyebilirsiniz.
            </p>
          </div>
        </div>

        {completedLogs.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-200 dark:border-white/[0.1] p-6 text-center text-xs text-slate-500 dark:text-slate-400">
            Henüz tamamlanmış kuyu logu yok. Yukarıdan <strong>Kuyuya Başla</strong> (hızlı önizleme için <strong>15x Test</strong>) ile ilk Keller logunu oluşturabilirsiniz.
          </div>
        ) : (
          <div className="space-y-2">
            {completedLogs.map((log) => {
              const isSelected = selectedLogId === log.id;
              return (
                <div
                  key={log.id}
                  onClick={() => setSelectedLogId(log.id)}
                  className={`rounded-2xl border p-3.5 transition-colors cursor-pointer flex flex-col md:flex-row md:items-center justify-between gap-3 ${
                    isSelected
                      ? 'bg-[#3B82F6]/[0.07] border-[#3B82F6]/40'
                      : 'bg-slate-50/80 dark:bg-white/[0.03] border-slate-200/80 dark:border-white/[0.07] hover:border-slate-300 dark:hover:border-white/[0.15]'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-black text-slate-900 dark:text-white">
                        Kuyu #{log.wellNumber}
                      </span>
                      <span className="text-xs font-semibold text-slate-700 dark:text-slate-200 truncate">
                        {log.projectName}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          log.mode === 'live'
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-[#10D98B]'
                            : 'bg-blue-500/12 text-blue-700 dark:text-blue-300'
                        }`}
                      >
                        {log.mode === 'live' ? '4G Canlı' : 'Simülasyon'}
                      </span>
                      {log.maxInclinationDeg > 1.2 && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/15 text-rose-700 dark:text-rose-300">
                          <AlertTriangle className="w-3 h-3" />
                          Eğim {log.maxInclinationDeg.toFixed(2)}°
                        </span>
                      )}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                      <span>Ø{log.diameterCm} cm × {log.maxDepthM.toFixed(2)} m</span>
                      <span>{log.totalCementKg.toLocaleString('tr-TR')} kg çim.</span>
                      <span>Dozaj {log.avgDosageKgM3} kg/m³</span>
                      <span>BRN {log.avgBrn}</span>
                      <span>Dip {log.bottomMixSec} sn</span>
                      <span>Süre {formatDurationMinSec(log.durationSec)}</span>
                      <span>{log.startedAt}–{log.finishedAt}</span>
                    </div>
                  </div>

                  <div
                    className="flex flex-wrap items-center gap-2 shrink-0"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={() => exportKellerWellLogPDF(log, notify)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-bold bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-100 text-white dark:text-[#070812] transition-colors cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>A4 Log PDF</span>
                    </button>

                    {isAdmin && (
                      <button
                        type="button"
                        disabled={log.savedToRecord}
                        onClick={() => handleAddWellToToday(log)}
                        className={`inline-flex items-center gap-1 px-3 py-2 rounded-full text-xs font-bold border transition-colors ${
                          log.savedToRecord
                            ? 'bg-emerald-500/12 border-emerald-500/30 text-emerald-700 dark:text-[#10D98B] cursor-default'
                            : 'bg-emerald-500/15 hover:bg-emerald-500/25 border-emerald-500/35 text-emerald-700 dark:text-[#10D98B] cursor-pointer'
                        }`}
                      >
                        {log.savedToRecord ? (
                          <>
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Eklendi</span>
                          </>
                        ) : (
                          <>
                            <Plus className="w-3.5 h-3.5" />
                            <span>Bugüne +1 Kuyu</span>
                          </>
                        )}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => handleDeleteLog(log.id)}
                      aria-label="Log kaydını sil"
                      className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
