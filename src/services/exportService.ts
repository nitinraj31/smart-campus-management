import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import type {
  InstitutionalConflictMatrixResult,
  MatrixViolation,
  ResourceMatrixRow,
} from '../domain/conflictMatrix.ts';
import {
  buildAnalyticsReportDatasets,
  buildConflictReportDatasets,
  buildTimetableConflictDataset,
  buildTimetableMatrixDataset,
  buildTimetableSessionDataset,
  sanitizeExportFilename,
  toCsvString,
  type AnalyticsExportInput,
  type ExportGridEntry,
  type ExportGridSlot,
  type ExportTableDataset,
} from '../domain/exportBuilders.ts';
import type { ConflictItem, DayOfWeek } from '../domain/types.ts';

function triggerCsvDownload(filename: string, csvContent: string) {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function appendDatasetSheet(
  workbook: XLSX.WorkBook,
  dataset: ExportTableDataset,
  bannerRows: Array<Array<string | number>> = [],
) {
  const aoa: Array<Array<string | number>> = [
    ...bannerRows,
    dataset.headers,
    ...dataset.rows,
  ];
  const sheet = XLSX.utils.aoa_to_sheet(aoa);

  const colWidths = dataset.headers.map((h, colIdx) => {
    let maxLen = h.length;
    for (const row of dataset.rows) {
      const cell = String(row[colIdx] ?? '');
      for (const line of cell.split('\n')) {
        if (line.length > maxLen) maxLen = line.length;
      }
    }
    return { wch: Math.min(Math.max(maxLen + 3, 12), 48) };
  });
  sheet['!cols'] = colWidths;

  const safeSheetName = dataset.sheetName.slice(0, 31);
  XLSX.utils.book_append_sheet(workbook, sheet, safeSheetName);
}

function addPdfHeaderFooter(doc: jsPDF, title: string, subtitle: string) {
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(20, 43, 74);
  doc.text(`SmartTime AI — ${title}`, 40, 36);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(102, 112, 133);
  doc.text(subtitle, 40, 52);

  doc.setFontSize(8);
  doc.text(`Generated ${new Date().toLocaleString()}`, 40, 65);
}

function finalizePdfPageNumbers(doc: jsPDF) {
  const pageCount = doc.getNumberOfPages();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(102, 112, 133);
    doc.text(
      `SmartTime AI Institutional Academic Governance · Page ${i} of ${pageCount}`,
      40,
      pageHeight - 20,
    );
    doc.text('Official System Export', pageWidth - 130, pageHeight - 20);
  }
}

