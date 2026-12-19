import crypto from 'node:crypto';
import express, { type Request, type Response } from 'express';
import { and, desc, eq, inArray, ne, or } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  academicCalendar,
  academicYears,
  approvalRecords,
  auditLogs,
  classrooms,
  departments,
  faculty,
  facultyAvailability,
  facultyLeaveRequests,
  facultySubjects,
  institutions,
  laboratories,
  notifications,
  roles,
  roomBookings,
  scheduleAdjustments,
  sections,
  semesters,
  students,
  subjects,
  timeSlots,
  timetableEntries,
  timetableSubmissions,
  timetableVersions,
  userRoleAssignments,
  users,
} from '../db/schema.ts';
import { evaluateApprovalTransition, STAGE_LABELS } from '../domain/approvalStateMachine.ts';
import {
  validateImportRows,
  type ExistingImportContext,
  type ImportEntityType,
} from '../domain/bulkImport.ts';
import { computeConflictMatrix } from '../domain/conflictMatrix.ts';
import { buildBalancedLeaveCoveragePlan } from '../domain/facultyLeave.ts';
import { buildIcsCalendar } from '../domain/icsCalendar.ts';
import {
  evaluateLiveRoomAvailability,
  isoDateToWeekday,
  type BookingStatus,
  type RoomDirectoryItem,
  type RoomKind,
} from '../domain/roomFinder.ts';
import {
  buildRoomUtilizationHeatmap,
  selectLatestActiveVersionIds,
} from '../domain/roomUtilizationHeatmap.ts';
import {
  buildRolloverPlan,
  type RolloverSourceSection,
} from '../domain/semesterRollover.ts';
import { solveAndRepairTimetable } from '../domain/solverAssistant.ts';
import {
  findRescheduleSlots,
  rankSubstituteCandidates,
  type AdjustmentType,
} from '../domain/substitutionEngine.ts';
import {
  simulateWhatIfImpact,
  type SimSessionItem,
  type WhatIfScenarioType,
} from '../domain/whatIfSimulator.ts';
import { generateTimetableAlternatives, validateTimetable } from '../domain/schedulerEngine.ts';
import type {
  ApprovalAction,
  DayOfWeek,
  RoleCode,
  ScheduleEntryCandidate,
  TimetableStatus,
} from '../domain/types.ts';
import {
  requireAuth,
  requireRoles,
  signDemoToken,
  type AuthRequest,
} from '../middleware/auth.ts';
import { generateSolverAdvisory } from './geminiSolverService.ts';
import { ensureSeedData } from './seed.ts';
import {
  buildSchedulerContextForSection,
  generateForSection,
  validateEntriesForVersion,
} from './timetableService.ts';

export const apiRouter = express.Router();

apiRouter.use(async (_req, res, next) => {
  try {
    await ensureSeedData();
    next();
  } catch (err) {
    console.error('Database initialization failed:', err);
    res.status(500).json({ error: 'Database unavailable. Please try again shortly.' });
  }
});

async function recordAudit(
  req: AuthRequest,
  action: string,
  entityType: string,
  entityId: string | number,
  details: Record<string, unknown> = {},
) {
  if (!req.authUser) return;
  await db.insert(auditLogs).values({
    actorUserId: req.authUser.id,
    actorEmail: req.authUser.email,
    actorRole: req.authUser.roleCode,
    action,
    entityType,
    entityId: String(entityId),
    details,
    ipAddress: req.ip ?? 'internal',
  });
}

async function notifyRoleRecipients(
  roleCode: RoleCode,
  departmentId: number | null,
  title: string,
  message: string,
  category: string,
  relatedVersionId?: number,
) {
  const rows = await db
    .select({
      userId: userRoleAssignments.userId,
      deptId: userRoleAssignments.departmentId,
    })
    .from(userRoleAssignments)
    .innerJoin(roles, eq(userRoleAssignments.roleId, roles.id))
    .where(eq(roles.code, roleCode));

  const targetUserIds = new Set<number>();
  for (const row of rows) {
    if (departmentId === null || row.deptId === null || row.deptId === departmentId) {
      targetUserIds.add(row.userId);
    }
  }

  for (const uid of targetUserIds) {
    await db.insert(notifications).values({
      recipientUserId: uid,
      title,
      message,
      category,
      relatedVersionId: relatedVersionId ?? null,
      emailDispatched: true,
    });
  }
}

// Public endpoint listing institutional demo personas (names/roles only, no credentials)
apiRouter.get('/auth/demo-accounts', async (_req: Request, res: Response) => {
  try {
    const rows = await db
      .select({
        uid: users.uid,
        email: users.email,
        fullName: users.fullName,
        designation: users.designation,
        roleCode: roles.code,
        roleName: roles.name,
        hierarchyLevel: roles.hierarchyLevel,
        departmentCode: departments.code,
        departmentName: departments.name,
      })
      .from(users)
      .innerJoin(userRoleAssignments, eq(users.id, userRoleAssignments.userId))
      .innerJoin(roles, eq(userRoleAssignments.roleId, roles.id))
      .leftJoin(departments, eq(userRoleAssignments.departmentId, departments.id))
      .where(eq(users.isDemo, true))
      .orderBy(roles.hierarchyLevel);

    res.json({ accounts: rows });
  } catch (err) {
    console.error('Failed to list demo accounts:', err);
    res.status(500).json({ error: 'Unable to load institutional accounts.' });
  }
});

// Institutional preview sign-in (issues server-signed HMAC Bearer token for seeded demo users only)
apiRouter.post('/auth/demo-login', async (req: Request, res: Response) => {
  try {
    const uid = typeof req.body?.uid === 'string' ? req.body.uid.trim() : '';
    if (!uid) {
      res.status(400).json({ error: 'Account identifier is required.' });
      return;
    }

    const found = await db
      .select()
      .from(users)
      .where(and(eq(users.uid, uid), eq(users.isDemo, true), eq(users.isActive, true)))
      .limit(1);

    if (!found[0]) {
      res.status(404).json({ error: 'Institutional account not found.' });
      return;
    }

    const token = signDemoToken(found[0].uid, found[0].email);
    res.json({ token });
  } catch (err) {
    console.error('Demo login failed:', err);
    res.status(500).json({ error: 'Sign-in failed.' });
  }
});

// Verified session context
apiRouter.get('/auth/me', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const u = req.authUser!;
    const [[inst], activeYears, unreadNotifs] = await Promise.all([
      db.select().from(institutions).limit(1),
      db
        .select()
        .from(academicYears)
        .where(eq(academicYears.isActive, true))
        .limit(1),
      db
        .select()
        .from(notifications)
        .where(and(eq(notifications.recipientUserId, u.id), eq(notifications.isRead, false))),
    ]);

    res.json({
      user: u,
      institution: inst ?? null,
      activeAcademicYear: activeYears[0] ?? null,
      unreadNotifications: unreadNotifs.length,
    });
  } catch (err) {
    console.error('Failed to load session:', err);
    res.status(500).json({ error: 'Failed to load user session.' });
  }
});

// Role-tailored Dashboard Summary
apiRouter.get('/dashboard', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const u = req.authUser!;
    const [allDepts, allFac, allSubj, allSecs, allRooms, allLabs, allVersions, allEntries] =
      await Promise.all([
        db.select().from(departments),
        db.select().from(faculty),
        db.select().from(subjects),
        db.select().from(sections),
        db.select().from(classrooms),
        db.select().from(laboratories),
        db.select().from(timetableVersions).orderBy(desc(timetableVersions.updatedAt)),
        db.select().from(timetableEntries),
      ]);

    const deptMap = new Map(allDepts.map((d) => [d.id, d]));
    const secMap = new Map(allSecs.map((s) => [s.id, s]));

    // Cross-department / cross-section conflict scan on latest active version per section
    const latestPerSection = new Map<number, (typeof allVersions)[number]>();
    for (const v of [...allVersions].sort((a, b) => b.versionNumber - a.versionNumber)) {
      if (v.status === 'REJECTED' || v.status === 'SUPERSEDED') continue;
      if (!latestPerSection.has(v.sectionId)) {
        latestPerSection.set(v.sectionId, v);
      }
    }
    const activeVersions = Array.from(latestPerSection.values());
    const activeIds = new Set(activeVersions.map((v) => v.id));
    const verById = new Map(activeVersions.map((v) => [v.id, v]));

    const facSlots = new Map<string, Array<{ versionId: number; sectionName: string; deptCode: string }>>();
    const roomSlots = new Map<string, Array<{ versionId: number; sectionName: string; deptCode: string }>>();
    const labSlots = new Map<string, Array<{ versionId: number; sectionName: string; deptCode: string }>>();

    for (const entry of allEntries) {
      if (!activeIds.has(entry.timetableVersionId)) continue;
      const ver = verById.get(entry.timetableVersionId)!;
      const secName = secMap.get(ver.sectionId)?.name ?? `Sec #${ver.sectionId}`;
      const deptCode = deptMap.get(ver.departmentId)?.code ?? '';

      for (let d = 0; d < (entry.durationSlots || 1); d++) {
        const slot = entry.slotNumber + d;
        if (entry.facultyId) {
          const k = `${entry.facultyId}:${entry.dayOfWeek}:${slot}`;
          const arr = facSlots.get(k) ?? [];
          arr.push({ versionId: ver.id, sectionName: secName, deptCode });
          facSlots.set(k, arr);
        }
        if (entry.classroomId) {
          const k = `${entry.classroomId}:${entry.dayOfWeek}:${slot}`;
          const arr = roomSlots.get(k) ?? [];
          arr.push({ versionId: ver.id, sectionName: secName, deptCode });
          roomSlots.set(k, arr);
        }
        if (entry.laboratoryId) {
          const k = `${entry.laboratoryId}:${entry.dayOfWeek}:${slot}`;
          const arr = labSlots.get(k) ?? [];
          arr.push({ versionId: ver.id, sectionName: secName, deptCode });
          labSlots.set(k, arr);
        }
      }
    }

    const crossConflicts: Array<{ type: string; key: string; sections: string[] }> = [];
    for (const [k, list] of facSlots.entries()) {
      if (list.length > 1) {
        crossConflicts.push({ type: 'Faculty', key: k, sections: list.map((x) => x.sectionName) });
      }
    }
    for (const [k, list] of roomSlots.entries()) {
      if (list.length > 1) {
        crossConflicts.push({ type: 'Classroom', key: k, sections: list.map((x) => x.sectionName) });
      }
    }
    for (const [k, list] of labSlots.entries()) {
      if (list.length > 1) {
        crossConflicts.push({ type: 'Laboratory', key: k, sections: list.map((x) => x.sectionName) });
      }
    }

    const isDeptScoped = u.roleCode === 'DEPT_COORDINATOR' || u.roleCode === 'HOD';
    const scopedVersions = isDeptScoped && u.departmentId
      ? allVersions.filter((v) => v.departmentId === u.departmentId)
      : allVersions;

    const enrichedVersions = scopedVersions.map((v) => ({
      ...v,
      departmentCode: deptMap.get(v.departmentId)?.code ?? '',
      departmentName: deptMap.get(v.departmentId)?.name ?? '',
      sectionName: secMap.get(v.sectionId)?.name ?? '',
    }));

    const deptSummaries = allDepts.map((d) => {
      const dVersions = allVersions.filter((v) => v.departmentId === d.id && v.status !== 'SUPERSEDED');
      const published = dVersions.filter((v) => v.status === 'PUBLISHED').length;
      const inReview = dVersions.filter((v) =>
        ['SUBMITTED_TO_INSTITUTE', 'INSTITUTE_REVIEW', 'FORWARDED_TO_HOD', 'HOD_REVIEW', 'FORWARDED_TO_DEAN', 'DEAN_REVIEW', 'FORWARDED_TO_PRINCIPAL', 'PRINCIPAL_REVIEW', 'APPROVED'].includes(v.status),
      ).length;
      const drafts = dVersions.filter((v) =>
        ['DRAFT', 'RETURNED_FOR_CORRECTION', 'REJECTED'].includes(v.status),
      ).length;
      return {
        id: d.id,
        code: d.code,
        name: d.name,
        headName: d.headName,
        sectionsCount: allSecs.filter((s) => s.departmentId === d.id).length,
        facultyCount: allFac.filter((f) => f.departmentId === d.id).length,
        subjectsCount: allSubj.filter((s) => s.departmentId === d.id).length,
        published,
        inReview,
        drafts,
        avgQuality:
          dVersions.length > 0
            ? Math.round(dVersions.reduce((acc, cur) => acc + cur.qualityScore, 0) / dVersions.length)
            : 0,
      };
    });

    const facWorkloads = allFac
      .filter((f) => (!isDeptScoped || !u.departmentId ? true : f.departmentId === u.departmentId))
      .map((f) => {
        const hrs = allEntries
          .filter((e) => e.facultyId === f.id && activeIds.has(e.timetableVersionId))
          .reduce((acc, e) => acc + (e.durationSlots || 1), 0);
        return {
          id: f.id,
          name: f.fullName,
          designation: f.designation,
          departmentCode: deptMap.get(f.departmentId)?.code ?? '',
          assignedHours: hrs,
          maxWeeklyHours: f.maxWeeklyHours,
          utilizationPct: Math.round((hrs / Math.max(1, f.maxWeeklyHours)) * 100),
        };
      });

    res.json({
      roleCode: u.roleCode,
      metrics: {
        departmentsCount: allDepts.length,
        facultyCount: isDeptScoped && u.departmentId
          ? allFac.filter((f) => f.departmentId === u.departmentId).length
          : allFac.length,
        subjectsCount: isDeptScoped && u.departmentId
          ? allSubj.filter((s) => s.departmentId === u.departmentId).length
          : allSubj.length,
        sectionsCount: isDeptScoped && u.departmentId
          ? allSecs.filter((s) => s.departmentId === u.departmentId).length
          : allSecs.length,
        classroomsCount: allRooms.length,
        laboratoriesCount: allLabs.length,
        sharedResourcesCount:
          allRooms.filter((r) => r.isShared).length + allLabs.filter((l) => l.isShared).length,
        crossDepartmentConflicts: crossConflicts.length,
        publishedCount: allVersions.filter((v) => v.status === 'PUBLISHED').length,
      },
      versions: enrichedVersions,
      deptSummaries,
      facultyWorkloads: facWorkloads,
      crossConflicts,
    });
  } catch (err) {
    console.error('Dashboard load failed:', err);
    res.status(500).json({ error: 'Unable to load dashboard analytics.' });
  }
});

// Master Institutional & Academic Resources
apiRouter.get('/resources', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const u = req.authUser!;
    const [
      [inst],
      allDepts,
      allYears,
      allSems,
      allSecs,
      allFac,
      allSubj,
      allFacSubj,
      allAvail,
      allRooms,
      allLabs,
      allSlots,
      allCalendar,
    ] = await Promise.all([
      db.select().from(institutions).limit(1),
      db.select().from(departments),
      db.select().from(academicYears),
      db.select().from(semesters),
      db.select().from(sections),
      db.select().from(faculty),
      db.select().from(subjects),
      db.select().from(facultySubjects),
      db.select().from(facultyAvailability),
      db.select().from(classrooms),
      db.select().from(laboratories),
      db.select().from(timeSlots),
      db.select().from(academicCalendar),
    ]);

    const isDeptScoped = u.roleCode === 'DEPT_COORDINATOR' || u.roleCode === 'HOD';
    const deptFilter = isDeptScoped && u.departmentId ? u.departmentId : null;

    res.json({
      institution: inst ?? null,
      departments: deptFilter ? allDepts.filter((d) => d.id === deptFilter) : allDepts,
      allDepartments: allDepts,
      academicYears: allYears,
      semesters: deptFilter ? allSems.filter((s) => s.departmentId === deptFilter) : allSems,
      sections: deptFilter ? allSecs.filter((s) => s.departmentId === deptFilter) : allSecs,
      faculty: deptFilter ? allFac.filter((f) => f.departmentId === deptFilter) : allFac,
      allFaculty: allFac,
      subjects: deptFilter ? allSubj.filter((s) => s.departmentId === deptFilter) : allSubj,
      facultySubjects: allFacSubj,
      facultyAvailability: allAvail,
      classrooms: allRooms,
      laboratories: allLabs,
      timeSlots: allSlots.sort((a, b) => a.slotNumber - b.slotNumber),
      academicCalendar: allCalendar,
    });
  } catch (err) {
    console.error('Failed to load institutional resources:', err);
    res.status(500).json({ error: 'Unable to fetch institutional resources.' });
  }
});

// Department CRUD
apiRouter.post(
  '/departments',
  requireAuth,
  requireRoles('INSTITUTE_COORDINATOR', 'ACADEMIC_DEAN', 'PRINCIPAL'),
  async (req: AuthRequest, res: Response) => {
    try {
      const { code, name, building, headName } = req.body ?? {};
      if (!code || !name || !building || !headName) {
        res.status(400).json({ error: 'Code, name, building, and head name are required.' });
        return;
      }
      const [inst] = await db.select().from(institutions).limit(1);
      const [created] = await db
        .insert(departments)
        .values({
          institutionId: inst.id,
          code: String(code).trim().toUpperCase(),
          name: String(name).trim(),
          building: String(building).trim(),
          headName: String(headName).trim(),
        })
        .returning();
      await recordAudit(req, 'DEPARTMENT_CREATED', 'department', created.id, { code: created.code });
      res.status(201).json({ department: created });
    } catch (err) {
      console.error('Department creation failed:', err);
      res.status(500).json({ error: 'Unable to create department. Code may already exist.' });
    }
  },
);

// Academic Year CRUD
apiRouter.post(
  '/academic-years',
  requireAuth,
  requireRoles('INSTITUTE_COORDINATOR', 'ACADEMIC_DEAN', 'PRINCIPAL'),
  async (req: AuthRequest, res: Response) => {
    try {
      const { name, term, startDate, endDate, isActive } = req.body ?? {};
      if (!name || !term || !startDate || !endDate) {
        res.status(400).json({ error: 'Academic year name, term, start date, and end date are required.' });
        return;
      }
      const [inst] = await db.select().from(institutions).limit(1);
      if (isActive) {
        await db.update(academicYears).set({ isActive: false });
      }
      const [created] = await db
        .insert(academicYears)
        .values({
          institutionId: inst.id,
          name: String(name).trim(),
          term: String(term).trim(),
          startDate: String(startDate).trim(),
          endDate: String(endDate).trim(),
          isActive: Boolean(isActive),
        })
        .returning();
      await recordAudit(req, 'ACADEMIC_YEAR_CREATED', 'academic_year', created.id, { name: created.name });
      res.status(201).json({ academicYear: created });
    } catch (err) {
      console.error('Academic year creation failed:', err);
      res.status(500).json({ error: 'Unable to create academic year.' });
    }
  },
);

// Section Creation
apiRouter.post(
  '/sections',
  requireAuth,
  requireRoles('DEPT_COORDINATOR', 'INSTITUTE_COORDINATOR', 'HOD', 'PRINCIPAL'),
  async (req: AuthRequest, res: Response) => {
    try {
      const u = req.authUser!;
      const { departmentId, semesterNumber, name, studentCount, advisorName, batchYear } = req.body ?? {};
      const targetDeptId = Number(departmentId || u.departmentId);
      if ((u.roleCode === 'DEPT_COORDINATOR' || u.roleCode === 'HOD') && targetDeptId !== u.departmentId) {
        res.status(403).json({ error: 'Cannot create sections outside your assigned department.' });
        return;
      }
      if (!targetDeptId || !semesterNumber || !name || !studentCount) {
        res.status(400).json({ error: 'Department, semester, section name, and student count are required.' });
        return;
      }
      const [activeYear] = await db.select().from(academicYears).where(eq(academicYears.isActive, true)).limit(1);
      let [sem] = await db
        .select()
        .from(semesters)
        .where(and(eq(semesters.departmentId, targetDeptId), eq(semesters.number, Number(semesterNumber))))
        .limit(1);

      if (!sem) {
        const [newSem] = await db
          .insert(semesters)
          .values({
            academicYearId: activeYear.id,
            departmentId: targetDeptId,
            number: Number(semesterNumber),
            name: `Semester ${semesterNumber}`,
            isActive: true,
          })
          .returning();
        sem = newSem;
      }

      const [created] = await db
        .insert(sections)
        .values({
          semesterId: sem.id,
          departmentId: targetDeptId,
          name: String(name).trim().toUpperCase(),
          studentCount: Number(studentCount),
          advisorName: String(advisorName || 'Faculty Advisor').trim(),
          batchYear: String(batchYear || '2026').trim(),
        })
        .returning();

      await recordAudit(req, 'SECTION_CREATED', 'section', created.id, { name: created.name });
      res.status(201).json({ section: created, semester: sem });
    } catch (err) {
      console.error('Section creation failed:', err);
      res.status(500).json({ error: 'Unable to create section.' });
    }
  },
);

// Faculty CRUD & Availability
apiRouter.post(
  '/faculty',
  requireAuth,
  requireRoles('DEPT_COORDINATOR', 'INSTITUTE_COORDINATOR', 'HOD', 'PRINCIPAL'),
  async (req: AuthRequest, res: Response) => {
    try {
      const u = req.authUser!;
      const { employeeCode, fullName, email, designation, departmentId, maxWeeklyHours, maxDailyHours, specialization } = req.body ?? {};
      const targetDeptId = Number(departmentId || u.departmentId);
      if ((u.roleCode === 'DEPT_COORDINATOR' || u.roleCode === 'HOD') && targetDeptId !== u.departmentId) {
        res.status(403).json({ error: 'Cannot register faculty outside your department.' });
        return;
      }
      if (!employeeCode || !fullName || !email || !targetDeptId) {
        res.status(400).json({ error: 'Employee code, full name, email, and department are required.' });
        return;
      }
      const [created] = await db
        .insert(faculty)
        .values({
          employeeCode: String(employeeCode).trim().toUpperCase(),
          fullName: String(fullName).trim(),
          email: String(email).trim().toLowerCase(),
          designation: String(designation || 'Assistant Professor').trim(),
          departmentId: targetDeptId,
          maxWeeklyHours: Number(maxWeeklyHours || 16),
          maxDailyHours: Number(maxDailyHours || 4),
          specialization: String(specialization || '').trim(),
        })
        .returning();

      await recordAudit(req, 'FACULTY_ADDED', 'faculty', created.id, { employeeCode: created.employeeCode });
      res.status(201).json({ faculty: created });
    } catch (err) {
      console.error('Faculty creation failed:', err);
      res.status(500).json({ error: 'Unable to create faculty record. Email or employee code may exist.' });
    }
  },
);

apiRouter.post(
  '/faculty/:id/availability',
  requireAuth,
  requireRoles('DEPT_COORDINATOR', 'INSTITUTE_COORDINATOR', 'HOD', 'PRINCIPAL', 'FACULTY'),
  async (req: AuthRequest, res: Response) => {
    try {
      const facultyId = Number(req.params.id);
      const { dayOfWeek, slotNumber, isAvailable, reason } = req.body ?? {};
      if (!facultyId || !dayOfWeek || !slotNumber) {
        res.status(400).json({ error: 'Faculty ID, day of week, and slot number are required.' });
        return;
      }
      const [fac] = await db.select().from(faculty).where(eq(faculty.id, facultyId)).limit(1);
      if (!fac) {
        res.status(404).json({ error: 'Faculty member not found.' });
        return;
      }
      if (
        (req.authUser!.roleCode === 'DEPT_COORDINATOR' || req.authUser!.roleCode === 'HOD') &&
        fac.departmentId !== req.authUser!.departmentId
      ) {
        res.status(403).json({ error: 'Cannot update availability for another department.' });
        return;
      }
      if (req.authUser!.roleCode === 'FACULTY' && req.authUser!.facultyId !== facultyId) {
        res.status(403).json({ error: 'Faculty can only update their own availability.' });
        return;
      }

      const [saved] = await db
        .insert(facultyAvailability)
        .values({
          facultyId,
          dayOfWeek: String(dayOfWeek),
          slotNumber: Number(slotNumber),
          isAvailable: Boolean(isAvailable),
          reason: String(reason || ''),
        })
        .onConflictDoUpdate({
          target: [facultyAvailability.facultyId, facultyAvailability.dayOfWeek, facultyAvailability.slotNumber],
          set: { isAvailable: Boolean(isAvailable), reason: String(reason || '') },
        })
        .returning();

      res.json({ availability: saved });
    } catch (err) {
      console.error('Availability update failed:', err);
      res.status(500).json({ error: 'Unable to update faculty availability.' });
    }
  },
);

// Subject CRUD & Faculty Allocation
apiRouter.post(
  '/subjects',
  requireAuth,
  requireRoles('DEPT_COORDINATOR', 'INSTITUTE_COORDINATOR', 'HOD', 'PRINCIPAL'),
  async (req: AuthRequest, res: Response) => {
    try {
      const u = req.authUser!;
      const {
        departmentId,
        semesterNumber,
        code,
        name,
        category,
        subjectType,
        lectureHoursPerWeek,
        practicalHoursPerWeek,
        practicalBlockDuration,
        credits,
        requiredLabType,
      } = req.body ?? {};
      const targetDeptId = Number(departmentId || u.departmentId);
      if ((u.roleCode === 'DEPT_COORDINATOR' || u.roleCode === 'HOD') && targetDeptId !== u.departmentId) {
        res.status(403).json({ error: 'Cannot create subjects outside your department.' });
        return;
      }
      if (!code || !name || !targetDeptId || !semesterNumber) {
        res.status(400).json({ error: 'Subject code, name, department, and semester are required.' });
        return;
      }
      const [created] = await db
        .insert(subjects)
        .values({
          departmentId: targetDeptId,
          semesterNumber: Number(semesterNumber),
          code: String(code).trim().toUpperCase(),
          name: String(name).trim(),
          category: String(category || 'CORE'),
          subjectType: String(subjectType || 'THEORY'),
          lectureHoursPerWeek: Number(lectureHoursPerWeek ?? 3),
          practicalHoursPerWeek: Number(practicalHoursPerWeek ?? 0),
          practicalBlockDuration: Number(practicalBlockDuration ?? 2),
          credits: Number(credits ?? 3),
          requiredLabType: requiredLabType ? String(requiredLabType) : null,
        })
        .returning();

      await recordAudit(req, 'SUBJECT_CREATED', 'subject', created.id, { code: created.code });
      res.status(201).json({ subject: created });
    } catch (err) {
      console.error('Subject creation failed:', err);
      res.status(500).json({ error: 'Unable to create subject. Code may already exist.' });
    }
  },
);

