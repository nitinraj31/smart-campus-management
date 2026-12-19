import { FileDown, Printer, X } from 'lucide-react';
import { exportDutySlipPdf, type DutySlipPdfInput } from '../services/exportService.ts';

interface DutySlipModalProps {
  slip: DutySlipPdfInput | null;
  onClose: () => void;
}

export function DutySlipModal({ slip, onClose }: DutySlipModalProps) {
  if (!slip) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4 print:static print:bg-white print:p-0"
      role="dialog"
      aria-modal="true"
      aria-label="Printable Substitution Duty Slip"
    >
      <div className="bg-white border border-[#E4E7EC] rounded-lg w-full max-w-2xl shadow-xl overflow-hidden print:border-0 print:shadow-none print:max-w-none">
        <div className="px-5 py-3.5 border-b border-[#E4E7EC] flex flex-wrap items-center justify-between gap-3 no-print">
          <div>
            <h3 className="text-sm font-semibold text-[#142B4A]">
              Printable Coverage Duty Slip ({slip.refCode})
            </h3>
            <p className="text-xs text-[#667085]">
              Official signed authorization record for faculty substitution and room coverage.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => exportDutySlipPdf(slip)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-[#D0D5DD] rounded-md text-[#142B4A] hover:bg-[#F5F7FA]"
            >
              <FileDown className="w-3.5 h-3.5" />
              <span>Download PDF</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-[#142B4A] text-white rounded-md hover:bg-[#1E3D66]"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print Duty Slip</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close duty slip modal"
              className="p-1.5 rounded-md text-[#667085] hover:bg-[#F5F7FA]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-6 print:p-2">
          <div className="border-2 border-[#142B4A] rounded-lg overflow-hidden print:rounded-none">
            <div className="bg-[#142B4A] text-white px-5 py-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-[10px] uppercase tracking-wider text-[#99F6E4] font-semibold">
                  {slip.institutionName}
                </div>
                <h4 className="text-base font-bold tracking-tight mt-0.5">
                  OFFICIAL SUBSTITUTION &amp; COVERAGE DUTY SLIP
                </h4>
              </div>
              <div className="text-right font-mono text-xs tabular-nums">
                <div className="font-bold text-[#99F6E4]">{slip.refCode}</div>
                <div className="text-[11px] text-white/80">{slip.effectiveDate}</div>
              </div>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-3 rounded bg-[#F5F7FA] border border-[#E4E7EC]">
                  <div className="text-[10px] font-semibold uppercase text-[#667085]">
                    Regular Faculty (On Leave / Swap)
                  </div>
                  <div className="font-semibold text-[#142B4A] mt-0.5">
                    {slip.originalFacultyName}
                  </div>
                </div>
                <div className="p-3 rounded bg-[#F0FDFB] border border-[#99F6E4]">
                  <div className="text-[10px] font-semibold uppercase text-[#168C88]">
                    Assigned Covering Faculty
                  </div>
                  <div className="font-semibold text-[#142B4A] mt-0.5">
                    {slip.replacementFacultyName || 'Session Cancelled / Rescheduled'}
                  </div>
                </div>
              </div>

              <table className="w-full border-collapse border border-[#E4E7EC]">
                <tbody className="divide-y divide-[#E4E7EC]">
                  <tr>
                    <th className="w-40 px-3 py-2 text-left bg-[#F9FAFB] font-semibold text-[#475467]">
                      Adjustment Type
                    </th>
                    <td className="px-3 py-2 text-[#142B4A] font-medium">{slip.adjustmentType}</td>
                  </tr>
                  <tr>
                    <th className="px-3 py-2 text-left bg-[#F9FAFB] font-semibold text-[#475467]">
                      Section &amp; Subject
                    </th>
                    <td className="px-3 py-2 text-[#142B4A]">
                      <strong>{slip.sectionName}</strong> · {slip.subjectLabel}
                    </td>
                  </tr>
                  <tr>
                    <th className="px-3 py-2 text-left bg-[#F9FAFB] font-semibold text-[#475467]">
                      Day, Slot &amp; Room
                    </th>
                    <td className="px-3 py-2 font-mono tabular-nums text-[#142B4A]">
                      {slip.slotLabel} · {slip.roomLabel || 'Assigned Room'}
                    </td>
                  </tr>
                  <tr>
                    <th className="px-3 py-2 text-left bg-[#F9FAFB] font-semibold text-[#475467]">
                      Reason / Notes
                    </th>
                    <td className="px-3 py-2 text-[#344054]">{slip.reason}</td>
                  </tr>
                  <tr>
                    <th className="px-3 py-2 text-left bg-[#F9FAFB] font-semibold text-[#475467]">
                      Authorization Status
                    </th>
                    <td className="px-3 py-2 text-[#027A48] font-semibold">
                      {slip.status} · Authorized by {slip.approvedByName || 'Academic Office'}
                    </td>
                  </tr>
                </tbody>
              </table>

              <div className="pt-8 grid grid-cols-2 gap-8 text-[11px] text-[#475467]">
                <div className="border-t border-[#98A2B3] pt-1.5">
                  Covering Faculty Signature &amp; Date
                </div>
                <div className="border-t border-[#98A2B3] pt-1.5 text-right">
                  HOD / Timetable Coordinator Seal
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
