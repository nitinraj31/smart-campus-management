export interface RolloverSourceSection {
  sectionId: number;
  sectionName: string;
  departmentId: number;
  departmentCode: string;
  semesterNumber: number;
  studentCount: number;
  advisorName: string;
  batchYear: string;
  latestVersionId: number | null;
  latestVersionTitle: string | null;
  latestVersionStatus: string | null;
  entryCount: number;
  facultyHours: Array<{ facultyId: number; hours: number }>;
  capacityWarnings: string[];
}

export interface RolloverFacultyInfo {
  facultyId: number;
  employeeCode: string;
  fullName: string;
  departmentCode: string;
  maxWeeklyHours: number;
  activeCoverDuties: number;
}

export interface RolloverPlanInput {
  sourceAcademicYearLabel: string;
  targetAcademicYearName: string;
  targetTerm: string;
  advanceSemesterNumber: boolean;
  carryOverDutyBalance: boolean;
  cloneEntries: boolean;
  sections: RolloverSourceSection[];
  existingTargetSectionKeys: string[]; // `${departmentId}::${targetSemesterNumber}::${targetSectionName.toUpperCase()}`
  facultyDirectory: RolloverFacultyInfo[];
}

export interface PlannedSectionRollover {
  sourceSectionId: number;
  sourceSectionName: string;
  targetSectionName: string;
  departmentId: number;
  departmentCode: string;
  sourceSemesterNumber: number;
  targetSemesterNumber: number;
  studentCount: number;
  advisorName: string;
  batchYear: string;
  sectionAction: 'CREATE_NEW' | 'MATCH_EXISTING';
  sourceVersionId: number | null;
  sourceVersionStatus: string | null;
  entriesToClone: number;
  capacityWarnings: string[];
}

export interface RolloverFacultyAuditRow {
  facultyId: number;
  employeeCode: string;
  fullName: string;
  departmentCode: string;
  projectedWeeklyHours: number;
  maxWeeklyHours: number;
  activeCoverDuties: number;
  isOverloaded: boolean;
  dutyNote: string;
}

export interface RolloverPlanResult {
  plannedSections: PlannedSectionRollover[];
  facultyWorkloadAudit: RolloverFacultyAuditRow[];
  warnings: string[];
  summary: {
    sectionsToClone: number;
    newSectionsCount: number;
    existingSectionsCount: number;
    totalEntriesToClone: number;
    overloadedFacultyCount: number;
    capacityWarningCount: number;
    totalActiveCoverDuties: number;
  };
}

export function deriveTargetSectionName(
  sourceName: string,
  sourceSemester: number,
  targetSemester: number,
): string {
  if (sourceSemester === targetSemester) return sourceName;
  // Replace first matching semester digit (e.g. "CSE-3A" -> "CSE-4A")
  const regex = new RegExp(`(?<!\\d)${sourceSemester}(?=[A-Za-z]?$)`);
  if (regex.test(sourceName)) {
    return sourceName.replace(regex, String(targetSemester));
  }
  const anyDigit = new RegExp(`-${sourceSemester}`);
  if (anyDigit.test(sourceName)) {
    return sourceName.replace(anyDigit, `-${targetSemester}`);
  }
  return `${sourceName}-S${targetSemester}`;
}

export function buildRolloverPlan(input: RolloverPlanInput): RolloverPlanResult {
  const existingKeys = new Set(input.existingTargetSectionKeys.map((k) => k.toUpperCase()));
  const facHoursMap = new Map<number, number>();
  const warnings: string[] = [];

  const plannedSections: PlannedSectionRollover[] = input.sections.map((sec) => {
    const targetSemesterNumber = input.advanceSemesterNumber
      ? Math.min(8, sec.semesterNumber + 1)
      : sec.semesterNumber;
    const targetSectionName = deriveTargetSectionName(
      sec.sectionName,
      sec.semesterNumber,
      targetSemesterNumber,
    );
    const key = `${sec.departmentId}::${targetSemesterNumber}::${targetSectionName.toUpperCase()}`;
    const sectionAction = existingKeys.has(key) ? 'MATCH_EXISTING' : 'CREATE_NEW';

    const entriesToClone = input.cloneEntries && sec.latestVersionId ? sec.entryCount : 0;

    if (input.cloneEntries && sec.latestVersionId) {
      for (const fh of sec.facultyHours) {
        facHoursMap.set(fh.facultyId, (facHoursMap.get(fh.facultyId) ?? 0) + fh.hours);
      }
    }

    if (input.cloneEntries && !sec.latestVersionId) {
      warnings.push(
        `Section ${sec.sectionName} (${sec.departmentCode}) has no active source timetable version to clone.`,
      );
    }

    for (const cw of sec.capacityWarnings) {
      warnings.push(`${sec.sectionName}: ${cw}`);
    }

    return {
      sourceSectionId: sec.sectionId,
      sourceSectionName: sec.sectionName,
      targetSectionName,
      departmentId: sec.departmentId,
      departmentCode: sec.departmentCode,
      sourceSemesterNumber: sec.semesterNumber,
      targetSemesterNumber,
      studentCount: sec.studentCount,
      advisorName: sec.advisorName,
      batchYear: sec.batchYear,
      sectionAction,
      sourceVersionId: sec.latestVersionId,
      sourceVersionStatus: sec.latestVersionStatus,
      entriesToClone,
      capacityWarnings: sec.capacityWarnings,
    };
  });

  const facultyWorkloadAudit: RolloverFacultyAuditRow[] = input.facultyDirectory
    .map((fac) => {
      const projectedWeeklyHours = facHoursMap.get(fac.facultyId) ?? 0;
      const isOverloaded = projectedWeeklyHours > fac.maxWeeklyHours;
      if (isOverloaded) {
        warnings.push(
          `Faculty overload projected: ${fac.fullName} (${projectedWeeklyHours}h vs ${fac.maxWeeklyHours}h ceiling).`,
        );
      }
      const dutyNote = input.carryOverDutyBalance
        ? fac.activeCoverDuties > 0
          ? `Carries ${fac.activeCoverDuties} cover duty credit${fac.activeCoverDuties === 1 ? '' : 's'}`
          : 'Fresh balance (0 duties)'
        : 'Resets to 0 for new term';

      return {
        facultyId: fac.facultyId,
        employeeCode: fac.employeeCode,
        fullName: fac.fullName,
        departmentCode: fac.departmentCode,
        projectedWeeklyHours,
        maxWeeklyHours: fac.maxWeeklyHours,
        activeCoverDuties: fac.activeCoverDuties,
        isOverloaded,
        dutyNote,
      };
    })
    .sort((a, b) => b.projectedWeeklyHours - a.projectedWeeklyHours || b.activeCoverDuties - a.activeCoverDuties);

  const totalActiveCoverDuties = input.facultyDirectory.reduce(
    (sum, f) => sum + f.activeCoverDuties,
    0,
  );

  return {
    plannedSections,
    facultyWorkloadAudit,
    warnings,
    summary: {
      sectionsToClone: plannedSections.length,
      newSectionsCount: plannedSections.filter((s) => s.sectionAction === 'CREATE_NEW').length,
      existingSectionsCount: plannedSections.filter((s) => s.sectionAction === 'MATCH_EXISTING').length,
      totalEntriesToClone: plannedSections.reduce((sum, s) => sum + s.entriesToClone, 0),
      overloadedFacultyCount: facultyWorkloadAudit.filter((f) => f.isOverloaded).length,
      capacityWarningCount: plannedSections.reduce((sum, s) => sum + s.capacityWarnings.length, 0),
      totalActiveCoverDuties,
    },
  };
}