apiRouter.post(
  '/faculty-subjects',
  requireAuth,
  requireRoles('DEPT_COORDINATOR', 'INSTITUTE_COORDINATOR', 'HOD', 'PRINCIPAL'),
  async (req: AuthRequest, res: Response) => {
    try {
      const { facultyId, subjectId, sectionId } = req.body ?? {};
      if (!facultyId || !subjectId) {
        res.status(400).json({ error: 'Faculty and subject are required.' });
        return;
      }
      const [subj] = await db.select().from(subjects).where(eq(subjects.id, Number(subjectId))).limit(1);
      if (!subj) {
        res.status(404).json({ error: 'Subject not found.' });
        return;
      }
      if (
        (req.authUser!.roleCode === 'DEPT_COORDINATOR' || req.authUser!.roleCode === 'HOD') &&
        subj.departmentId !== req.authUser!.departmentId
      ) {
        res.status(403).json({ error: 'Cannot assign faculty to another department subject.' });
        return;
      }
      const [created] = await db
        .insert(facultySubjects)
        .values({
          facultyId: Number(facultyId),
          subjectId: Number(subjectId),
          sectionId: sectionId ? Number(sectionId) : null,
          isPrimary: true,
        })
        .onConflictDoNothing()
        .returning();
      res.status(201).json({ assignment: created ?? { facultyId, subjectId, sectionId } });
    } catch (err) {
      console.error('Faculty-subject allocation failed:', err);
      res.status(500).json({ error: 'Unable to assign faculty to subject.' });
    }
  },
);

// Classrooms & Laboratories CRUD
apiRouter.post(
  '/classrooms',
  requireAuth,
  requireRoles('DEPT_COORDINATOR', 'INSTITUTE_COORDINATOR', 'PRINCIPAL'),
  async (req: AuthRequest, res: Response) => {
    try {
      const { roomNumber, building, floor, capacity, roomType, departmentId, isShared } = req.body ?? {};
      if (!roomNumber || !building || !capacity) {
        res.status(400).json({ error: 'Room number, building, and capacity are required.' });
        return;
      }
      const [inst] = await db.select().from(institutions).limit(1);
      const [created] = await db
        .insert(classrooms)
        .values({
          institutionId: inst.id,
          departmentId: isShared ? null : departmentId ? Number(departmentId) : req.authUser!.departmentId,
          roomNumber: String(roomNumber).trim().toUpperCase(),
          building: String(building).trim(),
          floor: Number(floor || 1),
          capacity: Number(capacity),
          roomType: String(roomType || 'LECTURE_HALL'),
          hasProjector: true,
          isShared: Boolean(isShared),
        })
        .returning();
      await recordAudit(req, 'CLASSROOM_CREATED', 'classroom', created.id, { roomNumber: created.roomNumber });
      res.status(201).json({ classroom: created });
    } catch (err) {
      console.error('Classroom creation failed:', err);
      res.status(500).json({ error: 'Unable to create classroom.' });
    }
  },
);

apiRouter.post(
  '/laboratories',
  requireAuth,
  requireRoles('DEPT_COORDINATOR', 'INSTITUTE_COORDINATOR', 'PRINCIPAL'),
  async (req: AuthRequest, res: Response) => {
    try {
      const { labCode, name, building, capacity, labType, departmentId, isShared, equipmentSummary } = req.body ?? {};
      if (!labCode || !name || !building || !capacity) {
        res.status(400).json({ error: 'Lab code, name, building, and capacity are required.' });
        return;
      }
      const [inst] = await db.select().from(institutions).limit(1);
      const [created] = await db
        .insert(laboratories)
        .values({
          institutionId: inst.id,
          departmentId: isShared ? null : departmentId ? Number(departmentId) : req.authUser!.departmentId,
          labCode: String(labCode).trim().toUpperCase(),
          name: String(name).trim(),
          building: String(building).trim(),
          capacity: Number(capacity),
          labType: String(labType || 'COMPUTING'),
          equipmentSummary: String(equipmentSummary || ''),
          isShared: Boolean(isShared),
        })
        .returning();
      await recordAudit(req, 'LAB_CREATED', 'laboratory', created.id, { labCode: created.labCode });
      res.status(201).json({ laboratory: created });
    } catch (err) {
      console.error('Lab creation failed:', err);
      res.status(500).json({ error: 'Unable to create laboratory.' });
    }
  },
);

// Academic Calendar Event Creation
apiRouter.post(
  '/academic-calendar',
  requireAuth,
  requireRoles('INSTITUTE_COORDINATOR', 'ACADEMIC_DEAN', 'PRINCIPAL'),
  async (req: AuthRequest, res: Response) => {
    try {
      const { title, eventType, eventDate, dayOfWeek, slotNumber, affectsAllDepartments, departmentId, description } =
        req.body ?? {};
      if (!title || !eventType || !eventDate) {
        res.status(400).json({ error: 'Event title, type, and date are required.' });
        return;
      }
      const [activeYear] = await db.select().from(academicYears).where(eq(academicYears.isActive, true)).limit(1);
      const [created] = await db
        .insert(academicCalendar)
        .values({
          academicYearId: activeYear.id,
          title: String(title).trim(),
          eventType: String(eventType),
          eventDate: String(eventDate),
          dayOfWeek: dayOfWeek ? String(dayOfWeek) : null,
          slotNumber: slotNumber ? Number(slotNumber) : null,
          affectsAllDepartments: affectsAllDepartments !== false,
          departmentId: departmentId ? Number(departmentId) : null,
          description: String(description || ''),
        })
        .returning();
      res.status(201).json({ event: created });
    } catch (err) {
      console.error('Calendar event creation failed:', err);
      res.status(500).json({ error: 'Unable to create calendar event.' });
    }
  },
);

// Timetable Listing & Detail
apiRouter.get('/timetables', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const u = req.authUser!;
    const [allVersions, allDepts, allSecs, allYears, allUsers, allRecordRefs] = await Promise.all([
      db.select().from(timetableVersions).orderBy(desc(timetableVersions.updatedAt)),
      db.select().from(departments),
      db.select().from(sections),
      db.select().from(academicYears),
      db.select().from(users),
      db.select({ timetableVersionId: approvalRecords.timetableVersionId }).from(approvalRecords),
    ]);

    const deptMap = new Map(allDepts.map((d) => [d.id, d]));
    const secMap = new Map(allSecs.map((s) => [s.id, s]));
    const yearMap = new Map(allYears.map((y) => [y.id, y]));
    const userMap = new Map(allUsers.map((x) => [x.id, x]));
    const signOffCountMap = new Map<number, number>();
    for (const r of allRecordRefs) {
      signOffCountMap.set(r.timetableVersionId, (signOffCountMap.get(r.timetableVersionId) ?? 0) + 1);
    }

    let visible = allVersions;
    if (u.roleCode === 'DEPT_COORDINATOR' || u.roleCode === 'HOD') {
      visible = visible.filter((v) => v.departmentId === u.departmentId);
    } else if (u.roleCode === 'FACULTY' || u.roleCode === 'STUDENT') {
      visible = visible.filter((v) => v.status === 'PUBLISHED');
    }

    res.json({
      timetables: visible.map((v) => ({
        ...v,
        departmentCode: deptMap.get(v.departmentId)?.code ?? '',
        departmentName: deptMap.get(v.departmentId)?.name ?? '',
        sectionName: secMap.get(v.sectionId)?.name ?? '',
        academicYearName: yearMap.get(v.academicYearId)?.name ?? '',
        createdByName: userMap.get(v.createdById)?.fullName ?? '',
        signOffCount: signOffCountMap.get(v.id) ?? 0,
      })),
    });
  } catch (err) {
    console.error('Failed to list timetables:', err);
    res.status(500).json({ error: 'Unable to fetch timetables.' });
  }
});

apiRouter.get('/timetables/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const u = req.authUser!;
    const versionId = Number(req.params.id);
    const [version] = await db
      .select()
      .from(timetableVersions)
      .where(eq(timetableVersions.id, versionId))
      .limit(1);

    if (!version) {
      res.status(404).json({ error: 'Timetable version not found.' });
      return;
    }

    if ((u.roleCode === 'DEPT_COORDINATOR' || u.roleCode === 'HOD') && version.departmentId !== u.departmentId) {
      res.status(403).json({ error: 'Access restricted to your assigned department.' });
      return;
    }
    if ((u.roleCode === 'FACULTY' || u.roleCode === 'STUDENT') && version.status !== 'PUBLISHED') {
      res.status(403).json({ error: 'Unpublished timetable versions are restricted.' });
      return;
    }

    const [
      entries,
      allDepts,
      [sec],
      [year],
      allSubj,
      allFac,
      allRooms,
      allLabs,
      allUsers,
      allRoles,
      allAssignments,
      records,
      siblings,
      validation,
      schedulerCtx,
    ] = await Promise.all([
      db.select().from(timetableEntries).where(eq(timetableEntries.timetableVersionId, versionId)),
      db.select().from(departments),
      db.select().from(sections).where(eq(sections.id, version.sectionId)).limit(1),
      db.select().from(academicYears).where(eq(academicYears.id, version.academicYearId)).limit(1),
      db.select().from(subjects),
      db.select().from(faculty),
      db.select().from(classrooms),
      db.select().from(laboratories),
      db.select().from(users),
      db.select().from(roles),
      db.select().from(userRoleAssignments),
      db
        .select()
        .from(approvalRecords)
        .where(eq(approvalRecords.timetableVersionId, versionId))
        .orderBy(approvalRecords.createdAt),
      db
        .select()
        .from(timetableVersions)
        .where(eq(timetableVersions.sectionId, version.sectionId))
        .orderBy(desc(timetableVersions.versionNumber)),
      validateEntriesForVersion(versionId),
      buildSchedulerContextForSection(version.sectionId, versionId),
    ]);

    const deptMap = new Map(allDepts.map((d) => [d.id, d]));
    const dept = deptMap.get(version.departmentId);
    const subjMap = new Map(allSubj.map((s) => [s.id, s]));
    const facMap = new Map(allFac.map((f) => [f.id, f]));
    const roomMap = new Map(allRooms.map((r) => [r.id, r]));
    const labMap = new Map(allLabs.map((l) => [l.id, l]));
    const userMap = new Map(allUsers.map((usr) => [usr.id, usr]));
    const roleMap = new Map(allRoles.map((r) => [r.id, r]));

    const stageAuthorities: Record<
      string,
      Array<{
        fullName: string;
        email: string;
        designation: string;
        departmentCode: string | null;
      }>
    > = {
      DEPARTMENT_COORDINATOR: [],
      INSTITUTE_COORDINATOR: [],
      HOD: [],
      ACADEMIC_DEAN: [],
      PRINCIPAL: [],
    };

    const roleToStage: Record<string, string> = {
      DEPT_COORDINATOR: 'DEPARTMENT_COORDINATOR',
      INSTITUTE_COORDINATOR: 'INSTITUTE_COORDINATOR',
      HOD: 'HOD',
      ACADEMIC_DEAN: 'ACADEMIC_DEAN',
      PRINCIPAL: 'PRINCIPAL',
    };

    for (const assignment of allAssignments) {
      const role = roleMap.get(assignment.roleId);
      const usr = userMap.get(assignment.userId);
      if (!role || !usr || !usr.isActive) continue;
      const stageKey = roleToStage[role.code];
      if (!stageKey) continue;

      if (role.code === 'DEPT_COORDINATOR' || role.code === 'HOD') {
        if (assignment.departmentId !== version.departmentId) continue;
      }

      const list = stageAuthorities[stageKey];
      if (!list.some((existing) => existing.email === usr.email)) {
        list.push({
          fullName: usr.fullName,
          email: usr.email,
          designation: usr.designation,
          departmentCode: assignment.departmentId
            ? deptMap.get(assignment.departmentId)?.code ?? null
            : null,
        });
      }
    }

    if (stageAuthorities.HOD.length === 0 && dept?.headName) {
      stageAuthorities.HOD.push({
        fullName: dept.headName,
        email: `hod.${dept.code.toLowerCase()}@niet.edu`,
        designation: `Head of Department (${dept.code})`,
        departmentCode: dept.code,
      });
    }

    if (stageAuthorities.DEPARTMENT_COORDINATOR.length === 0) {
      const creator = userMap.get(version.createdById);
      if (creator) {
        stageAuthorities.DEPARTMENT_COORDINATOR.push({
          fullName: creator.fullName,
          email: creator.email,
          designation: creator.designation,
          departmentCode: dept?.code ?? null,
        });
      }
    }

    res.json({
      version: {
        ...version,
        departmentCode: dept?.code ?? '',
        departmentName: dept?.name ?? '',
        sectionName: sec?.name ?? '',
        studentCount: sec?.studentCount ?? 0,
        academicYearName: year?.name ?? '',
        createdByName: userMap.get(version.createdById)?.fullName ?? '',
        signOffCount: records.length,
      },
      entries: entries.map((e) => ({
        ...e,
        subjectCode: e.subjectId ? subjMap.get(e.subjectId)?.code ?? '' : 'EVENT',
        subjectName: e.subjectId ? subjMap.get(e.subjectId)?.name ?? '' : e.notes || 'Fixed Event',
        subjectCategory: e.subjectId ? subjMap.get(e.subjectId)?.category ?? 'CORE' : 'FIXED',
        facultyName: e.facultyId ? facMap.get(e.facultyId)?.fullName ?? '' : '',
        classroomCode: e.classroomId ? roomMap.get(e.classroomId)?.roomNumber ?? '' : '',
        laboratoryCode: e.laboratoryId ? labMap.get(e.laboratoryId)?.labCode ?? '' : '',
      })),
      validation,
      approvalRecords: records.map((r) => ({
        ...r,
        stageLabel: STAGE_LABELS[r.stage as keyof typeof STAGE_LABELS] ?? r.stage,
        actorName: userMap.get(r.actorUserId)?.fullName ?? 'System',
        actorEmail: userMap.get(r.actorUserId)?.email ?? '',
      })),
      stageAuthorities,
      versionHistory: siblings,
      crossSectionOccupancy: {
        externalBusyFaculty: schedulerCtx.facultyAssignments.flatMap((fa) =>
          fa.externalBusySlots.map((b) => ({
            resourceId: fa.facultyId,
            dayOfWeek: b.dayOfWeek,
            slotNumber: b.slotNumber,
            source: b.source,
          })),
        ),
        externalBusyRooms: schedulerCtx.classrooms.flatMap((r) =>
          r.externalBusySlots.map((b) => ({
            resourceId: r.id,
            dayOfWeek: b.dayOfWeek,
            slotNumber: b.slotNumber,
            source: b.source,
          })),
        ),
        externalBusyLabs: schedulerCtx.laboratories.flatMap((l) =>
          l.externalBusySlots.map((b) => ({
            resourceId: l.id,
            dayOfWeek: b.dayOfWeek,
            slotNumber: b.slotNumber,
            source: b.source,
          })),
        ),
        facultyUnavailableSlots: schedulerCtx.facultyAssignments.flatMap((fa) =>
          fa.unavailableSlots.map((u) => ({
            facultyId: fa.facultyId,
            dayOfWeek: u.dayOfWeek,
            slotNumber: u.slotNumber,
          })),
        ),
      },
    });
  } catch (err) {
    console.error('Failed to fetch timetable detail:', err);
    res.status(500).json({ error: 'Unable to load timetable details.' });
  }
});

// AI Constraint-Based Timetable Generation
apiRouter.post(
  '/timetables/generate',
  requireAuth,
  requireRoles('DEPT_COORDINATOR', 'INSTITUTE_COORDINATOR', 'PRINCIPAL'),
  async (req: AuthRequest, res: Response) => {
    try {
      const sectionId = Number(req.body?.sectionId);
      const excludeVersionId = req.body?.excludeVersionId ? Number(req.body.excludeVersionId) : undefined;
      if (!sectionId) {
        res.status(400).json({ error: 'Section ID is required for timetable generation.' });
        return;
      }
      const [sec] = await db.select().from(sections).where(eq(sections.id, sectionId)).limit(1);
      if (!sec) {
        res.status(404).json({ error: 'Section not found.' });
        return;
      }
      if (req.authUser!.roleCode === 'DEPT_COORDINATOR' && sec.departmentId !== req.authUser!.departmentId) {
        res.status(403).json({ error: 'Department Coordinators can only generate timetables for their assigned department.' });
        return;
      }

      const generated = await generateForSection(sectionId, excludeVersionId);
      await recordAudit(req, 'AI_TIMETABLE_GENERATED', 'section', sectionId, {
        sectionName: sec.name,
        alternativesCount: generated.alternatives.length,
        bestScore: generated.alternatives[0]?.validation.qualityScore ?? 0,
      });

      res.json(generated);
    } catch (err) {
      console.error('AI timetable generation failed:', err);
      res.status(500).json({ error: 'Failed to generate constraint-based timetable.' });
    }
  },
);

// Persist generated alternative into a draft timetable version
apiRouter.post(
  '/timetables/apply-generated',
  requireAuth,
  requireRoles('DEPT_COORDINATOR', 'INSTITUTE_COORDINATOR', 'PRINCIPAL'),
  async (req: AuthRequest, res: Response) => {
    try {
      const { sectionId, targetVersionId, title, entries } = req.body ?? {};
      const secId = Number(sectionId);
      if (!secId || !Array.isArray(entries)) {
        res.status(400).json({ error: 'Section ID and generated entries are required.' });
        return;
      }

      const [sec] = await db.select().from(sections).where(eq(sections.id, secId)).limit(1);
      if (!sec) {
        res.status(404).json({ error: 'Section not found.' });
        return;
      }
      if (req.authUser!.roleCode === 'DEPT_COORDINATOR' && sec.departmentId !== req.authUser!.departmentId) {
        res.status(403).json({ error: 'Access restricted to your assigned department.' });
        return;
      }

      const [sem] = await db.select().from(semesters).where(eq(semesters.id, sec.semesterId)).limit(1);
      const { alternatives, context } = await generateForSection(secId, targetVersionId ? Number(targetVersionId) : undefined);
      void alternatives;
      const { validateTimetable } = await import('../domain/schedulerEngine.ts');
      const validation = validateTimetable(entries as ScheduleEntryCandidate[], context);

      const savedVersionId = await db.transaction(async (tx) => {
        let verId: number;
        if (targetVersionId) {
          const [existing] = await tx
            .select()
            .from(timetableVersions)
            .where(eq(timetableVersions.id, Number(targetVersionId)))
            .limit(1);
          if (!existing) throw new Error('Target version not found.');
          if (!['DRAFT', 'RETURNED_FOR_CORRECTION', 'REJECTED'].includes(existing.status)) {
            throw new Error('Approved or in-review versions cannot be overwritten. Create a new version instead.');
          }
          verId = existing.id;
          await tx
            .update(timetableVersions)
            .set({
              qualityScore: validation.qualityScore,
              conflictCount: validation.hardConflicts.length,
              hardConstraintsPassed: validation.valid,
              softScoreBreakdown: validation.breakdown as unknown as Record<string, number>,
              updatedAt: new Date(),
            })
            .where(eq(timetableVersions.id, verId));
          await tx.delete(timetableEntries).where(eq(timetableEntries.timetableVersionId, verId));
        } else {
          const prev = await tx
            .select()
            .from(timetableVersions)
            .where(eq(timetableVersions.sectionId, secId));
          const nextNum = prev.reduce((m, x) => Math.max(m, x.versionNumber), 0) + 1;

          const [created] = await tx
            .insert(timetableVersions)
            .values({
              academicYearId: sem.academicYearId,
              departmentId: sec.departmentId,
              sectionId: secId,
              versionNumber: nextNum,
              title: String(title || `${sec.name} · v${nextNum}`),
              status: 'DRAFT',
              qualityScore: validation.qualityScore,
              conflictCount: validation.hardConflicts.length,
              hardConstraintsPassed: validation.valid,
              softScoreBreakdown: validation.breakdown as unknown as Record<string, number>,
              createdById: req.authUser!.id,
            })
            .returning();
          verId = created.id;
        }

        if (entries.length > 0) {
          await tx.insert(timetableEntries).values(
            entries.map((e: ScheduleEntryCandidate) => ({
              timetableVersionId: verId,
              dayOfWeek: e.dayOfWeek,
              slotNumber: Number(e.slotNumber),
              durationSlots: Number(e.durationSlots || 1),
              subjectId: e.subjectId ? Number(e.subjectId) : null,
              facultyId: e.facultyId ? Number(e.facultyId) : null,
              classroomId: e.classroomId ? Number(e.classroomId) : null,
              laboratoryId: e.laboratoryId ? Number(e.laboratoryId) : null,
              entryType: e.entryType,
              isLocked: Boolean(e.isLocked),
              notes: String(e.notes || ''),
            })),
          );
        }
        return verId;
      });

      await recordAudit(req, 'TIMETABLE_DRAFT_SAVED', 'timetable_version', savedVersionId, {
        sectionName: sec.name,
        qualityScore: validation.qualityScore,
      });

      res.json({ versionId: savedVersionId, validation });
    } catch (err) {
      console.error('Failed to save generated timetable:', err);
      const msg = err instanceof Error ? err.message : 'Unable to save generated timetable.';
      res.status(400).json({ error: msg });
    }
  },
);

// Manual Timetable Entry Update + Real-time Conflict Revalidation
apiRouter.put(
  '/timetables/:id/entries',
  requireAuth,
  requireRoles('DEPT_COORDINATOR', 'INSTITUTE_COORDINATOR', 'PRINCIPAL'),
  async (req: AuthRequest, res: Response) => {
    try {
      const versionId = Number(req.params.id);
      const entries = req.body?.entries;
      if (!Array.isArray(entries)) {
        res.status(400).json({ error: 'Entries array is required.' });
        return;
      }

      const [version] = await db
        .select()
        .from(timetableVersions)
        .where(eq(timetableVersions.id, versionId))
        .limit(1);
      if (!version) {
        res.status(404).json({ error: 'Timetable version not found.' });
        return;
      }
      if (req.authUser!.roleCode === 'DEPT_COORDINATOR' && version.departmentId !== req.authUser!.departmentId) {
        res.status(403).json({ error: 'Access restricted to your assigned department.' });
        return;
      }
      if (!['DRAFT', 'RETURNED_FOR_CORRECTION', 'REJECTED'].includes(version.status)) {
        res.status(400).json({
          error: `Timetable in status ${version.status} is locked. Create a new version to make modifications.`,
        });
        return;
      }

      const validation = await validateEntriesForVersion(versionId, entries as ScheduleEntryCandidate[]);

      await db.transaction(async (tx) => {
        await tx.delete(timetableEntries).where(eq(timetableEntries.timetableVersionId, versionId));
        if (entries.length > 0) {
          await tx.insert(timetableEntries).values(
            entries.map((e: ScheduleEntryCandidate) => ({
              timetableVersionId: versionId,
              dayOfWeek: e.dayOfWeek,
              slotNumber: Number(e.slotNumber),
              durationSlots: Number(e.durationSlots || 1),
              subjectId: e.subjectId ? Number(e.subjectId) : null,
              facultyId: e.facultyId ? Number(e.facultyId) : null,
              classroomId: e.classroomId ? Number(e.classroomId) : null,
              laboratoryId: e.laboratoryId ? Number(e.laboratoryId) : null,
              entryType: e.entryType || 'THEORY',
              isLocked: Boolean(e.isLocked),
              notes: String(e.notes || ''),
            })),
          );
        }
        await tx
          .update(timetableVersions)
          .set({
            qualityScore: validation.qualityScore,
            conflictCount: validation.hardConflicts.length,
            hardConstraintsPassed: validation.valid,
            softScoreBreakdown: validation.breakdown as unknown as Record<string, number>,
            updatedAt: new Date(),
          })
          .where(eq(timetableVersions.id, versionId));
      });

      await recordAudit(req, 'TIMETABLE_MANUALLY_EDITED', 'timetable_version', versionId, {
        hardConflicts: validation.hardConflicts.length,
        qualityScore: validation.qualityScore,
      });

      res.json({ validation });
    } catch (err) {
      console.error('Manual timetable save failed:', err);
      res.status(500).json({ error: 'Unable to save timetable edits.' });
    }
  },
);

