import { useCallback, useEffect, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  AlertTriangle,
  ArrowRight,
  CalendarSync,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileUp,
  Printer,
  Scale,
  Sparkles,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { apiFetch } from '../services/api.ts';
import {
  IMPORT_SCHEMAS,
  buildTemplateCsv,
  normalizeUploadedObjectRows,
  parseCsvRows,
  type ImportEntityType,
  type ImportValidationResult,
} from '../domain/bulkImport.ts';
import type { RolloverPlanResult } from '../domain/semesterRollover.ts';
import { ExportToolbar } from '../components/ExportToolbar.tsx';
import { RolloverSlipModal } from '../components/RolloverSlipModal.tsx';
import {
  exportImportTemplateCsv,
  exportImportTemplateExcel,
  exportImportValidationCsv,
  exportImportValidationPdf,
  exportRolloverPlanCsv,
  exportRolloverPlanPdf,
  type RolloverSlipData,
} from '../services/exportService.ts';

interface RolloverAcademicYear {
  id: number;
  name: string;
  term: string;
  startDate: string;
  endDate: string;
  isActive: boolean;
  sectionCount: number;
  versionCount: number;
}

interface RolloverContextPayload {
  academicYears: RolloverAcademicYear[];
  departments: Array<{ id: number; code: string; name: string }>;
  activeCoverDutiesCount: number;
}

interface RolloverPreviewResponse {
  sourceAcademicYear: RolloverAcademicYear;
  targetAlreadyExists: boolean;
  targetAcademicYearId: number | null;
  plan: RolloverPlanResult;
}

interface RolloverExecuteResponse {
  slip: RolloverSlipData;
  targetAcademicYear: RolloverAcademicYear;
  plan: RolloverPlanResult;
}

const ENTITY_ORDER: ImportEntityType[] = [
  'FACULTY',
  'CLASSROOMS',
  'LABORATORIES',
  'SUBJECTS',
  'SECTIONS',
];

export function ImportAndRolloverPage() {
  const { session, refreshSession } = useAuth();
  const institutionName = session?.institution?.name ?? 'National Institute of Engineering & Technology';

  const [activeTab, setActiveTab] = useState<'IMPORT' | 'ROLLOVER'>('IMPORT');
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // ---------------- Bulk Import State ----------------
  const [entityType, setEntityType] = useState<ImportEntityType>('FACULTY');
  const [csvText, setCsvText] = useState<string>('');
  const [parsedRows, setParsedRows] = useState<Array<Record<string, string>>>([]);
  const [uploadedFilename, setUploadedFilename] = useState<string>('');
  const [validation, setValidation] = useState<ImportValidationResult | null>(null);
  const [skipInvalid, setSkipInvalid] = useState<boolean>(true);
  const [validating, setValidating] = useState<boolean>(false);
  const [committing, setCommitting] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // ---------------- Rollover State ----------------
  const [rolloverCtx, setRolloverCtx] = useState<RolloverContextPayload | null>(null);
  const [sourceYearId, setSourceYearId] = useState<number>(0);
  const [targetYearName, setTargetYearName] = useState<string>('2026-27');
  const [targetTerm, setTargetTerm] = useState<string>('Even Semester');
  const [targetDeptId, setTargetDeptId] = useState<string>('ALL');
  const [startDate, setStartDate] = useState<string>('2027-01-11');
  const [endDate, setEndDate] = useState<string>('2027-05-28');
  const [advanceSemester, setAdvanceSemester] = useState<boolean>(true);
  const [cloneEntries, setCloneEntries] = useState<boolean>(true);
  const [carryOverDutyBalance, setCarryOverDutyBalance] = useState<boolean>(true);
  const [previewBusy, setPreviewBusy] = useState<boolean>(false);
  const [executeBusy, setExecuteBusy] = useState<boolean>(false);
  const [rolloverPreview, setRolloverPreview] = useState<RolloverPreviewResponse | null>(null);
  const [activeSlip, setActiveSlip] = useState<RolloverSlipData | null>(null);

  const schema = IMPORT_SCHEMAS[entityType];

  const loadRolloverContext = useCallback(async () => {
    try {
      const data = await apiFetch<RolloverContextPayload>('/api/rollover/context');
      setRolloverCtx(data);
      const active = data.academicYears.find((y) => y.isActive) ?? data.academicYears[0];
      if (active) {
        setSourceYearId((curr) => (curr === 0 ? active.id : curr));
        setTargetYearName(active.name);
        setTargetTerm(active.term.toLowerCase().includes('odd') ? 'Even Semester' : 'Odd Semester');
      }
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to load rollover context.',
      });
    }
  }, []);

  useEffect(() => {
    void loadRolloverContext();
  }, [loadRolloverContext]);

  const handleEntityChange = (next: ImportEntityType) => {
    setEntityType(next);
    setCsvText('');
    setParsedRows([]);
    setUploadedFilename('');
    setValidation(null);
    setBanner(null);
  };

  const handleLoadSample = () => {
    const sampleCsv = buildTemplateCsv(entityType);
    setCsvText(sampleCsv);
    const rows = parseCsvRows(sampleCsv);
    setParsedRows(rows);
    setUploadedFilename(`sample_${entityType.toLowerCase()}.csv`);
    setValidation(null);
    setBanner({
      type: 'ok',
      text: `Loaded ${rows.length} sample ${schema.label.toLowerCase()} row(s). Click "Validate Rows (Dry Run)" to inspect.`,
    });
  };

  const handleFileUpload = async (file: File) => {
    setBanner(null);
    setValidation(null);
    const name = file.name.toLowerCase();
    try {
      if (name.endsWith('.xlsx') || name.endsWith('.xls')) {
        const buffer = await file.arrayBuffer();
        const wb = XLSX.read(buffer, { type: 'array' });
        const firstSheet = wb.SheetNames[0];
        if (!firstSheet) {
          setBanner({ type: 'err', text: 'Uploaded workbook contains no worksheets.' });
          return;
        }
        const rawObjs = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[firstSheet], {
          defval: '',
        });
        const normalized = normalizeUploadedObjectRows(rawObjs);
        setParsedRows(normalized);
        setUploadedFilename(file.name);
        setCsvText('');
        setBanner({
          type: 'ok',
          text: `Parsed ${normalized.length} row(s) from Excel file "${file.name}". Ready to dry-run validate.`,
        });
      } else {
        const text = await file.text();
        setCsvText(text);
        const rows = parseCsvRows(text);
        setParsedRows(rows);
        setUploadedFilename(file.name);
        setBanner({
          type: 'ok',
          text: `Parsed ${rows.length} row(s) from CSV file "${file.name}". Ready to dry-run validate.`,
        });
      }
    } catch {
      setBanner({ type: 'err', text: 'Unable to parse file. Please upload a valid .csv or .xlsx workbook.' });
    }
  };

  const handleValidateBatch = async () => {
    const rowsToCheck = parsedRows.length > 0 ? parsedRows : parseCsvRows(csvText);
    if (rowsToCheck.length === 0) {
      setBanner({ type: 'err', text: 'Upload a CSV/Excel file, paste CSV text, or load a sample batch first.' });
      return;
    }
    setParsedRows(rowsToCheck);
    setValidating(true);
    setBanner(null);
    try {
      const res = await apiFetch<{ validation: ImportValidationResult }>('/api/import/preview', {
        method: 'POST',
        body: JSON.stringify({ entityType, rows: rowsToCheck }),
      });
      setValidation(res.validation);
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Dry-run validation failed.',
      });
    } finally {
      setValidating(false);
    }
  };

  const handleCommitBatch = async () => {
    const rowsToCommit = parsedRows.length > 0 ? parsedRows : parseCsvRows(csvText);
    if (rowsToCommit.length === 0) return;
    setCommitting(true);
    setBanner(null);
    try {
      const res = await apiFetch<{
        created: number;
        updated: number;
        skippedErrors: number;
        validation: ImportValidationResult;
      }>('/api/import/commit', {
        method: 'POST',
        body: JSON.stringify({ entityType, rows: rowsToCommit, skipInvalid }),
      });
      setValidation(res.validation);
      setBanner({
        type: 'ok',
        text: `Import committed to Cloud SQL: ${res.created} created, ${res.updated} updated${
          res.skippedErrors > 0 ? `, ${res.skippedErrors} invalid row(s) skipped` : ''
        }. Logged in Audit Trail.`,
      });
      await refreshSession();
      await loadRolloverContext();
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to commit import batch.',
      });
    } finally {
      setCommitting(false);
    }
  };

  const handlePreviewRollover = async () => {
    if (!sourceYearId || !targetYearName.trim() || !targetTerm.trim()) {
      setBanner({ type: 'err', text: 'Select a source term and specify the target academic year and term.' });
      return;
    }
    setPreviewBusy(true);
    setBanner(null);
    try {
      const res = await apiFetch<RolloverPreviewResponse>('/api/rollover/preview', {
        method: 'POST',
        body: JSON.stringify({
          sourceAcademicYearId: sourceYearId,
          targetAcademicYearName: targetYearName.trim(),
          targetTerm: targetTerm.trim(),
          departmentId: targetDeptId === 'ALL' ? null : Number(targetDeptId),
          advanceSemesterNumber: advanceSemester,
          carryOverDutyBalance,
          cloneEntries,
        }),
      });
      setRolloverPreview(res);
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to preview semester rollover.',
      });
    } finally {
      setPreviewBusy(false);
    }
  };

  const handleExecuteRollover = async () => {
    if (!rolloverPreview) {
      setBanner({ type: 'err', text: 'Run a dry-run preview before executing rollover.' });
      return;
    }
    setExecuteBusy(true);
    setBanner(null);
    try {
      const res = await apiFetch<RolloverExecuteResponse>('/api/rollover/execute', {
        method: 'POST',
        body: JSON.stringify({
          sourceAcademicYearId: sourceYearId,
          targetAcademicYearName: targetYearName.trim(),
          targetTerm: targetTerm.trim(),
          departmentId: targetDeptId === 'ALL' ? null : Number(targetDeptId),
          advanceSemesterNumber: advanceSemester,
          carryOverDutyBalance,
          cloneEntries,
          startDate,
          endDate,
        }),
      });
      setActiveSlip({ ...res.slip, institutionName });
      setBanner({
        type: 'ok',
        text: `Term rollover complete (${res.slip.refCode}): ${res.slip.createdSectionsCount} new sections, ${res.slip.createdVersionsCount} draft timetables, ${res.slip.clonedEntriesCount} cloned entries.`,
      });
      await loadRolloverContext();
      await refreshSession();
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Semester rollover execution failed.',
      });
    } finally {
      setExecuteBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Page header */}
      <div className="flex flex-wrap items-center justify-between gap-4 no-print">
        <div>
          <h1 className="text-xl font-bold text-[#142B4A]">
            Data Import &amp; Semester Rollover Wizard
          </h1>
          <p className="text-xs text-[#667085] mt-0.5">
            Bulk onboard institutional records via CSV/Excel with dry-run validation, or clone approved schedules into a new term with workload &amp; duty balance audits.
          </p>
        </div>
        <div className="inline-flex bg-white border border-[#E4E7EC] rounded-lg p-1 gap-1">
          <button
            type="button"
            onClick={() => {
              setActiveTab('IMPORT');
              setBanner(null);
            }}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors ${
              activeTab === 'IMPORT'
                ? 'bg-[#142B4A] text-white'
                : 'text-[#475467] hover:bg-[#F5F7FA]'
            }`}
          >
            <FileUp className="w-3.5 h-3.5" />
            <span>Bulk CSV / Excel Import</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('ROLLOVER');
              setBanner(null);
            }}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors ${
              activeTab === 'ROLLOVER'
                ? 'bg-[#142B4A] text-white'
                : 'text-[#475467] hover:bg-[#F5F7FA]'
            }`}
          >
            <CalendarSync className="w-3.5 h-3.5" />
            <span>Semester Rollover Wizard</span>
          </button>
        </div>
      </div>

      {banner && (
        <div
          className={`p-3 rounded-md border text-xs flex items-center justify-between no-print ${
            banner.type === 'ok'
              ? 'bg-[#ECFDF3] border-[#ABEFC6] text-[#027A48]'
              : 'bg-[#FEF3F2] border-[#FECDCA] text-[#B42318]'
          }`}
        >
          <span>{banner.text}</span>
          <button type="button" onClick={() => setBanner(null)} aria-label="Dismiss banner">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* ===================== TAB 1: BULK CSV / EXCEL IMPORT ===================== */}
      {activeTab === 'IMPORT' && (
        <div className="space-y-4">
          {/* Entity Picker */}
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3 no-print">
            {ENTITY_ORDER.map((key) => {
              const item = IMPORT_SCHEMAS[key];
              const active = entityType === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => handleEntityChange(key)}
                  className={`text-left p-3.5 rounded-lg border transition-colors ${
                    active
                      ? 'bg-[#F0FDFA] border-[#168C88] ring-1 ring-[#168C88]'
                      : 'bg-white border-[#E4E7EC] hover:border-[#B2DDFF]'
                  }`}
                >
                  <div className={`text-xs font-bold ${active ? 'text-[#0F766E]' : 'text-[#142B4A]'}`}>
                    {item.label}
                  </div>
                  <div className="text-[11px] text-[#667085] mt-1 line-clamp-2">
                    Key: {item.uniqueKeyLabel}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Template & Upload Card */}
          <div className="bg-white border border-[#E4E7EC] rounded-lg p-5 space-y-4 no-print">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-[#142B4A]">
                  Import {schema.label}
                </h2>
                <p className="text-xs text-[#667085] mt-0.5">{schema.description}</p>
                <div className="flex flex-wrap items-center gap-1.5 mt-2">
                  <span className="text-[10px] uppercase tracking-wider text-[#667085] font-semibold">
                    Required Columns:
                  </span>
                  {schema.requiredColumns.map((col) => (
                    <span
                      key={col}
                      className="px-1.5 py-0.5 text-[10px] font-mono bg-[#F5F7FA] border border-[#E4E7EC] rounded text-[#142B4A]"
                    >
                      {col}
                    </span>
                  ))}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => exportImportTemplateCsv(entityType)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#142B4A] bg-white border border-[#D0D5DD] rounded-md hover:bg-[#F5F7FA]"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>CSV Template</span>
                </button>
                <button
                  type="button"
                  onClick={() => exportImportTemplateExcel(entityType)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#027A48] bg-[#ECFDF3] border border-[#ABEFC6] rounded-md hover:bg-[#D1FADF]"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>Excel (.xlsx) Template</span>
                </button>
                <button
                  type="button"
                  onClick={handleLoadSample}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0F766E] bg-[#F0FDFA] border border-[#99F6E4] rounded-md hover:bg-[#CCFBF1]"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Load Sample Batch</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Dropzone / File Input */}
              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const f = e.dataTransfer.files?.[0];
                  if (f) void handleFileUpload(f);
                }}
                onClick={() => fileInputRef.current?.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') fileInputRef.current?.click();
                }}
                className="border-2 border-dashed border-[#D0D5DD] hover:border-[#168C88] rounded-lg p-6 flex flex-col items-center justify-center text-center cursor-pointer bg-[#F9FAFB] transition-colors"
              >
                <Upload className="w-7 h-7 text-[#355C7D] mb-2" />
                <div className="text-xs font-semibold text-[#142B4A]">
                  {uploadedFilename
                    ? `Selected: ${uploadedFilename} (${parsedRows.length} rows)`
                    : 'Click to browse or drop a .CSV / .XLSX file here'}
                </div>
                <div className="text-[11px] text-[#667085] mt-1">
                  Supports up to 500 records per batch with instant dry-run validation.
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,.xlsx,.xls"
                  className="hidden"
                  aria-label="Upload CSV or Excel file"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleFileUpload(f);
                    e.target.value = '';
                  }}
                />
              </div>

              {/* Paste CSV */}
              <div className="flex flex-col">
                <label className="text-[11px] font-semibold text-[#475467] mb-1">
                  Or Paste Raw CSV Rows Directly
                </label>
                <textarea
                  value={csvText}
                  onChange={(e) => {
                    setCsvText(e.target.value);
                    setParsedRows(parseCsvRows(e.target.value));
                    setValidation(null);
                  }}
                  placeholder={schema.columns.join(',')}
                  aria-label="Paste CSV rows"
                  rows={5}
                  className="flex-1 w-full p-2.5 text-[11px] font-mono border border-[#D0D5DD] rounded-md focus:outline-none focus:border-[#355C7D] resize-y"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <label className="inline-flex items-center gap-2 text-xs text-[#475467] cursor-pointer">
                <input
                  type="checkbox"
                  checked={skipInvalid}
                  onChange={(e) => setSkipInvalid(e.target.checked)}
                  className="rounded border-[#D0D5DD]"
                />
                <span>Skip rows with validation errors and commit valid entries only</span>
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={validating || (parsedRows.length === 0 && !csvText.trim())}
                  onClick={() => void handleValidateBatch()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#142B4A] bg-white border border-[#142B4A] rounded-md hover:bg-[#F5F7FA] disabled:opacity-50"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{validating ? 'Validating...' : 'Validate Rows (Dry Run)'}</span>
                </button>
                <button
                  type="button"
                  disabled={
                    committing ||
                    !validation ||
                    validation.summary.createCount + validation.summary.updateCount === 0 ||
                    (!skipInvalid && validation.summary.errorCount > 0)
                  }
                  onClick={() => void handleCommitBatch()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#168C88] rounded-md hover:bg-[#11706D] disabled:opacity-50"
                >
                  <FileUp className="w-3.5 h-3.5" />
                  <span>
                    {committing
                      ? 'Committing...'
                      : validation
                        ? `Commit Valid Batch (${validation.summary.createCount + validation.summary.updateCount})`
                        : 'Commit Valid Batch'}
                  </span>
                </button>
              </div>
            </div>
          </div>

          {/* Validation Results */}
          {validation && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <div className="bg-white border border-[#E4E7EC] rounded-lg p-4">
                  <div className="text-xs text-[#667085]">Total Rows Parsed</div>
                  <div className="text-2xl font-bold font-mono tabular-nums text-[#142B4A] mt-1">
                    {validation.summary.total}
                  </div>
                </div>
                <div className="bg-white border border-[#E4E7EC] rounded-lg p-4">
                  <div className="text-xs text-[#667085]">New Creates</div>
                  <div className="text-2xl font-bold font-mono tabular-nums text-[#027A48] mt-1">
                    {validation.summary.createCount}
                  </div>
                </div>
                <div className="bg-white border border-[#E4E7EC] rounded-lg p-4">
                  <div className="text-xs text-[#667085]">Existing Updates</div>
                  <div className="text-2xl font-bold font-mono tabular-nums text-[#355C7D] mt-1">
                    {validation.summary.updateCount}
                  </div>
                </div>
                <div className="bg-white border border-[#E4E7EC] rounded-lg p-4">
                  <div className="text-xs text-[#667085]">Validation Errors</div>
                  <div className="text-2xl font-bold font-mono tabular-nums text-[#B42318] mt-1">
                    {validation.summary.errorCount}
                  </div>
                </div>
              </div>

              <ExportToolbar
                label="Export Import Validation Report"
                contextText={`${validation.entityType} · ${validation.summary.total} rows · ${validation.summary.errorCount} error(s)`}
                onExportPdf={() =>
                  exportImportValidationPdf(
                    `Bulk Import Validation — ${IMPORT_SCHEMAS[validation.entityType].label}`,
                    validation,
                  )
                }
                onExportCsv={() => exportImportValidationCsv(validation)}
                onPrint={() => window.print()}
              />

              {validation.missingColumns.length > 0 && (
                <div className="bg-[#FEF3F2] border border-[#FECDCA] text-[#B42318] rounded-md px-4 py-2.5 text-xs">
                  Missing required header(s): <strong>{validation.missingColumns.join(', ')}</strong>
                </div>
              )}

              <div className="bg-white border border-[#E4E7EC] rounded-lg overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-[#F5F7FA] border-b border-[#E4E7EC] text-[#475467]">
                      <tr>
                        <th className="text-left px-4 py-2.5 font-semibold w-16">Row</th>
                        <th className="text-left px-4 py-2.5 font-semibold w-28">Action</th>
                        <th className="text-left px-4 py-2.5 font-semibold w-44">Record Key</th>
                        <th className="text-left px-4 py-2.5 font-semibold">Normalized Preview / Errors</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E4E7EC]">
                      {validation.rows.map((r) => (
                        <tr key={`${r.rowNumber}-${r.key}`} className="hover:bg-[#F9FAFB]">
                          <td className="px-4 py-2.5 font-mono tabular-nums text-[#667085]">
                            #{r.rowNumber}
                          </td>
                          <td className="px-4 py-2.5">
                            {r.action === 'CREATE' && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold bg-[#ECFDF3] text-[#027A48] border border-[#ABEFC6]">
                                <CheckCircle2 className="w-3 h-3" /> CREATE
                              </span>
                            )}
                            {r.action === 'UPDATE' && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold bg-[#F0F9FF] text-[#175CD3] border border-[#B2DDFF]">
                                UPDATE
                              </span>
                            )}
                            {r.action === 'ERROR' && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold bg-[#FEF3F2] text-[#B42318] border border-[#FECDCA]">
                                <XCircle className="w-3 h-3" /> ERROR
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-2.5 font-mono font-semibold text-[#142B4A]">
                            {r.key}
                          </td>
                          <td className="px-4 py-2.5">
                            {r.errors.length > 0 ? (
                              <div className="text-[#B42318] space-y-0.5">
                                {r.errors.map((err, i) => (
                                  <div key={i}>• {err}</div>
                                ))}
                              </div>
                            ) : (
                              <div className="text-[#475467] font-mono text-[11px] truncate max-w-2xl">
                                {Object.entries(r.normalized)
                                  .filter(([, v]) => v !== null && v !== '')
                                  .map(([k, v]) => `${k}: ${String(v)}`)
                                  .join(' · ')}
                              </div>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ===================== TAB 2: SEMESTER ROLLOVER WIZARD ===================== */}
      {activeTab === 'ROLLOVER' && (
        <div className="space-y-4">
          <div className="bg-white border border-[#E4E7EC] rounded-lg p-5 space-y-4 no-print">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-[#142B4A]">
                  Configure Term Migration &amp; Timetable Clone
                </h2>
                <p className="text-xs text-[#667085] mt-0.5">
                  Clone active sections and timetable entries into a fresh academic term as DRAFT versions while auditing faculty workload ceilings and cover duty credits.
                </p>
              </div>
              {rolloverCtx && (
                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#F0FDFA] border border-[#99F6E4] text-xs text-[#0F766E] font-medium font-mono tabular-nums">
                  <Scale className="w-3.5 h-3.5" />
                  <span>{rolloverCtx.activeCoverDutiesCount} active cover duties tracked</span>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <div>
                <label className="block font-medium text-[#202A36] mb-1">Source Academic Term</label>
                <select
                  aria-label="Source academic term"
                  value={sourceYearId}
                  onChange={(e) => setSourceYearId(Number(e.target.value))}
                  className="w-full px-3 py-2 border border-[#D0D5DD] rounded-md bg-white"
                >
                  {(rolloverCtx?.academicYears ?? []).map((y) => (
                    <option key={y.id} value={y.id}>
                      {y.name} · {y.term} ({y.sectionCount} sec, {y.versionCount} ver)
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-[#202A36] mb-1">Target Academic Year</label>
                <input
                  type="text"
                  aria-label="Target academic year"
                  value={targetYearName}
                  onChange={(e) => setTargetYearName(e.target.value)}
                  placeholder="e.g., 2026-27"
                  className="w-full px-3 py-2 border border-[#D0D5DD] rounded-md font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-[#202A36] mb-1">Target Term Label</label>
                <input
                  type="text"
                  aria-label="Target term label"
                  value={targetTerm}
                  onChange={(e) => setTargetTerm(e.target.value)}
                  placeholder="e.g., Even Semester"
                  className="w-full px-3 py-2 border border-[#D0D5DD] rounded-md"
                />
              </div>
              <div>
                <label className="block font-medium text-[#202A36] mb-1">Department Scope</label>
                <select
                  aria-label="Department scope"
                  value={targetDeptId}
                  onChange={(e) => setTargetDeptId(e.target.value)}
                  className="w-full px-3 py-2 border border-[#D0D5DD] rounded-md bg-white"
                >
                  <option value="ALL">All Departments</option>
                  {(rolloverCtx?.departments ?? []).map((d) => (
                    <option key={d.id} value={String(d.id)}>
                      {d.code} — {d.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 text-xs items-end">
              <div>
                <label className="block font-medium text-[#202A36] mb-1">Target Start Date</label>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="w-full px-3 py-2 border border-[#D0D5DD] rounded-md font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block font-medium text-[#202A36] mb-1">Target End Date</label>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="w-full px-3 py-2 border border-[#D0D5DD] rounded-md font-mono tabular-nums"
                />
              </div>
              <div className="lg:col-span-2 flex flex-wrap items-center gap-4 pb-1.5">
                <label className="inline-flex items-center gap-2 text-xs text-[#202A36] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={advanceSemester}
                    onChange={(e) => setAdvanceSemester(e.target.checked)}
                    className="rounded border-[#D0D5DD]"
                  />
                  <span>Advance semester (+1)</span>
                </label>
                <label className="inline-flex items-center gap-2 text-xs text-[#202A36] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={cloneEntries}
                    onChange={(e) => setCloneEntries(e.target.checked)}
                    className="rounded border-[#D0D5DD]"
                  />
                  <span>Clone schedules as DRAFT</span>
                </label>
                <label className="inline-flex items-center gap-2 text-xs text-[#202A36] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={carryOverDutyBalance}
                    onChange={(e) => setCarryOverDutyBalance(e.target.checked)}
                    className="rounded border-[#D0D5DD]"
                  />
                  <span>Carry over duty balance</span>
                </label>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={previewBusy || !sourceYearId}
                onClick={() => void handlePreviewRollover()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#142B4A] bg-white border border-[#142B4A] rounded-md hover:bg-[#F5F7FA] disabled:opacity-50"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{previewBusy ? 'Analyzing...' : 'Generate Rollover Dry Run'}</span>
              </button>
              <button
                type="button"
                disabled={executeBusy || !rolloverPreview}
                onClick={() => void handleExecuteRollover()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#142B4A] rounded-md hover:bg-[#1E3D66] disabled:opacity-50"
              >
                <CalendarSync className="w-3.5 h-3.5" />
                <span>{executeBusy ? 'Executing Rollover...' : 'Execute Semester Rollover'}</span>
              </button>
            </div>
          </div>

          {rolloverPreview && (
            <div className="space-y-4">
              {/* KPI Strip */}
              <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                <div className="bg-white border border-[#E4E7EC] rounded-lg p-4">
                  <div className="text-xs text-[#667085]">Sections Mapped</div>
                  <div className="text-2xl font-bold font-mono tabular-nums text-[#142B4A] mt-1">
                    {rolloverPreview.plan.summary.sectionsToClone}
                  </div>
                </div>
                <div className="bg-white border border-[#E4E7EC] rounded-lg p-4">
                  <div className="text-xs text-[#667085]">New Sections</div>
                  <div className="text-2xl font-bold font-mono tabular-nums text-[#027A48] mt-1">
                    {rolloverPreview.plan.summary.newSectionsCount}
                  </div>
                </div>
                <div className="bg-white border border-[#E4E7EC] rounded-lg p-4">
                  <div className="text-xs text-[#667085]">Entries to Clone</div>
                  <div className="text-2xl font-bold font-mono tabular-nums text-[#355C7D] mt-1">
                    {rolloverPreview.plan.summary.totalEntriesToClone}
                  </div>
                </div>
                <div className="bg-white border border-[#E4E7EC] rounded-lg p-4">
                  <div className="text-xs text-[#667085]">Overload Alerts</div>
                  <div
                    className={`text-2xl font-bold font-mono tabular-nums mt-1 ${
                      rolloverPreview.plan.summary.overloadedFacultyCount > 0
                        ? 'text-[#B42318]'
                        : 'text-[#027A48]'
                    }`}
                  >
                    {rolloverPreview.plan.summary.overloadedFacultyCount}
                  </div>
                </div>
                <div className="bg-white border border-[#E4E7EC] rounded-lg p-4">
                  <div className="text-xs text-[#667085]">Duty Credits</div>
                  <div className="text-2xl font-bold font-mono tabular-nums text-[#168C88] mt-1">
                    {rolloverPreview.plan.summary.totalActiveCoverDuties}
                  </div>
                </div>
              </div>

              <ExportToolbar
                label="Export Rollover Dry-Run Report"
                contextText={`${rolloverPreview.sourceAcademicYear.name} ${rolloverPreview.sourceAcademicYear.term} → ${targetYearName} ${targetTerm}`}
                onExportPdf={() =>
                  exportRolloverPlanPdf(
                    'Semester Rollover & Workload Audit Report',
                    `${rolloverPreview.sourceAcademicYear.name} ${rolloverPreview.sourceAcademicYear.term} → ${targetYearName} ${targetTerm}`,
                    rolloverPreview.plan,
                  )
                }
                onExportCsv={() =>
                  exportRolloverPlanCsv(`${targetYearName}_${targetTerm}`, rolloverPreview.plan)
                }
                onPrint={() => window.print()}
              />

              {rolloverPreview.targetAlreadyExists && (
                <div className="bg-[#FFFAEB] border border-[#FEDF89] text-[#B54708] rounded-md px-4 py-2.5 text-xs flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>
                    Target term <strong>{targetYearName} {targetTerm}</strong> already exists — new draft versions will be added into matching sections without overwriting existing schedules.
                  </span>
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                {/* Section Clone Table */}
                <div className="lg:col-span-2 bg-white border border-[#E4E7EC] rounded-lg overflow-hidden">
                  <div className="px-4 py-3 border-b border-[#E4E7EC] flex items-center justify-between">
                    <h3 className="text-xs font-bold text-[#142B4A]">
                      Planned Section &amp; Timetable Clone Mapping
                    </h3>
                    {activeSlip && (
                      <button
                        type="button"
                        onClick={() => setActiveSlip(activeSlip)}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-[#168C88] hover:underline no-print"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        <span>View Last Slip</span>
                      </button>
                    )}
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-[#F5F7FA] border-b border-[#E4E7EC] text-[#475467]">
                        <tr>
                          <th className="text-left px-4 py-2.5 font-semibold">Dept</th>
                          <th className="text-left px-4 py-2.5 font-semibold">Transition</th>
                          <th className="text-left px-4 py-2.5 font-semibold">Action</th>
                          <th className="text-right px-4 py-2.5 font-semibold">Entries</th>
                          <th className="text-left px-4 py-2.5 font-semibold">Warnings</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E4E7EC]">
                        {rolloverPreview.plan.plannedSections.map((s) => (
                          <tr key={s.sourceSectionId} className="hover:bg-[#F9FAFB]">
                            <td className="px-4 py-2.5 font-mono font-semibold text-[#355C7D]">
                              {s.departmentCode}
                            </td>
                            <td className="px-4 py-2.5">
                              <div className="inline-flex items-center gap-1.5 font-semibold text-[#142B4A]">
                                <span>{s.sourceSectionName}</span>
                                <ArrowRight className="w-3 h-3 text-[#667085]" />
                                <span className="text-[#0F766E]">{s.targetSectionName}</span>
                              </div>
                              <div className="text-[10px] text-[#667085]">
                                Sem {s.sourceSemesterNumber} → Sem {s.targetSemesterNumber} · {s.studentCount} students
                              </div>
                            </td>
                            <td className="px-4 py-2.5">
                              <span
                                className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${
                                  s.sectionAction === 'CREATE_NEW'
                                    ? 'bg-[#ECFDF3] text-[#027A48] border-[#ABEFC6]'
                                    : 'bg-[#F0F9FF] text-[#175CD3] border-[#B2DDFF]'
                                }`}
                              >
                                {s.sectionAction === 'CREATE_NEW' ? 'NEW SECTION' : 'MATCH EXISTING'}
                              </span>
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#142B4A]">
                              {s.entriesToClone}
                            </td>
                            <td className="px-4 py-2.5 text-[11px]">
                              {s.capacityWarnings.length > 0 ? (
                                <span className="text-[#B54708]">
                                  {s.capacityWarnings.join('; ')}
                                </span>
                              ) : (
                                <span className="text-[#027A48]">Ready</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Faculty Workload & Duty Balance Carry-Over */}
                <div className="bg-white border border-[#E4E7EC] rounded-lg overflow-hidden">
                  <div className="px-4 py-3 border-b border-[#E4E7EC] flex items-center gap-2">
                    <Scale className="w-4 h-4 text-[#168C88]" />
                    <h3 className="text-xs font-bold text-[#142B4A]">
                      Workload &amp; Duty Carry-Over
                    </h3>
                  </div>
                  <div className="divide-y divide-[#E4E7EC] max-h-96 overflow-y-auto">
                    {rolloverPreview.plan.facultyWorkloadAudit.map((f) => (
                      <div key={f.facultyId} className="px-4 py-2.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-[#142B4A] truncate">{f.fullName}</span>
                          <span
                            className={`px-1.5 py-0.5 rounded font-mono tabular-nums text-[10px] font-semibold shrink-0 ${
                              f.isOverloaded
                                ? 'bg-[#FEF3F2] text-[#B42318]'
                                : 'bg-[#ECFDF3] text-[#027A48]'
                            }`}
                          >
                            {f.projectedWeeklyHours}/{f.maxWeeklyHours}h
                          </span>
                        </div>
                        <div className="text-[11px] text-[#667085] mt-0.5 flex items-center justify-between gap-2">
                          <span>{f.departmentCode}</span>
                          <span>{f.dutyNote}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      <RolloverSlipModal slip={activeSlip} onClose={() => setActiveSlip(null)} />
    </div>
  );
}
