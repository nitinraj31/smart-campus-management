import type { DayOfWeek } from './types.ts';

export type WhatIfScenarioType =
  | 'ROOM_OFFLINE'
  | 'FACULTY_CAP_REDUCTION'
  | 'SECTION_GROWTH';

export interface SimSessionItem {
  versionId: number;
  sectionId: number;
  sectionName: string;
  departmentCode: string;
  studentCount: number;
  dayOfWeek: DayOfWeek;
  slotNumber: number;
  durationSlots: number;
  subjectCode: string;
  subjectName: string;
  entryType: string;
  facultyId: number | null;
  facultyName: string;
  classroomId: number | null;
  classroomCode: string;
  laboratoryId: number | null;
  laboratoryCode: string;
}

export interface SimRoomItem {
  id: number;
  code: string;
  name: string;
  capacity: number;
  isLab: boolean;
}

export interface SimFacultyItem {
  id: number;
  fullName: string;
  maxWeeklyHours: number;
  departmentId: number;
}

export interface WhatIfImpactedItem {
  sectionName: string;
  departmentCode: string;
  dayOfWeek: DayOfWeek;
  slotNumber: number;
  durationSlots: number;
  subjectCode: string;
  subjectName: string;
  facultyName: string;
  currentResource: string;
  issue: string;
  suggestedAction: string;
  resolvableLocally: boolean;
}

export interface WhatIfSimulationResult {
  scenarioType: WhatIfScenarioType;
  headline: string;
  severity: 'LOW' | 'MEDIUM' | 'HIGH';
  totalSessionsScanned: number;
  impactedCount: number;
  autoResolvableCount: number;
  criticalUnresolvedCount: number;
  impactedItems: WhatIfImpactedItem[];
}

function slotsOverlap(startA: number, durA: number, startB: number, durB: number): boolean {
  const endA = startA + Math.max(1, durA);
  const endB = startB + Math.max(1, durB);
  return startA < endB && startB < endA;
}