// AI-Powered Constraint Solver Assistant (Heuristic Repair + Gemini Advisory)
apiRouter.post(
  '/timetables/:id/solver-assist',
  requireAuth,
  requireRoles('DEPT_COORDINATOR', 'INSTITUTE_COORDINATOR', 'PRINCIPAL'),
  async (req: AuthRequest, res: Response) => {
    try {
      const versionId = Number(req.params.id);
      const [version] = await db
        .select()
        .from(timetableVersions)
        .where(eq(timetableVersions.id, versionId))
        .limit(1);

      if (!version) {
        res.status(404).json({ error: 'Timetable version not found.' });
        return;
      }

      if (
        req.authUser!.roleCode === 'DEPT_COORDINATOR' &&
        version.departmentId !== req.authUser!.departmentId
      ) {
        res.status(403).json({ error: 'Access restricted to your assigned department.' });
        return;
      }

      const [ctx, allSubj, allFac, allRooms, allLabs] = await Promise.all([
        buildSchedulerContextForSection(version.sectionId, versionId),
        db.select().from(subjects),
        db.select().from(faculty),
        db.select().from(classrooms),
        db.select().from(laboratories),
      ]);

      const subjMap = new Map(allSubj.map((s) => [s.id, s]));
      const facMap = new Map(allFac.map((f) => [f.id, f]));
      const roomMap = new Map(allRooms.map((r) => [r.id, r]));
      const labMap = new Map(allLabs.map((l) => [l.id, l]));

      let sourceEntries: ScheduleEntryCandidate[];
      if (Array.isArray(req.body?.entries)) {
        sourceEntries = req.body.entries.map((e: ScheduleEntryCandidate) => ({
          dayOfWeek: e.dayOfWeek,
          slotNumber: Number(e.slotNumber),
          durationSlots: Number(e.durationSlots || 1),
          subjectId: e.subjectId ? Number(e.subjectId) : null,
          subjectCode: e.subjectId ? subjMap.get(Number(e.subjectId))?.code : e.subjectCode ?? 'EVENT',
          subjectName: e.subjectId
            ? subjMap.get(Number(e.subjectId))?.name
            : e.subjectName ?? e.notes ?? 'Fixed Event',
          facultyId: e.facultyId ? Number(e.facultyId) : null,
          facultyName: e.facultyId ? facMap.get(Number(e.facultyId))?.fullName : e.facultyName ?? '',
          classroomId: e.classroomId ? Number(e.classroomId) : null,
          classroomCode: e.classroomId ? roomMap.get(Number(e.classroomId))?.roomNumber : undefined,
          laboratoryId: e.laboratoryId ? Number(e.laboratoryId) : null,
          laboratoryCode: e.laboratoryId ? labMap.get(Number(e.laboratoryId))?.labCode : undefined,
          entryType: e.entryType || 'THEORY',
          isLocked: Boolean(e.isLocked),
          notes: String(e.notes || ''),
        }));
      } else {
        const dbEntries = await db
          .select()
          .from(timetableEntries)
          .where(eq(timetableEntries.timetableVersionId, versionId));
        sourceEntries = dbEntries.map((e) => ({
          dayOfWeek: e.dayOfWeek as DayOfWeek,
          slotNumber: e.slotNumber,
          durationSlots: e.durationSlots,
          subjectId: e.subjectId,
          subjectCode: e.subjectId ? subjMap.get(e.subjectId)?.code ?? '' : 'EVENT',
          subjectName: e.subjectId ? subjMap.get(e.subjectId)?.name ?? '' : e.notes || 'Fixed Event',
          facultyId: e.facultyId,
          facultyName: e.facultyId ? facMap.get(e.facultyId)?.fullName ?? '' : '',
          classroomId: e.classroomId,
          classroomCode: e.classroomId ? roomMap.get(e.classroomId)?.roomNumber : undefined,
          laboratoryId: e.laboratoryId,
          laboratoryCode: e.laboratoryId ? labMap.get(e.laboratoryId)?.labCode : undefined,
          entryType: e.entryType as ScheduleEntryCandidate['entryType'],
          isLocked: e.isLocked,
          notes: e.notes,
        }));
      }

      const mode = String(req.body?.mode || 'full') as 'heuristic' | 'advisory' | 'full';
      const solverResult = solveAndRepairTimetable(sourceEntries, ctx);
      const enrichedEntries = solverResult.resolvedEntries.map((e) => ({
        ...e,
        subjectCode: e.subjectId ? subjMap.get(e.subjectId)?.code ?? e.subjectCode ?? '' : 'EVENT',
        subjectName: e.subjectId
          ? subjMap.get(e.subjectId)?.name ?? e.subjectName ?? ''
          : e.notes || 'Fixed Event',
        subjectCategory: e.subjectId
          ? subjMap.get(e.subjectId)?.category ?? 'CORE'
          : 'FIXED',
        facultyName: e.facultyId ? facMap.get(e.facultyId)?.fullName ?? e.facultyName ?? '' : '',
        classroomCode: e.classroomId ? roomMap.get(e.classroomId)?.roomNumber ?? e.classroomCode ?? '' : '',
        laboratoryCode: e.laboratoryId ? labMap.get(e.laboratoryId)?.labCode ?? e.laboratoryCode ?? '' : '',
        sectionName: ctx.sectionName,
      }));

      if (mode === 'heuristic') {
        await recordAudit(req, 'AI_SOLVER_ASSISTANT_RUN', 'timetable_version', versionId, {
          sectionName: ctx.sectionName,
          beforeHardConflicts: solverResult.stats.beforeHardConflicts,
          afterHardConflicts: solverResult.stats.afterHardConflicts,
          repairsProposed: solverResult.repairActions.length,
        });
        res.json({
          ...solverResult,
          resolvedEntries: enrichedEntries,
          aiAdvisory: null,
        });
        return;
      }

      const aiAdvisory = await generateSolverAdvisory(
        ctx.sectionName,
        ctx.studentCount,
        solverResult,
      );

      if (mode === 'advisory') {
        res.json({ aiAdvisory });
        return;
      }

      await recordAudit(req, 'AI_SOLVER_ASSISTANT_RUN', 'timetable_version', versionId, {
        sectionName: ctx.sectionName,
        beforeHardConflicts: solverResult.stats.beforeHardConflicts,
        afterHardConflicts: solverResult.stats.afterHardConflicts,
        repairsProposed: solverResult.repairActions.length,
        geminiAvailable: aiAdvisory.available,
      });

      res.json({
        ...solverResult,
        resolvedEntries: enrichedEntries,
        aiAdvisory,
      });
    } catch (err) {
      console.error('Constraint solver assistant failed:', err);
      res.status(500).json({ error: 'Unable to run constraint optimization solver.' });
    }
  },
);

// Create a New Revision Version from an existing version (e.g. modifying an APPROVED/PUBLISHED timetable)
apiRouter.post(
  '/timetables/:id/new-version',
  requireAuth,
  requireRoles('DEPT_COORDINATOR', 'INSTITUTE_COORDINATOR', 'PRINCIPAL'),
  async (req: AuthRequest, res: Response) => {
    try {
      const sourceId = Number(req.params.id);
      const [src] = await db
        .select()
        .from(timetableVersions)
        .where(eq(timetableVersions.id, sourceId))
        .limit(1);
      if (!src) {
        res.status(404).json({ error: 'Source timetable version not found.' });
        return;
      }
      if (req.authUser!.roleCode === 'DEPT_COORDINATOR' && src.departmentId !== req.authUser!.departmentId) {
        res.status(403).json({ error: 'Access restricted to your assigned department.' });
        return;
      }

      const newVer = await db.transaction(async (tx) => {
        const siblings = await tx
          .select()
          .from(timetableVersions)
          .where(eq(timetableVersions.sectionId, src.sectionId));
        const nextNum = siblings.reduce((m, s) => Math.max(m, s.versionNumber), 0) + 1;

        const [created] = await tx
          .insert(timetableVersions)
          .values({
            academicYearId: src.academicYearId,
            departmentId: src.departmentId,
            sectionId: src.sectionId,
            versionNumber: nextNum,
            title: `${src.title.replace(/\s*·\s*v\d+$/i, '')} · v${nextNum}`,
            status: 'DRAFT',
            qualityScore: src.qualityScore,
            conflictCount: src.conflictCount,
            hardConstraintsPassed: src.hardConstraintsPassed,
            softScoreBreakdown: src.softScoreBreakdown,
            parentVersionId: src.id,
            createdById: req.authUser!.id,
          })
          .returning();

        const srcEntries = await tx
          .select()
          .from(timetableEntries)
          .where(eq(timetableEntries.timetableVersionId, src.id));
        if (srcEntries.length > 0) {
          await tx.insert(timetableEntries).values(
            srcEntries.map((e) => ({
              timetableVersionId: created.id,
              dayOfWeek: e.dayOfWeek,
              slotNumber: e.slotNumber,
              durationSlots: e.durationSlots,
              subjectId: e.subjectId,
              facultyId: e.facultyId,
              classroomId: e.classroomId,
              laboratoryId: e.laboratoryId,
              entryType: e.entryType,
              isLocked: e.isLocked,
              notes: e.notes,
            })),
          );
        }
        return created;
      });

      await recordAudit(req, 'TIMETABLE_VERSION_CLONED', 'timetable_version', newVer.id, {
        parentVersionId: src.id,
        versionNumber: newVer.versionNumber,
      });

      res.status(201).json({ version: newVer });
    } catch (err) {
      console.error('Version cloning failed:', err);
      res.status(500).json({ error: 'Unable to create new timetable version.' });
    }
  },
);

// Five-Level Sequential Approval Transition Endpoint (Transaction-Safe)
apiRouter.post('/timetables/:id/transition', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const u = req.authUser!;
    const versionId = Number(req.params.id);
    const action = String(req.body?.action || '') as ApprovalAction;
    const remarks = String(req.body?.remarks || '').trim();

    const [version] = await db
      .select()
      .from(timetableVersions)
      .where(eq(timetableVersions.id, versionId))
      .limit(1);

    if (!version) {
      res.status(404).json({ error: 'Timetable version not found.' });
      return;
    }

    // Re-run real conflict validation before submission or forward/approval
    const validation = await validateEntriesForVersion(versionId);

    const evaluation = evaluateApprovalTransition({
      currentStatus: version.status as TimetableStatus,
      action,
      actorRole: u.roleCode,
      actorDepartmentId: u.departmentId,
      targetDepartmentId: version.departmentId,
      remarks,
      hardConstraintsPassed: validation.valid,
      conflictCount: validation.hardConflicts.length,
    });

    if (!evaluation.allowed || !evaluation.nextStatus || !evaluation.nextStage) {
      res.status(403).json({ error: evaluation.reason || 'Transition not permitted.' });
      return;
    }

    const nextStatus = evaluation.nextStatus;
    const nextStage = evaluation.nextStage;

    await db.transaction(async (tx) => {
      // If publishing a new version for a section, supersede any previously PUBLISHED versions for that section
      if (nextStatus === 'PUBLISHED') {
        await tx
          .update(timetableVersions)
          .set({ status: 'SUPERSEDED', updatedAt: new Date() })
          .where(
            and(
              eq(timetableVersions.sectionId, version.sectionId),
              eq(timetableVersions.status, 'PUBLISHED'),
              ne(timetableVersions.id, versionId),
            ),
          );
      }

      await tx
        .update(timetableVersions)
        .set({
          status: nextStatus,
          qualityScore: validation.qualityScore,
          conflictCount: validation.hardConflicts.length,
          hardConstraintsPassed: validation.valid,
          publishedById: nextStatus === 'PUBLISHED' ? u.id : version.publishedById,
          publishedAt: nextStatus === 'PUBLISHED' ? new Date() : version.publishedAt,
          updatedAt: new Date(),
        })
        .where(eq(timetableVersions.id, versionId));

      let [sub] = await tx
        .select()
        .from(timetableSubmissions)
        .where(eq(timetableSubmissions.timetableVersionId, versionId))
        .limit(1);

      if (!sub) {
        const [createdSub] = await tx
          .insert(timetableSubmissions)
          .values({
            timetableVersionId: versionId,
            submittedById: u.id,
            currentStage: nextStage,
            status: nextStatus,
            summaryNotes: remarks || `Submitted with quality score ${validation.qualityScore}/100`,
          })
          .returning();
        sub = createdSub;
      } else {
        await tx
          .update(timetableSubmissions)
          .set({
            currentStage: nextStage,
            status: nextStatus,
            updatedAt: new Date(),
          })
          .where(eq(timetableSubmissions.id, sub.id));
      }

      const sigHash = crypto
        .createHash('sha256')
        .update(`${versionId}:${u.id}:${u.roleCode}:${action}:${Date.now()}`)
        .digest('hex')
        .slice(0, 24);

      await tx.insert(approvalRecords).values({
        submissionId: sub.id,
        timetableVersionId: versionId,
        stage: nextStage === 'PUBLISHED' ? 'PUBLISHED' : u.roleCode === 'DEPT_COORDINATOR' ? 'DEPARTMENT_COORDINATOR' : u.roleCode === 'INSTITUTE_COORDINATOR' ? 'INSTITUTE_COORDINATOR' : u.roleCode === 'HOD' ? 'HOD' : u.roleCode === 'ACADEMIC_DEAN' ? 'ACADEMIC_DEAN' : 'PRINCIPAL',
        actorUserId: u.id,
        actorRoleCode: u.roleCode,
        action,
        remarks: remarks || `${action.replace(/_/g, ' ')} verified`,
        digitalSignatureHash: sigHash,
      });
    });

    // Workflow notifications
    if (nextStatus === 'SUBMITTED_TO_INSTITUTE') {
      await notifyRoleRecipients(
        'INSTITUTE_COORDINATOR',
        null,
        `New Timetable Submission: ${version.title}`,
        `${u.fullName} submitted ${version.title} for institutional review.`,
        'APPROVAL',
        versionId,
      );
    } else if (nextStatus === 'FORWARDED_TO_HOD') {
      await notifyRoleRecipients(
        'HOD',
        version.departmentId,
        `HOD Verification Required: ${version.title}`,
        `Institute Coordinator verified ${version.title} and forwarded it for HOD approval.`,
        'APPROVAL',
        versionId,
      );
    } else if (nextStatus === 'FORWARDED_TO_DEAN') {
      await notifyRoleRecipients(
        'ACADEMIC_DEAN',
        null,
        `Academic Compliance Review: ${version.title}`,
        `HOD approved ${version.title} and forwarded it to the Academic Dean.`,
        'APPROVAL',
        versionId,
      );
    } else if (nextStatus === 'FORWARDED_TO_PRINCIPAL') {
      await notifyRoleRecipients(
        'PRINCIPAL',
        null,
        `Final Authorization Pending: ${version.title}`,
        `Academic Dean recommended ${version.title} for Principal sign-off.`,
        'APPROVAL',
        versionId,
      );
    } else if (nextStatus === 'RETURNED_FOR_CORRECTION' || nextStatus === 'REJECTED') {
      await notifyRoleRecipients(
        'DEPT_COORDINATOR',
        version.departmentId,
        `${nextStatus === 'REJECTED' ? 'Rejected' : 'Correction Requested'}: ${version.title}`,
        `${u.fullName}: ${remarks}`,
        nextStatus === 'REJECTED' ? 'REJECTION' : 'CORRECTION',
        versionId,
      );
    } else if (nextStatus === 'PUBLISHED') {
      await notifyRoleRecipients(
        'DEPT_COORDINATOR',
        version.departmentId,
        `Published: ${version.title}`,
        `Principal authorized and published ${version.title}.`,
        'PUBLICATION',
        versionId,
      );
      await notifyRoleRecipients(
        'FACULTY',
        version.departmentId,
        `Schedule Published: ${version.title}`,
        `Your official timetable is now live on the Faculty Portal.`,
        'PUBLICATION',
        versionId,
      );
      await notifyRoleRecipients(
        'STUDENT',
        version.departmentId,
        `Class Timetable Published: ${version.title}`,
        `Your section timetable has been published by the Principal.`,
        'PUBLICATION',
        versionId,
      );
    }

    await recordAudit(req, `APPROVAL_${action}`, 'timetable_version', versionId, {
      fromStatus: version.status,
      toStatus: nextStatus,
      remarks,
    });

    res.json({ status: nextStatus, stage: nextStage });
  } catch (err) {
    console.error('Approval transition failed:', err);
    res.status(500).json({ error: 'Unable to process approval transition.' });
  }
});

// Multi-perspective Timetable Grid Explorer (Dept / Semester / Section / Faculty / Classroom / Lab)
apiRouter.get('/views/grid', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const u = req.authUser!;
    const mode = String(req.query.mode || 'SECTION'); // SECTION | FACULTY | CLASSROOM | LABORATORY | DEPARTMENT | SEMESTER
    const targetId = Number(req.query.targetId || 0);
    const publishedOnly =
      req.query.publishedOnly === 'true' || u.roleCode === 'FACULTY' || u.roleCode === 'STUDENT';

    const allVersions = await db.select().from(timetableVersions);
    const allSecs = await db.select().from(sections);
    const allSems = await db.select().from(semesters);
    const allDepts = await db.select().from(departments);
    const allSubj = await db.select().from(subjects);
    const allFac = await db.select().from(faculty);
    const allRooms = await db.select().from(classrooms);
    const allLabs = await db.select().from(laboratories);
    const allSlots = await db.select().from(timeSlots);

    const secMap = new Map(allSecs.map((s) => [s.id, s]));
    const semMap = new Map(allSems.map((s) => [s.id, s]));
    const deptMap = new Map(allDepts.map((d) => [d.id, d]));
    const subjMap = new Map(allSubj.map((s) => [s.id, s]));
    const facMap = new Map(allFac.map((f) => [f.id, f]));
    const roomMap = new Map(allRooms.map((r) => [r.id, r]));
    const labMap = new Map(allLabs.map((l) => [l.id, l]));

    // Pick latest non-superseded, non-rejected version per section (or published only)
    const latestPerSection = new Map<number, typeof allVersions[number]>();
    for (const v of allVersions.sort((a, b) => b.versionNumber - a.versionNumber)) {
      if (publishedOnly && v.status !== 'PUBLISHED') continue;
      if (!publishedOnly && (v.status === 'SUPERSEDED' || v.status === 'REJECTED')) continue;
      if ((u.roleCode === 'DEPT_COORDINATOR' || u.roleCode === 'HOD') && v.departmentId !== u.departmentId) {
        continue;
      }
      if (!latestPerSection.has(v.sectionId)) {
        latestPerSection.set(v.sectionId, v);
      }
    }

    const activeVers = Array.from(latestPerSection.values());
    const verIds = activeVers.map((v) => v.id);
    const verMap = new Map(activeVers.map((v) => [v.id, v]));

    const entries =
      verIds.length > 0
        ? await db
            .select()
            .from(timetableEntries)
            .where(inArray(timetableEntries.timetableVersionId, verIds))
        : [];

    const filtered = entries.filter((e) => {
      const v = verMap.get(e.timetableVersionId);
      if (!v) return false;
      if (mode === 'SECTION') return !targetId || v.sectionId === targetId;
      if (mode === 'DEPARTMENT') return !targetId || v.departmentId === targetId;
      if (mode === 'SEMESTER') {
        const sec = secMap.get(v.sectionId);
        const sem = sec ? semMap.get(sec.semesterId) : undefined;
        return !targetId || sem?.number === targetId;
      }
      if (mode === 'FACULTY') return !targetId || e.facultyId === targetId;
      if (mode === 'CLASSROOM') return !targetId || e.classroomId === targetId;
      if (mode === 'LABORATORY') return !targetId || e.laboratoryId === targetId;
      return true;
    });

    res.json({
      timeSlots: allSlots.sort((a, b) => a.slotNumber - b.slotNumber),
      entries: filtered.map((e) => {
        const v = verMap.get(e.timetableVersionId)!;
        return {
          ...e,
          versionId: v.id,
          versionStatus: v.status,
          sectionName: secMap.get(v.sectionId)?.name ?? '',
          departmentCode: deptMap.get(v.departmentId)?.code ?? '',
          subjectCode: e.subjectId ? subjMap.get(e.subjectId)?.code ?? '' : 'EVENT',
          subjectName: e.subjectId ? subjMap.get(e.subjectId)?.name ?? '' : e.notes || 'Fixed Event',
          facultyName: e.facultyId ? facMap.get(e.facultyId)?.fullName ?? '' : '',
          classroomCode: e.classroomId ? roomMap.get(e.classroomId)?.roomNumber ?? '' : '',
          laboratoryCode: e.laboratoryId ? labMap.get(e.laboratoryId)?.labCode ?? '' : '',
        };
      }),
    });
  } catch (err) {
    console.error('Grid view query failed:', err);
    res.status(500).json({ error: 'Unable to load timetable grid view.' });
  }
});

// Real-Time Institutional Conflict Matrix (Faculty Double-Booking & Room/Lab Overlaps)
apiRouter.get(
  '/conflicts/matrix',
  requireAuth,
  requireRoles('DEPT_COORDINATOR', 'INSTITUTE_COORDINATOR', 'HOD', 'ACADEMIC_DEAN', 'PRINCIPAL'),
  async (req: AuthRequest, res: Response) => {
    try {
      const scope = String(req.query.scope || 'LATEST_ACTIVE'); // LATEST_ACTIVE | PUBLISHED_ONLY
      const departmentFilterId = req.query.departmentId ? Number(req.query.departmentId) : 0;

      const [
        [inst],
        allDepts,
        allSecs,
        allSubj,
        allFac,
        allRooms,
        allLabs,
        allSlots,
        allVersions,
      ] = await Promise.all([
        db.select().from(institutions).limit(1),
        db.select().from(departments),
        db.select().from(sections),
        db.select().from(subjects),
        db.select().from(faculty),
        db.select().from(classrooms),
        db.select().from(laboratories),
        db.select().from(timeSlots),
        db.select().from(timetableVersions),
      ]);

      const deptMap = new Map(allDepts.map((d) => [d.id, d]));
      const secMap = new Map(allSecs.map((s) => [s.id, s]));
      const subjMap = new Map(allSubj.map((s) => [s.id, s]));
      const facMap = new Map(allFac.map((f) => [f.id, f]));
      const roomMap = new Map(allRooms.map((r) => [r.id, r]));
      const labMap = new Map(allLabs.map((l) => [l.id, l]));

      const latestPerSection = new Map<number, (typeof allVersions)[number]>();
      for (const v of [...allVersions].sort((a, b) => b.versionNumber - a.versionNumber)) {
        if (scope === 'PUBLISHED_ONLY') {
          if (v.status !== 'PUBLISHED') continue;
        } else {
          if (v.status === 'SUPERSEDED' || v.status === 'REJECTED') continue;
        }
        if (!latestPerSection.has(v.sectionId)) {
          latestPerSection.set(v.sectionId, v);
        }
      }

      const scannedVersions = Array.from(latestPerSection.values());
      const verIds = scannedVersions.map((v) => v.id);
      const verMap = new Map(scannedVersions.map((v) => [v.id, v]));

      const rawEntries =
        verIds.length > 0
          ? await db
              .select()
              .from(timetableEntries)
              .where(inArray(timetableEntries.timetableVersionId, verIds))
          : [];

      const matrixEntries = rawEntries.map((e) => {
        const v = verMap.get(e.timetableVersionId)!;
        const dept = deptMap.get(v.departmentId);
        const sec = secMap.get(v.sectionId);
        const subj = e.subjectId ? subjMap.get(e.subjectId) : undefined;
        const fac = e.facultyId ? facMap.get(e.facultyId) : undefined;
        const room = e.classroomId ? roomMap.get(e.classroomId) : undefined;
        const lab = e.laboratoryId ? labMap.get(e.laboratoryId) : undefined;

        return {
          id: e.id,
          versionId: v.id,
          versionTitle: v.title,
          versionNumber: v.versionNumber,
          versionStatus: v.status as TimetableStatus,
          departmentId: v.departmentId,
          departmentCode: dept?.code ?? '',
          departmentName: dept?.name ?? '',
          sectionId: v.sectionId,
          sectionName: sec?.name ?? '',
          dayOfWeek: e.dayOfWeek as DayOfWeek,
          slotNumber: e.slotNumber,
          durationSlots: e.durationSlots || 1,
          entryType: e.entryType,
          subjectCode: subj?.code ?? 'EVENT',
          subjectName: subj?.name ?? (e.notes || 'Fixed Event'),
          facultyId: e.facultyId ?? null,
          facultyName: fac?.fullName ?? '',
          classroomId: e.classroomId ?? null,
          classroomCode: room?.roomNumber ?? '',
          laboratoryId: e.laboratoryId ?? null,
          laboratoryCode: lab?.labCode ?? '',
        };
      });

      const workingDays = ((inst?.workingDays as DayOfWeek[]) ?? ['MON', 'TUE', 'WED', 'THU', 'FRI']).filter(
        (d) => d !== 'SAT',
      );

      const matrix = computeConflictMatrix({
        workingDays: workingDays.length > 0 ? workingDays : ['MON', 'TUE', 'WED', 'THU', 'FRI'],
        timeSlots: allSlots.sort((a, b) => a.slotNumber - b.slotNumber),
        entries: matrixEntries,
        facultyList: allFac.map((f) => ({
          id: f.id,
          employeeCode: f.employeeCode,
          fullName: f.fullName,
          departmentCode: deptMap.get(f.departmentId)?.code ?? '',
        })),
        classroomsList: allRooms.map((r) => ({
          id: r.id,
          roomNumber: r.roomNumber,
          building: r.building,
          departmentCode: r.departmentId ? deptMap.get(r.departmentId)?.code ?? '' : 'Shared',
          isShared: r.isShared,
        })),
        laboratoriesList: allLabs.map((l) => ({
          id: l.id,
          labCode: l.labCode,
          name: l.name,
          departmentCode: l.departmentId ? deptMap.get(l.departmentId)?.code ?? '' : 'Shared',
          isShared: l.isShared,
        })),
        sectionsScanned: new Set(scannedVersions.map((v) => v.sectionId)).size,
        versionsScanned: scannedVersions.length,
      });

      // Optional department filter applied cleanly on returned violations while keeping global occupancy truth
      const filteredViolations = departmentFilterId
        ? matrix.violations.filter((v) =>
            v.allocations.some((a) => a.departmentId === departmentFilterId),
          )
        : matrix.violations;

      res.json({
        scannedAt: new Date().toISOString(),
        scope,
        departments: allDepts.map((d) => ({ id: d.id, code: d.code, name: d.name })),
        ...matrix,
        violations: filteredViolations,
      });
    } catch (err) {
      console.error('Conflict matrix scan failed:', err);
      res.status(500).json({ error: 'Unable to compute institutional conflict matrix.' });
    }
  },
);

