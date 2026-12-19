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
import {
  IMPORT_SCHEMAS,
  buildTemplateCsv,
  type ImportEntityType,
  type ImportValidationResult,
} from '../domain/bulkImport.ts';
import type { RolloverPlanResult } from '../domain/semesterRollover.ts';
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

export interface RoomFinderExportRow {
  code: string;
  name: string;
  kind: string;
  building: string;
  capacity: number;
  status: string;
  occupiedBy: string;
}

export function exportRoomFinderCsv(filenameBase: string, rows: RoomFinderExportRow[]) {
  const headers = ['Code', 'Name', 'Type', 'Building', 'Capacity', 'Status', 'Occupied By'];
  const body = rows.map((r) => [r.code, r.name, r.kind, r.building, r.capacity, r.status, r.occupiedBy]);
  triggerCsvDownload(sanitizeExportFilename(filenameBase, 'csv'), toCsvString(headers, body));
}

export function exportRoomFinderPdf(title: string, subtitle: string, rows: RoomFinderExportRow[]) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  addPdfHeaderFooter(doc, title, subtitle);
  autoTable(doc, {
    startY: 78,
    head: [['Code', 'Name', 'Type', 'Building', 'Capacity', 'Status', 'Occupied By']],
    body: rows.map((r) => [r.code, r.name, r.kind, r.building, String(r.capacity), r.status, r.occupiedBy]),
    theme: 'grid',
    styles: { fontSize: 8, cellPadding: 4, textColor: [32, 42, 54], lineColor: [228, 231, 236] },
    headStyles: { fillColor: [20, 43, 74], textColor: [255, 255, 255], fontStyle: 'bold' },
  });
  finalizePdfPageNumbers(doc);
  doc.save(sanitizeExportFilename(title, 'pdf'));
}

export interface SubstitutionExportRow {
  id: number;
  effectiveDate: string;
  type: string;
  section: string;
  subject: string;
  originalFaculty: string;
  coveringFaculty: string;
  slot: string;
  room: string;
  status: string;
  reason: string;
}

export interface DutyBalanceExportRow {
  facultyName: string;
  employeeCode: string;
  departmentCode: string;
  coverDutiesCount: number;
  maxWeeklyHours: number;
}

export function exportSubstitutionsCsv(filenameBase: string, rows: SubstitutionExportRow[]) {
  const headers = [
    'Ref ID',
    'Effective Date',
    'Type',
    'Section',
    'Subject',
    'Original Faculty',
    'Covering Faculty',
    'Day/Slot',
    'Room',
    'Status',
    'Reason',
  ];
  const body = rows.map((r) => [
    `ADJ-${r.id}`,
    r.effectiveDate,
    r.type,
    r.section,
    r.subject,
    r.originalFaculty,
    r.coveringFaculty,
    r.slot,
    r.room,
    r.status,
    r.reason,
  ]);
  triggerCsvDownload(sanitizeExportFilename(filenameBase, 'csv'), toCsvString(headers, body));
}

