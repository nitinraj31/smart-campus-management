import { useState } from 'react';
import {
  Check,
  Download,
  FileSpreadsheet,
  FileText,
  Printer,
  Table2,
} from 'lucide-react';

export type ExportFormat = 'PDF' | 'EXCEL' | 'CSV';

interface ExportToolbarProps {
  label?: string;
  contextText?: string;
  onExportPdf: () => void;
  onExportExcel?: () => void;
  onExportCsv: () => void;
  onPrint?: () => void;
  disabled?: boolean;
  compact?: boolean;
}

export function ExportToolbar({
  label = 'Export Report',
  contextText,
  onExportPdf,
  onExportExcel,
  onExportCsv,
  onPrint,
  disabled = false,
  compact = false,
}: ExportToolbarProps) {
  const [recentFormat, setRecentFormat] = useState<ExportFormat | null>(null);

  const trigger = (format: ExportFormat, fn: () => void) => {
    if (disabled) return;
    fn();
    setRecentFormat(format);
    window.setTimeout(() => {
      setRecentFormat((curr) => (curr === format ? null : curr));
    }, 2200);
  };

  if (compact) {
    return (
      <div
        className="flex flex-wrap items-center gap-1.5 no-print"
        role="toolbar"
        aria-label={label}
      >
        <button
          type="button"
          disabled={disabled}
          onClick={() => trigger('PDF', onExportPdf)}
          aria-label={`${label} as PDF`}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#202A36] bg-white border border-[#D0D5DD] rounded-md hover:bg-[#F5F7FA] disabled:opacity-50 whitespace-nowrap transition-colors"
        >
          {recentFormat === 'PDF' ? (
            <Check className="w-3.5 h-3.5 text-[#027A48]" />
          ) : (
            <FileText className="w-3.5 h-3.5 text-[#355C7D]" />
          )}
          <span>{recentFormat === 'PDF' ? 'PDF Saved' : 'PDF'}</span>
        </button>

        {onExportExcel && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => trigger('EXCEL', onExportExcel)}
            aria-label={`${label} as Excel (.xlsx)`}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#202A36] bg-white border border-[#D0D5DD] rounded-md hover:bg-[#F5F7FA] disabled:opacity-50 whitespace-nowrap transition-colors"
          >
            {recentFormat === 'EXCEL' ? (
              <Check className="w-3.5 h-3.5 text-[#027A48]" />
            ) : (
              <FileSpreadsheet className="w-3.5 h-3.5 text-[#027A48]" />
            )}
            <span>{recentFormat === 'EXCEL' ? 'Excel Saved' : 'Excel (.xlsx)'}</span>
          </button>
        )}

        <button
          type="button"
          disabled={disabled}
          onClick={() => trigger('CSV', onExportCsv)}
          aria-label={`${label} as CSV`}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#202A36] bg-white border border-[#D0D5DD] rounded-md hover:bg-[#F5F7FA] disabled:opacity-50 whitespace-nowrap transition-colors"
        >
          {recentFormat === 'CSV' ? (
            <Check className="w-3.5 h-3.5 text-[#027A48]" />
          ) : (
            <Table2 className="w-3.5 h-3.5 text-[#168C88]" />
          )}
          <span>{recentFormat === 'CSV' ? 'CSV Saved' : 'CSV'}</span>
        </button>

        {onPrint && (
          <button
            type="button"
            disabled={disabled}
            onClick={onPrint}
            aria-label="Print view"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#202A36] bg-white border border-[#D0D5DD] rounded-md hover:bg-[#F5F7FA] disabled:opacity-50 whitespace-nowrap transition-colors"
          >
            <Printer className="w-3.5 h-3.5 text-[#667085]" />
            <span>Print</span>
          </button>
        )}
      </div>
    );
  }

  return (
    <div
      className="bg-white border border-[#E4E7EC] rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3 no-print"
      role="toolbar"
      aria-label={label}
    >
      <div className="flex flex-wrap items-center gap-2.5 min-w-0">
        <div className="w-8 h-8 rounded-md bg-[#F0F9FF] border border-[#B2DDFF] flex items-center justify-center shrink-0">
          <Download className="w-4 h-4 text-[#142B4A]" />
        </div>
        <div className="min-w-0">
          <div className="text-xs font-bold text-[#142B4A]">{label}</div>
          {contextText && (
            <div className="text-[11px] text-[#667085] truncate">{contextText}</div>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={disabled}
          onClick={() => trigger('PDF', onExportPdf)}
          aria-label={`${label} as PDF`}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#142B4A] rounded-md hover:bg-[#1E3D66] disabled:opacity-50 whitespace-nowrap transition-colors"
        >
          {recentFormat === 'PDF' ? (
            <Check className="w-3.5 h-3.5 text-[#ABEFC6]" />
          ) : (
            <FileText className="w-3.5 h-3.5" />
          )}
          <span>{recentFormat === 'PDF' ? 'PDF Exported' : 'Export PDF'}</span>
        </button>

        {onExportExcel && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => trigger('EXCEL', onExportExcel)}
            aria-label={`${label} as Excel (.xlsx)`}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#027A48] bg-[#ECFDF3] border border-[#ABEFC6] rounded-md hover:bg-[#D1FADF] disabled:opacity-50 whitespace-nowrap transition-colors"
          >
            {recentFormat === 'EXCEL' ? (
              <Check className="w-3.5 h-3.5" />
            ) : (
              <FileSpreadsheet className="w-3.5 h-3.5" />
            )}
            <span>{recentFormat === 'EXCEL' ? 'Excel Exported' : 'Export Excel (.xlsx)'}</span>
          </button>
        )}

        <button
          type="button"
          disabled={disabled}
          onClick={() => trigger('CSV', onExportCsv)}
          aria-label={`${label} as CSV`}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#142B4A] bg-white border border-[#D0D5DD] rounded-md hover:bg-[#F5F7FA] disabled:opacity-50 whitespace-nowrap transition-colors"
        >
          {recentFormat === 'CSV' ? (
            <Check className="w-3.5 h-3.5 text-[#027A48]" />
          ) : (
            <Table2 className="w-3.5 h-3.5 text-[#168C88]" />
          )}
          <span>{recentFormat === 'CSV' ? 'CSV Exported' : 'Export CSV'}</span>
        </button>

        {onPrint && (
          <button
            type="button"
            disabled={disabled}
            onClick={onPrint}
            aria-label="Print view"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#475467] bg-white border border-[#D0D5DD] rounded-md hover:bg-[#F5F7FA] disabled:opacity-50 whitespace-nowrap transition-colors"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print</span>
          </button>
        )}
      </div>
    </div>
  );
}