export function simulateWhatIfImpact(params: {
  scenarioType: WhatIfScenarioType;
  sessions: SimSessionItem[];
  classrooms: SimRoomItem[];
  laboratories: SimRoomItem[];
  facultyList: SimFacultyItem[];
  offlineClassroomId?: number;
  offlineLaboratoryId?: number;
  targetFacultyId?: number;
  newMaxWeeklyHours?: number;
  targetSectionId?: number;
  newStudentCount?: number;
}): WhatIfSimulationResult {
  const {
    scenarioType,
    sessions,
    classrooms,
    laboratories,
    facultyList,
    offlineClassroomId,
    offlineLaboratoryId,
    targetFacultyId,
    newMaxWeeklyHours = 12,
    targetSectionId,
    newStudentCount = 70,
  } = params;

  const impactedItems: WhatIfImpactedItem[] = [];

  if (scenarioType === 'ROOM_OFFLINE') {
    const isLabOffline = Boolean(offlineLaboratoryId);
    const targetRoom = isLabOffline
      ? laboratories.find((l) => l.id === offlineLaboratoryId)
      : classrooms.find((c) => c.id === offlineClassroomId);

    const affected = sessions.filter((s) =>
      isLabOffline ? s.laboratoryId === offlineLaboratoryId : s.classroomId === offlineClassroomId,
    );

    const pool = isLabOffline ? laboratories : classrooms;

    for (const s of affected) {
      const candidate = pool.find((r) => {
        if (r.id === targetRoom?.id) return false;
        if (r.capacity < s.studentCount) return false;
        const busy = sessions.some((other) => {
          if (other.dayOfWeek !== s.dayOfWeek) return false;
          const sameRoom = isLabOffline ? other.laboratoryId === r.id : other.classroomId === r.id;
          return sameRoom && slotsOverlap(s.slotNumber, s.durationSlots, other.slotNumber, other.durationSlots);
        });
        return !busy;
      });

      impactedItems.push({
        sectionName: s.sectionName,
        departmentCode: s.departmentCode,
        dayOfWeek: s.dayOfWeek,
        slotNumber: s.slotNumber,
        durationSlots: s.durationSlots,
        subjectCode: s.subjectCode,
        subjectName: s.subjectName,
        facultyName: s.facultyName,
        currentResource: targetRoom?.code ?? 'Selected Facility',
        issue: `${targetRoom?.code ?? 'Facility'} offline at ${s.dayOfWeek} Slot ${s.slotNumber}`,
        suggestedAction: candidate
          ? `Reassign to ${candidate.code} (Cap ${candidate.capacity}, free at ${s.dayOfWeek} S${s.slotNumber})`
          : `No spare ${isLabOffline ? 'laboratory' : 'classroom'} with cap >= ${s.studentCount} at ${s.dayOfWeek} S${s.slotNumber}; reschedule slot`,
        resolvableLocally: Boolean(candidate),
      });
    }

    const autoResolvableCount = impactedItems.filter((i) => i.resolvableLocally).length;
    const criticalUnresolvedCount = impactedItems.length - autoResolvableCount;

    return {
      scenarioType,
      headline: targetRoom
        ? `Taking ${targetRoom.code} offline affects ${impactedItems.length} scheduled session(s)`
        : 'Select a classroom or laboratory to simulate outage impact',
      severity:
        criticalUnresolvedCount > 0 ? 'HIGH' : impactedItems.length > 0 ? 'MEDIUM' : 'LOW',
      totalSessionsScanned: sessions.length,
      impactedCount: impactedItems.length,
      autoResolvableCount,
      criticalUnresolvedCount,
      impactedItems,
    };
  }

  if (scenarioType === 'FACULTY_CAP_REDUCTION') {
    const fac = facultyList.find((f) => f.id === targetFacultyId);
    const facSessions = sessions.filter((s) => s.facultyId === targetFacultyId);
    const currentHours = facSessions.reduce((acc, s) => acc + Math.max(1, s.durationSlots), 0);
    const excessHours = Math.max(0, currentHours - newMaxWeeklyHours);

    if (excessHours > 0) {
      let trimmed = 0;
      const ordered = [...facSessions].sort((a, b) => a.durationSlots - b.durationSlots);
      for (const s of ordered) {
        if (trimmed >= excessHours) break;
        trimmed += Math.max(1, s.durationSlots);
        impactedItems.push({
          sectionName: s.sectionName,
          departmentCode: s.departmentCode,
          dayOfWeek: s.dayOfWeek,
          slotNumber: s.slotNumber,
          durationSlots: s.durationSlots,
          subjectCode: s.subjectCode,
          subjectName: s.subjectName,
          facultyName: fac?.fullName ?? s.facultyName,
          currentResource: s.laboratoryCode || s.classroomCode || 'Assigned',
          issue: `Exceeds simulated ${newMaxWeeklyHours}h cap (current load ${currentHours}h/wk)`,
          suggestedAction: `Reallocate ${s.subjectCode} (${s.durationSlots}h) to backup department faculty via Substitution Engine`,
          resolvableLocally: true,
        });
      }
    }

    return {
      scenarioType,
      headline: fac
        ? `${fac.fullName}: ${currentHours}h/wk vs simulated ${newMaxWeeklyHours}h/wk cap (${excessHours}h excess)`
        : 'Select a faculty member to simulate workload reduction',
      severity: excessHours >= 4 ? 'HIGH' : excessHours > 0 ? 'MEDIUM' : 'LOW',
      totalSessionsScanned: sessions.length,
      impactedCount: impactedItems.length,
      autoResolvableCount: impactedItems.length,
      criticalUnresolvedCount: 0,
      impactedItems,
    };
  }

  // SECTION_GROWTH
  const secSessions = sessions.filter((s) => s.sectionId === targetSectionId);
  const secName = secSessions[0]?.sectionName ?? 'Selected Section';

  for (const s of secSessions) {
    const isLab = Boolean(s.laboratoryId);
    const currentRoom = isLab
      ? laboratories.find((l) => l.id === s.laboratoryId)
      : classrooms.find((c) => c.id === s.classroomId);
    if (!currentRoom || currentRoom.capacity >= newStudentCount) continue;

    const pool = isLab ? laboratories : classrooms;
    const larger = pool.find((r) => {
      if (r.capacity < newStudentCount) return false;
      const busy = sessions.some((other) => {
        if (other.dayOfWeek !== s.dayOfWeek) return false;
        const same = isLab ? other.laboratoryId === r.id : other.classroomId === r.id;
        return same && slotsOverlap(s.slotNumber, s.durationSlots, other.slotNumber, other.durationSlots);
      });
      return !busy;
    });

    impactedItems.push({
      sectionName: s.sectionName,
      departmentCode: s.departmentCode,
      dayOfWeek: s.dayOfWeek,
      slotNumber: s.slotNumber,
      durationSlots: s.durationSlots,
      subjectCode: s.subjectCode,
      subjectName: s.subjectName,
      facultyName: s.facultyName,
      currentResource: `${currentRoom.code} (Cap ${currentRoom.capacity})`,
      issue: `Room ${currentRoom.code} holds ${currentRoom.capacity} < ${newStudentCount} students`,
      suggestedAction: larger
        ? `Upgrade to ${larger.code} (Cap ${larger.capacity})`
        : `No free room with cap >= ${newStudentCount} at ${s.dayOfWeek} S${s.slotNumber}; split lab/batch`,
      resolvableLocally: Boolean(larger),
    });
  }

  const autoResolvableCount = impactedItems.filter((i) => i.resolvableLocally).length;
  const criticalUnresolvedCount = impactedItems.length - autoResolvableCount;

  return {
    scenarioType,
    headline: `${secName} growth to ${newStudentCount} students triggers ${impactedItems.length} room capacity clash(es)`,
    severity: criticalUnresolvedCount > 0 ? 'HIGH' : impactedItems.length > 0 ? 'MEDIUM' : 'LOW',
    totalSessionsScanned: sessions.length,
    impactedCount: impactedItems.length,
    autoResolvableCount,
    criticalUnresolvedCount,
    impactedItems,
  };
}