// Dedicated Student & Faculty Published-Only Portals
apiRouter.get('/portal/student', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const u = req.authUser!;
    const allSecs = await db.select().from(sections);
    const requestedSectionId = Number(req.query.sectionId || u.studentSectionId || allSecs[0]?.id || 0);

    const [published] = await db
      .select()
      .from(timetableVersions)
      .where(
        and(
          eq(timetableVersions.sectionId, requestedSectionId),
          eq(timetableVersions.status, 'PUBLISHED'),
        ),
      )
      .orderBy(desc(timetableVersions.versionNumber))
      .limit(1);

    const allSlots = await db.select().from(timeSlots);
    const [sec] = await db.select().from(sections).where(eq(sections.id, requestedSectionId)).limit(1);
    const [dept] = sec
      ? await db.select().from(departments).where(eq(departments.id, sec.departmentId)).limit(1)
      : [];

    if (!published) {
      res.json({
        published: null,
        section: sec ?? null,
        department: dept ?? null,
        timeSlots: allSlots.sort((a, b) => a.slotNumber - b.slotNumber),
        entries: [],
        activeAdjustments: [],
        availableSections: allSecs,
      });
      return;
    }

    const [entries, allSubj, allFac, allRooms, allLabs, approvedAdjs] = await Promise.all([
      db.select().from(timetableEntries).where(eq(timetableEntries.timetableVersionId, published.id)),
      db.select().from(subjects),
      db.select().from(faculty),
      db.select().from(classrooms),
      db.select().from(laboratories),
      db
        .select()
        .from(scheduleAdjustments)
        .where(
          and(
            eq(scheduleAdjustments.sectionId, requestedSectionId),
            eq(scheduleAdjustments.status, 'APPROVED'),
          ),
        )
        .orderBy(desc(scheduleAdjustments.effectiveDate)),
    ]);

    const subjMap = new Map(allSubj.map((s) => [s.id, s]));
    const facMap = new Map(allFac.map((f) => [f.id, f]));
    const roomMap = new Map(allRooms.map((r) => [r.id, r]));
    const labMap = new Map(allLabs.map((l) => [l.id, l]));

    res.json({
      published,
      section: sec ?? null,
      department: dept ?? null,
      timeSlots: allSlots.sort((a, b) => a.slotNumber - b.slotNumber),
      availableSections: allSecs,
      entries: entries.map((e) => ({
        ...e,
        subjectCode: e.subjectId ? subjMap.get(e.subjectId)?.code ?? '' : 'EVENT',
        subjectName: e.subjectId ? subjMap.get(e.subjectId)?.name ?? '' : e.notes || 'Fixed Event',
        facultyName: e.facultyId ? facMap.get(e.facultyId)?.fullName ?? '' : '',
        classroomCode: e.classroomId ? roomMap.get(e.classroomId)?.roomNumber ?? '' : '',
        laboratoryCode: e.laboratoryId ? labMap.get(e.laboratoryId)?.labCode ?? '' : '',
      })),
      activeAdjustments: approvedAdjs.map((a) => ({
        ...a,
        subjectCode: a.subjectId ? subjMap.get(a.subjectId)?.code ?? '' : '',
        subjectName: a.subjectId ? subjMap.get(a.subjectId)?.name ?? '' : '',
        originalFacultyName: a.originalFacultyId ? facMap.get(a.originalFacultyId)?.fullName ?? '' : '',
        replacementFacultyName: a.replacementFacultyId ? facMap.get(a.replacementFacultyId)?.fullName ?? null : null,
        targetRoomLabel: a.targetLaboratoryId
          ? labMap.get(a.targetLaboratoryId)?.labCode ?? ''
          : a.targetClassroomId
            ? roomMap.get(a.targetClassroomId)?.roomNumber ?? ''
            : '',
      })),
    });
  } catch (err) {
    console.error('Student portal load failed:', err);
    res.status(500).json({ error: 'Unable to load published student timetable.' });
  }
});

apiRouter.get('/portal/student/ics', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const u = req.authUser!;
    const allSecs = await db.select().from(sections);
    const requestedSectionId = Number(req.query.sectionId || u.studentSectionId || allSecs[0]?.id || 0);
    const [published] = await db
      .select()
      .from(timetableVersions)
      .where(and(eq(timetableVersions.sectionId, requestedSectionId), eq(timetableVersions.status, 'PUBLISHED')))
      .orderBy(desc(timetableVersions.versionNumber))
      .limit(1);

    if (!published) {
      res.status(404).json({ error: 'No published timetable found for this section.' });
      return;
    }

    const [sec, entries, allSlots, allSubj, allFac, allRooms, allLabs, approvedAdjs] = await Promise.all([
      db.select().from(sections).where(eq(sections.id, requestedSectionId)).limit(1),
      db.select().from(timetableEntries).where(eq(timetableEntries.timetableVersionId, published.id)),
      db.select().from(timeSlots),
      db.select().from(subjects),
      db.select().from(faculty),
      db.select().from(classrooms),
      db.select().from(laboratories),
      db
        .select()
        .from(scheduleAdjustments)
        .where(and(eq(scheduleAdjustments.sectionId, requestedSectionId), eq(scheduleAdjustments.status, 'APPROVED'))),
    ]);

    const secName = sec[0]?.name ?? 'Section';
    const subjMap = new Map(allSubj.map((s) => [s.id, s]));
    const facMap = new Map(allFac.map((f) => [f.id, f]));
    const roomMap = new Map(allRooms.map((r) => [r.id, r]));
    const labMap = new Map(allLabs.map((l) => [l.id, l]));

    const content = buildIcsCalendar({
      calendarTitle: `${secName} · SmartTime AI Schedule`,
      timeSlots: allSlots,
      entries: entries.map((e) => ({
        dayOfWeek: e.dayOfWeek as DayOfWeek,
        slotNumber: e.slotNumber,
        durationSlots: e.durationSlots,
        subjectCode: e.subjectId ? subjMap.get(e.subjectId)?.code ?? '' : 'EVENT',
        subjectName: e.subjectId ? subjMap.get(e.subjectId)?.name ?? '' : e.notes || 'Fixed Event',
        facultyName: e.facultyId ? facMap.get(e.facultyId)?.fullName ?? '' : '',
        sectionName: secName,
        classroomCode: e.classroomId ? roomMap.get(e.classroomId)?.roomNumber ?? '' : '',
        laboratoryCode: e.laboratoryId ? labMap.get(e.laboratoryId)?.labCode ?? '' : '',
        entryType: e.entryType,
      })),
      adjustments: approvedAdjs.map((a) => ({
        id: a.id,
        adjustmentType: a.adjustmentType,
        effectiveDate: a.effectiveDate,
        originalDay: a.originalDay,
        originalSlot: a.originalSlot,
        targetDay: a.targetDay,
        targetSlot: a.targetSlot,
        durationSlots: a.durationSlots,
        subjectCode: a.subjectId ? subjMap.get(a.subjectId)?.code ?? '' : 'SESSION',
        subjectName: a.subjectId ? subjMap.get(a.subjectId)?.name ?? '' : 'Academic Session',
        sectionName: secName,
        originalFacultyName: a.originalFacultyId ? facMap.get(a.originalFacultyId)?.fullName ?? '' : '',
        replacementFacultyName: a.replacementFacultyId ? facMap.get(a.replacementFacultyId)?.fullName ?? null : null,
        roomLabel: a.targetLaboratoryId
          ? labMap.get(a.targetLaboratoryId)?.labCode ?? ''
          : a.targetClassroomId
            ? roomMap.get(a.targetClassroomId)?.roomNumber ?? ''
            : 'Campus',
        reason: a.reason,
      })),
    });

    res.json({
      filename: `${secName.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_timetable.ics`,
      content,
    });
  } catch (err) {
    console.error('Student ICS generation failed:', err);
    res.status(500).json({ error: 'Unable to generate ICS calendar feed.' });
  }
});

apiRouter.get('/portal/faculty', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const u = req.authUser!;
    const allFac = await db.select().from(faculty);
    const requestedFacultyId = Number(req.query.facultyId || u.facultyId || allFac[0]?.id || 0);
    const [facRecord] = allFac.filter((f) => f.id === requestedFacultyId);

    const publishedVersions = await db
      .select()
      .from(timetableVersions)
      .where(eq(timetableVersions.status, 'PUBLISHED'));
    const pubIds = publishedVersions.map((v) => v.id);
    const verMap = new Map(publishedVersions.map((v) => [v.id, v]));

    const entries =
      pubIds.length > 0 && requestedFacultyId
        ? await db
            .select()
            .from(timetableEntries)
            .where(
              and(
                inArray(timetableEntries.timetableVersionId, pubIds),
                eq(timetableEntries.facultyId, requestedFacultyId),
              ),
            )
        : [];

    const [allSecs, allSubj, allRooms, allLabs, allSlots, approvedAdjs] = await Promise.all([
      db.select().from(sections),
      db.select().from(subjects),
      db.select().from(classrooms),
      db.select().from(laboratories),
      db.select().from(timeSlots),
      requestedFacultyId
        ? db
            .select()
            .from(scheduleAdjustments)
            .where(
              and(
                eq(scheduleAdjustments.status, 'APPROVED'),
                or(
                  eq(scheduleAdjustments.originalFacultyId, requestedFacultyId),
                  eq(scheduleAdjustments.replacementFacultyId, requestedFacultyId),
                ),
              ),
            )
            .orderBy(desc(scheduleAdjustments.effectiveDate))
        : Promise.resolve([]),
    ]);

    const secMap = new Map(allSecs.map((s) => [s.id, s]));
    const subjMap = new Map(allSubj.map((s) => [s.id, s]));
    const facMap = new Map(allFac.map((f) => [f.id, f]));
    const roomMap = new Map(allRooms.map((r) => [r.id, r]));
    const labMap = new Map(allLabs.map((l) => [l.id, l]));

    res.json({
      facultyMember: facRecord ?? null,
      allFaculty: allFac,
      timeSlots: allSlots.sort((a, b) => a.slotNumber - b.slotNumber),
      entries: entries.map((e) => {
        const ver = verMap.get(e.timetableVersionId);
        return {
          ...e,
          sectionName: ver ? secMap.get(ver.sectionId)?.name ?? '' : '',
          subjectCode: e.subjectId ? subjMap.get(e.subjectId)?.code ?? '' : '',
          subjectName: e.subjectId ? subjMap.get(e.subjectId)?.name ?? '' : '',
          classroomCode: e.classroomId ? roomMap.get(e.classroomId)?.roomNumber ?? '' : '',
          laboratoryCode: e.laboratoryId ? labMap.get(e.laboratoryId)?.labCode ?? '' : '',
        };
      }),
      activeAdjustments: approvedAdjs.map((a) => ({
        ...a,
        sectionName: secMap.get(a.sectionId)?.name ?? '',
        subjectCode: a.subjectId ? subjMap.get(a.subjectId)?.code ?? '' : '',
        subjectName: a.subjectId ? subjMap.get(a.subjectId)?.name ?? '' : '',
        originalFacultyName: a.originalFacultyId ? facMap.get(a.originalFacultyId)?.fullName ?? '' : '',
        replacementFacultyName: a.replacementFacultyId ? facMap.get(a.replacementFacultyId)?.fullName ?? null : null,
        targetRoomLabel: a.targetLaboratoryId
          ? labMap.get(a.targetLaboratoryId)?.labCode ?? ''
          : a.targetClassroomId
            ? roomMap.get(a.targetClassroomId)?.roomNumber ?? ''
            : '',
      })),
    });
  } catch (err) {
    console.error('Faculty portal load failed:', err);
    res.status(500).json({ error: 'Unable to load faculty schedule.' });
  }
});

apiRouter.get('/portal/faculty/ics', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const u = req.authUser!;
    const allFac = await db.select().from(faculty);
    const requestedFacultyId = Number(req.query.facultyId || u.facultyId || allFac[0]?.id || 0);
    const facRecord = allFac.find((f) => f.id === requestedFacultyId);
    if (!facRecord) {
      res.status(404).json({ error: 'Faculty member not found.' });
      return;
    }

    const publishedVersions = await db
      .select()
      .from(timetableVersions)
      .where(eq(timetableVersions.status, 'PUBLISHED'));
    const pubIds = publishedVersions.map((v) => v.id);
    const verMap = new Map(publishedVersions.map((v) => [v.id, v]));

    const entries =
      pubIds.length > 0
        ? await db
            .select()
            .from(timetableEntries)
            .where(
              and(
                inArray(timetableEntries.timetableVersionId, pubIds),
                eq(timetableEntries.facultyId, requestedFacultyId),
              ),
            )
        : [];

    const [allSecs, allSubj, allRooms, allLabs, allSlots, approvedAdjs] = await Promise.all([
      db.select().from(sections),
      db.select().from(subjects),
      db.select().from(classrooms),
      db.select().from(laboratories),
      db.select().from(timeSlots),
      db
        .select()
        .from(scheduleAdjustments)
        .where(
          and(
            eq(scheduleAdjustments.status, 'APPROVED'),
            or(
              eq(scheduleAdjustments.originalFacultyId, requestedFacultyId),
              eq(scheduleAdjustments.replacementFacultyId, requestedFacultyId),
            ),
          ),
        ),
    ]);

    const secMap = new Map(allSecs.map((s) => [s.id, s]));
    const subjMap = new Map(allSubj.map((s) => [s.id, s]));
    const facMap = new Map(allFac.map((f) => [f.id, f]));
    const roomMap = new Map(allRooms.map((r) => [r.id, r]));
    const labMap = new Map(allLabs.map((l) => [l.id, l]));

    const content = buildIcsCalendar({
      calendarTitle: `${facRecord.fullName} · SmartTime AI Teaching Schedule`,
      timeSlots: allSlots,
      entries: entries.map((e) => {
        const ver = verMap.get(e.timetableVersionId);
        return {
          dayOfWeek: e.dayOfWeek as DayOfWeek,
          slotNumber: e.slotNumber,
          durationSlots: e.durationSlots,
          subjectCode: e.subjectId ? subjMap.get(e.subjectId)?.code ?? '' : '',
          subjectName: e.subjectId ? subjMap.get(e.subjectId)?.name ?? '' : '',
          facultyName: facRecord.fullName,
          sectionName: ver ? secMap.get(ver.sectionId)?.name ?? '' : '',
          classroomCode: e.classroomId ? roomMap.get(e.classroomId)?.roomNumber ?? '' : '',
          laboratoryCode: e.laboratoryId ? labMap.get(e.laboratoryId)?.labCode ?? '' : '',
          entryType: e.entryType,
        };
      }),
      adjustments: approvedAdjs.map((a) => ({
        id: a.id,
        adjustmentType: a.adjustmentType,
        effectiveDate: a.effectiveDate,
        originalDay: a.originalDay,
        originalSlot: a.originalSlot,
        targetDay: a.targetDay,
        targetSlot: a.targetSlot,
        durationSlots: a.durationSlots,
        subjectCode: a.subjectId ? subjMap.get(a.subjectId)?.code ?? '' : 'SESSION',
        subjectName: a.subjectId ? subjMap.get(a.subjectId)?.name ?? '' : 'Academic Session',
        sectionName: secMap.get(a.sectionId)?.name ?? '',
        originalFacultyName: a.originalFacultyId ? facMap.get(a.originalFacultyId)?.fullName ?? '' : '',
        replacementFacultyName: a.replacementFacultyId ? facMap.get(a.replacementFacultyId)?.fullName ?? null : null,
        roomLabel: a.targetLaboratoryId
          ? labMap.get(a.targetLaboratoryId)?.labCode ?? ''
          : a.targetClassroomId
            ? roomMap.get(a.targetClassroomId)?.roomNumber ?? ''
            : 'Campus',
        reason: a.reason,
      })),
    });

    res.json({
      filename: `${facRecord.employeeCode.toLowerCase()}_teaching_schedule.ics`,
      content,
    });
  } catch (err) {
    console.error('Faculty ICS generation failed:', err);
    res.status(500).json({ error: 'Unable to generate ICS calendar feed.' });
  }
});

// Reports & Analytics Endpoint (Real PostgreSQL Aggregations)
apiRouter.get('/reports/analytics', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const u = req.authUser!;
    const [allDepts, allFac, allRooms, allLabs, allSubj, allVersions, allEntries, allSlots, allSecs] =
      await Promise.all([
        db.select().from(departments),
        db.select().from(faculty),
        db.select().from(classrooms),
        db.select().from(laboratories),
        db.select().from(subjects),
        db.select().from(timetableVersions),
        db.select().from(timetableEntries),
        db.select().from(timeSlots),
        db.select().from(sections),
      ]);

    const teachingSlotCount = allSlots.filter((s) => !s.isBreak).length * 5; // 5 core working days
    const activeVersions = allVersions.filter(
      (v) => v.status !== 'REJECTED' && v.status !== 'SUPERSEDED',
    );
    const activeIds = selectLatestActiveVersionIds(
      allVersions.map((v) => ({
        id: v.id,
        sectionId: v.sectionId,
        versionNumber: v.versionNumber,
        status: v.status as TimetableStatus,
      })),
    );

    const deptScoped = u.roleCode === 'DEPT_COORDINATOR' || u.roleCode === 'HOD';

    const facultyWorkload = allFac
      .filter((f) => (!deptScoped || !u.departmentId ? true : f.departmentId === u.departmentId))
      .map((f) => {
        const assignedHours = allEntries
          .filter((e) => e.facultyId === f.id && activeIds.has(e.timetableVersionId))
          .reduce((acc, e) => acc + (e.durationSlots || 1), 0);
        return {
          name: f.fullName,
          employeeCode: f.employeeCode,
          assignedHours,
          maxWeeklyHours: f.maxWeeklyHours,
          utilizationPct: Math.round((assignedHours / Math.max(1, f.maxWeeklyHours)) * 100),
        };
      });

    const classroomUtilization = allRooms.map((r) => {
      const usedHours = allEntries
        .filter((e) => e.classroomId === r.id && activeIds.has(e.timetableVersionId))
        .reduce((acc, e) => acc + (e.durationSlots || 1), 0);
      return {
        roomNumber: r.roomNumber,
        building: r.building,
        capacity: r.capacity,
        usedHours,
        availableHours: teachingSlotCount,
        utilizationPct: Math.round((usedHours / Math.max(1, teachingSlotCount)) * 100),
      };
    });

    const labUtilization = allLabs.map((l) => {
      const usedHours = allEntries
        .filter((e) => e.laboratoryId === l.id && activeIds.has(e.timetableVersionId))
        .reduce((acc, e) => acc + (e.durationSlots || 1), 0);
      return {
        labCode: l.labCode,
        name: l.name,
        capacity: l.capacity,
        usedHours,
        availableHours: teachingSlotCount,
        utilizationPct: Math.round((usedHours / Math.max(1, teachingSlotCount)) * 100),
      };
    });

    const deptMap = new Map(allDepts.map((d) => [d.id, d]));
    const secMap = new Map(allSecs.map((s) => [s.id, s]));
    const versionMap = new Map(allVersions.map((v) => [v.id, v]));
    const subjMap = new Map(allSubj.map((s) => [s.id, s]));
    const facMap = new Map(allFac.map((f) => [f.id, f]));

    const heatmapEntries = allEntries
      .filter((e) => activeIds.has(e.timetableVersionId))
      .map((e) => {
        const ver = versionMap.get(e.timetableVersionId);
        const sec = ver ? secMap.get(ver.sectionId) : undefined;
        const dept = ver ? deptMap.get(ver.departmentId) : undefined;
        const subj = e.subjectId ? subjMap.get(e.subjectId) : undefined;
        const fac = e.facultyId ? facMap.get(e.facultyId) : undefined;
        return {
          timetableVersionId: e.timetableVersionId,
          sectionName: sec?.name ?? ver?.title ?? 'Section',
          departmentCode: dept?.code ?? '',
          dayOfWeek: e.dayOfWeek as DayOfWeek,
          slotNumber: e.slotNumber,
          durationSlots: e.durationSlots || 1,
          classroomId: e.classroomId,
          laboratoryId: e.laboratoryId,
          subjectCode: subj?.code ?? 'EVENT',
          subjectName: subj?.name ?? e.notes ?? 'Event',
          facultyName: fac?.fullName ?? '',
          entryType: e.entryType,
        };
      });

    const roomHeatmap = buildRoomUtilizationHeatmap({
      classrooms: allRooms,
      laboratories: allLabs,
      timeSlots: allSlots,
      entries: heatmapEntries,
    });

    const approvalFunnel = [
      { stage: 'Draft / Correction', count: activeVersions.filter((v) => ['DRAFT', 'RETURNED_FOR_CORRECTION'].includes(v.status)).length },
      { stage: 'Institute Coord', count: activeVersions.filter((v) => ['SUBMITTED_TO_INSTITUTE', 'INSTITUTE_REVIEW'].includes(v.status)).length },
      { stage: 'HOD Review', count: activeVersions.filter((v) => ['FORWARDED_TO_HOD', 'HOD_REVIEW'].includes(v.status)).length },
      { stage: 'Academic Dean', count: activeVersions.filter((v) => ['FORWARDED_TO_DEAN', 'DEAN_REVIEW'].includes(v.status)).length },
      { stage: 'Principal', count: activeVersions.filter((v) => ['FORWARDED_TO_PRINCIPAL', 'PRINCIPAL_REVIEW', 'APPROVED'].includes(v.status)).length },
      { stage: 'Published', count: activeVersions.filter((v) => v.status === 'PUBLISHED').length },
    ];

    const subjectDistribution = ['CORE', 'ELECTIVE', 'COMMON'].map((cat) => ({
      category: cat,
      subjectsCount: allSubj.filter((s) => s.category === cat).length,
      weeklyHours: allSubj
        .filter((s) => s.category === cat)
        .reduce((acc, s) => acc + s.lectureHoursPerWeek + s.practicalHoursPerWeek, 0),
    }));

    const deptComparison = allDepts.map((d) => {
      const vers = activeVersions.filter((v) => v.departmentId === d.id);
      return {
        department: d.code,
        versions: vers.length,
        avgQuality:
          vers.length > 0
            ? Math.round(vers.reduce((acc, v) => acc + v.qualityScore, 0) / vers.length)
            : 0,
        published: vers.filter((v) => v.status === 'PUBLISHED').length,
      };
    });

    res.json({
      facultyWorkload,
      classroomUtilization,
      labUtilization,
      roomHeatmap,
      approvalFunnel,
      subjectDistribution,
      deptComparison,
    });
  } catch (err) {
    console.error('Analytics query failed:', err);
    res.status(500).json({ error: 'Unable to load institutional reports.' });
  }
});

// Notifications
apiRouter.get('/notifications', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const rows = await db
      .select()
      .from(notifications)
      .where(eq(notifications.recipientUserId, req.authUser!.id))
      .orderBy(desc(notifications.createdAt))
      .limit(50);
    res.json({ notifications: rows });
  } catch (err) {
    console.error('Notifications load failed:', err);
    res.status(500).json({ error: 'Unable to fetch notifications.' });
  }
});

apiRouter.post('/notifications/:id/read', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    await db
      .update(notifications)
      .set({ isRead: true })
      .where(
        and(
          eq(notifications.id, Number(req.params.id)),
          eq(notifications.recipientUserId, req.authUser!.id),
        ),
      );
    res.json({ ok: true });
  } catch (err) {
    console.error('Mark notification read failed:', err);
    res.status(500).json({ error: 'Unable to update notification.' });
  }
});

apiRouter.post('/notifications/read-all', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    await db
      .update(notifications)
      .set({ isRead: true })
      .where(eq(notifications.recipientUserId, req.authUser!.id));
    res.json({ ok: true });
  } catch (err) {
    console.error('Mark all notifications read failed:', err);
    res.status(500).json({ error: 'Unable to update notifications.' });
  }
});

// Audit Logs (Admin/Leadership)
apiRouter.get(
  '/audit-logs',
  requireAuth,
  requireRoles('INSTITUTE_COORDINATOR', 'HOD', 'ACADEMIC_DEAN', 'PRINCIPAL'),
  async (_req: AuthRequest, res: Response) => {
    try {
      const logs = await db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(100);
      res.json({ logs });
    } catch (err) {
      console.error('Audit logs query failed:', err);
      res.status(500).json({ error: 'Unable to fetch audit logs.' });
    }
  },
);

// User & Role Management (Principal only)
apiRouter.get(
  '/users',
  requireAuth,
  requireRoles('PRINCIPAL', 'ACADEMIC_DEAN'),
  async (_req: AuthRequest, res: Response) => {
    try {
      const rows = await db
        .select({
          id: users.id,
          email: users.email,
          fullName: users.fullName,
          designation: users.designation,
          isActive: users.isActive,
          roleCode: roles.code,
          roleName: roles.name,
          departmentId: userRoleAssignments.departmentId,
          departmentCode: departments.code,
        })
        .from(users)
        .leftJoin(userRoleAssignments, eq(users.id, userRoleAssignments.userId))
        .leftJoin(roles, eq(userRoleAssignments.roleId, roles.id))
        .leftJoin(departments, eq(userRoleAssignments.departmentId, departments.id));

      const allRoles = await db.select().from(roles).orderBy(roles.hierarchyLevel);
      res.json({ users: rows, roles: allRoles });
    } catch (err) {
      console.error('Users fetch failed:', err);
      res.status(500).json({ error: 'Unable to fetch user directory.' });
    }
  },
);

