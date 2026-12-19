import type { jsPDF } from 'jspdf';
import type { DayColumn, WeekSchedule } from '../types/schedule';
import {
  calculateDayHeadcount,
  formatUkCityShort,
  formatWeekCommencing,
  makeCellKey,
} from './scheduleUtils';

interface RgbColor {
  r: number;
  g: number;
  b: number;
}

let pdfPrefetched = false;

export function prefetchPdfModule(): void {
  if (pdfPrefetched) return;
  pdfPrefetched = true;
  void import('jspdf').catch(() => {
    pdfPrefetched = false;
  });
}

const CITY_PDF_FILLS: RgbColor[] = [
  { r: 240, g: 249, b: 255 }, // sky-50
  { r: 236, g: 253, b: 245 }, // emerald-50
  { r: 255, g: 251, b: 235 }, // amber-50
  { r: 238, g: 242, b: 255 }, // indigo-50
  { r: 240, g: 253, b: 250 }, // teal-50
  { r: 241, g: 245, b: 249 }, // slate-100
];

function getCellPdfColors(value: string): { fill: RgbColor; text: RgbColor } {
  const trimmed = value.trim();
  if (!trimmed) {
    return { fill: { r: 255, g: 255, b: 255 }, text: { r: 30, g: 37, b: 43 } };
  }
  const upper = trimmed.toUpperCase();
  if (upper === 'OFF' || upper === 'HOLIDAY' || upper === 'SICK' || upper === 'LEAVE') {
    return { fill: { r: 255, g: 241, b: 242 }, text: { r: 136, g: 19, b: 55 } };
  }
  if (upper === 'OFFICE' || upper === 'YARD' || upper === 'TRAVELLING') {
    return { fill: { r: 241, g: 245, b: 249 }, text: { r: 30, g: 41, b: 59 } };
  }
  const base = upper.replace(/\s*\+\d+.*$/, '').trim();
  let hash = 0;
  for (let i = 0; i < base.length; i++) {
    hash = (hash * 31 + base.charCodeAt(i)) >>> 0;
  }
  return {
    fill: CITY_PDF_FILLS[hash % CITY_PDF_FILLS.length],
    text: { r: 15, g: 23, b: 42 },
  };
}

function fitText(doc: jsPDF, text: string, maxWidthMm: number): string {
  if (!text) return '';
  if (doc.getTextWidth(text) <= maxWidthMm) return text;
  let truncated = text;
  while (truncated.length > 1 && doc.getTextWidth(`${truncated}…`) > maxWidthMm) {
    truncated = truncated.slice(0, -1);
  }
  return `${truncated}…`;
}