export function exportSubstitutionsPdf(
  title: string,
  subtitle: string,
  rows: SubstitutionExportRow[],
  dutyBalance: DutyBalanceExportRow[] = [],
) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  addPdfHeaderFooter(doc, title, subtitle);
  autoTable(doc, {
    startY: 78,
    head: [['Ref', 'Date', 'Type', 'Section', 'Subject', 'Original Faculty', 'Covering Faculty', 'Slot', 'Room', 'Status']],
    body: rows.map((r) => [
      `ADJ-${r.id}`,
      r.effectiveDate,
      r.type,
      r.section,
      r.subject,
      r.originalFaculty,
      r.coveringFaculty,
      r.slot,
      r.room,
      r.status,
    ]),
    theme: 'grid',
    styles: { fontSize: 7.5, cellPadding: 4, textColor: [32, 42, 54], lineColor: [228, 231, 236] },
    headStyles: { fillColor: [20, 43, 74], textColor: [255, 255, 255], fontStyle: 'bold' },
  });

  if (dutyBalance.length > 0) {
    const nextY = ((doc as jsPDF & { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? 180) + 20;
    autoTable(doc, {
      startY: nextY,
      head: [['Faculty Member', 'Code', 'Dept', 'Active Cover Duties', 'Max Weekly Hrs']],
      body: dutyBalance.map((d) => [
        d.facultyName,
        d.employeeCode,
        d.departmentCode,
        String(d.coverDutiesCount),
        String(d.maxWeeklyHours),
      ]),
      theme: 'grid',
      styles: { fontSize: 8, cellPadding: 4, textColor: [32, 42, 54], lineColor: [228, 231, 236] },
      headStyles: { fillColor: [22, 140, 136], textColor: [255, 255, 255], fontStyle: 'bold' },
    });
  }

  finalizePdfPageNumbers(doc);
  doc.save(sanitizeExportFilename(title, 'pdf'));
}

export interface DutySlipPdfInput {
  refCode: string;
  institutionName: string;
  adjustmentType: string;
  effectiveDate: string;
  sectionName: string;
  subjectLabel: string;
  slotLabel: string;
  roomLabel: string;
  originalFacultyName: string;
  replacementFacultyName: string;
  reason: string;
  approvedByName: string;
  status: string;
}

export function exportDutySlipPdf(slip: DutySlipPdfInput) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  doc.setDrawColor(20, 43, 74);
  doc.setLineWidth(1.5);
  doc.rect(36, 36, 523, 390);

  doc.setFillColor(20, 43, 74);
  doc.rect(36, 36, 523, 62, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(255, 255, 255);
  doc.text('OFFICIAL SUBSTITUTION / COVERAGE DUTY SLIP', 56, 63);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(204, 251, 241);
  doc.text(`${slip.institutionName} · Reference: ${slip.refCode}`, 56, 82);

  autoTable(doc, {
    startY: 118,
    margin: { left: 56, right: 56 },
    theme: 'grid',
    styles: { fontSize: 9.5, cellPadding: 7, textColor: [32, 42, 54], lineColor: [228, 231, 236] },
    columnStyles: { 0: { fontStyle: 'bold', fillColor: [245, 247, 250], cellWidth: 165 } },
    body: [
      ['Adjustment Type', slip.adjustmentType],
      ['Effective Date', slip.effectiveDate],
      ['Academic Section', slip.sectionName],
      ['Course / Subject', slip.subjectLabel],
      ['Day & Time Slot', slip.slotLabel],
      ['Assigned Room / Lab', slip.roomLabel || 'Standard Assigned Room'],
      ['Regular Faculty', slip.originalFacultyName],
      ['Covering Faculty', slip.replacementFacultyName || 'Session Cancelled / Rescheduled'],
      ['Reason / Authority Note', slip.reason],
      ['Approval Status', `${slip.status} · Authorized by ${slip.approvedByName || 'Academic Office'}`],
    ],
  });

  doc.setFontSize(9);
  doc.setTextColor(71, 84, 103);
  doc.text('___________________________', 56, 385);
  doc.text('Covering Faculty Signature', 56, 400);
  doc.text('___________________________', 370, 385);
  doc.text('HOD / Coordinator Seal', 370, 400);

  doc.save(sanitizeExportFilename(`duty_slip_${slip.refCode}`, 'pdf'));
}

export interface RolloverSlipData {
  refCode: string;
  institutionName?: string;
  executedAt: string;
  authorizedBy: string;
  authorizedRole: string;
  sourceTermLabel: string;
  targetTermLabel: string;
  advanceSemesterNumber: boolean;
  carryOverDutyBalance: boolean;
  createdSectionsCount: number;
  createdVersionsCount: number;
  clonedEntriesCount: number;
  overloadedFacultyCount: number;
  capacityWarningCount: number;
  totalActiveCoverDuties: number;
}

export function exportImportTemplateCsv(entityType: ImportEntityType) {
  const csv = buildTemplateCsv(entityType);
  triggerCsvDownload(
    sanitizeExportFilename(`smarttime_template_${entityType.toLowerCase()}`, 'csv'),
    csv,
  );
}

export function exportImportTemplateExcel(entityType: ImportEntityType) {
  const schema = IMPORT_SCHEMAS[entityType];
  const wb = XLSX.utils.book_new();
  appendDatasetSheet(wb, {
    sheetName: schema.label,
    headers: schema.columns,
    rows: schema.sampleRows.map((row) =>
      schema.columns.map((c) => {
        const val = row[c];
        return typeof val === 'boolean' ? (val ? 'true' : 'false') : String(val ?? '');
      }),
    ),
  });
  XLSX.writeFile(
    wb,
    sanitizeExportFilename(`smarttime_template_${entityType.toLowerCase()}`, 'xlsx'),
  );
}

export function exportImportValidationCsv(validation: ImportValidationResult) {
  const dataset: ExportTableDataset = {
    sheetName: 'Import Validation',
    headers: ['Row', 'Action', 'Key', 'Errors', 'Summary Data'],
    rows: validation.rows.map((r) => [
      r.rowNumber,
      r.action,
      r.key,
      r.errors.join(' | ') || 'OK',
      Object.entries(r.normalized)
        .filter(([, v]) => v !== null && v !== '')
        .map(([k, v]) => `${k}=${v}`)
        .join('; '),
    ]),
  };
  triggerCsvDownload(
    sanitizeExportFilename(`import_validation_${validation.entityType.toLowerCase()}`, 'csv'),
    toCsvString(dataset.headers, dataset.rows),
  );
}

export function exportImportValidationPdf(
  title: string,
  validation: ImportValidationResult,
) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  addPdfHeaderFooter(
    doc,
    title,
    `Entity: ${validation.entityType} · Total: ${validation.summary.total} · Create: ${validation.summary.createCount} · Update: ${validation.summary.updateCount} · Errors: ${validation.summary.errorCount}`,
  );
  autoTable(doc, {
    startY: 78,
    head: [['Row #', 'Action', 'Record Key', 'Validation Status / Errors']],
    body: validation.rows.map((r) => [
      String(r.rowNumber),
      r.action,
      r.key,
      r.errors.length > 0 ? r.errors.join('; ') : 'Valid — ready to commit',
    ]),
    theme: 'grid',
    styles: { fontSize: 8.5, cellPadding: 5, textColor: [32, 42, 54], lineColor: [228, 231, 236] },
    headStyles: { fillColor: [20, 43, 74], textColor: [255, 255, 255], fontStyle: 'bold' },
  });
  finalizePdfPageNumbers(doc);
  doc.save(sanitizeExportFilename(`import_validation_${validation.entityType.toLowerCase()}`, 'pdf'));
}