apiRouter.post(
  '/users/:id/role',
  requireAuth,
  requireRoles('PRINCIPAL'),
  async (req: AuthRequest, res: Response) => {
    try {
      const targetUserId = Number(req.params.id);
      const { roleCode, departmentId } = req.body ?? {};
      const [role] = await db.select().from(roles).where(eq(roles.code, String(roleCode))).limit(1);
      if (!role) {
        res.status(400).json({ error: 'Invalid role code.' });
        return;
      }

      await db.transaction(async (tx) => {
        await tx.delete(userRoleAssignments).where(eq(userRoleAssignments.userId, targetUserId));
        await tx.insert(userRoleAssignments).values({
          userId: targetUserId,
          roleId: role.id,
          departmentId: departmentId ? Number(departmentId) : null,
          isPrimary: true,
        });
      });

      await recordAudit(req, 'USER_ROLE_UPDATED', 'user', targetUserId, {
        roleCode: role.code,
        departmentId: departmentId || null,
      });

      res.json({ ok: true });
    } catch (err) {
      console.error('User role update failed:', err);
      res.status(500).json({ error: 'Unable to update user role.' });
    }
  },
);

// Institution Settings Update (Principal only)
apiRouter.put(
  '/institution',
  requireAuth,
  requireRoles('PRINCIPAL'),
  async (req: AuthRequest, res: Response) => {
    try {
      const { name, address, academicPolicyNotes, workingDays } = req.body ?? {};
      const [inst] = await db.select().from(institutions).limit(1);
      if (!inst) {
        res.status(404).json({ error: 'Institution not found.' });
        return;
      }
      const [updated] = await db
        .update(institutions)
        .set({
          name: name ? String(name).trim() : inst.name,
          address: address ? String(address).trim() : inst.address,
          academicPolicyNotes:
            typeof academicPolicyNotes === 'string' ? academicPolicyNotes : inst.academicPolicyNotes,
          workingDays: Array.isArray(workingDays) ? workingDays : inst.workingDays,
        })
        .where(eq(institutions.id, inst.id))
        .returning();

      await recordAudit(req, 'INSTITUTION_SETTINGS_UPDATED', 'institution', inst.id, {
        name: updated.name,
      });
      res.json({ institution: updated });
    } catch (err) {
      console.error('Institution settings update failed:', err);
      res.status(500).json({ error: 'Unable to update institution settings.' });
    }
  },
);

// Live Faculty Substitution & Reschedule Manager Routes
apiRouter.get('/substitutions', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const u = req.authUser!;
    const [
      allAdj,
      allVersions,
      allEntries,
      allDepts,
      allSecs,
      allSubj,
      allFac,
      allRooms,
      allLabs,
      allSlots,
      allUsers,
    ] = await Promise.all([
      db.select().from(scheduleAdjustments).orderBy(desc(scheduleAdjustments.createdAt)),
      db.select().from(timetableVersions),
      db.select().from(timetableEntries),
      db.select().from(departments),
      db.select().from(sections),
      db.select().from(subjects),
      db.select().from(faculty),
      db.select().from(classrooms),
      db.select().from(laboratories),
      db.select().from(timeSlots),
      db.select().from(users),
    ]);

    const deptMap = new Map(allDepts.map((d) => [d.id, d]));
    const secMap = new Map(allSecs.map((s) => [s.id, s]));
    const subjMap = new Map(allSubj.map((s) => [s.id, s]));
    const facMap = new Map(allFac.map((f) => [f.id, f]));
    const roomMap = new Map(allRooms.map((r) => [r.id, r]));
    const labMap = new Map(allLabs.map((l) => [l.id, l]));
    const userMap = new Map(allUsers.map((usr) => [usr.id, usr]));
    const verMap = new Map(allVersions.map((v) => [v.id, v]));

    const deptScoped = (u.roleCode === 'DEPT_COORDINATOR' || u.roleCode === 'HOD') && u.departmentId;

    const filteredAdj = allAdj.filter((a) => {
      if (deptScoped) return a.departmentId === u.departmentId;
      if (u.roleCode === 'FACULTY' && u.facultyId) {
        return a.originalFacultyId === u.facultyId || a.replacementFacultyId === u.facultyId;
      }
      if (u.roleCode === 'STUDENT' && u.studentSectionId) {
        return a.sectionId === u.studentSectionId && a.status === 'APPROVED';
      }
      return true;
    });

    // Expose active published/approved schedules for creating new substitutions or reschedules
    const activeVersions = allVersions.filter((v) => {
      if (!['PUBLISHED', 'APPROVED'].includes(v.status)) return false;
      if (deptScoped) return v.departmentId === u.departmentId;
      return true;
    });

    const activeVersionSessions = activeVersions.map((v) => {
      const sec = secMap.get(v.sectionId);
      const dept = deptMap.get(v.departmentId);
      const vEntries = allEntries
        .filter((e) => e.timetableVersionId === v.id && e.entryType !== 'FIXED_EVENT')
        .map((e) => ({
          id: e.id,
          timetableVersionId: e.timetableVersionId,
          dayOfWeek: e.dayOfWeek,
          slotNumber: e.slotNumber,
          durationSlots: e.durationSlots,
          entryType: e.entryType,
          subjectId: e.subjectId,
          subjectCode: e.subjectId ? subjMap.get(e.subjectId)?.code ?? '' : '',
          subjectName: e.subjectId ? subjMap.get(e.subjectId)?.name ?? '' : '',
          facultyId: e.facultyId,
          facultyName: e.facultyId ? facMap.get(e.facultyId)?.fullName ?? '' : '',
          classroomId: e.classroomId,
          classroomCode: e.classroomId ? roomMap.get(e.classroomId)?.roomNumber ?? '' : '',
          laboratoryId: e.laboratoryId,
          laboratoryCode: e.laboratoryId ? labMap.get(e.laboratoryId)?.labCode ?? '' : '',
        }));

      return {
        versionId: v.id,
        title: v.title,
        status: v.status,
        departmentId: v.departmentId,
        departmentCode: dept?.code ?? '',
        sectionId: v.sectionId,
        sectionName: sec?.name ?? '',
        studentCount: sec?.studentCount ?? 0,
        entries: vEntries,
      };
    });

    res.json({
      adjustments: filteredAdj.map((a) => ({
        ...a,
        versionTitle: verMap.get(a.timetableVersionId)?.title ?? '',
        departmentCode: deptMap.get(a.departmentId)?.code ?? '',
        sectionName: secMap.get(a.sectionId)?.name ?? '',
        subjectCode: a.subjectId ? subjMap.get(a.subjectId)?.code ?? '' : '',
        subjectName: a.subjectId ? subjMap.get(a.subjectId)?.name ?? '' : '',
        originalFacultyName: a.originalFacultyId ? facMap.get(a.originalFacultyId)?.fullName ?? '' : '',
        replacementFacultyName: a.replacementFacultyId ? facMap.get(a.replacementFacultyId)?.fullName ?? null : null,
        targetRoomLabel: a.targetLaboratoryId
          ? labMap.get(a.targetLaboratoryId)?.labCode ?? ''
          : a.targetClassroomId
            ? roomMap.get(a.targetClassroomId)?.roomNumber ?? ''
            : '',
        requestedByName: userMap.get(a.requestedById)?.fullName ?? 'Staff',
        reviewedByName: a.reviewedById ? userMap.get(a.reviewedById)?.fullName ?? null : null,
      })),
      schedulableVersions: activeVersionSessions,
      timeSlots: allSlots.sort((a, b) => a.slotNumber - b.slotNumber),
      classrooms: allRooms,
      laboratories: allLabs,
    });
  } catch (err) {
    console.error('Failed to load substitutions:', err);
    res.status(500).json({ error: 'Unable to load substitution & reschedule data.' });
  }
});

apiRouter.post(
  '/substitutions/candidates',
  requireAuth,
  requireRoles('FACULTY', 'DEPT_COORDINATOR', 'INSTITUTE_COORDINATOR', 'HOD', 'PRINCIPAL'),
  async (req: AuthRequest, res: Response) => {
    try {
      const { versionId, entryId, effectiveDate } = req.body ?? {};
      const verId = Number(versionId);
      const entId = Number(entryId);
      const dateStr = String(effectiveDate || new Date().toISOString().slice(0, 10));

      const [version] = await db
        .select()
        .from(timetableVersions)
        .where(eq(timetableVersions.id, verId))
        .limit(1);
      const [entry] = await db
        .select()
        .from(timetableEntries)
        .where(eq(timetableEntries.id, entId))
        .limit(1);

      if (!version || !entry || entry.timetableVersionId !== verId) {
        res.status(404).json({ error: 'Scheduled session not found in target timetable version.' });
        return;
      }

      const [
        [sec],
        [inst],
        allDepts,
        allFac,
        allFacSub,
        allAvail,
        allRooms,
        allLabs,
        allSlots,
        allVersions,
        allEntries,
        allSecs,
        approvedOnDate,
      ] = await Promise.all([
        db.select().from(sections).where(eq(sections.id, version.sectionId)).limit(1),
        db.select().from(institutions).limit(1),
        db.select().from(departments),
        db.select().from(faculty),
        db.select().from(facultySubjects),
        db.select().from(facultyAvailability),
        db.select().from(classrooms),
        db.select().from(laboratories),
        db.select().from(timeSlots),
        db.select().from(timetableVersions),
        db.select().from(timetableEntries),
        db.select().from(sections),
        db
          .select()
          .from(scheduleAdjustments)
          .where(
            and(
              eq(scheduleAdjustments.effectiveDate, dateStr),
              eq(scheduleAdjustments.status, 'APPROVED'),
            ),
          ),
      ]);

      const activeVersionIds = selectLatestActiveVersionIds(
        allVersions.map((v) => ({
          id: v.id,
          sectionId: v.sectionId,
          versionNumber: v.versionNumber,
          status: v.status as TimetableStatus,
        })),
      );
      const verMap = new Map(allVersions.map((v) => [v.id, v]));
      const secMap = new Map(allSecs.map((s) => [s.id, s]));
      const deptMap = new Map(allDepts.map((d) => [d.id, d]));

      const allActiveEntries = allEntries
        .filter((e) => activeVersionIds.has(e.timetableVersionId))
        .map((e) => {
          const v = verMap.get(e.timetableVersionId)!;
          return {
            timetableVersionId: e.timetableVersionId,
            sectionId: v.sectionId,
            sectionName: secMap.get(v.sectionId)?.name ?? '',
            dayOfWeek: e.dayOfWeek as DayOfWeek,
            slotNumber: e.slotNumber,
            durationSlots: e.durationSlots,
            facultyId: e.facultyId,
            classroomId: e.classroomId,
            laboratoryId: e.laboratoryId,
          };
        });

      const targetEntry = {
        timetableVersionId: version.id,
        sectionId: version.sectionId,
        sectionName: sec?.name ?? '',
        departmentId: version.departmentId,
        studentCount: sec?.studentCount ?? 60,
        dayOfWeek: entry.dayOfWeek as DayOfWeek,
        slotNumber: entry.slotNumber,
        durationSlots: entry.durationSlots,
        subjectId: entry.subjectId,
        entryType: entry.entryType as 'THEORY' | 'PRACTICAL' | 'TUTORIAL' | 'FIXED_EVENT',
        originalFacultyId: entry.facultyId,
        classroomId: entry.classroomId,
        laboratoryId: entry.laboratoryId,
      };

      const normalizedApprovals = approvedOnDate.map((a) => ({
        id: a.id,
        effectiveDate: a.effectiveDate,
        adjustmentType: a.adjustmentType as AdjustmentType,
        sectionId: a.sectionId,
        originalDay: a.originalDay as DayOfWeek,
        originalSlot: a.originalSlot,
        targetDay: a.targetDay as DayOfWeek | null,
        targetSlot: a.targetSlot,
        durationSlots: a.durationSlots,
        originalFacultyId: a.originalFacultyId,
        replacementFacultyId: a.replacementFacultyId,
        targetClassroomId: a.targetClassroomId,
        targetLaboratoryId: a.targetLaboratoryId,
      }));

      const rankedFaculty = rankSubstituteCandidates({
        targetEntry,
        effectiveDate: dateStr,
        facultyList: allFac.map((f) => ({
          ...f,
          departmentCode: deptMap.get(f.departmentId)?.code ?? '',
        })),
        facultySubjectMappings: allFacSub.map((fs) => ({
          facultyId: fs.facultyId,
          subjectId: fs.subjectId,
        })),
        facultyAvailability: allAvail.map((a) => ({
          facultyId: a.facultyId,
          dayOfWeek: a.dayOfWeek as DayOfWeek,
          slotNumber: a.slotNumber,
          isAvailable: a.isAvailable,
        })),
        allActiveEntries,
        approvedAdjustmentsOnDate: normalizedApprovals,
      });

      const workingDays = ((inst?.workingDays as DayOfWeek[]) ?? ['MON', 'TUE', 'WED', 'THU', 'FRI']).filter((d) =>
        ['MON', 'TUE', 'WED', 'THU', 'FRI'].includes(d),
      );

      const rescheduleSlots = findRescheduleSlots({
        targetEntry,
        effectiveDate: dateStr,
        workingDays: workingDays.length > 0 ? workingDays : ['MON', 'TUE', 'WED', 'THU', 'FRI'],
        timeSlots: allSlots.map((s) => ({
          slotNumber: s.slotNumber,
          label: s.label,
          isBreak: s.isBreak,
          isUndesirable: s.isUndesirable,
        })),
        classrooms: allRooms.map((r) => ({
          id: r.id,
          code: r.roomNumber,
          name: `${r.building} · ${r.roomNumber}`,
          capacity: r.capacity,
          isLab: false,
          departmentId: r.departmentId,
          isShared: r.isShared,
        })),
        laboratories: allLabs.map((l) => ({
          id: l.id,
          code: l.labCode,
          name: l.name,
          capacity: l.capacity,
          isLab: true,
          labType: l.labType,
          departmentId: l.departmentId,
          isShared: l.isShared,
        })),
        facultyAvailability: allAvail.map((a) => ({
          facultyId: a.facultyId,
          dayOfWeek: a.dayOfWeek as DayOfWeek,
          slotNumber: a.slotNumber,
          isAvailable: a.isAvailable,
        })),
        allActiveEntries,
        approvedAdjustmentsOnDate: normalizedApprovals,
      });

      // Compatible classrooms for Room Swap at the original day/slot
      const compatibleRooms = (entry.entryType === 'PRACTICAL' ? allLabs : allRooms)
        .filter((r) => r.capacity >= (sec?.studentCount ?? 0))
        .map((r) => {
          const isLab = entry.entryType === 'PRACTICAL';
          const occupied = allActiveEntries.some(
            (e) =>
              e.dayOfWeek === entry.dayOfWeek &&
              e.slotNumber === entry.slotNumber &&
              (isLab ? e.laboratoryId === r.id : e.classroomId === r.id),
          );
          return {
            id: r.id,
            code: 'labCode' in r ? r.labCode : r.roomNumber,
            name: 'name' in r ? r.name : `${r.building} · ${r.roomNumber}`,
            capacity: r.capacity,
            isLab,
            isFree: !occupied,
          };
        });

      res.json({ rankedFaculty, rescheduleSlots, compatibleRooms });
    } catch (err) {
      console.error('Substitution candidate lookup failed:', err);
      res.status(500).json({ error: 'Unable to compute ranked substitution candidates.' });
    }
  },
);

apiRouter.post(
  '/substitutions',
  requireAuth,
  requireRoles('FACULTY', 'DEPT_COORDINATOR', 'INSTITUTE_COORDINATOR', 'HOD', 'PRINCIPAL'),
  async (req: AuthRequest, res: Response) => {
    try {
      const u = req.authUser!;
      const {
        versionId,
        entryId,
        adjustmentType,
        effectiveDate,
        replacementFacultyId,
        targetDay,
        targetSlot,
        targetClassroomId,
        targetLaboratoryId,
        reason,
        approveImmediately,
      } = req.body ?? {};

      const verId = Number(versionId);
      const entId = Number(entryId);
      if (!verId || !entId || !adjustmentType || !effectiveDate || !String(reason || '').trim()) {
        res.status(400).json({
          error: 'Timetable version, session, adjustment type, effective date, and reason are required.',
        });
        return;
      }

      const [version] = await db
        .select()
        .from(timetableVersions)
        .where(eq(timetableVersions.id, verId))
        .limit(1);
      const [entry] = await db
        .select()
        .from(timetableEntries)
        .where(eq(timetableEntries.id, entId))
        .limit(1);

      if (!version || !entry || entry.timetableVersionId !== verId) {
        res.status(404).json({ error: 'Target scheduled session not found.' });
        return;
      }

      if (
        (u.roleCode === 'DEPT_COORDINATOR' || u.roleCode === 'HOD') &&
        version.departmentId !== u.departmentId
      ) {
        res.status(403).json({ error: 'Department roles may only manage adjustments for their department.' });
        return;
      }

      if (adjustmentType === 'SUBSTITUTION' && !replacementFacultyId) {
        res.status(400).json({ error: 'Replacement faculty member is required for a substitution.' });
        return;
      }
      if (adjustmentType === 'RESCHEDULE' && (!targetDay || !targetSlot)) {
        res.status(400).json({ error: 'Target day and slot are required for a reschedule.' });
        return;
      }

      const canApprove = ['DEPT_COORDINATOR', 'INSTITUTE_COORDINATOR', 'HOD', 'PRINCIPAL'].includes(
        u.roleCode,
      );
      const willApprove = Boolean(approveImmediately) && canApprove;

      const [created] = await db
        .insert(scheduleAdjustments)
        .values({
          timetableVersionId: version.id,
          timetableEntryId: entry.id,
          departmentId: version.departmentId,
          sectionId: version.sectionId,
          adjustmentType: String(adjustmentType),
          effectiveDate: String(effectiveDate),
          originalDay: entry.dayOfWeek,
          originalSlot: entry.slotNumber,
          durationSlots: entry.durationSlots,
          subjectId: entry.subjectId,
          originalFacultyId: entry.facultyId,
          replacementFacultyId: replacementFacultyId ? Number(replacementFacultyId) : null,
          targetDay: targetDay ? String(targetDay) : entry.dayOfWeek,
          targetSlot: targetSlot ? Number(targetSlot) : entry.slotNumber,
          targetClassroomId: targetClassroomId ? Number(targetClassroomId) : entry.classroomId,
          targetLaboratoryId: targetLaboratoryId ? Number(targetLaboratoryId) : entry.laboratoryId,
          reason: String(reason).trim(),
          status: willApprove ? 'APPROVED' : 'PENDING_APPROVAL',
          requestedById: u.id,
          reviewedById: willApprove ? u.id : null,
          reviewRemarks: willApprove ? 'Approved directly upon conflict verification.' : '',
          reviewedAt: willApprove ? new Date() : null,
        })
        .returning();

      await recordAudit(
        req,
        willApprove ? 'SUBSTITUTION_APPROVED' : 'SUBSTITUTION_REQUESTED',
        'schedule_adjustment',
        created.id,
        {
          adjustmentType: created.adjustmentType,
          effectiveDate: created.effectiveDate,
          sectionId: created.sectionId,
        },
      );

      if (willApprove) {
        await dispatchAdjustmentNotifications(created.id);
      }

      res.status(201).json({ adjustment: created });
    } catch (err) {
      console.error('Create substitution failed:', err);
      res.status(500).json({ error: 'Unable to create schedule adjustment request.' });
    }
  },
);

apiRouter.post(
  '/substitutions/:id/decision',
  requireAuth,
  requireRoles('DEPT_COORDINATOR', 'INSTITUTE_COORDINATOR', 'HOD', 'PRINCIPAL'),
  async (req: AuthRequest, res: Response) => {
    try {
      const u = req.authUser!;
      const adjId = Number(req.params.id);
      const { action, remarks } = req.body ?? {};
      if (!['APPROVE', 'REJECT'].includes(String(action))) {
        res.status(400).json({ error: 'Action must be APPROVE or REJECT.' });
        return;
      }
      if (action === 'REJECT' && !String(remarks || '').trim()) {
        res.status(400).json({ error: 'Remarks are required when rejecting a schedule adjustment.' });
        return;
      }

      const [existing] = await db
        .select()
        .from(scheduleAdjustments)
        .where(eq(scheduleAdjustments.id, adjId))
        .limit(1);
      if (!existing) {
        res.status(404).json({ error: 'Schedule adjustment not found.' });
        return;
      }
      if (
        (u.roleCode === 'DEPT_COORDINATOR' || u.roleCode === 'HOD') &&
        existing.departmentId !== u.departmentId
      ) {
        res.status(403).json({ error: 'Access restricted to your assigned department.' });
        return;
      }

      const nextStatus = action === 'APPROVE' ? 'APPROVED' : 'REJECTED';
      const [updated] = await db
        .update(scheduleAdjustments)
        .set({
          status: nextStatus,
          reviewedById: u.id,
          reviewRemarks: String(remarks || (action === 'APPROVE' ? 'Approved.' : '')).trim(),
          reviewedAt: new Date(),
        })
        .where(eq(scheduleAdjustments.id, adjId))
        .returning();

      await recordAudit(
        req,
        action === 'APPROVE' ? 'SUBSTITUTION_APPROVED' : 'SUBSTITUTION_REJECTED',
        'schedule_adjustment',
        adjId,
        { remarks: updated.reviewRemarks, effectiveDate: updated.effectiveDate },
      );

      if (nextStatus === 'APPROVED') {
        await dispatchAdjustmentNotifications(adjId);
      }

      res.json({ adjustment: updated });
    } catch (err) {
      console.error('Substitution decision failed:', err);
      res.status(500).json({ error: 'Unable to record adjustment decision.' });
    }
  },
);

async function dispatchAdjustmentNotifications(adjustmentId: number) {
  const [adj] = await db
    .select()
    .from(scheduleAdjustments)
    .where(eq(scheduleAdjustments.id, adjustmentId))
    .limit(1);
  if (!adj) return;

  const [[sec], [subj], allFac, secStudents] = await Promise.all([
    db.select().from(sections).where(eq(sections.id, adj.sectionId)).limit(1),
    adj.subjectId
      ? db.select().from(subjects).where(eq(subjects.id, adj.subjectId)).limit(1)
      : Promise.resolve([undefined]),
    db.select().from(faculty),
    db.select().from(students).where(eq(students.sectionId, adj.sectionId)),
  ]);

  const facMap = new Map(allFac.map((f) => [f.id, f]));
  const origFac = adj.originalFacultyId ? facMap.get(adj.originalFacultyId) : undefined;
  const repFac = adj.replacementFacultyId ? facMap.get(adj.replacementFacultyId) : undefined;

  const recipientUserIds = new Set<number>();
  for (const st of secStudents) {
    if (st.userId) recipientUserIds.add(st.userId);
  }
  if (origFac?.userId) recipientUserIds.add(origFac.userId);
  if (repFac?.userId) recipientUserIds.add(repFac.userId);

  const label = `${subj?.code ?? 'Session'} (${sec?.name ?? 'Section'}) on ${adj.effectiveDate}`;
  const detailMsg =
    adj.adjustmentType === 'SUBSTITUTION'
      ? `${repFac?.fullName ?? 'Substitute'} will cover ${origFac?.fullName ?? 'regular faculty'} at ${adj.originalDay} Slot ${adj.originalSlot}.`
      : adj.adjustmentType === 'RESCHEDULE'
        ? `Moved from ${adj.originalDay} Slot ${adj.originalSlot} to ${adj.targetDay} Slot ${adj.targetSlot}.`
        : adj.adjustmentType === 'CANCELLATION'
          ? `Session at ${adj.originalDay} Slot ${adj.originalSlot} is cancelled (${adj.reason}).`
          : `Room updated for ${adj.originalDay} Slot ${adj.originalSlot}.`;

  for (const uid of recipientUserIds) {
    await db.insert(notifications).values({
      recipientUserId: uid,
      title: `Schedule Update: ${label}`,
      message: detailMsg,
      category: 'SCHEDULE_CHANGE',
      relatedVersionId: adj.timetableVersionId,
    });
  }
}