async function generateSchedulePdfFile(schedule: WeekSchedule, days: DayColumn[]): Promise<File> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageWidth = 297;
  const pageHeight = 210;
  const marginX = 12;
  const contentWidth = pageWidth - marginX * 2; // 273mm
  const weekLabel = formatWeekCommencing(schedule.weekStart);

  // Top cyan accent bar
  doc.setFillColor(0, 174, 239);
  doc.rect(0, 0, pageWidth, 2.2, 'F');

  // Header
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(43, 51, 58);
  doc.text('WEEKLY CREW LOCATIONS', marginX, 13);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(100, 116, 139);
  doc.text(`Week commencing ${weekLabel}`, pageWidth - marginX, 13, { align: 'right' });

  doc.setDrawColor(220, 226, 232);
  doc.setLineWidth(0.3);
  doc.line(marginX, 16, pageWidth - marginX, 16);

  // Metadata row
  doc.setFontSize(8);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(71, 85, 105);
  doc.text('PREPARED BY', marginX, 22);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(30, 37, 43);
  doc.text(schedule.preparedBy || '—', marginX + 24, 22);

  doc.setFont('helvetica', 'bold');
  doc.setTextColor(71, 85, 105);
  const planRefLabel = 'PLAN REF';
  const planRefVal = schedule.planRef || '—';
  const planValWidth = doc.getTextWidth(planRefVal);
  doc.text(planRefLabel, pageWidth - marginX - planValWidth - 18, 22);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(30, 37, 43);
  doc.text(planRefVal, pageWidth - marginX, 22, { align: 'right' });

  // Table layout math
  const tableTop = 26;
  const headerH = 8.5;
  const totalH = 8;
  const footerReserve = 20;
  const empCount = Math.max(1, schedule.employees.length);
  const maxBodyHeight = pageHeight - tableTop - headerH - totalH - footerReserve;
  const rowH = Math.min(8.6, Math.max(5.2, maxBodyHeight / empCount));

  const nameColW = 42;
  const dayColW = (contentWidth - nameColW) / 7; // 33mm

  // Table Header
  doc.setFillColor(52, 62, 70);
  doc.rect(marginX, tableTop, contentWidth, headerH, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(255, 255, 255);
  doc.text('EMPLOYEE / EXTRA CREW', marginX + 2.2, tableTop + 5.5);

  days.forEach((day, idx) => {
    const x = marginX + nameColW + idx * dayColW;
    const isWeekend =
      day.shortDay.toUpperCase() === 'SAT' || day.shortDay.toUpperCase() === 'SUN';
    if (isWeekend) {
      doc.setFillColor(44, 75, 62);
      doc.rect(x, tableTop, dayColW, headerH, 'F');
    }
    doc.setDrawColor(isWeekend ? 63 : 71, isWeekend ? 101 : 83, isWeekend ? 85 : 93);
    doc.setLineWidth(0.25);
    doc.line(x, tableTop, x, tableTop + headerH);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(255, 255, 255);
    doc.text(`${day.shortDay} ${day.dateLabel}`, x + 2.2, tableTop + 5.5);
  });

  // Table Body
  const bodyFontSize = rowH < 6.4 ? 6.8 : 7.8;
  schedule.employees.forEach((emp, rowIdx) => {
    const y = tableTop + headerH + rowIdx * rowH;
    const textY = y + rowH * 0.63;

    // Name column
    doc.setFillColor(255, 255, 255);
    doc.rect(marginX, y, nameColW, rowH, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(bodyFontSize);
    doc.setTextColor(43, 51, 58);
    doc.text(fitText(doc, emp.name.toUpperCase(), nameColW - 4), marginX + 2.2, textY);

    // Day cells
    days.forEach((day, colIdx) => {
      const x = marginX + nameColW + colIdx * dayColW;
      const cellKey = makeCellKey(emp.id, day.key);
      const val = (schedule.cells[cellKey] || '').trim();
      const isWeekend =
        day.shortDay.toUpperCase() === 'SAT' || day.shortDay.toUpperCase() === 'SUN';
      const { fill, text } = val
        ? getCellPdfColors(val)
        : isWeekend
          ? { fill: { r: 238, g: 250, b: 243 }, text: { r: 30, g: 37, b: 43 } }
          : getCellPdfColors(val);

      doc.setFillColor(fill.r, fill.g, fill.b);
      doc.rect(x, y, dayColW, rowH, 'F');

      doc.setFont('helvetica', val ? 'bold' : 'normal');
      doc.setFontSize(bodyFontSize);
      if (val) {
        doc.setTextColor(text.r, text.g, text.b);
        doc.text(fitText(doc, formatUkCityShort(val), dayColW - 3.5), x + 1.8, textY);
      } else {
        doc.setTextColor(148, 163, 184);
        doc.text('—', x + 1.8, textY);
      }

      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.2);
      doc.line(x, y, x, y + rowH);
    });

    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.2);
    doc.line(marginX, y + rowH, marginX + contentWidth, y + rowH);
  });

  // Planned Headcount Total Row
  const totalY = tableTop + headerH + empCount * rowH;
  doc.setFillColor(229, 238, 245);
  doc.rect(marginX, totalY, contentWidth, totalH, 'F');
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.45);
  doc.line(marginX, totalY, marginX + contentWidth, totalY);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(43, 51, 58);
  doc.text('PLANNED HEADCOUNT', marginX + 2.2, totalY + 5.2);

  days.forEach((day, idx) => {
    const x = marginX + nameColW + idx * dayColW;
    const isWeekend =
      day.shortDay.toUpperCase() === 'SAT' || day.shortDay.toUpperCase() === 'SUN';
    if (isWeekend) {
      doc.setFillColor(217, 239, 228);
      doc.rect(x, totalY, dayColW, totalH, 'F');
    }
    const count = calculateDayHeadcount(schedule.employees, schedule.cells, day.key);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.25);
    doc.line(x, totalY, x, totalY + totalH);
    doc.setTextColor(30, 37, 43);
    doc.text(`${count} ${count === 1 ? 'person' : 'people'}`, x + 1.8, totalY + 5.2);
  });

  // Outer table border
  doc.setDrawColor(207, 215, 223);
  doc.setLineWidth(0.35);
  doc.rect(marginX, tableTop, contentWidth, headerH + empCount * rowH + totalH);

  // Footer Notes
  const noteY = totalY + totalH + 6;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.2);
  doc.setTextColor(100, 116, 139);
  doc.text(
    'Totals include on-site, office and travelling crew, including +1 counts. They are not hours.',
    marginX,
    noteY
  );
  doc.text(
    (schedule.planRef || '').toUpperCase().includes('SANDBOX')
      ? 'SANDBOX TEST COPY: Isolated from live database — for testing only.'
      : 'LIVE SCHEDULE: Verify approved holidays and leave manually before issuing.',
    marginX,
    noteY + 3.8
  );

  doc.setTextColor(148, 163, 184);
  doc.text(`Weekly crew locations · ${weekLabel}`, marginX, pageHeight - 6);
  doc.text('Page 1 of 1', pageWidth - marginX, pageHeight - 6, { align: 'right' });

  const blob = doc.output('blob');
  const fileName = `Weekly_Crew_Locations_${schedule.weekStart}.pdf`;
  return new File([blob], fileName, { type: 'application/pdf' });
}

function canSharePdfFiles(): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
    return false;
  }
  if (typeof navigator.canShare !== 'function') {
    return false;
  }
  try {
    const probe = new File(['%PDF-1.4'], 'test.pdf', { type: 'application/pdf' });
    return navigator.canShare({ files: [probe] });
  } catch {
    return false;
  }
}

export async function downloadSchedulePdf(
  schedule: WeekSchedule,
  days: DayColumn[]
): Promise<string> {
  const file = await generateSchedulePdfFile(schedule, days);
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = file.name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  return file.name;
}

export async function shareSchedulePdfFile(
  schedule: WeekSchedule,
  days: DayColumn[]
): Promise<'shared' | 'unsupported' | 'cancelled'> {
  if (!canSharePdfFiles()) {
    return 'unsupported';
  }
  const file = await generateSchedulePdfFile(schedule, days);
  const weekLabel = formatWeekCommencing(schedule.weekStart);
  try {
    await navigator.share({
      title: `Weekly Crew Locations — ${weekLabel}`,
      text: `Weekly crew schedule for week commencing ${weekLabel}.`,
      files: [file],
    });
    return 'shared';
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return 'cancelled';
    }
    return 'unsupported';
  }
}