export function exportRolloverPlanCsv(
  label: string,
  plan: RolloverPlanResult,
) {
  const dataset: ExportTableDataset = {
    sheetName: 'Rollover Plan',
    headers: [
      'Department',
      'Source Section',
      'Source Sem',
      'Target Section',
      'Target Sem',
      'Students',
      'Action',
      'Entries To Clone',
      'Capacity Warnings',
    ],
    rows: plan.plannedSections.map((s) => [
      s.departmentCode,
      s.sourceSectionName,
      s.sourceSemesterNumber,
      s.targetSectionName,
      s.targetSemesterNumber,
      s.studentCount,
      s.sectionAction,
      s.entriesToClone,
      s.capacityWarnings.join(' | ') || 'OK',
    ]),
  };
  triggerCsvDownload(
    sanitizeExportFilename(`rollover_plan_${label}`, 'csv'),
    toCsvString(dataset.headers, dataset.rows),
  );
}

export function exportRolloverPlanPdf(
  title: string,
  subtitle: string,
  plan: RolloverPlanResult,
) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  addPdfHeaderFooter(doc, title, subtitle);
  autoTable(doc, {
    startY: 78,
    head: [
      ['Dept', 'Source Section', 'Target Section', 'Students', 'Action', 'Entries', 'Warnings'],
    ],
    body: plan.plannedSections.map((s) => [
      s.departmentCode,
      `${s.sourceSectionName} (S${s.sourceSemesterNumber})`,
      `${s.targetSectionName} (S${s.targetSemesterNumber})`,
      String(s.studentCount),
      s.sectionAction === 'CREATE_NEW' ? 'Create New' : 'Match Existing',
      String(s.entriesToClone),
      s.capacityWarnings.join('; ') || 'None',
    ]),
    theme: 'grid',
    styles: { fontSize: 8.5, cellPadding: 5, textColor: [32, 42, 54], lineColor: [228, 231, 236] },
    headStyles: { fillColor: [20, 43, 74], textColor: [255, 255, 255], fontStyle: 'bold' },
  });

  if (plan.facultyWorkloadAudit.length > 0) {
    const startY = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? 240) + 22;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(20, 43, 74);
    doc.text('Faculty Workload & Cover Duty Balance Audit', 40, startY);
    autoTable(doc, {
      startY: startY + 8,
      head: [['Faculty', 'Dept', 'Projected Load', 'Max Ceiling', 'Cover Duties', 'Carry-Over Note']],
      body: plan.facultyWorkloadAudit.map((f) => [
        f.fullName,
        f.departmentCode,
        `${f.projectedWeeklyHours}h/wk${f.isOverloaded ? ' (OVER)' : ''}`,
        `${f.maxWeeklyHours}h/wk`,
        String(f.activeCoverDuties),
        f.dutyNote,
      ]),
      theme: 'grid',
      styles: { fontSize: 8, cellPadding: 4.5, textColor: [32, 42, 54], lineColor: [228, 231, 236] },
      headStyles: { fillColor: [53, 92, 125], textColor: [255, 255, 255], fontStyle: 'bold' },
    });
  }

  finalizePdfPageNumbers(doc);
  doc.save(sanitizeExportFilename(`semester_rollover_report`, 'pdf'));
}