// Department-Wide Batch Solver (Generate + Optional Draft Persist across all department sections)
apiRouter.post(
  '/timetables/batch-generate',
  requireAuth,
  requireRoles('DEPT_COORDINATOR', 'INSTITUTE_COORDINATOR', 'PRINCIPAL'),
  async (req: AuthRequest, res: Response) => {
    try {
      const u = req.authUser!;
      const requestedDeptId = req.body?.departmentId ? Number(req.body.departmentId) : u.departmentId;
      const applyImmediately = Boolean(req.body?.applyImmediately);
      const requestedSectionIds: number[] | null = Array.isArray(req.body?.sectionIds)
        ? req.body.sectionIds.map((x: unknown) => Number(x)).filter(Boolean)
        : null;

      if (u.roleCode === 'DEPT_COORDINATOR' && requestedDeptId && requestedDeptId !== u.departmentId) {
        res.status(403).json({ error: 'Department Coordinators can only batch-solve their assigned department.' });
        return;
      }

      const [allSecs, allDepts, allVersions] = await Promise.all([
        db.select().from(sections),
        db.select().from(departments),
        db.select().from(timetableVersions),
      ]);

      const targetDeptId = requestedDeptId || allDepts[0]?.id;
      const dept = allDepts.find((d) => d.id === targetDeptId);
      let targetSections = allSecs.filter((s) => s.departmentId === targetDeptId);
      if (requestedSectionIds && requestedSectionIds.length > 0) {
        targetSections = targetSections.filter((s) => requestedSectionIds.includes(s.id));
      }

      if (targetSections.length === 0) {
        res.status(404).json({ error: 'No target sections found for batch generation.' });
        return;
      }

      const latestPerSection = new Map<number, (typeof allVersions)[number]>();
      for (const v of [...allVersions].sort((a, b) => b.versionNumber - a.versionNumber)) {
        if (v.status === 'REJECTED' || v.status === 'SUPERSEDED') continue;
        if (!latestPerSection.has(v.sectionId)) latestPerSection.set(v.sectionId, v);
      }

      // Track extra occupied slots produced earlier in the batch so consecutive sections avoid clashes
      const batchFacultyBusy: Array<{ facultyId: number; dayOfWeek: DayOfWeek; slotNumber: number; source: string }> = [];
      const batchRoomBusy: Array<{ roomId: number; dayOfWeek: DayOfWeek; slotNumber: number; source: string }> = [];
      const batchLabBusy: Array<{ labId: number; dayOfWeek: DayOfWeek; slotNumber: number; source: string }> = [];
      const batchSectionIds = new Set(targetSections.map((s) => s.id));

      const results: Array<{
        sectionId: number;
        sectionName: string;
        studentCount: number;
        currentVersionId: number | null;
        currentStatus: string;
        currentScore: number;
        currentConflicts: number;
        generatedScore: number;
        hardConflictsCount: number;
        unscheduledCount: number;
        strategyName: string;
        appliedVersionId: number | null;
        appliedAction: string;
      }> = [];

      for (const sec of targetSections) {
        const current = latestPerSection.get(sec.id) ?? null;
        const ctx = await buildSchedulerContextForSection(sec.id, current?.id);

        // Strip previous allocations of OTHER sections that are ALSO part of this fresh batch
        // and replace with newly solved batch allocations so the batch is solved cohesively
        const batchSecNames = new Set(targetSections.map((s) => s.name));
        for (const fa of ctx.facultyAssignments) {
          fa.externalBusySlots = [
            ...fa.externalBusySlots.filter((b) => !batchSecNames.has(b.source)),
            ...batchFacultyBusy.filter((b) => b.facultyId === fa.facultyId),
          ];
        }
        for (const rm of ctx.classrooms) {
          rm.externalBusySlots = [
            ...rm.externalBusySlots.filter((b) => !batchSecNames.has(b.source)),
            ...batchRoomBusy.filter((b) => b.roomId === rm.id),
          ];
        }
        for (const lb of ctx.laboratories) {
          lb.externalBusySlots = [
            ...lb.externalBusySlots.filter((b) => !batchSecNames.has(b.source)),
            ...batchLabBusy.filter((b) => b.labId === lb.id),
          ];
        }

        const alternatives = generateTimetableAlternatives(ctx);
        const best = alternatives[0];
        const validation = validateTimetable(best.entries, ctx);

        for (const e of best.entries) {
          for (let d = 0; d < Math.max(1, e.durationSlots || 1); d++) {
            const slotNum = e.slotNumber + d;
            if (e.facultyId) {
              batchFacultyBusy.push({ facultyId: e.facultyId, dayOfWeek: e.dayOfWeek, slotNumber: slotNum, source: sec.name });
            }
            if (e.classroomId) {
              batchRoomBusy.push({ roomId: e.classroomId, dayOfWeek: e.dayOfWeek, slotNumber: slotNum, source: sec.name });
            }
            if (e.laboratoryId) {
              batchLabBusy.push({ labId: e.laboratoryId, dayOfWeek: e.dayOfWeek, slotNumber: slotNum, source: sec.name });
            }
          }
        }

        let appliedVersionId: number | null = null;
        let appliedAction = 'PREVIEW_ONLY';

        if (applyImmediately) {
          const canOverwrite =
            current && ['DRAFT', 'RETURNED_FOR_CORRECTION', 'REJECTED'].includes(current.status);

          appliedVersionId = await db.transaction(async (tx) => {
            let verId: number;
            if (canOverwrite && current) {
              verId = current.id;
              await tx
                .update(timetableVersions)
                .set({
                  qualityScore: validation.qualityScore,
                  conflictCount: validation.hardConflicts.length,
                  hardConstraintsPassed: validation.valid,
                  softScoreBreakdown: validation.breakdown as unknown as Record<string, number>,
                  updatedAt: new Date(),
                })
                .where(eq(timetableVersions.id, verId));
              await tx.delete(timetableEntries).where(eq(timetableEntries.timetableVersionId, verId));
              appliedAction = `UPDATED_DRAFT_V${current.versionNumber}`;
            } else {
              const allSiblings = await tx
                .select()
                .from(timetableVersions)
                .where(eq(timetableVersions.sectionId, sec.id));
              const nextNum = allSiblings.reduce((m, x) => Math.max(m, x.versionNumber), 0) + 1;
              const [sem] = await tx.select().from(semesters).where(eq(semesters.id, sec.semesterId)).limit(1);
              const [created] = await tx
                .insert(timetableVersions)
                .values({
                  academicYearId: sem.academicYearId,
                  departmentId: sec.departmentId,
                  sectionId: sec.id,
                  versionNumber: nextNum,
                  title: `${sec.name} · Odd Sem 2026-27 · v${nextNum}`,
                  status: 'DRAFT',
                  qualityScore: validation.qualityScore,
                  conflictCount: validation.hardConflicts.length,
                  hardConstraintsPassed: validation.valid,
                  softScoreBreakdown: validation.breakdown as unknown as Record<string, number>,
                  parentVersionId: current?.id ?? null,
                  createdById: u.id,
                })
                .returning();
              verId = created.id;
              appliedAction = `CREATED_DRAFT_V${nextNum}`;
            }

            if (best.entries.length > 0) {
              await tx.insert(timetableEntries).values(
                best.entries.map((e: ScheduleEntryCandidate) => ({
                  timetableVersionId: verId,
                  dayOfWeek: e.dayOfWeek,
                  slotNumber: Number(e.slotNumber),
                  durationSlots: Number(e.durationSlots || 1),
                  subjectId: e.subjectId ? Number(e.subjectId) : null,
                  facultyId: e.facultyId ? Number(e.facultyId) : null,
                  classroomId: e.classroomId ? Number(e.classroomId) : null,
                  laboratoryId: e.laboratoryId ? Number(e.laboratoryId) : null,
                  entryType: e.entryType,
                  isLocked: Boolean(e.isLocked),
                  notes: String(e.notes || ''),
                })),
              );
            }
            return verId;
          });
        }

        results.push({
          sectionId: sec.id,
          sectionName: sec.name,
          studentCount: sec.studentCount,
          currentVersionId: current?.id ?? null,
          currentStatus: current?.status ?? 'NONE',
          currentScore: current?.qualityScore ?? 0,
          currentConflicts: current?.conflictCount ?? 0,
          generatedScore: validation.qualityScore,
          hardConflictsCount: validation.hardConflicts.length,
          unscheduledCount: best.unscheduled.length,
          strategyName: best.strategyName,
          appliedVersionId,
          appliedAction,
        });
      }

      void batchSectionIds;

      await recordAudit(req, 'DEPARTMENT_BATCH_SOLVER_RUN', 'department', Number(targetDeptId), {
        departmentCode: dept?.code ?? '',
        sectionsCount: results.length,
        applied: applyImmediately,
      });

      res.json({
        departmentCode: dept?.code ?? 'INST',
        departmentName: dept?.name ?? 'Department',
        sectionsProcessed: results.length,
        applied: applyImmediately,
        results,
      });
    } catch (err) {
      console.error('Department batch generation failed:', err);
      res.status(500).json({ error: 'Unable to execute department-wide batch generation.' });
    }
  },
);

// Institutional What-If Impact Simulation
apiRouter.post(
  '/timetables/what-if',
  requireAuth,
  requireRoles('DEPT_COORDINATOR', 'INSTITUTE_COORDINATOR', 'HOD', 'ACADEMIC_DEAN', 'PRINCIPAL'),
  async (req: AuthRequest, res: Response) => {
    try {
      const {
        scenarioType,
        offlineClassroomId,
        offlineLaboratoryId,
        targetFacultyId,
        newMaxWeeklyHours,
        targetSectionId,
        newStudentCount,
      } = req.body ?? {};

      const validTypes: WhatIfScenarioType[] = [
        'ROOM_OFFLINE',
        'FACULTY_CAP_REDUCTION',
        'SECTION_GROWTH',
      ];
      if (!validTypes.includes(scenarioType)) {
        res.status(400).json({ error: 'Invalid What-If scenario type.' });
        return;
      }

      const [
        allVersions,
        allEntries,
        allDepts,
        allSecs,
        allSubj,
        allFac,
        allRooms,
        allLabs,
      ] = await Promise.all([
        db.select().from(timetableVersions),
        db.select().from(timetableEntries),
        db.select().from(departments),
        db.select().from(sections),
        db.select().from(subjects),
        db.select().from(faculty),
        db.select().from(classrooms),
        db.select().from(laboratories),
      ]);

      const activeIds = selectLatestActiveVersionIds(
        allVersions.map((v) => ({
          id: v.id,
          sectionId: v.sectionId,
          versionNumber: v.versionNumber,
          status: v.status as TimetableStatus,
        })),
      );

      const verMap = new Map(allVersions.map((v) => [v.id, v]));
      const deptMap = new Map(allDepts.map((d) => [d.id, d]));
      const secMap = new Map(allSecs.map((s) => [s.id, s]));
      const subjMap = new Map(allSubj.map((s) => [s.id, s]));
      const facMap = new Map(allFac.map((f) => [f.id, f]));
      const roomMap = new Map(allRooms.map((r) => [r.id, r]));
      const labMap = new Map(allLabs.map((l) => [l.id, l]));

      const sessions: SimSessionItem[] = allEntries
        .filter((e) => activeIds.has(e.timetableVersionId) && e.entryType !== 'FIXED_EVENT')
        .map((e) => {
          const ver = verMap.get(e.timetableVersionId)!;
          const sec = secMap.get(ver.sectionId);
          const dept = deptMap.get(ver.departmentId);
          return {
            versionId: ver.id,
            sectionId: ver.sectionId,
            sectionName: sec?.name ?? '',
            departmentCode: dept?.code ?? '',
            studentCount: sec?.studentCount ?? 60,
            dayOfWeek: e.dayOfWeek as DayOfWeek,
            slotNumber: e.slotNumber,
            durationSlots: e.durationSlots || 1,
            subjectCode: e.subjectId ? subjMap.get(e.subjectId)?.code ?? '' : '',
            subjectName: e.subjectId ? subjMap.get(e.subjectId)?.name ?? '' : '',
            entryType: e.entryType,
            facultyId: e.facultyId,
            facultyName: e.facultyId ? facMap.get(e.facultyId)?.fullName ?? '' : '',
            classroomId: e.classroomId,
            classroomCode: e.classroomId ? roomMap.get(e.classroomId)?.roomNumber ?? '' : '',
            laboratoryId: e.laboratoryId,
            laboratoryCode: e.laboratoryId ? labMap.get(e.laboratoryId)?.labCode ?? '' : '',
          };
        });

      const result = simulateWhatIfImpact({
        scenarioType,
        sessions,
        classrooms: allRooms.map((r) => ({
          id: r.id,
          code: r.roomNumber,
          name: `${r.building} · ${r.roomNumber}`,
          capacity: r.capacity,
          isLab: false,
        })),
        laboratories: allLabs.map((l) => ({
          id: l.id,
          code: l.labCode,
          name: l.name,
          capacity: l.capacity,
          isLab: true,
        })),
        facultyList: allFac.map((f) => ({
          id: f.id,
          fullName: f.fullName,
          maxWeeklyHours: f.maxWeeklyHours,
          departmentId: f.departmentId,
        })),
        offlineClassroomId: offlineClassroomId ? Number(offlineClassroomId) : undefined,
        offlineLaboratoryId: offlineLaboratoryId ? Number(offlineLaboratoryId) : undefined,
        targetFacultyId: targetFacultyId ? Number(targetFacultyId) : undefined,
        newMaxWeeklyHours: newMaxWeeklyHours !== undefined ? Number(newMaxWeeklyHours) : undefined,
        targetSectionId: targetSectionId ? Number(targetSectionId) : undefined,
        newStudentCount: newStudentCount !== undefined ? Number(newStudentCount) : undefined,
      });

      res.json(result);
    } catch (err) {
      console.error('What-if simulation failed:', err);
      res.status(500).json({ error: 'Unable to run what-if impact simulation.' });
    }
  },
);

// Public QR Room Door Schedule Feed (Classroom or Laboratory)
apiRouter.get('/public/room-door/:kind/:id', async (req: Request, res: Response) => {
  try {
    const kind = String(req.params.kind || '').toUpperCase();
    const resourceId = Number(req.params.id);
    if (!['CLASSROOM', 'LABORATORY'].includes(kind) || !resourceId) {
      res.status(400).json({ error: 'Invalid room resource specifier.' });
      return;
    }

    const [
      [inst],
      [activeYear],
      allDepts,
      allSecs,
      allSubj,
      allFac,
      allRooms,
      allLabs,
      allSlots,
      allVersions,
      approvedAdjs,
    ] = await Promise.all([
      db.select().from(institutions).limit(1),
      db.select().from(academicYears).where(eq(academicYears.isActive, true)).limit(1),
      db.select().from(departments),
      db.select().from(sections),
      db.select().from(subjects),
      db.select().from(faculty),
      db.select().from(classrooms),
      db.select().from(laboratories),
      db.select().from(timeSlots),
      db.select().from(timetableVersions),
      db
        .select()
        .from(scheduleAdjustments)
        .where(eq(scheduleAdjustments.status, 'APPROVED'))
        .orderBy(desc(scheduleAdjustments.effectiveDate)),
    ]);

    const room = kind === 'CLASSROOM' ? allRooms.find((r) => r.id === resourceId) : undefined;
    const lab = kind === 'LABORATORY' ? allLabs.find((l) => l.id === resourceId) : undefined;
    if (!room && !lab) {
      res.status(404).json({ error: 'Classroom or laboratory not found.' });
      return;
    }

    const deptMap = new Map(allDepts.map((d) => [d.id, d]));
    const secMap = new Map(allSecs.map((s) => [s.id, s]));
    const subjMap = new Map(allSubj.map((s) => [s.id, s]));
    const facMap = new Map(allFac.map((f) => [f.id, f]));

    const activeIds = selectLatestActiveVersionIds(
      allVersions.map((v) => ({
        id: v.id,
        sectionId: v.sectionId,
        versionNumber: v.versionNumber,
        status: v.status as TimetableStatus,
      })),
    );
    const activeVerList = allVersions.filter((v) => activeIds.has(v.id));
    const verMap = new Map(activeVerList.map((v) => [v.id, v]));
    const verIds = activeVerList.map((v) => v.id);

    const entries =
      verIds.length > 0
        ? await db
            .select()
            .from(timetableEntries)
            .where(
              and(
                inArray(timetableEntries.timetableVersionId, verIds),
                kind === 'CLASSROOM'
                  ? eq(timetableEntries.classroomId, resourceId)
                  : eq(timetableEntries.laboratoryId, resourceId),
              ),
            )
        : [];

    const roomAdjs = approvedAdjs
      .filter((a) =>
        kind === 'CLASSROOM'
          ? a.targetClassroomId === resourceId
          : a.targetLaboratoryId === resourceId,
      )
      .slice(0, 6);

    const deptId = room ? room.departmentId : lab!.departmentId;
    const ownerDept = deptId ? deptMap.get(deptId) : undefined;

    res.json({
      institution: {
        name: inst?.name ?? 'SmartTime AI University',
        code: inst?.code ?? 'NIET',
        academicYear: activeYear?.name ?? '2026-27',
        term: activeYear?.term ?? 'Odd Semester',
      },
      resource: {
        id: resourceId,
        kind,
        code: room ? room.roomNumber : lab!.labCode,
        title: room ? `Classroom ${room.roomNumber}` : lab!.name,
        building: room ? room.building : lab!.building,
        floor: room ? room.floor : 1,
        capacity: room ? room.capacity : lab!.capacity,
        subType: room ? room.roomType : lab!.labType,
        departmentName: ownerDept ? `${ownerDept.code} — ${ownerDept.name}` : 'Shared Institutional Pool',
        isShared: room ? room.isShared : lab!.isShared,
      },
      timeSlots: allSlots.sort((a, b) => a.slotNumber - b.slotNumber),
      entries: entries.map((e) => {
        const ver = verMap.get(e.timetableVersionId);
        return {
          ...e,
          sectionName: ver ? secMap.get(ver.sectionId)?.name ?? '' : '',
          versionStatus: ver?.status ?? 'DRAFT',
          subjectCode: e.subjectId ? subjMap.get(e.subjectId)?.code ?? '' : 'EVENT',
          subjectName: e.subjectId ? subjMap.get(e.subjectId)?.name ?? '' : e.notes || 'Fixed Event',
          facultyName: e.facultyId ? facMap.get(e.facultyId)?.fullName ?? '' : '',
          classroomCode: room ? room.roomNumber : '',
          laboratoryCode: lab ? lab.labCode : '',
        };
      }),
      activeAdjustments: roomAdjs.map((a) => ({
        id: a.id,
        adjustmentType: a.adjustmentType,
        effectiveDate: a.effectiveDate,
        originalDay: a.originalDay,
        originalSlot: a.originalSlot,
        targetDay: a.targetDay,
        targetSlot: a.targetSlot,
        sectionName: secMap.get(a.sectionId)?.name ?? '',
        subjectCode: a.subjectId ? subjMap.get(a.subjectId)?.code ?? '' : '',
        originalFacultyName: a.originalFacultyId ? facMap.get(a.originalFacultyId)?.fullName ?? '' : '',
        replacementFacultyName: a.replacementFacultyId ? facMap.get(a.replacementFacultyId)?.fullName ?? null : null,
        reason: a.reason,
      })),
    });
  } catch (err) {
    console.error('Room door feed failed:', err);
    res.status(500).json({ error: 'Unable to load room door schedule.' });
  }
});

// ============================================================
// LIVE FREE-ROOM FINDER & AD-HOC ROOM BOOKINGS
// ============================================================

apiRouter.get('/room-finder', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const today = new Date();
    const defaultDate = new Date(today.getTime() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const dateStr = String(req.query.date || defaultDate).slice(0, 10);
    const derivedDay = isoDateToWeekday(dateStr);
    const dayParam = String(req.query.day || derivedDay || 'MON').toUpperCase();
    const dayOfWeek = (['MON', 'TUE', 'WED', 'THU', 'FRI'].includes(dayParam)
      ? dayParam
      : 'MON') as DayOfWeek;
    const slotNumber = Math.max(1, Number(req.query.slotNumber || 2));
    const durationSlots = Math.max(1, Math.min(3, Number(req.query.durationSlots || 1)));
    const kindFilter = String(req.query.kind || 'ALL').toUpperCase() as 'ALL' | RoomKind;
    const buildingFilter = String(req.query.building || 'ALL');
    const minCapacity = Math.max(0, Number(req.query.minCapacity || 0));
    const freeOnly = String(req.query.freeOnly || 'false') === 'true';
    const searchQuery = String(req.query.q || '');

    const [
      allDepts,
      allSecs,
      allRooms,
      allLabs,
      allSlots,
      allVersions,
      allEntries,
      approvedAdjs,
      allBookings,
      allUsers,
    ] = await Promise.all([
      db.select().from(departments),
      db.select().from(sections),
      db.select().from(classrooms),
      db.select().from(laboratories),
      db.select().from(timeSlots),
      db.select().from(timetableVersions),
      db.select().from(timetableEntries),
      db.select().from(scheduleAdjustments).where(eq(scheduleAdjustments.status, 'APPROVED')),
      db.select().from(roomBookings).orderBy(desc(roomBookings.createdAt)),
      db.select().from(users),
    ]);

    const deptMap = new Map(allDepts.map((d) => [d.id, d]));
    const secMap = new Map(allSecs.map((s) => [s.id, s]));
    const userMap = new Map(allUsers.map((u) => [u.id, u]));
    const roomMap = new Map(allRooms.map((r) => [r.id, r]));
    const labMap = new Map(allLabs.map((l) => [l.id, l]));

    const activeVersionIds = selectLatestActiveVersionIds(
      allVersions.map((v) => ({
        id: v.id,
        sectionId: v.sectionId,
        versionNumber: v.versionNumber,
        status: v.status as TimetableStatus,
      })),
    );
    const verMap = new Map(allVersions.map((v) => [v.id, v]));

    const activeEntries = allEntries
      .filter((e) => activeVersionIds.has(e.timetableVersionId))
      .map((e) => {
        const ver = verMap.get(e.timetableVersionId)!;
        return {
          timetableVersionId: e.timetableVersionId,
          sectionId: ver.sectionId,
          sectionName: secMap.get(ver.sectionId)?.name ?? '',
          dayOfWeek: e.dayOfWeek as DayOfWeek,
          slotNumber: e.slotNumber,
          durationSlots: e.durationSlots || 1,
          facultyId: e.facultyId,
          classroomId: e.classroomId,
          laboratoryId: e.laboratoryId,
        };
      });

    const directory: RoomDirectoryItem[] = [
      ...allRooms.map((r) => ({
        id: r.id,
        kind: 'CLASSROOM' as const,
        code: r.roomNumber,
        name: `Classroom ${r.roomNumber}`,
        building: r.building,
        floor: r.floor,
        capacity: r.capacity,
        subType: r.roomType,
        departmentId: r.departmentId,
        departmentCode: r.departmentId ? deptMap.get(r.departmentId)?.code ?? 'INST' : 'SHARED',
        isShared: r.isShared,
      })),
      ...allLabs.map((l) => ({
        id: l.id,
        kind: 'LABORATORY' as const,
        code: l.labCode,
        name: l.name,
        building: l.building,
        floor: 1,
        capacity: l.capacity,
        subType: l.labType,
        departmentId: l.departmentId,
        departmentCode: l.departmentId ? deptMap.get(l.departmentId)?.code ?? 'INST' : 'SHARED',
        isShared: l.isShared,
      })),
    ];

    const availability = evaluateLiveRoomAvailability({
      rooms: directory,
      activeEntries,
      approvedAdjustmentsOnDate: approvedAdjs
        .filter((a) => a.effectiveDate === dateStr)
        .map((a) => ({
          id: a.id,
          effectiveDate: a.effectiveDate,
          adjustmentType: a.adjustmentType as AdjustmentType,
          sectionId: a.sectionId,
          originalDay: a.originalDay as DayOfWeek,
          originalSlot: a.originalSlot,
          targetDay: a.targetDay as DayOfWeek | null,
          targetSlot: a.targetSlot,
          durationSlots: a.durationSlots || 1,
          originalFacultyId: a.originalFacultyId,
          replacementFacultyId: a.replacementFacultyId,
          targetClassroomId: a.targetClassroomId,
          targetLaboratoryId: a.targetLaboratoryId,
        })),
      bookingsOnDate: allBookings
        .filter((b) => b.bookingDate === dateStr)
        .map((b) => ({
          id: b.id,
          resourceKind: b.resourceKind as RoomKind,
          classroomId: b.classroomId,
          laboratoryId: b.laboratoryId,
          bookingDate: b.bookingDate,
          dayOfWeek: b.dayOfWeek as DayOfWeek,
          slotNumber: b.slotNumber,
          durationSlots: b.durationSlots,
          purposeTitle: b.purposeTitle,
          status: b.status as BookingStatus,
          requestedByName: userMap.get(b.requestedById)?.fullName ?? 'Staff',
        })),
      date: dateStr,
      dayOfWeek,
      slotNumber,
      durationSlots,
      kindFilter,
      buildingFilter,
      minCapacity,
      freeOnly,
      searchQuery,
    });

    const buildings = Array.from(new Set(directory.map((r) => r.building))).sort();
    const enrichedBookings = allBookings.slice(0, 50).map((b) => {
      const room = b.classroomId ? roomMap.get(b.classroomId) : undefined;
      const lab = b.laboratoryId ? labMap.get(b.laboratoryId) : undefined;
      return {
        ...b,
        resourceCode: room ? room.roomNumber : lab?.labCode ?? '',
        resourceName: room ? `${room.building} · ${room.roomNumber}` : lab?.name ?? '',
        capacity: room ? room.capacity : lab?.capacity ?? 0,
        requestedByName: userMap.get(b.requestedById)?.fullName ?? 'Staff',
        reviewedByName: b.reviewedById ? userMap.get(b.reviewedById)?.fullName ?? null : null,
      };
    });

    res.json({
      query: { date: dateStr, dayOfWeek, slotNumber, durationSlots, isWeekend: derivedDay === null },
      buildings,
      timeSlots: allSlots.sort((a, b) => a.slotNumber - b.slotNumber),
      summary: {
        totalMatching: availability.length,
        freeCount: availability.filter((r) => r.isAvailable).length,
        occupiedCount: availability.filter((r) => !r.isAvailable).length,
        pendingBookingsCount: allBookings.filter((b) => b.status === 'PENDING_APPROVAL').length,
      },
      rooms: availability,
      bookings: enrichedBookings,
    });
  } catch (err) {
    console.error('Room finder lookup failed:', err);
    res.status(500).json({ error: 'Unable to evaluate live room availability.' });
  }
});

