import {
  AlertCircle,
  CheckCircle2,
  Clock,
  FileEdit,
  Globe,
  RotateCcw,
  XCircle,
} from 'lucide-react';
import { APPROVAL_STAGE_ORDER, STAGE_LABELS, STATUS_TO_STAGE } from '../domain/approvalStateMachine.ts';
import type { TimetableStatus } from '../domain/types.ts';

const STATUS_CONFIG: Record<
  string,
  { label: string; classes: string; icon: typeof CheckCircle2 }
> = {
  DRAFT: {
    label: 'Draft',
    classes: 'bg-[#F2F4F7] text-[#475467] border-[#D0D5DD]',
    icon: FileEdit,
  },
  SUBMITTED_TO_INSTITUTE: {
    label: 'At Institute Coord',
    classes: 'bg-[#FFFAEB] text-[#B54708] border-[#FEDF89]',
    icon: Clock,
  },
  INSTITUTE_REVIEW: {
    label: 'Institute Review',
    classes: 'bg-[#FFFAEB] text-[#B54708] border-[#FEDF89]',
    icon: Clock,
  },
  FORWARDED_TO_HOD: {
    label: 'At HOD',
    classes: 'bg-[#FFFAEB] text-[#B54708] border-[#FEDF89]',
    icon: Clock,
  },
  HOD_REVIEW: {
    label: 'HOD Review',
    classes: 'bg-[#FFFAEB] text-[#B54708] border-[#FEDF89]',
    icon: Clock,
  },
  FORWARDED_TO_DEAN: {
    label: 'At Academic Dean',
    classes: 'bg-[#FFFAEB] text-[#B54708] border-[#FEDF89]',
    icon: Clock,
  },
  DEAN_REVIEW: {
    label: 'Dean Review',
    classes: 'bg-[#FFFAEB] text-[#B54708] border-[#FEDF89]',
    icon: Clock,
  },
  FORWARDED_TO_PRINCIPAL: {
    label: 'At Principal',
    classes: 'bg-[#FFFAEB] text-[#B54708] border-[#FEDF89]',
    icon: Clock,
  },
  PRINCIPAL_REVIEW: {
    label: 'Principal Review',
    classes: 'bg-[#FFFAEB] text-[#B54708] border-[#FEDF89]',
    icon: Clock,
  },
  APPROVED: {
    label: 'Approved',
    classes: 'bg-[#ECFDF3] text-[#027A48] border-[#ABEFC6]',
    icon: CheckCircle2,
  },
  PUBLISHED: {
    label: 'Published',
    classes: 'bg-[#EFF8FF] text-[#175CD3] border-[#B2DDFF]',
    icon: Globe,
  },
  RETURNED_FOR_CORRECTION: {
    label: 'Returned',
    classes: 'bg-[#FEF3F2] text-[#B42318] border-[#FECDCA]',
    icon: RotateCcw,
  },
  REJECTED: {
    label: 'Rejected',
    classes: 'bg-[#FEF3F2] text-[#B42318] border-[#FECDCA]',
    icon: XCircle,
  },
  SUPERSEDED: {
    label: 'Superseded',
    classes: 'bg-[#F2F4F7] text-[#667085] border-[#E4E7EC]',
    icon: AlertCircle,
  },
};

export function StatusLabel({ status }: { status: string }) {
  const cfg = STATUS_CONFIG[status] ?? STATUS_CONFIG.DRAFT;
  const Icon = cfg.icon;
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border whitespace-nowrap shrink-0 ${cfg.classes}`}
    >
      <Icon className="w-3.5 h-3.5" aria-hidden="true" />
      <span>{cfg.label}</span>
    </span>
  );
}

export function ApprovalTimeline({ status }: { status: TimetableStatus }) {
  const currentStage = STATUS_TO_STAGE[status] ?? 'DEPARTMENT_COORDINATOR';
  const currentIdx = APPROVAL_STAGE_ORDER.indexOf(currentStage);
  const isReturnedOrRejected = status === 'RETURNED_FOR_CORRECTION' || status === 'REJECTED';

  return (
    <div className="w-full overflow-x-auto pb-1">
      <div className="min-w-[680px] grid grid-cols-6 gap-2">
        {APPROVAL_STAGE_ORDER.map((stage, idx) => {
          const isCompleted =
            status === 'PUBLISHED' ||
            (status === 'APPROVED' && idx <= 4) ||
            (!isReturnedOrRejected && idx < currentIdx);
          const isCurrent =
            !isCompleted && idx === currentIdx && status !== 'SUPERSEDED';

          return (
            <div
              key={stage}
              className={`flex flex-col gap-1.5 p-2.5 rounded-md border ${
                isCompleted
                  ? 'bg-[#ECFDF3] border-[#ABEFC6]'
                  : isCurrent
                    ? isReturnedOrRejected
                      ? 'bg-[#FEF3F2] border-[#FECDCA]'
                      : 'bg-[#EFF8FF] border-[#B2DDFF]'
                    : 'bg-[#F9FAFB] border-[#E4E7EC]'
              }`}
            >
              <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
                <span className="text-[#667085]">0{idx + 1}</span>
                {isCompleted ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#027A48]" />
                ) : isCurrent ? (
                  <Clock
                    className={`w-3.5 h-3.5 ${
                      isReturnedOrRejected ? 'text-[#B42318]' : 'text-[#175CD3]'
                    }`}
                  />
                ) : (
                  <span className="w-3.5 h-3.5 rounded-sm border border-[#D0D5DD]" />
                )}
              </div>
              <div className="text-xs font-medium text-[#202A36] leading-tight">
                {STAGE_LABELS[stage]}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
