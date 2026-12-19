import { Download, Printer, X } from 'lucide-react';
import {
  exportRolloverSlipPdf,
  type RolloverSlipData,
} from '../services/exportService.ts';

interface RolloverSlipModalProps {
  slip: RolloverSlipData | null;
  onClose: () => void;
}

export function RolloverSlipModal({ slip, onClose }: RolloverSlipModalProps) {
  if (!slip) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 print:static print:bg-white print:p-0"
      role="dialog"
      aria-modal="true"
      aria-label="Printable Term Rollover Authorization Slip"
    >
      <div className="bg-white border border-[#E4E7EC] rounded-lg w-full max-w-2xl shadow-xl print:border-0 print:shadow-none print:max-w-none overflow-hidden">
        <div className="px-5 py-3 border-b border-[#E4E7EC] flex flex-wrap items-center justify-between gap-2 no-print">
          <div>
            <h3 className="text-sm font-semibold text-[#142B4A]">
              Rollover Authorization Slip ({slip.refCode})
            </h3>
            <p className="text-xs text-[#667085]">
              Official signed governance record of term migration and cloned draft schedules.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => exportRolloverSlipPdf(slip)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#142B4A] bg-white border border-[#D0D5DD] rounded-md hover:bg-[#F5F7FA]"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download PDF</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#142B4A] rounded-md hover:bg-[#1E3D66]"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print Slip</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close rollover slip modal"
              className="p-1.5 rounded-md text-[#667085] hover:bg-[#F5F7FA]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-6 space-y-5">
          <div className="bg-[#142B4A] text-white rounded-md px-5 py-4 flex items-start justify-between gap-4">
            <div>
              <div className="text-[11px] uppercase tracking-wider text-[#99F6E4] font-semibold">
                {slip.institutionName ?? 'National Institute of Engineering & Technology'}
              </div>
              <div className="text-lg font-bold mt-0.5">
                OFFICIAL SEMESTER ROLLOVER AUTHORIZATION SLIP
              </div>
            </div>
            <div className="text-right font-mono tabular-nums shrink-0">
              <div className="text-xs text-[#99F6E4] font-semibold">{slip.refCode}</div>
              <div className="text-[11px] text-white/80 mt-0.5">
                {new Date(slip.executedAt).toLocaleDateString()}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="border border-[#E4E7EC] rounded-md p-3">
              <div className="text-[10px] uppercase tracking-wider text-[#667085] font-semibold">
                Source Academic Term
              </div>
              <div className="text-sm font-semibold text-[#142B4A] mt-1">
                {slip.sourceTermLabel}
              </div>
            </div>
            <div className="border border-[#99F6E4] bg-[#F0FDFA] rounded-md p-3">
              <div className="text-[10px] uppercase tracking-wider text-[#0F766E] font-semibold">
                Target Academic Term
              </div>
              <div className="text-sm font-semibold text-[#142B4A] mt-1">
                {slip.targetTermLabel}
              </div>
            </div>
          </div>

          <table className="w-full text-xs border border-[#E4E7EC] border-collapse">
            <tbody>
              <tr className="border-b border-[#E4E7EC]">
                <th className="w-48 text-left bg-[#F5F7FA] px-3 py-2 font-semibold text-[#475467]">
                  Semester Progression
                </th>
                <td className="px-3 py-2 text-[#202A36]">
                  {slip.advanceSemesterNumber
                    ? 'Advanced (+1 Semester per active section)'
                    : 'Maintained same semester parity'}
                </td>
              </tr>
              <tr className="border-b border-[#E4E7EC]">
                <th className="text-left bg-[#F5F7FA] px-3 py-2 font-semibold text-[#475467]">
                  Cloned Inventory
                </th>
                <td className="px-3 py-2 font-mono tabular-nums text-[#142B4A] font-medium">
                  {slip.createdSectionsCount} new sections · {slip.createdVersionsCount} draft timetables · {slip.clonedEntriesCount} schedule entries
                </td>
              </tr>
              <tr className="border-b border-[#E4E7EC]">
                <th className="text-left bg-[#F5F7FA] px-3 py-2 font-semibold text-[#475467]">
                  Workload Audit Warnings
                </th>
                <td className="px-3 py-2 text-[#202A36] font-mono tabular-nums">
                  {slip.overloadedFacultyCount} faculty ceiling alert(s) · {slip.capacityWarningCount} room capacity warning(s)
                </td>
              </tr>
              <tr className="border-b border-[#E4E7EC]">
                <th className="text-left bg-[#F5F7FA] px-3 py-2 font-semibold text-[#475467]">
                  Duty Balance Governance
                </th>
                <td className="px-3 py-2 text-[#027A48] font-medium">
                  {slip.carryOverDutyBalance
                    ? `Carried forward (${slip.totalActiveCoverDuties} recorded cover duties retained)`
                    : 'Reset cover duty balance for the new term'}
                </td>
              </tr>
              <tr>
                <th className="text-left bg-[#F5F7FA] px-3 py-2 font-semibold text-[#475467]">
                  Authorized Signatory
                </th>
                <td className="px-3 py-2 text-[#202A36]">
                  {slip.authorizedBy} ({slip.authorizedRole})
                </td>
              </tr>
            </tbody>
          </table>

          <div className="grid grid-cols-2 gap-8 pt-6 text-xs text-[#475467]">
            <div>
              <div className="border-t border-[#98A2B3] pt-1.5">
                Academic Dean / Coordinator Signature
              </div>
            </div>
            <div>
              <div className="border-t border-[#98A2B3] pt-1.5">
                Principal / Institutional Seal &amp; Date
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