apiRouter.post(
  '/room-bookings',
  requireAuth,
  requireRoles('FACULTY', 'DEPT_COORDINATOR', 'INSTITUTE_COORDINATOR', 'HOD', 'ACADEMIC_DEAN', 'PRINCIPAL'),
  async (req: AuthRequest, res: Response) => {
    try {
      const u = req.authUser!;
      const {
        resourceKind,
        resourceId,
        bookingDate,
        dayOfWeek,
        slotNumber,
        durationSlots,
        purposeTitle,
        bookingType,
        expectedAttendees,
        notes,
        approveImmediately,
      } = req.body ?? {};

      const kind = String(resourceKind || '').toUpperCase() as RoomKind;
      const resId = Number(resourceId);
      const slotNum = Number(slotNumber);
      const dur = Math.max(1, Math.min(3, Number(durationSlots || 1)));
      const dateStr = String(bookingDate || '').slice(0, 10);
      const day = String(dayOfWeek || isoDateToWeekday(dateStr) || 'MON').toUpperCase() as DayOfWeek;

      if (!['CLASSROOM', 'LABORATORY'].includes(kind) || !resId || !dateStr || !slotNum || !String(purposeTitle || '').trim()) {
        res.status(400).json({ error: 'Room, booking date, slot, and purpose title are required.' });
        return;
      }

      const [allRooms, allLabs, allVersions, allEntries, approvedAdjs, existingBookings] =
        await Promise.all([
          db.select().from(classrooms),
          db.select().from(laboratories),
          db.select().from(timetableVersions),
          db.select().from(timetableEntries),
          db
            .select()
            .from(scheduleAdjustments)
            .where(and(eq(scheduleAdjustments.status, 'APPROVED'), eq(scheduleAdjustments.effectiveDate, dateStr))),
          db.select().from(roomBookings).where(eq(roomBookings.bookingDate, dateStr)),
        ]);

      const room = kind === 'CLASSROOM' ? allRooms.find((r) => r.id === resId) : undefined;
      const lab = kind === 'LABORATORY' ? allLabs.find((l) => l.id === resId) : undefined;
      if (!room && !lab) {
        res.status(404).json({ error: 'Selected classroom or laboratory not found.' });
        return;
      }

      const activeVersionIds = selectLatestActiveVersionIds(
        allVersions.map((v) => ({
          id: v.id,
          sectionId: v.sectionId,
          versionNumber: v.versionNumber,
          status: v.status as TimetableStatus,
        })),
      );
      const verMap = new Map(allVersions.map((v) => [v.id, v]));

      const evaluated = evaluateLiveRoomAvailability({
        rooms: [
          {
            id: resId,
            kind,
            code: room ? room.roomNumber : lab!.labCode,
            name: room ? `Classroom ${room.roomNumber}` : lab!.name,
            building: room ? room.building : lab!.building,
            floor: room ? room.floor : 1,
            capacity: room ? room.capacity : lab!.capacity,
            subType: room ? room.roomType : lab!.labType,
            departmentId: room ? room.departmentId : lab!.departmentId,
            departmentCode: '',
            isShared: room ? room.isShared : lab!.isShared,
          },
        ],
        activeEntries: allEntries
          .filter((e) => activeVersionIds.has(e.timetableVersionId))
          .map((e) => {
            const ver = verMap.get(e.timetableVersionId)!;
            return {
              timetableVersionId: e.timetableVersionId,
              sectionId: ver.sectionId,
              sectionName: '',
              dayOfWeek: e.dayOfWeek as DayOfWeek,
              slotNumber: e.slotNumber,
              durationSlots: e.durationSlots || 1,
              facultyId: e.facultyId,
              classroomId: e.classroomId,
              laboratoryId: e.laboratoryId,
            };
          }),
        approvedAdjustmentsOnDate: approvedAdjs.map((a) => ({
          id: a.id,
          effectiveDate: a.effectiveDate,
          adjustmentType: a.adjustmentType as AdjustmentType,
          sectionId: a.sectionId,
          originalDay: a.originalDay as DayOfWeek,
          originalSlot: a.originalSlot,
          targetDay: a.targetDay as DayOfWeek | null,
          targetSlot: a.targetSlot,
          durationSlots: a.durationSlots || 1,
          originalFacultyId: a.originalFacultyId,
          replacementFacultyId: a.replacementFacultyId,
          targetClassroomId: a.targetClassroomId,
          targetLaboratoryId: a.targetLaboratoryId,
        })),
        bookingsOnDate: existingBookings.map((b) => ({
          id: b.id,
          resourceKind: b.resourceKind as RoomKind,
          classroomId: b.classroomId,
          laboratoryId: b.laboratoryId,
          bookingDate: b.bookingDate,
          dayOfWeek: b.dayOfWeek as DayOfWeek,
          slotNumber: b.slotNumber,
          durationSlots: b.durationSlots,
          purposeTitle: b.purposeTitle,
          status: b.status as BookingStatus,
        })),
        date: dateStr,
        dayOfWeek: day,
        slotNumber: slotNum,
        durationSlots: dur,
      });

      if (!evaluated[0]?.isAvailable) {
        res.status(409).json({
          error: `Double-booking prevented: ${evaluated[0]?.code ?? 'Room'} is already occupied (${evaluated[0]?.occupiedByLabel ?? 'Conflict'}).`,
        });
        return;
      }

      const canAutoApprove = ['DEPT_COORDINATOR', 'INSTITUTE_COORDINATOR', 'HOD', 'ACADEMIC_DEAN', 'PRINCIPAL'].includes(
        u.roleCode,
      );
      const willApprove = Boolean(approveImmediately !== false) && canAutoApprove;

      const [created] = await db
        .insert(roomBookings)
        .values({
          resourceKind: kind,
          classroomId: kind === 'CLASSROOM' ? resId : null,
          laboratoryId: kind === 'LABORATORY' ? resId : null,
          departmentId: u.departmentId ?? (room ? room.departmentId : lab!.departmentId),
          bookingDate: dateStr,
          dayOfWeek: day,
          slotNumber: slotNum,
          durationSlots: dur,
          purposeTitle: String(purposeTitle).trim(),
          bookingType: String(bookingType || 'EXTRA_LECTURE'),
          expectedAttendees: Math.max(1, Number(expectedAttendees || 30)),
          status: willApprove ? 'APPROVED' : 'PENDING_APPROVAL',
          requestedById: u.id,
          reviewedById: willApprove ? u.id : null,
          notes: String(notes || '').trim(),
          reviewedAt: willApprove ? new Date() : null,
        })
        .returning();

      await recordAudit(
        req,
        willApprove ? 'ROOM_BOOKING_APPROVED' : 'ROOM_BOOKING_REQUESTED',
        'room_booking',
        created.id,
        { resourceKind: kind, resourceId: resId, date: dateStr, slot: slotNum, purpose: created.purposeTitle },
      );

      res.status(201).json({ booking: created });
    } catch (err) {
      console.error('Room booking failed:', err);
      res.status(500).json({ error: 'Unable to create ad-hoc room booking.' });
    }
  },
);

apiRouter.post(
  '/room-bookings/:id/decision',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const u = req.authUser!;
      const bookingId = Number(req.params.id);
      const action = String(req.body?.action || '').toUpperCase();
      if (!['APPROVE', 'REJECT', 'CANCEL'].includes(action)) {
        res.status(400).json({ error: 'Action must be APPROVE, REJECT, or CANCEL.' });
        return;
      }

      const [existing] = await db
        .select()
        .from(roomBookings)
        .where(eq(roomBookings.id, bookingId))
        .limit(1);
      if (!existing) {
        res.status(404).json({ error: 'Room booking not found.' });
        return;
      }

      const canReview = ['DEPT_COORDINATOR', 'INSTITUTE_COORDINATOR', 'HOD', 'ACADEMIC_DEAN', 'PRINCIPAL'].includes(
        u.roleCode,
      );
      if ((action === 'APPROVE' || action === 'REJECT') && !canReview) {
        res.status(403).json({ error: 'Only academic coordinators or authorities may approve/reject room bookings.' });
        return;
      }
      if (action === 'CANCEL' && !canReview && existing.requestedById !== u.id) {
        res.status(403).json({ error: 'You may only cancel your own booking request.' });
        return;
      }

      const nextStatus = action === 'APPROVE' ? 'APPROVED' : action === 'REJECT' ? 'REJECTED' : 'CANCELLED';
      const [updated] = await db
        .update(roomBookings)
        .set({
          status: nextStatus,
          reviewedById: u.id,
          reviewedAt: new Date(),
        })
        .where(eq(roomBookings.id, bookingId))
        .returning();

      await recordAudit(req, `ROOM_BOOKING_${nextStatus}`, 'room_booking', bookingId, {
        purpose: updated.purposeTitle,
        date: updated.bookingDate,
      });

      res.json({ booking: updated });
    } catch (err) {
      console.error('Room booking decision failed:', err);
      res.status(500).json({ error: 'Unable to update room booking status.' });
    }
  },
);

// ============================================================
// FACULTY LEAVE SELF-SERVICE & BALANCED COVERAGE WORKFLOW
// ============================================================

async function computeLeaveCoverageContext(facultyId: number, startDate: string, endDate: string) {
  const [
    allDepts,
    allSecs,
    allSubj,
    allFac,
    allFacSub,
    allAvail,
    allRooms,
    allLabs,
    allVersions,
    allEntries,
    approvedAdjs,
  ] = await Promise.all([
    db.select().from(departments),
    db.select().from(sections),
    db.select().from(subjects),
    db.select().from(faculty),
    db.select().from(facultySubjects),
    db.select().from(facultyAvailability),
    db.select().from(classrooms),
    db.select().from(laboratories),
    db.select().from(timetableVersions),
    db.select().from(timetableEntries),
    db.select().from(scheduleAdjustments).where(eq(scheduleAdjustments.status, 'APPROVED')),
  ]);

  const deptMap = new Map(allDepts.map((d) => [d.id, d]));
  const secMap = new Map(allSecs.map((s) => [s.id, s]));
  const subjMap = new Map(allSubj.map((s) => [s.id, s]));
  const roomMap = new Map(allRooms.map((r) => [r.id, r]));
  const labMap = new Map(allLabs.map((l) => [l.id, l]));

  const activeIds = selectLatestActiveVersionIds(
    allVersions.map((v) => ({
      id: v.id,
      sectionId: v.sectionId,
      versionNumber: v.versionNumber,
      status: v.status as TimetableStatus,
    })),
  );
  const verMap = new Map(allVersions.map((v) => [v.id, v]));

  const activeEntries = allEntries.filter((e) => activeIds.has(e.timetableVersionId));
  const dutyCounts: Record<number, number> = {};
  for (const adj of approvedAdjs) {
    if (adj.replacementFacultyId && adj.adjustmentType === 'SUBSTITUTION') {
      dutyCounts[adj.replacementFacultyId] = (dutyCounts[adj.replacementFacultyId] ?? 0) + 1;
    }
  }

  const suggestions = buildBalancedLeaveCoveragePlan({
    facultyId,
    startDate,
    endDate,
    affectedCandidateEntries: activeEntries.map((e) => {
      const ver = verMap.get(e.timetableVersionId)!;
      const sec = secMap.get(ver.sectionId);
      const subj = e.subjectId ? subjMap.get(e.subjectId) : undefined;
      const room = e.classroomId ? roomMap.get(e.classroomId) : undefined;
      const lab = e.laboratoryId ? labMap.get(e.laboratoryId) : undefined;
      return {
        timetableVersionId: e.timetableVersionId,
        timetableEntryId: e.id,
        departmentId: ver.departmentId,
        sectionId: ver.sectionId,
        sectionName: sec?.name ?? '',
        studentCount: sec?.studentCount ?? 60,
        dayOfWeek: e.dayOfWeek as DayOfWeek,
        slotNumber: e.slotNumber,
        durationSlots: e.durationSlots || 1,
        subjectId: e.subjectId,
        subjectCode: subj?.code ?? '',
        subjectName: subj?.name ?? '',
        entryType: e.entryType as 'THEORY' | 'PRACTICAL' | 'TUTORIAL' | 'FIXED_EVENT',
        facultyId: e.facultyId,
        classroomId: e.classroomId,
        laboratoryId: e.laboratoryId,
        roomLabel: lab?.labCode ?? room?.roomNumber ?? 'TBD',
      };
    }),
    facultyList: allFac.map((f) => ({
      ...f,
      departmentCode: deptMap.get(f.departmentId)?.code ?? '',
    })),
    facultySubjectMappings: allFacSub.map((fs) => ({
      facultyId: fs.facultyId,
      subjectId: fs.subjectId,
    })),
    facultyAvailability: allAvail.map((a) => ({
      facultyId: a.facultyId,
      dayOfWeek: a.dayOfWeek as DayOfWeek,
      slotNumber: a.slotNumber,
      isAvailable: a.isAvailable,
    })),
    allActiveEntries: activeEntries.map((e) => {
      const ver = verMap.get(e.timetableVersionId)!;
      return {
        timetableVersionId: e.timetableVersionId,
        sectionId: ver.sectionId,
        sectionName: secMap.get(ver.sectionId)?.name ?? '',
        dayOfWeek: e.dayOfWeek as DayOfWeek,
        slotNumber: e.slotNumber,
        durationSlots: e.durationSlots || 1,
        facultyId: e.facultyId,
        classroomId: e.classroomId,
        laboratoryId: e.laboratoryId,
      };
    }),
    existingApprovedAdjustments: approvedAdjs.map((a) => ({
      id: a.id,
      effectiveDate: a.effectiveDate,
      adjustmentType: a.adjustmentType as AdjustmentType,
      sectionId: a.sectionId,
      originalDay: a.originalDay as DayOfWeek,
      originalSlot: a.originalSlot,
      targetDay: a.targetDay as DayOfWeek | null,
      targetSlot: a.targetSlot,
      durationSlots: a.durationSlots || 1,
      originalFacultyId: a.originalFacultyId,
      replacementFacultyId: a.replacementFacultyId,
      targetClassroomId: a.targetClassroomId,
      targetLaboratoryId: a.targetLaboratoryId,
    })),
    existingDutyCounts: dutyCounts,
  });

  return { suggestions, dutyCounts, allFac };
}

apiRouter.get('/leave-requests', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const u = req.authUser!;
    const [allLeaves, allFac, allDepts, allUsers, approvedAdjs] = await Promise.all([
      db.select().from(facultyLeaveRequests).orderBy(desc(facultyLeaveRequests.createdAt)),
      db.select().from(faculty),
      db.select().from(departments),
      db.select().from(users),
      db.select().from(scheduleAdjustments).where(eq(scheduleAdjustments.status, 'APPROVED')),
    ]);

    const facMap = new Map(allFac.map((f) => [f.id, f]));
    const deptMap = new Map(allDepts.map((d) => [d.id, d]));
    const userMap = new Map(allUsers.map((x) => [x.id, x]));

    let visible = allLeaves;
    if (u.roleCode === 'FACULTY') {
      const ownFac = allFac.find((f) => f.userId === u.id || f.email === u.email);
      visible = visible.filter((l) => l.requestedById === u.id || (ownFac && l.facultyId === ownFac.id));
    } else if ((u.roleCode === 'DEPT_COORDINATOR' || u.roleCode === 'HOD') && u.departmentId) {
      visible = visible.filter((l) => l.departmentId === u.departmentId);
    }

    const dutyCountMap = new Map<number, number>();
    for (const adj of approvedAdjs) {
      if (adj.replacementFacultyId && adj.adjustmentType === 'SUBSTITUTION') {
        dutyCountMap.set(adj.replacementFacultyId, (dutyCountMap.get(adj.replacementFacultyId) ?? 0) + 1);
      }
    }

    const scopedFac =
      (u.roleCode === 'DEPT_COORDINATOR' || u.roleCode === 'HOD') && u.departmentId
        ? allFac.filter((f) => f.departmentId === u.departmentId)
        : allFac;

    const dutyBalance = scopedFac
      .map((f) => ({
        facultyId: f.id,
        fullName: f.fullName,
        employeeCode: f.employeeCode,
        departmentCode: deptMap.get(f.departmentId)?.code ?? '',
        designation: f.designation,
        coverDutiesCount: dutyCountMap.get(f.id) ?? 0,
        maxWeeklyHours: f.maxWeeklyHours,
      }))
      .sort((a, b) => a.coverDutiesCount - b.coverDutiesCount);

    res.json({
      leaveRequests: visible.map((l) => ({
        ...l,
        facultyName: facMap.get(l.facultyId)?.fullName ?? 'Faculty',
        employeeCode: facMap.get(l.facultyId)?.employeeCode ?? '',
        departmentCode: deptMap.get(l.departmentId)?.code ?? '',
        requestedByName: userMap.get(l.requestedById)?.fullName ?? '',
        reviewedByName: l.reviewedById ? userMap.get(l.reviewedById)?.fullName ?? null : null,
      })),
      dutyBalance,
    });
  } catch (err) {
    console.error('Failed to list leave requests:', err);
    res.status(500).json({ error: 'Unable to load faculty leave requests.' });
  }
});

apiRouter.post(
  '/leave-requests/preview',
  requireAuth,
  requireRoles('FACULTY', 'DEPT_COORDINATOR', 'INSTITUTE_COORDINATOR', 'HOD', 'PRINCIPAL'),
  async (req: AuthRequest, res: Response) => {
    try {
      const u = req.authUser!;
      const allFac = await db.select().from(faculty);
      let targetFacId = Number(req.body?.facultyId || 0);
      if (!targetFacId && u.roleCode === 'FACULTY') {
        targetFacId = allFac.find((f) => f.userId === u.id || f.email === u.email)?.id ?? 0;
      }
      const startDate = String(req.body?.startDate || '').slice(0, 10);
      const endDate = String(req.body?.endDate || startDate).slice(0, 10);

      if (!targetFacId || !startDate) {
        res.status(400).json({ error: 'Faculty member and start date are required.' });
        return;
      }

      const { suggestions } = await computeLeaveCoverageContext(targetFacId, startDate, endDate);
      res.json({
        facultyId: targetFacId,
        startDate,
        endDate,
        affectedSessionsCount: suggestions.length,
        suggestions,
      });
    } catch (err) {
      console.error('Leave preview failed:', err);
      res.status(500).json({ error: 'Unable to compute affected sessions for leave range.' });
    }
  },
);

apiRouter.post(
  '/leave-requests',
  requireAuth,
  requireRoles('FACULTY', 'DEPT_COORDINATOR', 'INSTITUTE_COORDINATOR', 'HOD', 'PRINCIPAL'),
  async (req: AuthRequest, res: Response) => {
    try {
      const u = req.authUser!;
      const allFac = await db.select().from(faculty);
      let targetFacId = Number(req.body?.facultyId || 0);
      if (!targetFacId || u.roleCode === 'FACULTY') {
        const own = allFac.find((f) => f.userId === u.id || f.email === u.email);
        if (u.roleCode === 'FACULTY' && own) targetFacId = own.id;
      }
      const fac = allFac.find((f) => f.id === targetFacId);
      if (!fac) {
        res.status(404).json({ error: 'Faculty profile not found.' });
        return;
      }

      const startDate = String(req.body?.startDate || '').slice(0, 10);
      const endDate = String(req.body?.endDate || startDate).slice(0, 10);
      const leaveType = String(req.body?.leaveType || 'CASUAL').toUpperCase();
      const reason = String(req.body?.reason || '').trim();
      if (!startDate || !endDate || !reason) {
        res.status(400).json({ error: 'Start date, end date, and leave reason are required.' });
        return;
      }

      const { suggestions } = await computeLeaveCoverageContext(fac.id, startDate, endDate);
      const proposedCoverage = Array.isArray(req.body?.proposedCoverage)
        ? req.body.proposedCoverage
        : suggestions.map((s) => ({
            effectiveDate: s.effectiveDate,
            dayOfWeek: s.dayOfWeek,
            slotNumber: s.slotNumber,
            timetableVersionId: s.timetableVersionId,
            timetableEntryId: s.timetableEntryId,
            sectionId: s.sectionId,
            sectionName: s.sectionName,
            subjectCode: s.subjectCode,
            subjectName: s.subjectName,
            replacementFacultyId: s.suggestedFacultyId,
            replacementFacultyName: s.suggestedFacultyName,
            action: s.action,
          }));

      const [created] = await db
        .insert(facultyLeaveRequests)
        .values({
          facultyId: fac.id,
          departmentId: fac.departmentId,
          leaveType,
          startDate,
          endDate,
          reason,
          affectedSessionsCount: proposedCoverage.length,
          proposedCoverage,
          status: 'PENDING_APPROVAL',
          requestedById: u.id,
        })
        .returning();

      await recordAudit(req, 'FACULTY_LEAVE_REQUESTED', 'faculty_leave', created.id, {
        facultyName: fac.fullName,
        startDate,
        endDate,
        affectedSessionsCount: created.affectedSessionsCount,
      });

      res.status(201).json({ leaveRequest: created });
    } catch (err) {
      console.error('Create leave request failed:', err);
      res.status(500).json({ error: 'Unable to submit faculty leave request.' });
    }
  },
);

apiRouter.post(
  '/leave-requests/:id/decision',
  requireAuth,
  requireRoles('DEPT_COORDINATOR', 'INSTITUTE_COORDINATOR', 'HOD', 'PRINCIPAL'),
  async (req: AuthRequest, res: Response) => {
    try {
      const u = req.authUser!;
      const leaveId = Number(req.params.id);
      const action = String(req.body?.action || '').toUpperCase();
      const remarks = String(req.body?.remarks || '').trim();
      const coverageOverrides = Array.isArray(req.body?.coverage) ? req.body.coverage : null;

      if (!['APPROVE', 'REJECT'].includes(action)) {
        res.status(400).json({ error: 'Action must be APPROVE or REJECT.' });
        return;
      }

      const [existing] = await db
        .select()
        .from(facultyLeaveRequests)
        .where(eq(facultyLeaveRequests.id, leaveId))
        .limit(1);
      if (!existing) {
        res.status(404).json({ error: 'Leave request not found.' });
        return;
      }
      if (
        (u.roleCode === 'DEPT_COORDINATOR' || u.roleCode === 'HOD') &&
        existing.departmentId !== u.departmentId
      ) {
        res.status(403).json({ error: 'Department authorities may only review leaves in their department.' });
        return;
      }

      if (action === 'REJECT') {
        const [updated] = await db
          .update(facultyLeaveRequests)
          .set({
            status: 'REJECTED',
            reviewedById: u.id,
            reviewRemarks: remarks || 'Declined by academic authority.',
            reviewedAt: new Date(),
          })
          .where(eq(facultyLeaveRequests.id, leaveId))
          .returning();
        await recordAudit(req, 'FACULTY_LEAVE_REJECTED', 'faculty_leave', leaveId, { remarks });
        res.json({ leaveRequest: updated, createdAdjustmentsCount: 0 });
        return;
      }

      // Approve: materialize balanced conflict-free schedule adjustments & notify!
      const coveragePlan = coverageOverrides ?? existing.proposedCoverage ?? [];
      const createdIds: number[] = [];

      for (const item of coveragePlan) {
        if (!item.timetableVersionId || !item.timetableEntryId) continue;
        const [entry] = await db
          .select()
          .from(timetableEntries)
          .where(eq(timetableEntries.id, Number(item.timetableEntryId)))
          .limit(1);
        if (!entry) continue;

        const isSub = item.action !== 'CANCEL' && Boolean(item.replacementFacultyId);
        const [adj] = await db
          .insert(scheduleAdjustments)
          .values({
            timetableVersionId: Number(item.timetableVersionId),
            timetableEntryId: entry.id,
            departmentId: existing.departmentId,
            sectionId: Number(item.sectionId),
            adjustmentType: isSub ? 'SUBSTITUTION' : 'CANCELLATION',
            effectiveDate: String(item.effectiveDate),
            originalDay: entry.dayOfWeek,
            originalSlot: entry.slotNumber,
            durationSlots: entry.durationSlots || 1,
            subjectId: entry.subjectId,
            originalFacultyId: existing.facultyId,
            replacementFacultyId: isSub ? Number(item.replacementFacultyId) : null,
            targetDay: entry.dayOfWeek,
            targetSlot: entry.slotNumber,
            targetClassroomId: entry.classroomId,
            targetLaboratoryId: entry.laboratoryId,
            reason: `${existing.leaveType} Leave: ${existing.reason}`,
            status: 'APPROVED',
            requestedById: existing.requestedById,
            reviewedById: u.id,
            reviewRemarks: remarks || 'Auto-covered via balanced leave approval workflow.',
            reviewedAt: new Date(),
          })
          .returning();

        createdIds.push(adj.id);
        await dispatchAdjustmentNotifications(adj.id);
      }

      const [updated] = await db
        .update(facultyLeaveRequests)
        .set({
          status: 'APPROVED',
          proposedCoverage: coveragePlan,
          reviewedById: u.id,
          reviewRemarks: remarks || `Approved with ${createdIds.length} balanced schedule update(s).`,
          reviewedAt: new Date(),
        })
        .where(eq(facultyLeaveRequests.id, leaveId))
        .returning();

      await recordAudit(req, 'FACULTY_LEAVE_APPROVED', 'faculty_leave', leaveId, {
        createdAdjustmentsCount: createdIds.length,
      });

      res.json({ leaveRequest: updated, createdAdjustmentsCount: createdIds.length });
    } catch (err) {
      console.error('Leave decision failed:', err);
      res.status(500).json({ error: 'Unable to process faculty leave decision.' });
    }
  },
);

// ---------------------------------------------------------------------------
// Bulk CSV / Excel Import & Semester Rollover Wizard APIs
// ---------------------------------------------------------------------------

const VALID_IMPORT_ENTITIES: ImportEntityType[] = [
  'FACULTY',
  'CLASSROOMS',
  'LABORATORIES',
  'SUBJECTS',
  'SECTIONS',
];

async function buildImportContext(): Promise<{
  context: ExistingImportContext;
  depts: Array<typeof departments.$inferSelect>;
  instId: number;
  activeYear: typeof academicYears.$inferSelect | undefined;
  allSemesters: Array<typeof semesters.$inferSelect>;
  allFaculty: Array<typeof faculty.$inferSelect>;
  allRooms: Array<typeof classrooms.$inferSelect>;
  allLabs: Array<typeof laboratories.$inferSelect>;
  allSubjects: Array<typeof subjects.$inferSelect>;
  allSections: Array<typeof sections.$inferSelect>;
}> {
  const [insts, depts, years, allSemesters, allFaculty, allRooms, allLabs, allSubjects, allSections] =
    await Promise.all([
      db.select().from(institutions),
      db.select().from(departments),
      db.select().from(academicYears),
      db.select().from(semesters),
      db.select().from(faculty),
      db.select().from(classrooms),
      db.select().from(laboratories),
      db.select().from(subjects),
      db.select().from(sections),
    ]);

  const deptById = new Map(depts.map((d) => [d.id, d]));
  const semById = new Map(allSemesters.map((s) => [s.id, s]));
  const activeYear = years.find((y) => y.isActive) ?? years[0];

  const existingSectionKeys = allSections.map((sec) => {
    const deptCode = deptById.get(sec.departmentId)?.code ?? '';
    const semNum = semById.get(sec.semesterId)?.number ?? 0;
    return `${deptCode.toUpperCase()}::${semNum}::${sec.name.toUpperCase()}`;
  });

  return {
    context: {
      departmentCodes: depts.map((d) => d.code),
      existingFacultyCodes: allFaculty.map((f) => f.employeeCode),
      existingFacultyEmails: allFaculty.map((f) => f.email),
      existingRoomNumbers: allRooms.map((r) => r.roomNumber),
      existingLabCodes: allLabs.map((l) => l.labCode),
      existingSubjectCodes: allSubjects.map((s) => s.code),
      existingSectionKeys,
    },
    depts,
    instId: insts[0]?.id ?? 1,
    activeYear,
    allSemesters,
    allFaculty,
    allRooms,
    allLabs,
    allSubjects,
    allSections,
  };
}