export function exportRolloverSlipPdf(slip: RolloverSlipData) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  doc.setFillColor(20, 43, 74);
  doc.rect(36, 36, 523, 66, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(255, 255, 255);
  doc.text('OFFICIAL SEMESTER ROLLOVER AUTHORIZATION SLIP', 56, 63);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(204, 251, 241);
  doc.text(
    `${slip.institutionName ?? 'National Institute of Engineering & Technology'} · Ref: ${slip.refCode}`,
    56,
    82,
  );

  autoTable(doc, {
    startY: 122,
    margin: { left: 56, right: 56 },
    theme: 'grid',
    styles: { fontSize: 9.5, cellPadding: 7, textColor: [32, 42, 54], lineColor: [228, 231, 236] },
    columnStyles: { 0: { fontStyle: 'bold', fillColor: [245, 247, 250], cellWidth: 185 } },
    body: [
      ['Source Academic Term', slip.sourceTermLabel],
      ['Target Academic Term', slip.targetTermLabel],
      ['Semester Progression', slip.advanceSemesterNumber ? 'Advanced (+1 Semester)' : 'Same Semester Parity'],
      ['New Sections Created', String(slip.createdSectionsCount)],
      ['Draft Timetables Created', String(slip.createdVersionsCount)],
      ['Cloned Schedule Entries', String(slip.clonedEntriesCount)],
      ['Workload Warnings Flagged', `${slip.overloadedFacultyCount} faculty overload · ${slip.capacityWarningCount} room capacity`],
      ['Duty Balance Governance', slip.carryOverDutyBalance ? `Carried forward (${slip.totalActiveCoverDuties} cover duties)` : 'Reset for new academic term'],
      ['Authorized By', `${slip.authorizedBy} (${slip.authorizedRole})`],
      ['Execution Timestamp', new Date(slip.executedAt).toLocaleString()],
    ],
  });

  doc.setFontSize(9);
  doc.setTextColor(71, 84, 103);
  doc.text('___________________________', 56, 405);
  doc.text('Academic Dean / Coordinator', 56, 420);
  doc.text('___________________________', 370, 405);
  doc.text('Principal / Institutional Seal', 370, 420);

  doc.save(sanitizeExportFilename(`rollover_slip_${slip.refCode}`, 'pdf'));
}