export function exportTimetablePdf(
  title: string,
  subtitle: string,
  slots: ExportGridSlot[],
  entries: ExportGridEntry[],
  conflicts: ConflictItem[] = [],
  workingDays: DayOfWeek[] = ['MON', 'TUE', 'WED', 'THU', 'FRI'],
) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  addPdfHeaderFooter(doc, title, subtitle);

  const matrix = buildTimetableMatrixDataset(slots, entries, workingDays);
  const body = matrix.rows.map((row) =>
    row.map((cell) => String(cell).replace(/ \| /g, '\n')),
  );

  autoTable(doc, {
    startY: 78,
    head: [matrix.headers],
    body,
    theme: 'grid',
    styles: {
      fontSize: 7.5,
      cellPadding: 5,
      textColor: [32, 42, 54],
      lineColor: [228, 231, 236],
      valign: 'middle',
    },
    headStyles: {
      fillColor: [20, 43, 74],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
  });

  if (conflicts.length > 0) {
    const conflictData = buildTimetableConflictDataset(conflicts);
    const lastY = (doc as jsPDF & { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? 450;
    autoTable(doc, {
      startY: lastY + 18,
      head: [conflictData.headers],
      body: conflictData.rows,
      theme: 'grid',
      styles: {
        fontSize: 8,
        cellPadding: 4,
        textColor: [180, 35, 24],
        lineColor: [254, 205, 202],
      },
      headStyles: {
        fillColor: [180, 35, 24],
        textColor: [255, 255, 255],
        fontStyle: 'bold',
      },
    });
  }

  finalizePdfPageNumbers(doc);
  doc.save(sanitizeExportFilename(title, 'pdf'));
}

export function exportTimetableExcel(
  filenameBase: string,
  title: string,
  subtitle: string,
  slots: ExportGridSlot[],
  entries: ExportGridEntry[],
  conflicts: ConflictItem[] = [],
  workingDays: DayOfWeek[] = ['MON', 'TUE', 'WED', 'THU', 'FRI'],
) {
  const wb = XLSX.utils.book_new();
  const matrix = buildTimetableMatrixDataset(slots, entries, workingDays);
  const sessions = buildTimetableSessionDataset(slots, entries);

  appendDatasetSheet(wb, matrix, [
    [`SmartTime AI — ${title}`],
    [subtitle],
    [`Exported: ${new Date().toLocaleString()}`],
    [],
  ]);
  appendDatasetSheet(wb, sessions);

  if (conflicts.length > 0) {
    appendDatasetSheet(wb, buildTimetableConflictDataset(conflicts));
  }

  XLSX.writeFile(wb, sanitizeExportFilename(filenameBase, 'xlsx'));
}

export function exportTimetableCsv(
  filenameBase: string,
  slots: ExportGridSlot[],
  entries: ExportGridEntry[],
) {
  const sessions = buildTimetableSessionDataset(slots, entries);
  const csv = toCsvString(sessions.headers, sessions.rows);
  triggerCsvDownload(sanitizeExportFilename(filenameBase, 'csv'), csv);
}

export interface ConflictReportExportParams {
  title: string;
  subtitle: string;
  scopeLabel: string;
  scannedAt: string;
  summary: InstitutionalConflictMatrixResult['summary'];
  violations: MatrixViolation[];
  facultyRows: ResourceMatrixRow[];
  roomRows: ResourceMatrixRow[];
}

export function exportConflictReportPdf(params: ConflictReportExportParams) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  addPdfHeaderFooter(doc, params.title, params.subtitle);

  const bundle = buildConflictReportDatasets({
    summary: params.summary,
    violations: params.violations,
    facultyRows: params.facultyRows,
    roomRows: params.roomRows,
    scopeLabel: params.scopeLabel,
    scannedAt: new Date(params.scannedAt).toLocaleString(),
  });

  autoTable(doc, {
    startY: 78,
    head: [bundle.summaryDataset.headers],
    body: bundle.summaryDataset.rows,
    theme: 'grid',
    styles: {
      fontSize: 8,
      cellPadding: 4,
      textColor: [32, 42, 54],
      lineColor: [228, 231, 236],
    },
    headStyles: {
      fillColor: [53, 92, 125],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
  });

  const afterSummaryY =
    (doc as jsPDF & { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? 260;

  const violationRows =
    bundle.violationsDataset.rows.length > 0
      ? bundle.violationsDataset.rows
      : [['—', 'Verified Clean', '—', '—', '—', '—', 'No Collisions Detected', '—', 0, 'All scanned slots satisfy hard scheduling constraints.']];

  autoTable(doc, {
    startY: afterSummaryY + 18,
    head: [bundle.violationsDataset.headers],
    body: violationRows,
    theme: 'grid',
    styles: {
      fontSize: 7.5,
      cellPadding: 4,
      textColor: [32, 42, 54],
      lineColor: [228, 231, 236],
    },
    headStyles: {
      fillColor: params.violations.length > 0 ? [180, 35, 24] : [2, 122, 72],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
  });

  finalizePdfPageNumbers(doc);
  doc.save(sanitizeExportFilename(params.title, 'pdf'));
}

export function exportConflictReportExcel(
  filenameBase: string,
  params: ConflictReportExportParams,
) {
  const wb = XLSX.utils.book_new();
  const bundle = buildConflictReportDatasets({
    summary: params.summary,
    violations: params.violations,
    facultyRows: params.facultyRows,
    roomRows: params.roomRows,
    scopeLabel: params.scopeLabel,
    scannedAt: new Date(params.scannedAt).toLocaleString(),
  });

  appendDatasetSheet(wb, bundle.summaryDataset, [
    [`SmartTime AI — ${params.title}`],
    [params.subtitle],
    [],
  ]);
  appendDatasetSheet(wb, bundle.violationsDataset);
  appendDatasetSheet(wb, bundle.resourcesDataset);

  XLSX.writeFile(wb, sanitizeExportFilename(filenameBase, 'xlsx'));
}

export function exportConflictReportCsv(
  filenameBase: string,
  params: ConflictReportExportParams,
) {
  const bundle = buildConflictReportDatasets({
    summary: params.summary,
    violations: params.violations,
    facultyRows: params.facultyRows,
    roomRows: params.roomRows,
    scopeLabel: params.scopeLabel,
    scannedAt: new Date(params.scannedAt).toLocaleString(),
  });

  const targetDataset =
    bundle.violationsDataset.rows.length > 0
      ? bundle.violationsDataset
      : bundle.summaryDataset;

  const csv = toCsvString(targetDataset.headers, targetDataset.rows);
  triggerCsvDownload(sanitizeExportFilename(filenameBase, 'csv'), csv);
}

export function exportAnalyticsPdf(
  title: string,
  subtitle: string,
  data: AnalyticsExportInput,
) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  addPdfHeaderFooter(doc, title, subtitle);

  const datasets = buildAnalyticsReportDatasets(data);
  let nextY = 78;

  for (const ds of datasets) {
    autoTable(doc, {
      startY: nextY,
      head: [ds.headers],
      body: ds.rows,
      theme: 'grid',
      styles: {
        fontSize: 8,
        cellPadding: 4,
        textColor: [32, 42, 54],
        lineColor: [228, 231, 236],
      },
      headStyles: {
        fillColor: [20, 43, 74],
        textColor: [255, 255, 255],
        fontStyle: 'bold',
      },
    });
    nextY = ((doc as jsPDF & { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? nextY) + 18;
  }

  finalizePdfPageNumbers(doc);
  doc.save(sanitizeExportFilename(title, 'pdf'));
}

export function exportAnalyticsExcel(
  filenameBase: string,
  title: string,
  subtitle: string,
  data: AnalyticsExportInput,
) {
  const wb = XLSX.utils.book_new();
  const datasets = buildAnalyticsReportDatasets(data);
  datasets.forEach((ds, idx) => {
    appendDatasetSheet(
      wb,
      ds,
      idx === 0
        ? [[`SmartTime AI — ${title}`], [subtitle], [`Exported: ${new Date().toLocaleString()}`], []]
        : [],
    );
  });
  XLSX.writeFile(wb, sanitizeExportFilename(filenameBase, 'xlsx'));
}

export function exportAnalyticsCsv(filenameBase: string, data: AnalyticsExportInput) {
  const [facultySheet] = buildAnalyticsReportDatasets(data);
  const csv = toCsvString(facultySheet.headers, facultySheet.rows);
  triggerCsvDownload(sanitizeExportFilename(filenameBase, 'csv'), csv);
}