apiRouter.post(
  '/import/preview',
  requireAuth,
  requireRoles('DEPT_COORDINATOR', 'INSTITUTE_COORDINATOR', 'HOD', 'ACADEMIC_DEAN', 'PRINCIPAL'),
  async (req: AuthRequest, res: Response) => {
    try {
      const entityType = String(req.body?.entityType ?? '').toUpperCase() as ImportEntityType;
      const rows = Array.isArray(req.body?.rows)
        ? (req.body.rows as Array<Record<string, string>>)
        : [];
      if (!VALID_IMPORT_ENTITIES.includes(entityType)) {
        res.status(400).json({ error: 'Unsupported import entityType.' });
        return;
      }
      if (rows.length > 500) {
        res.status(400).json({ error: 'Maximum 500 rows allowed per import batch.' });
        return;
      }
      const { context, depts } = await buildImportContext();
      const validation = validateImportRows(entityType, rows, context);
      res.json({
        validation,
        availableDepartments: depts.map((d) => ({ code: d.code, name: d.name })),
      });
    } catch (err) {
      console.error('Import preview failed:', err);
      res.status(500).json({ error: 'Unable to validate uploaded rows.' });
    }
  },
);

apiRouter.post(
  '/import/commit',
  requireAuth,
  requireRoles('DEPT_COORDINATOR', 'INSTITUTE_COORDINATOR', 'HOD', 'ACADEMIC_DEAN', 'PRINCIPAL'),
  async (req: AuthRequest, res: Response) => {
    try {
      const entityType = String(req.body?.entityType ?? '').toUpperCase() as ImportEntityType;
      const rows = Array.isArray(req.body?.rows)
        ? (req.body.rows as Array<Record<string, string>>)
        : [];
      const skipInvalid = req.body?.skipInvalid !== false;

      if (!VALID_IMPORT_ENTITIES.includes(entityType)) {
        res.status(400).json({ error: 'Unsupported import entityType.' });
        return;
      }
      if (rows.length === 0) {
        res.status(400).json({ error: 'No rows provided for import.' });
        return;
      }
      if (rows.length > 500) {
        res.status(400).json({ error: 'Maximum 500 rows allowed per import batch.' });
        return;
      }

      const {
        context,
        depts,
        instId,
        activeYear,
        allSemesters,
        allFaculty,
        allRooms,
        allLabs,
        allSubjects,
        allSections,
      } = await buildImportContext();

      const validation = validateImportRows(entityType, rows, context);
      if (!skipInvalid && validation.summary.errorCount > 0) {
        res.status(400).json({
          error: `Batch contains ${validation.summary.errorCount} validation error(s). Fix rows or enable skip-invalid.`,
          validation,
        });
        return;
      }

      const deptByCode = new Map(depts.map((d) => [d.code.toUpperCase(), d]));
      let created = 0;
      let updated = 0;
      const skippedErrors = validation.summary.errorCount;

      const validRows = validation.rows.filter((r) => r.action !== 'ERROR');

      for (const item of validRows) {
        const n = item.normalized;
        if (entityType === 'FACULTY') {
          const dept = deptByCode.get(String(n.departmentCode));
          if (!dept) continue;
          const existing = allFaculty.find(
            (f) =>
              f.employeeCode.toUpperCase() === String(n.employeeCode) ||
              f.email.toLowerCase() === String(n.email),
          );
          if (existing) {
            await db
              .update(faculty)
              .set({
                fullName: String(n.fullName),
                email: String(n.email),
                designation: String(n.designation),
                departmentId: dept.id,
                maxWeeklyHours: Number(n.maxWeeklyHours),
                maxDailyHours: Number(n.maxDailyHours),
                specialization: String(n.specialization ?? ''),
              })
              .where(eq(faculty.id, existing.id));
            updated++;
          } else {
            await db.insert(faculty).values({
              employeeCode: String(n.employeeCode),
              fullName: String(n.fullName),
              email: String(n.email),
              designation: String(n.designation),
              departmentId: dept.id,
              maxWeeklyHours: Number(n.maxWeeklyHours),
              maxDailyHours: Number(n.maxDailyHours),
              specialization: String(n.specialization ?? ''),
            });
            created++;
          }
        } else if (entityType === 'CLASSROOMS') {
          const dept = n.departmentCode ? deptByCode.get(String(n.departmentCode)) : null;
          const existing = allRooms.find(
            (r) => r.roomNumber.toUpperCase() === String(n.roomNumber),
          );
          if (existing) {
            await db
              .update(classrooms)
              .set({
                building: String(n.building),
                floor: Number(n.floor),
                capacity: Number(n.capacity),
                roomType: String(n.roomType),
                departmentId: dept?.id ?? null,
                hasProjector: Boolean(n.hasProjector),
                isShared: Boolean(n.isShared),
              })
              .where(eq(classrooms.id, existing.id));
            updated++;
          } else {
            await db.insert(classrooms).values({
              institutionId: instId,
              departmentId: dept?.id ?? null,
              roomNumber: String(n.roomNumber),
              building: String(n.building),
              floor: Number(n.floor),
              capacity: Number(n.capacity),
              roomType: String(n.roomType),
              hasProjector: Boolean(n.hasProjector),
              isShared: Boolean(n.isShared),
            });
            created++;
          }
        } else if (entityType === 'LABORATORIES') {
          const dept = n.departmentCode ? deptByCode.get(String(n.departmentCode)) : null;
          const existing = allLabs.find((l) => l.labCode.toUpperCase() === String(n.labCode));
          if (existing) {
            await db
              .update(laboratories)
              .set({
                name: String(n.name),
                building: String(n.building),
                capacity: Number(n.capacity),
                labType: String(n.labType),
                departmentId: dept?.id ?? null,
                equipmentSummary: String(n.equipmentSummary ?? ''),
                isShared: Boolean(n.isShared),
              })
              .where(eq(laboratories.id, existing.id));
            updated++;
          } else {
            await db.insert(laboratories).values({
              institutionId: instId,
              departmentId: dept?.id ?? null,
              labCode: String(n.labCode),
              name: String(n.name),
              building: String(n.building),
              capacity: Number(n.capacity),
              labType: String(n.labType),
              equipmentSummary: String(n.equipmentSummary ?? ''),
              isShared: Boolean(n.isShared),
            });
            created++;
          }
        } else if (entityType === 'SUBJECTS') {
          const dept = deptByCode.get(String(n.departmentCode));
          if (!dept) continue;
          const existing = allSubjects.find((s) => s.code.toUpperCase() === String(n.code));
          if (existing) {
            await db
              .update(subjects)
              .set({
                name: String(n.name),
                departmentId: dept.id,
                semesterNumber: Number(n.semesterNumber),
                category: String(n.category),
                subjectType: String(n.subjectType),
                lectureHoursPerWeek: Number(n.lectureHoursPerWeek),
                practicalHoursPerWeek: Number(n.practicalHoursPerWeek),
                practicalBlockDuration: Number(n.practicalBlockDuration),
                credits: Number(n.credits),
                requiredLabType: n.requiredLabType ? String(n.requiredLabType) : null,
              })
              .where(eq(subjects.id, existing.id));
            updated++;
          } else {
            await db.insert(subjects).values({
              departmentId: dept.id,
              semesterNumber: Number(n.semesterNumber),
              code: String(n.code),
              name: String(n.name),
              category: String(n.category),
              subjectType: String(n.subjectType),
              lectureHoursPerWeek: Number(n.lectureHoursPerWeek),
              practicalHoursPerWeek: Number(n.practicalHoursPerWeek),
              practicalBlockDuration: Number(n.practicalBlockDuration),
              credits: Number(n.credits),
              requiredLabType: n.requiredLabType ? String(n.requiredLabType) : null,
            });
            created++;
          }
        } else if (entityType === 'SECTIONS') {
          const dept = deptByCode.get(String(n.departmentCode));
          if (!dept || !activeYear) continue;
          const semNum = Number(n.semesterNumber);
          let sem = allSemesters.find(
            (s) => s.departmentId === dept.id && s.number === semNum && s.academicYearId === activeYear.id,
          );
          if (!sem) {
            const [newSem] = await db
              .insert(semesters)
              .values({
                academicYearId: activeYear.id,
                departmentId: dept.id,
                number: semNum,
                name: `Semester ${semNum}`,
                isActive: true,
              })
              .returning();
            sem = newSem;
            allSemesters.push(newSem);
          }
          const existing = allSections.find(
            (sec) =>
              sec.departmentId === dept.id &&
              sec.semesterId === sem!.id &&
              sec.name.toUpperCase() === String(n.name),
          );
          if (existing) {
            await db
              .update(sections)
              .set({
                studentCount: Number(n.studentCount),
                advisorName: String(n.advisorName),
                batchYear: String(n.batchYear),
              })
              .where(eq(sections.id, existing.id));
            updated++;
          } else {
            await db.insert(sections).values({
              semesterId: sem.id,
              departmentId: dept.id,
              name: String(n.name),
              studentCount: Number(n.studentCount),
              advisorName: String(n.advisorName),
              batchYear: String(n.batchYear),
            });
            created++;
          }
        }
      }

      await recordAudit(req, 'BULK_IMPORT_COMMITTED', `bulk_${entityType.toLowerCase()}`, entityType, {
        created,
        updated,
        skippedErrors,
        totalSubmitted: rows.length,
      });

      res.json({
        entityType,
        created,
        updated,
        skippedErrors,
        validation,
      });
    } catch (err) {
      console.error('Import commit failed:', err);
      res.status(500).json({ error: 'Unable to commit bulk import batch.' });
    }
  },
);

async function computeRolloverState(params: {
  sourceAcademicYearId: number;
  targetAcademicYearName: string;
  targetTerm: string;
  departmentId?: number | null;
  advanceSemesterNumber: boolean;
  carryOverDutyBalance: boolean;
  cloneEntries: boolean;
}) {
  const [years, depts, allSems, allSecs, allVers, allEntries, allFac, allRooms, allLabs, approvedAdjs] =
    await Promise.all([
      db.select().from(academicYears).orderBy(desc(academicYears.id)),
      db.select().from(departments),
      db.select().from(semesters),
      db.select().from(sections),
      db.select().from(timetableVersions),
      db.select().from(timetableEntries),
      db.select().from(faculty),
      db.select().from(classrooms),
      db.select().from(laboratories),
      db.select().from(scheduleAdjustments).where(eq(scheduleAdjustments.status, 'APPROVED')),
    ]);

  const sourceYear = years.find((y) => y.id === params.sourceAcademicYearId) ?? years.find((y) => y.isActive) ?? years[0];
  if (!sourceYear) {
    throw new Error('No academic year found.');
  }

  const targetYearExisting = years.find(
    (y) =>
      y.name.toLowerCase() === params.targetAcademicYearName.trim().toLowerCase() &&
      y.term.toLowerCase() === params.targetTerm.trim().toLowerCase(),
  );

  const deptById = new Map(depts.map((d) => [d.id, d]));
  const semById = new Map(allSems.map((s) => [s.id, s]));
  const roomById = new Map(allRooms.map((r) => [r.id, r]));
  const labById = new Map(allLabs.map((l) => [l.id, l]));

  const sourceSemIds = new Set(allSems.filter((s) => s.academicYearId === sourceYear.id).map((s) => s.id));
  const targetSemIds = targetYearExisting
    ? new Set(allSems.filter((s) => s.academicYearId === targetYearExisting.id).map((s) => s.id))
    : new Set<number>();

  const existingTargetSectionKeys = allSecs
    .filter((sec) => targetSemIds.has(sec.semesterId))
    .map((sec) => {
      const semNum = semById.get(sec.semesterId)?.number ?? 0;
      return `${sec.departmentId}::${semNum}::${sec.name.toUpperCase()}`;
    });

  const activeSourceVersionIds = selectLatestActiveVersionIds(
    allVers
      .filter((v) => v.academicYearId === sourceYear.id)
      .map((v) => ({
        id: v.id,
        sectionId: v.sectionId,
        versionNumber: v.versionNumber,
        status: v.status as TimetableStatus,
      })),
  );
  const versionById = new Map(allVers.map((v) => [v.id, v]));

  const sourceSections = allSecs.filter((sec) => {
    if (!sourceSemIds.has(sec.semesterId)) return false;
    if (params.departmentId && sec.departmentId !== params.departmentId) return false;
    return true;
  });

  const coverCounts = new Map<number, number>();
  for (const adj of approvedAdjs) {
    if (adj.replacementFacultyId) {
      coverCounts.set(adj.replacementFacultyId, (coverCounts.get(adj.replacementFacultyId) ?? 0) + 1);
    }
  }

  const rolloverSections: RolloverSourceSection[] = sourceSections.map((sec) => {
    const sem = semById.get(sec.semesterId);
    const dept = deptById.get(sec.departmentId);
    const matchedVer = allVers.find(
      (v) => v.sectionId === sec.id && activeSourceVersionIds.has(v.id),
    );
    const entries = matchedVer
      ? allEntries.filter((e) => e.timetableVersionId === matchedVer.id)
      : [];

    const facHoursMap = new Map<number, number>();
    const capWarnings = new Set<string>();
    for (const entry of entries) {
      const dur = entry.durationSlots || 1;
      if (entry.facultyId) {
        facHoursMap.set(entry.facultyId, (facHoursMap.get(entry.facultyId) ?? 0) + dur);
      }
      if (entry.classroomId) {
        const rm = roomById.get(entry.classroomId);
        if (rm && rm.capacity < sec.studentCount) {
          capWarnings.add(`Room ${rm.roomNumber} cap ${rm.capacity} < ${sec.studentCount} students`);
        }
      }
      if (entry.laboratoryId) {
        const lb = labById.get(entry.laboratoryId);
        if (lb && lb.capacity < sec.studentCount) {
          capWarnings.add(`Lab ${lb.labCode} cap ${lb.capacity} < ${sec.studentCount} students`);
        }
      }
    }

    return {
      sectionId: sec.id,
      sectionName: sec.name,
      departmentId: sec.departmentId,
      departmentCode: dept?.code ?? 'DEPT',
      semesterNumber: sem?.number ?? 1,
      studentCount: sec.studentCount,
      advisorName: sec.advisorName,
      batchYear: sec.batchYear,
      latestVersionId: matchedVer?.id ?? null,
      latestVersionTitle: matchedVer?.title ?? null,
      latestVersionStatus: matchedVer?.status ?? null,
      entryCount: entries.length,
      facultyHours: Array.from(facHoursMap.entries()).map(([facultyId, hours]) => ({
        facultyId,
        hours,
      })),
      capacityWarnings: Array.from(capWarnings),
    };
  });

  const plan = buildRolloverPlan({
    sourceAcademicYearLabel: `${sourceYear.name} ${sourceYear.term}`,
    targetAcademicYearName: params.targetAcademicYearName.trim(),
    targetTerm: params.targetTerm.trim(),
    advanceSemesterNumber: params.advanceSemesterNumber,
    carryOverDutyBalance: params.carryOverDutyBalance,
    cloneEntries: params.cloneEntries,
    sections: rolloverSections,
    existingTargetSectionKeys,
    facultyDirectory: allFac
      .filter((f) => !params.departmentId || f.departmentId === params.departmentId)
      .map((f) => ({
        facultyId: f.id,
        employeeCode: f.employeeCode,
        fullName: f.fullName,
        departmentCode: deptById.get(f.departmentId)?.code ?? 'DEPT',
        maxWeeklyHours: f.maxWeeklyHours,
        activeCoverDuties: coverCounts.get(f.id) ?? 0,
      })),
  });

  return {
    plan,
    sourceYear,
    targetYearExisting,
    depts,
    allSems,
    allSecs,
    allEntries,
    versionById,
  };
}

apiRouter.get(
  '/rollover/context',
  requireAuth,
  requireRoles('DEPT_COORDINATOR', 'INSTITUTE_COORDINATOR', 'HOD', 'ACADEMIC_DEAN', 'PRINCIPAL'),
  async (_req: AuthRequest, res: Response) => {
    try {
      const [years, depts, allSems, allSecs, allVers, approvedAdjs] = await Promise.all([
        db.select().from(academicYears).orderBy(desc(academicYears.id)),
        db.select().from(departments),
        db.select().from(semesters),
        db.select().from(sections),
        db.select().from(timetableVersions),
        db.select().from(scheduleAdjustments).where(eq(scheduleAdjustments.status, 'APPROVED')),
      ]);

      const enrichedYears = years.map((y) => {
        const semIds = new Set(allSems.filter((s) => s.academicYearId === y.id).map((s) => s.id));
        const secCount = allSecs.filter((sec) => semIds.has(sec.semesterId)).length;
        const verCount = allVers.filter((v) => v.academicYearId === y.id).length;
        return {
          ...y,
          sectionCount: secCount,
          versionCount: verCount,
        };
      });

      res.json({
        academicYears: enrichedYears,
        departments: depts.map((d) => ({ id: d.id, code: d.code, name: d.name })),
        activeCoverDutiesCount: approvedAdjs.filter((a) => Boolean(a.replacementFacultyId)).length,
      });
    } catch (err) {
      console.error('Rollover context load failed:', err);
      res.status(500).json({ error: 'Unable to load rollover context.' });
    }
  },
);

apiRouter.post(
  '/rollover/preview',
  requireAuth,
  requireRoles('DEPT_COORDINATOR', 'INSTITUTE_COORDINATOR', 'HOD', 'ACADEMIC_DEAN', 'PRINCIPAL'),
  async (req: AuthRequest, res: Response) => {
    try {
      const sourceAcademicYearId = Number(req.body?.sourceAcademicYearId || 0);
      const targetAcademicYearName = String(req.body?.targetAcademicYearName || '2026-27').trim();
      const targetTerm = String(req.body?.targetTerm || 'Even Semester').trim();
      const departmentId = req.body?.departmentId ? Number(req.body.departmentId) : null;
      const advanceSemesterNumber = req.body?.advanceSemesterNumber !== false;
      const carryOverDutyBalance = req.body?.carryOverDutyBalance !== false;
      const cloneEntries = req.body?.cloneEntries !== false;

      if (!targetAcademicYearName || !targetTerm) {
        res.status(400).json({ error: 'Target academic year name and term are required.' });
        return;
      }

      const { plan, sourceYear, targetYearExisting } = await computeRolloverState({
        sourceAcademicYearId,
        targetAcademicYearName,
        targetTerm,
        departmentId,
        advanceSemesterNumber,
        carryOverDutyBalance,
        cloneEntries,
      });

      res.json({
        sourceAcademicYear: sourceYear,
        targetAlreadyExists: Boolean(targetYearExisting),
        targetAcademicYearId: targetYearExisting?.id ?? null,
        plan,
      });
    } catch (err) {
      console.error('Rollover preview failed:', err);
      res.status(500).json({ error: 'Unable to generate rollover preview.' });
    }
  },
);

apiRouter.post(
  '/rollover/execute',
  requireAuth,
  requireRoles('DEPT_COORDINATOR', 'INSTITUTE_COORDINATOR', 'HOD', 'ACADEMIC_DEAN', 'PRINCIPAL'),
  async (req: AuthRequest, res: Response) => {
    try {
      const u = req.authUser!;
      const sourceAcademicYearId = Number(req.body?.sourceAcademicYearId || 0);
      const targetAcademicYearName = String(req.body?.targetAcademicYearName || '').trim();
      const targetTerm = String(req.body?.targetTerm || '').trim();
      const departmentId = req.body?.departmentId ? Number(req.body.departmentId) : null;
      const advanceSemesterNumber = req.body?.advanceSemesterNumber !== false;
      const carryOverDutyBalance = req.body?.carryOverDutyBalance !== false;
      const cloneEntries = req.body?.cloneEntries !== false;
      const startDate = String(req.body?.startDate || '2027-01-11').slice(0, 10);
      const endDate = String(req.body?.endDate || '2027-05-28').slice(0, 10);

      if (!targetAcademicYearName || !targetTerm) {
        res.status(400).json({ error: 'Target academic year name and term are required.' });
        return;
      }

      const { plan, sourceYear, targetYearExisting, allSems, allSecs, allEntries } =
        await computeRolloverState({
          sourceAcademicYearId,
          targetAcademicYearName,
          targetTerm,
          departmentId,
          advanceSemesterNumber,
          carryOverDutyBalance,
          cloneEntries,
        });

      let targetYear = targetYearExisting;
      if (!targetYear) {
        const [createdYear] = await db
          .insert(academicYears)
          .values({
            institutionId: sourceYear.institutionId,
            name: targetAcademicYearName,
            term: targetTerm,
            startDate,
            endDate,
            isActive: false,
          })
          .returning();
        targetYear = createdYear;
      }

      const targetSems = [...allSems.filter((s) => s.academicYearId === targetYear!.id)];
      const targetSecs = [...allSecs];
      let createdSectionsCount = 0;
      let createdVersionsCount = 0;
      let clonedEntriesCount = 0;

      for (const planned of plan.plannedSections) {
        let sem = targetSems.find(
          (s) => s.departmentId === planned.departmentId && s.number === planned.targetSemesterNumber,
        );
        if (!sem) {
          const [newSem] = await db
            .insert(semesters)
            .values({
              academicYearId: targetYear.id,
              departmentId: planned.departmentId,
              number: planned.targetSemesterNumber,
              name: `Semester ${planned.targetSemesterNumber}`,
              isActive: true,
            })
            .returning();
          sem = newSem;
          targetSems.push(newSem);
        }

        let targetSec = targetSecs.find(
          (sec) =>
            sec.departmentId === planned.departmentId &&
            sec.semesterId === sem!.id &&
            sec.name.toUpperCase() === planned.targetSectionName.toUpperCase(),
        );
        if (!targetSec) {
          const [newSec] = await db
            .insert(sections)
            .values({
              semesterId: sem.id,
              departmentId: planned.departmentId,
              name: planned.targetSectionName,
              studentCount: planned.studentCount,
              advisorName: planned.advisorName,
              batchYear: planned.batchYear,
            })
            .returning();
          targetSec = newSec;
          targetSecs.push(newSec);
          createdSectionsCount++;
        }

        if (cloneEntries && planned.sourceVersionId) {
          const sourceEntries = allEntries.filter(
            (e) => e.timetableVersionId === planned.sourceVersionId,
          );
          const [newVer] = await db
            .insert(timetableVersions)
            .values({
              academicYearId: targetYear.id,
              departmentId: planned.departmentId,
              sectionId: targetSec.id,
              versionNumber: 1,
              title: `${planned.targetSectionName} — ${targetYear.name} ${targetYear.term} (Cloned Draft)`,
              status: 'DRAFT',
              qualityScore: 0,
              conflictCount: plan.summary.capacityWarningCount,
              hardConstraintsPassed: false,
              parentVersionId: planned.sourceVersionId,
              createdById: u.id,
            })
            .returning();
          createdVersionsCount++;

          if (sourceEntries.length > 0) {
            await db.insert(timetableEntries).values(
              sourceEntries.map((e) => ({
                timetableVersionId: newVer.id,
                dayOfWeek: e.dayOfWeek,
                slotNumber: e.slotNumber,
                durationSlots: e.durationSlots || 1,
                subjectId: e.subjectId,
                facultyId: e.facultyId,
                classroomId: e.classroomId,
                laboratoryId: e.laboratoryId,
                entryType: e.entryType,
                isLocked: false,
                notes: e.notes ? `${e.notes} (Cloned from ${sourceYear.term})` : `Cloned from ${sourceYear.name} ${sourceYear.term}`,
              })),
            );
            clonedEntriesCount += sourceEntries.length;
          }
        }
      }

      const refCode = `RLV-${targetYear.id}-${String(Date.now()).slice(-4)}`;
      await recordAudit(req, 'SEMESTER_ROLLOVER_EXECUTED', 'academic_year', targetYear.id, {
        refCode,
        source: `${sourceYear.name} ${sourceYear.term}`,
        target: `${targetYear.name} ${targetYear.term}`,
        createdSectionsCount,
        createdVersionsCount,
        clonedEntriesCount,
        carryOverDutyBalance,
        advanceSemesterNumber,
      });

      res.status(201).json({
        slip: {
          refCode,
          executedAt: new Date().toISOString(),
          authorizedBy: u.fullName,
          authorizedRole: u.roleName,
          sourceTermLabel: `${sourceYear.name} · ${sourceYear.term}`,
          targetTermLabel: `${targetYear.name} · ${targetYear.term}`,
          advanceSemesterNumber,
          carryOverDutyBalance,
          createdSectionsCount,
          createdVersionsCount,
          clonedEntriesCount,
          overloadedFacultyCount: plan.summary.overloadedFacultyCount,
          capacityWarningCount: plan.summary.capacityWarningCount,
          totalActiveCoverDuties: plan.summary.totalActiveCoverDuties,
        },
        targetAcademicYear: targetYear,
        plan,
      });
    } catch (err) {
      console.error('Rollover execution failed:', err);
      res.status(500).json({ error: 'Unable to execute semester rollover.' });
    }
  },
);


