import { DailyRecord, Project } from '../types/dsm';
import { getCompletedWells, getLocalTodayStr, getProjectSiloIn } from './dsmMath';
import { downloadBlob } from './pdfExport';

function csvEsc(val: unknown): string {
  const s = val === null || val === undefined ? '' : String(val);
  return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function exportCsv(
  filename: string,
  headers: string[],
  rows: Array<Array<string | number>>,
  notify?: (msg: string) => void,
  label = 'Excel (CSV)'
): void {
  const csv =
    '\uFEFF' +
    [headers.map(csvEsc).join(';'), ...rows.map((r) => r.map(csvEsc).join(';'))].join('\r\n');
  downloadBlob(filename, new Blob([csv], { type: 'text/csv;charset=utf-8;' }), notify, label);
}

export function exportRecordsCsv(
  projects: Project[],
  records: DailyRecord[],
  notify?: (msg: string) => void,
  filtered = false
): void {
  const pm = new Map(projects.map((p) => [p.id, p]));
  const headers = [
    'Proje',
    'Tarih',
    'Kuyu',
    'Derinlik (m)',
    'Metraj (m)',
    'Silobas Çimento (kg)',
    'Silobas Tarihi',
    'Operatör',
    'Giren',
  ];
  const rows = records.map((r) => {
    const p = pm.get(r.projectId);
    const w = Number(r.wells) || 0;
    const dp = parseFloat(String(p?.depth ?? p?.wellDepth ?? '').replace(',', '.')) || 0;
    return [
      p?.company || p?.name || `Proje #${r.projectId}`,
      r.wellsDate || r.siloDate || '',
      w || '',
      dp || '',
      w > 0 && dp > 0 ? String(Math.round(w * dp * 10) / 10).replace('.', ',') : '',
      Number(r.siloCement) || '',
      r.siloDate || '',
      r.operator || '',
      r.addedBy === 'operator' ? 'Operatör' : 'Yönetici',
    ];
  });
  exportCsv(
    `DSM_Kayitlar_${filtered ? 'filtreli' : 'tum'}_${getLocalTodayStr()}.csv`,
    headers,
    rows,
    notify,
    'Excel kayıt listesi'
  );
}

export function exportProjectsCsv(
  projects: Project[],
  records: DailyRecord[],
  notify?: (msg: string) => void
): void {
  const headers = [
    'Proje',
    'Firma',
    'Konum',
    'Tarih',
    'Hedef Kuyu',
    'Yapılan Kuyu',
    'Kalan Kuyu',
    'Tamamlanma (%)',
    'Derinlik (m)',
    'Metraj (m)',
    'Kuyu Başı Çimento (kg)',
    'Toplam Çimento (kg)',
    'Gelen Silobas (kg)',
    'S/Ç Oranı',
    'Durum',
  ];
  const rows = projects.map((p) => {
    const done = getCompletedWells(p.id, records);
    const tot = Number(p.wellCount) || 0;
    const rem = Math.max(0, tot - done);
    const pct = tot > 0 ? Math.min(100, Math.round((done / tot) * 100)) : 0;
    const dp = parseFloat(String(p.depth ?? p.wellDepth ?? '').replace(',', '.')) || 0;
    const met = done * dp;
    const cpw = Number(p.cementPerWell) || 0;
    const tc = p.totalCement || cpw * tot;
    const silo = getProjectSiloIn(p.id, records);
    return [
      p.name || p.company || '',
      p.company || '',
      p.location || [p.neighborhood, p.district, p.city].filter(Boolean).join(', ') || '',
      p.date || '',
      tot,
      done,
      rem,
      pct,
      dp || '',
      met > 0 ? String(Math.round(met * 10) / 10).replace('.', ',') : '',
      cpw,
      tc,
      silo,
      p.scRatio || '',
      rem === 0 && tot > 0 ? 'Tamamlandı' : 'Devam Ediyor',
    ];
  });
  exportCsv(
    `DSM_Projeler_${getLocalTodayStr()}.csv`,
    headers,
    rows,
    notify,
    'Excel proje listesi'
  );
}
