import crypto from 'node:crypto';
import { eq } from 'drizzle-orm';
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
  facultySubjects,
  institutions,
  laboratories,
  notifications,
  roles,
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
import { generateTimetableAlternatives } from '../domain/schedulerEngine.ts';
import type { SchedulerContext } from '../domain/types.ts';

let seedPromise: Promise<void> | null = null;

export async function ensureSeedData(): Promise<void> {
  if (seedPromise) return seedPromise;
  seedPromise = runSeed().catch((err) => {
    seedPromise = null;
    throw err;
  });
  return seedPromise;
}

async function runSeed(): Promise<void> {
  const existingInstitutions = await db.select().from(institutions).limit(1);
  if (existingInstitutions.length > 0) {
    await ensureSampleAdjustments();
    return;
  }

  const [inst] = await db
    .insert(institutions)
    .values({
      name: 'National Institute of Engineering & Technology',
      code: 'NIET',
      address: 'Academic Campus, Sector 14, Bengaluru 560103',
      workingDays: ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'],
      academicPolicyNotes:
        'Minimum 40 instructional minutes per contact hour; practical labs run in contiguous 2-hour blocks.',
    })
    .returning();

  const roleDefs = [
    {
      code: 'DEPT_COORDINATOR',
      name: 'Department Timetable Coordinator',
      hierarchyLevel: 1,
      description: 'Creates, optimizes, and submits department timetables.',
    },
    {
      code: 'INSTITUTE_COORDINATOR',
      name: 'Institute Timetable Coordinator',
      hierarchyLevel: 2,
      description: 'Coordinates shared rooms, labs, and cross-department faculty.',
    },
    {
      code: 'HOD',
      name: 'Head of Department',
      hierarchyLevel: 3,
      description: 'Verifies department curriculum compliance and faculty workload.',
    },
    {
      code: 'ACADEMIC_DEAN',
      name: 'Academic Dean',
      hierarchyLevel: 4,
      description: 'Audits institution-wide academic calendar and credit norms.',
    },
    {
      code: 'PRINCIPAL',
      name: 'Principal',
      hierarchyLevel: 5,
      description: 'Final institutional authorization and timetable publication.',
    },
    {
      code: 'FACULTY',
      name: 'Faculty Member',
      hierarchyLevel: 6,
      description: 'Views published personal teaching schedules and availability.',
    },
    {
      code: 'STUDENT',
      name: 'Student',
      hierarchyLevel: 7,
      description: 'Views published timetable for assigned academic section.',
    },
  ];

  const insertedRoles = await db.insert(roles).values(roleDefs).returning();
  const roleByCode = new Map(insertedRoles.map((r) => [r.code, r]));

  const deptDefs = [
    {
      institutionId: inst.id,
      code: 'CSE',
      name: 'Computer Science & Engineering',
      building: 'Academic Block A',
      headName: 'Dr. Kavita Deshmukh',
    },
    {
      institutionId: inst.id,
      code: 'ECE',
      name: 'Electronics & Communication Engineering',
      building: 'Academic Block B',
      headName: 'Dr. Raghavendra Kulkarni',
    },
    {
      institutionId: inst.id,
      code: 'MECH',
      name: 'Mechanical Engineering',
      building: 'Academic Block C',
      headName: 'Dr. SureshBabu Nair',
    },
    {
      institutionId: inst.id,
      code: 'CIVIL',
      name: 'Civil Engineering',
      building: 'Academic Block D',
      headName: 'Dr. Nandini Prasad',
    },
  ];

  const insertedDepts = await db.insert(departments).values(deptDefs).returning();
  const deptByCode = new Map(insertedDepts.map((d) => [d.code, d]));

  const [acadYear] = await db
    .insert(academicYears)
    .values({
      institutionId: inst.id,
      name: '2026-27',
      term: 'Odd Semester',
      startDate: '2026-08-03',
      endDate: '2026-12-18',
      isActive: true,
    })
    .returning();

  const slotDefs = [
    { institutionId: inst.id, slotNumber: 1, label: '08:30 - 09:30', startTime: '08:30', endTime: '09:30', isBreak: false, isUndesirable: true },
    { institutionId: inst.id, slotNumber: 2, label: '09:30 - 10:30', startTime: '09:30', endTime: '10:30', isBreak: false, isUndesirable: false },
    { institutionId: inst.id, slotNumber: 3, label: '10:30 - 11:30', startTime: '10:30', endTime: '11:30', isBreak: false, isUndesirable: false },
    { institutionId: inst.id, slotNumber: 4, label: '11:30 - 12:30', startTime: '11:30', endTime: '12:30', isBreak: false, isUndesirable: false },
    { institutionId: inst.id, slotNumber: 5, label: '12:30 - 13:30', startTime: '12:30', endTime: '13:30', isBreak: true, breakName: 'Lunch Recess', isUndesirable: false },
    { institutionId: inst.id, slotNumber: 6, label: '13:30 - 14:30', startTime: '13:30', endTime: '14:30', isBreak: false, isUndesirable: false },
    { institutionId: inst.id, slotNumber: 7, label: '14:30 - 15:30', startTime: '14:30', endTime: '15:30', isBreak: false, isUndesirable: false },
    { institutionId: inst.id, slotNumber: 8, label: '15:30 - 16:30', startTime: '15:30', endTime: '16:30', isBreak: false, isUndesirable: true },
  ];
  const insertedSlots = await db.insert(timeSlots).values(slotDefs).returning();

  // Semesters & Sections
  const semRecords = await db
    .insert(semesters)
    .values([
      { academicYearId: acadYear.id, departmentId: deptByCode.get('CSE')!.id, number: 3, name: 'Semester 3', isActive: true },
      { academicYearId: acadYear.id, departmentId: deptByCode.get('CSE')!.id, number: 5, name: 'Semester 5', isActive: true },
      { academicYearId: acadYear.id, departmentId: deptByCode.get('ECE')!.id, number: 3, name: 'Semester 3', isActive: true },
      { academicYearId: acadYear.id, departmentId: deptByCode.get('MECH')!.id, number: 3, name: 'Semester 3', isActive: true },
      { academicYearId: acadYear.id, departmentId: deptByCode.get('CIVIL')!.id, number: 3, name: 'Semester 3', isActive: true },
    ])
    .returning();

  const secRecords = await db
    .insert(sections)
    .values([
      { semesterId: semRecords[0].id, departmentId: deptByCode.get('CSE')!.id, name: 'CSE-3A', studentCount: 58, advisorName: 'Dr. Ananya Sharma', batchYear: '2025' },
      { semesterId: semRecords[0].id, departmentId: deptByCode.get('CSE')!.id, name: 'CSE-3B', studentCount: 56, advisorName: 'Prof. Vikram Menon', batchYear: '2025' },
      { semesterId: semRecords[1].id, departmentId: deptByCode.get('CSE')!.id, name: 'CSE-5A', studentCount: 60, advisorName: 'Prof. Rajesh Nair', batchYear: '2024' },
      { semesterId: semRecords[2].id, departmentId: deptByCode.get('ECE')!.id, name: 'ECE-3A', studentCount: 54, advisorName: 'Prof. Meera Iyer', batchYear: '2025' },
      { semesterId: semRecords[3].id, departmentId: deptByCode.get('MECH')!.id, name: 'MECH-3A', studentCount: 52, advisorName: 'Prof. Karthik Rao', batchYear: '2025' },
      { semesterId: semRecords[4].id, departmentId: deptByCode.get('CIVIL')!.id, name: 'CIVIL-3A', studentCount: 48, advisorName: 'Prof. Deepa Hegde', batchYear: '2025' },
    ])
    .returning();

  // Demo Users across all 5 approval levels + Faculty + Student + Second Dept Coordinator
  const demoUsersData = [
    { uid: 'demo-dept-cse', email: 'coord.cse@niet.edu', fullName: 'Prof. Rajesh Nair', designation: 'Department Coordinator · CSE', role: 'DEPT_COORDINATOR', dept: 'CSE' },
    { uid: 'demo-dept-ece', email: 'coord.ece@niet.edu', fullName: 'Prof. Meera Iyer', designation: 'Department Coordinator · ECE', role: 'DEPT_COORDINATOR', dept: 'ECE' },
    { uid: 'demo-inst-coord', email: 'institute.coord@niet.edu', fullName: 'Dr. Arvind Kulkarni', designation: 'Institute Timetable Coordinator', role: 'INSTITUTE_COORDINATOR', dept: null },
    { uid: 'demo-hod-cse', email: 'hod.cse@niet.edu', fullName: 'Dr. Kavita Deshmukh', designation: 'Head of Department · CSE', role: 'HOD', dept: 'CSE' },
    { uid: 'demo-dean', email: 'dean.academics@niet.edu', fullName: 'Dr. S. Venkataraman', designation: 'Academic Dean', role: 'ACADEMIC_DEAN', dept: null },
    { uid: 'demo-principal', email: 'principal@niet.edu', fullName: 'Dr. Harishankar Rao', designation: 'Principal & Institutional Authority', role: 'PRINCIPAL', dept: null },
    { uid: 'demo-faculty-cse', email: 'faculty.cse@niet.edu', fullName: 'Dr. Ananya Sharma', designation: 'Associate Professor · CSE', role: 'FACULTY', dept: 'CSE' },
    { uid: 'demo-student-cse3a', email: 'student.cse3a@niet.edu', fullName: 'Aarav Kulkarni', designation: 'B.Tech CSE · Section 3A', role: 'STUDENT', dept: 'CSE' },
  ];

  const userByUid = new Map<string, number>();
  for (const u of demoUsersData) {
    const [inserted] = await db
      .insert(users)
      .values({
        uid: u.uid,
        email: u.email,
        fullName: u.fullName,
        designation: u.designation,
        isDemo: true,
        isActive: true,
      })
      .returning();
    userByUid.set(u.uid, inserted.id);

    await db.insert(userRoleAssignments).values({
      userId: inserted.id,
      roleId: roleByCode.get(u.role)!.id,
      departmentId: u.dept ? deptByCode.get(u.dept)!.id : null,
      isPrimary: true,
    });
  }

  // Faculty records
  const facultyRecords = await db
    .insert(faculty)
    .values([
      {
        userId: userByUid.get('demo-faculty-cse')!,
        employeeCode: 'FAC-CSE-101',
        fullName: 'Dr. Ananya Sharma',
        email: 'faculty.cse@niet.edu',
        designation: 'Associate Professor',
        departmentId: deptByCode.get('CSE')!.id,
        maxWeeklyHours: 16,
        maxDailyHours: 4,
        specialization: 'Operating Systems & Distributed Computing',
      },
      {
        employeeCode: 'FAC-CSE-102',
        fullName: 'Prof. Vikram Menon',
        email: 'vikram.menon@niet.edu',
        designation: 'Assistant Professor',
        departmentId: deptByCode.get('CSE')!.id,
        maxWeeklyHours: 18,
        maxDailyHours: 4,
        specialization: 'Database Systems & Data Engineering',
      },
      {
        userId: userByUid.get('demo-dept-cse')!,
        employeeCode: 'FAC-CSE-103',
        fullName: 'Prof. Rajesh Nair',
        email: 'coord.cse@niet.edu',
        designation: 'Assistant Professor',
        departmentId: deptByCode.get('CSE')!.id,
        maxWeeklyHours: 18,
        maxDailyHours: 4,
        specialization: 'Data Structures & Algorithms',
      },
      {
        employeeCode: 'FAC-CSE-104',
        fullName: 'Dr. Priya Subramanian',
        email: 'priya.s@niet.edu',
        designation: 'Professor',
        departmentId: deptByCode.get('CSE')!.id,
        maxWeeklyHours: 14,
        maxDailyHours: 3,
        specialization: 'Computer Networks & Security',
      },
      {
        employeeCode: 'FAC-CSE-105',
        fullName: 'Prof. Siddharth Verma',
        email: 'siddharth.v@niet.edu',
        designation: 'Assistant Professor',
        departmentId: deptByCode.get('CSE')!.id,
        maxWeeklyHours: 18,
        maxDailyHours: 4,
        specialization: 'Discrete Mathematics & Automata',
      },
      {
        userId: userByUid.get('demo-dept-ece')!,
        employeeCode: 'FAC-ECE-201',
        fullName: 'Prof. Meera Iyer',
        email: 'coord.ece@niet.edu',
        designation: 'Associate Professor',
        departmentId: deptByCode.get('ECE')!.id,
        maxWeeklyHours: 16,
        maxDailyHours: 4,
        specialization: 'Digital Signal Processing & VLSI',
      },
      {
        employeeCode: 'FAC-ECE-202',
        fullName: 'Dr. Aditya Joshi',
        email: 'aditya.j@niet.edu',
        designation: 'Professor',
        departmentId: deptByCode.get('ECE')!.id,
        maxWeeklyHours: 14,
        maxDailyHours: 3,
        specialization: 'Analog & Microprocessor Systems',
      },
      {
        employeeCode: 'FAC-MECH-301',
        fullName: 'Prof. Karthik Rao',
        email: 'karthik.r@niet.edu',
        designation: 'Associate Professor',
        departmentId: deptByCode.get('MECH')!.id,
        maxWeeklyHours: 16,
        maxDailyHours: 4,
        specialization: 'Thermodynamics & CAD/CAM',
      },
      {
        employeeCode: 'FAC-CIVIL-401',
        fullName: 'Prof. Deepa Hegde',
        email: 'deepa.h@niet.edu',
        designation: 'Associate Professor',
        departmentId: deptByCode.get('CIVIL')!.id,
        maxWeeklyHours: 16,
        maxDailyHours: 4,
        specialization: 'Structural Mechanics & Geotech',
      },
    ])
    .returning();

  // Student record linked to demo student
  await db.insert(students).values({
    userId: userByUid.get('demo-student-cse3a')!,
    rollNumber: '24CSE014',
    fullName: 'Aarav Kulkarni',
    email: 'student.cse3a@niet.edu',
    departmentId: deptByCode.get('CSE')!.id,
    sectionId: secRecords[0].id,
    semesterNumber: 3,
  });

  // Faculty unavailability sample constraints
  await db.insert(facultyAvailability).values([
    { facultyId: facultyRecords[0].id, dayOfWeek: 'MON', slotNumber: 1, isAvailable: false, reason: 'Research Colloquium' },
    { facultyId: facultyRecords[3].id, dayOfWeek: 'FRI', slotNumber: 8, isAvailable: false, reason: 'IQAC Committee' },
    { facultyId: facultyRecords[5].id, dayOfWeek: 'WED', slotNumber: 1, isAvailable: false, reason: 'Lab Calibration' },
  ]);

  // Classrooms & Laboratories
  const roomRecords = await db
    .insert(classrooms)
    .values([
      { institutionId: inst.id, departmentId: deptByCode.get('CSE')!.id, roomNumber: 'A-201', building: 'Academic Block A', floor: 2, capacity: 68, roomType: 'LECTURE_HALL', hasProjector: true, isShared: false },
      { institutionId: inst.id, departmentId: deptByCode.get('CSE')!.id, roomNumber: 'A-202', building: 'Academic Block A', floor: 2, capacity: 64, roomType: 'LECTURE_HALL', hasProjector: true, isShared: false },
      { institutionId: inst.id, departmentId: deptByCode.get('CSE')!.id, roomNumber: 'A-301', building: 'Academic Block A', floor: 3, capacity: 72, roomType: 'LECTURE_HALL', hasProjector: true, isShared: false },
      { institutionId: inst.id, departmentId: deptByCode.get('ECE')!.id, roomNumber: 'B-104', building: 'Academic Block B', floor: 1, capacity: 64, roomType: 'LECTURE_HALL', hasProjector: true, isShared: false },
      { institutionId: inst.id, departmentId: deptByCode.get('MECH')!.id, roomNumber: 'C-101', building: 'Academic Block C', floor: 1, capacity: 65, roomType: 'LECTURE_HALL', hasProjector: true, isShared: false },
      { institutionId: inst.id, departmentId: deptByCode.get('CIVIL')!.id, roomNumber: 'D-102', building: 'Academic Block D', floor: 1, capacity: 60, roomType: 'LECTURE_HALL', hasProjector: true, isShared: false },
      { institutionId: inst.id, departmentId: null, roomNumber: 'SH-401', building: 'Central Academic Wing', floor: 4, capacity: 120, roomType: 'AUDITORIUM', hasProjector: true, isShared: true },
    ])
    .returning();

  const labRecords = await db
    .insert(laboratories)
    .values([
      { institutionId: inst.id, departmentId: deptByCode.get('CSE')!.id, labCode: 'CSE-CL1', name: 'Systems & OS Computing Lab', building: 'Academic Block A', capacity: 64, labType: 'COMPUTING', equipmentSummary: '64 Dual-Boot Linux Workstations', isShared: false },
      { institutionId: inst.id, departmentId: deptByCode.get('CSE')!.id, labCode: 'CSE-CL2', name: 'Database & Networks Lab', building: 'Academic Block A', capacity: 64, labType: 'COMPUTING', equipmentSummary: '64 Workstations, Cisco Switch Rack', isShared: false },
      { institutionId: inst.id, departmentId: deptByCode.get('ECE')!.id, labCode: 'ECE-EL1', name: 'VLSI & Embedded Systems Lab', building: 'Academic Block B', capacity: 60, labType: 'ELECTRONICS', equipmentSummary: 'FPGA Kits, DSO Oscilloscopes', isShared: false },
      { institutionId: inst.id, departmentId: null, labCode: 'CEN-CAD1', name: 'Central CAD & Simulation Lab', building: 'Central Academic Wing', capacity: 64, labType: 'CAD', equipmentSummary: '64 CAD Workstations', isShared: true },
    ])
    .returning();

  // Subjects
  const subjectRecords = await db
    .insert(subjects)
    .values([
      // CSE Sem 3
      { departmentId: deptByCode.get('CSE')!.id, semesterNumber: 3, code: 'CS301', name: 'Data Structures & Algorithms', category: 'CORE', subjectType: 'THEORY', lectureHoursPerWeek: 3, practicalHoursPerWeek: 2, practicalBlockDuration: 2, credits: 4, requiredLabType: 'COMPUTING' },
      { departmentId: deptByCode.get('CSE')!.id, semesterNumber: 3, code: 'CS302', name: 'Operating Systems', category: 'CORE', subjectType: 'THEORY', lectureHoursPerWeek: 3, practicalHoursPerWeek: 2, practicalBlockDuration: 2, credits: 4, requiredLabType: 'COMPUTING' },
      { departmentId: deptByCode.get('CSE')!.id, semesterNumber: 3, code: 'CS303', name: 'Database Management Systems', category: 'CORE', subjectType: 'THEORY', lectureHoursPerWeek: 3, practicalHoursPerWeek: 2, practicalBlockDuration: 2, credits: 4, requiredLabType: 'COMPUTING' },
      { departmentId: deptByCode.get('CSE')!.id, semesterNumber: 3, code: 'CS304', name: 'Computer Networks', category: 'CORE', subjectType: 'THEORY', lectureHoursPerWeek: 3, practicalHoursPerWeek: 0, practicalBlockDuration: 2, credits: 3 },
      { departmentId: deptByCode.get('CSE')!.id, semesterNumber: 3, code: 'MA301', name: 'Discrete Mathematical Structures', category: 'COMMON', subjectType: 'THEORY', lectureHoursPerWeek: 3, practicalHoursPerWeek: 0, practicalBlockDuration: 2, credits: 3 },
      // CSE Sem 5
      { departmentId: deptByCode.get('CSE')!.id, semesterNumber: 5, code: 'CS501', name: 'Compiler Design', category: 'CORE', subjectType: 'THEORY', lectureHoursPerWeek: 3, practicalHoursPerWeek: 2, practicalBlockDuration: 2, credits: 4, requiredLabType: 'COMPUTING' },
      { departmentId: deptByCode.get('CSE')!.id, semesterNumber: 5, code: 'CS502', name: 'Machine Learning Systems', category: 'ELECTIVE', subjectType: 'THEORY', lectureHoursPerWeek: 3, practicalHoursPerWeek: 2, practicalBlockDuration: 2, credits: 4, requiredLabType: 'COMPUTING' },
      { departmentId: deptByCode.get('CSE')!.id, semesterNumber: 5, code: 'CS503', name: 'Distributed Architectures', category: 'CORE', subjectType: 'THEORY', lectureHoursPerWeek: 3, practicalHoursPerWeek: 0, practicalBlockDuration: 2, credits: 3 },
      // ECE Sem 3
      { departmentId: deptByCode.get('ECE')!.id, semesterNumber: 3, code: 'EC301', name: 'Digital Signal Processing', category: 'CORE', subjectType: 'THEORY', lectureHoursPerWeek: 3, practicalHoursPerWeek: 2, practicalBlockDuration: 2, credits: 4, requiredLabType: 'ELECTRONICS' },
      { departmentId: deptByCode.get('ECE')!.id, semesterNumber: 3, code: 'EC302', name: 'Microprocessors & Interfacing', category: 'CORE', subjectType: 'THEORY', lectureHoursPerWeek: 3, practicalHoursPerWeek: 2, practicalBlockDuration: 2, credits: 4, requiredLabType: 'ELECTRONICS' },
      { departmentId: deptByCode.get('ECE')!.id, semesterNumber: 3, code: 'EC303', name: 'Signals & Systems', category: 'CORE', subjectType: 'THEORY', lectureHoursPerWeek: 3, practicalHoursPerWeek: 0, practicalBlockDuration: 2, credits: 3 },
      // MECH Sem 3
      { departmentId: deptByCode.get('MECH')!.id, semesterNumber: 3, code: 'ME301', name: 'Engineering Thermodynamics', category: 'CORE', subjectType: 'THEORY', lectureHoursPerWeek: 3, practicalHoursPerWeek: 0, practicalBlockDuration: 2, credits: 3 },
      { departmentId: deptByCode.get('MECH')!.id, semesterNumber: 3, code: 'ME302', name: 'Computer-Aided Design', category: 'CORE', subjectType: 'THEORY', lectureHoursPerWeek: 2, practicalHoursPerWeek: 2, practicalBlockDuration: 2, credits: 3, requiredLabType: 'CAD' },
      // CIVIL Sem 3
      { departmentId: deptByCode.get('CIVIL')!.id, semesterNumber: 3, code: 'CV301', name: 'Structural Analysis I', category: 'CORE', subjectType: 'THEORY', lectureHoursPerWeek: 3, practicalHoursPerWeek: 0, practicalBlockDuration: 2, credits: 3 },
      { departmentId: deptByCode.get('CIVIL')!.id, semesterNumber: 3, code: 'CV302', name: 'Geotechnical Engineering', category: 'CORE', subjectType: 'THEORY', lectureHoursPerWeek: 2, practicalHoursPerWeek: 2, practicalBlockDuration: 2, credits: 3, requiredLabType: 'CAD' },
    ])
    .returning();

  const subjByCode = new Map(subjectRecords.map((s) => [s.code, s]));

  // Faculty-Subject mappings
  await db.insert(facultySubjects).values([
    { facultyId: facultyRecords[2].id, subjectId: subjByCode.get('CS301')!.id, sectionId: null, isPrimary: true },
    { facultyId: facultyRecords[0].id, subjectId: subjByCode.get('CS302')!.id, sectionId: null, isPrimary: true },
    { facultyId: facultyRecords[1].id, subjectId: subjByCode.get('CS303')!.id, sectionId: null, isPrimary: true },
    { facultyId: facultyRecords[3].id, subjectId: subjByCode.get('CS304')!.id, sectionId: null, isPrimary: true },
    { facultyId: facultyRecords[4].id, subjectId: subjByCode.get('MA301')!.id, sectionId: null, isPrimary: true },
    { facultyId: facultyRecords[2].id, subjectId: subjByCode.get('CS501')!.id, sectionId: null, isPrimary: true },
    { facultyId: facultyRecords[1].id, subjectId: subjByCode.get('CS502')!.id, sectionId: null, isPrimary: true },
    { facultyId: facultyRecords[0].id, subjectId: subjByCode.get('CS503')!.id, sectionId: null, isPrimary: true },
    { facultyId: facultyRecords[5].id, subjectId: subjByCode.get('EC301')!.id, sectionId: null, isPrimary: true },
    { facultyId: facultyRecords[6].id, subjectId: subjByCode.get('EC302')!.id, sectionId: null, isPrimary: true },
    { facultyId: facultyRecords[5].id, subjectId: subjByCode.get('EC303')!.id, sectionId: null, isPrimary: true },
    { facultyId: facultyRecords[7].id, subjectId: subjByCode.get('ME301')!.id, sectionId: null, isPrimary: true },
    { facultyId: facultyRecords[7].id, subjectId: subjByCode.get('ME302')!.id, sectionId: null, isPrimary: true },
    { facultyId: facultyRecords[8].id, subjectId: subjByCode.get('CV301')!.id, sectionId: null, isPrimary: true },
    { facultyId: facultyRecords[8].id, subjectId: subjByCode.get('CV302')!.id, sectionId: null, isPrimary: true },
  ]);

  // Academic calendar events
  await db.insert(academicCalendar).values([
    {
      academicYearId: acadYear.id,
      title: 'Institutional Mentoring & Advisory Hour',
      eventType: 'FIXED_ACTIVITY',
      eventDate: 'Weekly',
      dayOfWeek: 'FRI',
      slotNumber: 8,
      affectsAllDepartments: true,
      description: 'Mandatory student-faculty mentoring block across all undergraduate sections.',
    },
    {
      academicYearId: acadYear.id,
      title: 'Mid-Semester Examinations',
      eventType: 'EXAM',
      eventDate: '2026-10-12',
      affectsAllDepartments: true,
      description: 'Centralized institutional mid-term assessment week.',
    },
    {
      academicYearId: acadYear.id,
      title: 'Independence Day Holiday',
      eventType: 'HOLIDAY',
      eventDate: '2026-08-15',
      affectsAllDepartments: true,
      description: 'Institutional holiday — classes suspended.',
    },
  ]);

  // Helper to generate real conflict-free initial timetable versions using our constraint solver!
  const workingDays = ['MON', 'TUE', 'WED', 'THU', 'FRI'] as const;
  const occupiedFaculty: Array<{ facultyId: number; dayOfWeek: 'MON'|'TUE'|'WED'|'THU'|'FRI'; slotNumber: number; source: string }> = [];
  const occupiedRooms: Array<{ roomId: number; dayOfWeek: 'MON'|'TUE'|'WED'|'THU'|'FRI'; slotNumber: number; source: string }> = [];
  const occupiedLabs: Array<{ labId: number; dayOfWeek: 'MON'|'TUE'|'WED'|'THU'|'FRI'; slotNumber: number; source: string }> = [];

  const sectionPlans: Array<{
    section: typeof secRecords[number];
    semNumber: number;
    deptCode: string;
    targetStatus: string;
    creatorUid: string;
  }> = [
    { section: secRecords[0], semNumber: 3, deptCode: 'CSE', targetStatus: 'PUBLISHED', creatorUid: 'demo-dept-cse' },
    { section: secRecords[1], semNumber: 3, deptCode: 'CSE', targetStatus: 'FORWARDED_TO_HOD', creatorUid: 'demo-dept-cse' },
    { section: secRecords[2], semNumber: 5, deptCode: 'CSE', targetStatus: 'DRAFT', creatorUid: 'demo-dept-cse' },
    { section: secRecords[3], semNumber: 3, deptCode: 'ECE', targetStatus: 'FORWARDED_TO_PRINCIPAL', creatorUid: 'demo-dept-ece' },
    { section: secRecords[4], semNumber: 3, deptCode: 'MECH', targetStatus: 'FORWARDED_TO_DEAN', creatorUid: 'demo-dept-cse' },
    { section: secRecords[5], semNumber: 3, deptCode: 'CIVIL', targetStatus: 'SUBMITTED_TO_INSTITUTE', creatorUid: 'demo-dept-cse' },
  ];

  const allFacSub = await db.select().from(facultySubjects);
  const allAvail = await db.select().from(facultyAvailability);

  for (const plan of sectionPlans) {
    const deptId = deptByCode.get(plan.deptCode)!.id;
    const secSubjects = subjectRecords.filter(
      (s) => s.departmentId === deptId && s.semesterNumber === plan.semNumber,
    );
    const deptRooms = roomRecords.filter((r) => r.departmentId === deptId || r.isShared);
    const deptLabs = labRecords.filter((l) => l.departmentId === deptId || l.isShared);

    const ctx: SchedulerContext = {
      workingDays: [...workingDays],
      timeSlots: insertedSlots.map((s) => ({
        slotNumber: s.slotNumber,
        label: s.label,
        startTime: s.startTime,
        endTime: s.endTime,
        isBreak: s.isBreak,
        breakName: s.breakName,
        isUndesirable: s.isUndesirable,
      })),
      sectionId: plan.section.id,
      sectionName: plan.section.name,
      studentCount: plan.section.studentCount,
      subjects: secSubjects.map((s) => ({
        id: s.id,
        code: s.code,
        name: s.name,
        category: s.category,
        subjectType: s.subjectType,
        lectureHoursPerWeek: s.lectureHoursPerWeek,
        practicalHoursPerWeek: s.practicalHoursPerWeek,
        practicalBlockDuration: s.practicalBlockDuration,
        requiredLabType: s.requiredLabType,
      })),
      facultyAssignments: secSubjects
        .map((s) => {
          const mapRow = allFacSub.find((fs) => fs.subjectId === s.id);
          const fac = facultyRecords.find((f) => f.id === mapRow?.facultyId);
          if (!fac) return null;
          return {
            facultyId: fac.id,
            facultyName: fac.fullName,
            subjectId: s.id,
            maxWeeklyHours: fac.maxWeeklyHours,
            maxDailyHours: fac.maxDailyHours,
            unavailableSlots: allAvail
              .filter((a) => a.facultyId === fac.id && !a.isAvailable)
              .map((a) => ({ dayOfWeek: a.dayOfWeek as 'MON'|'TUE'|'WED'|'THU'|'FRI', slotNumber: a.slotNumber })),
            externalBusySlots: occupiedFaculty
              .filter((o) => o.facultyId === fac.id)
              .map((o) => ({ dayOfWeek: o.dayOfWeek, slotNumber: o.slotNumber, source: o.source })),
          };
        })
        .filter((x): x is NonNullable<typeof x> => Boolean(x)),
      classrooms: deptRooms.map((r) => ({
        id: r.id,
        code: r.roomNumber,
        name: `${r.building} ${r.roomNumber}`,
        capacity: r.capacity,
        roomType: r.roomType,
        isLab: false,
        externalBusySlots: occupiedRooms
          .filter((o) => o.roomId === r.id)
          .map((o) => ({ dayOfWeek: o.dayOfWeek, slotNumber: o.slotNumber, source: o.source })),
      })),
      laboratories: deptLabs.map((l) => ({
        id: l.id,
        code: l.labCode,
        name: l.name,
        capacity: l.capacity,
        roomType: 'LAB',
        isLab: true,
        labType: l.labType,
        externalBusySlots: occupiedLabs
          .filter((o) => o.labId === l.id)
          .map((o) => ({ dayOfWeek: o.dayOfWeek, slotNumber: o.slotNumber, source: o.source })),
      })),
      fixedEvents: [{ dayOfWeek: 'FRI', slotNumber: 8, title: 'Institutional Mentoring Hour' }],
    };

    const best = generateTimetableAlternatives(ctx)[0];

    const creatorId = userByUid.get(plan.creatorUid)!;
    const principalId = userByUid.get('demo-principal')!;

    const [ver] = await db
      .insert(timetableVersions)
      .values({
        academicYearId: acadYear.id,
        departmentId: deptId,
        sectionId: plan.section.id,
        versionNumber: 1,
        title: `${plan.section.name} · Odd Sem 2026-27`,
        status: plan.targetStatus,
        qualityScore: best.validation.qualityScore,
        conflictCount: best.validation.hardConflicts.length,
        hardConstraintsPassed: best.validation.valid,
        softScoreBreakdown: best.validation.breakdown as unknown as Record<string, number>,
        unscheduledReport: best.unscheduled.map((u) => ({
          subjectCode: u.subjectCode,
          reason: u.reason,
        })),
        createdById: creatorId,
        publishedById: plan.targetStatus === 'PUBLISHED' ? principalId : null,
        publishedAt: plan.targetStatus === 'PUBLISHED' ? new Date() : null,
      })
      .returning();

    if (best.entries.length > 0) {
      await db.insert(timetableEntries).values(
        best.entries.map((e) => ({
          timetableVersionId: ver.id,
          dayOfWeek: e.dayOfWeek,
          slotNumber: e.slotNumber,
          durationSlots: e.durationSlots,
          subjectId: e.subjectId,
          facultyId: e.facultyId,
          classroomId: e.classroomId,
          laboratoryId: e.laboratoryId,
          entryType: e.entryType,
          isLocked: Boolean(e.isLocked),
          notes: e.notes ?? '',
        })),
      );
    }

    for (const e of best.entries) {
      for (let d = 0; d < e.durationSlots; d++) {
        const day = e.dayOfWeek as 'MON' | 'TUE' | 'WED' | 'THU' | 'FRI';
        const slot = e.slotNumber + d;
        if (e.facultyId) {
          occupiedFaculty.push({ facultyId: e.facultyId, dayOfWeek: day, slotNumber: slot, source: plan.section.name });
        }
        if (e.classroomId) {
          occupiedRooms.push({ roomId: e.classroomId, dayOfWeek: day, slotNumber: slot, source: plan.section.name });
        }
        if (e.laboratoryId) {
          occupiedLabs.push({ labId: e.laboratoryId, dayOfWeek: day, slotNumber: slot, source: plan.section.name });
        }
      }
    }

    if (plan.targetStatus !== 'DRAFT') {
      const stageMap: Record<string, string> = {
        SUBMITTED_TO_INSTITUTE: 'INSTITUTE_COORDINATOR',
        FORWARDED_TO_HOD: 'HOD',
        FORWARDED_TO_DEAN: 'ACADEMIC_DEAN',
        FORWARDED_TO_PRINCIPAL: 'PRINCIPAL',
        PUBLISHED: 'PUBLISHED',
      };

      const [sub] = await db
        .insert(timetableSubmissions)
        .values({
          timetableVersionId: ver.id,
          submittedById: creatorId,
          currentStage: stageMap[plan.targetStatus] ?? 'INSTITUTE_COORDINATOR',
          status: plan.targetStatus,
          summaryNotes: `Automated constraint validation passed (${best.validation.qualityScore}/100).`,
        })
        .returning();

      const chain: Array<{ stage: string; uid: string; role: string; action: string; remarks: string }> = [
        {
          stage: 'DEPARTMENT_COORDINATOR',
          uid: plan.creatorUid,
          role: 'DEPT_COORDINATOR',
          action: 'SUBMIT',
          remarks: 'Initial constraint-validated schedule submitted.',
        },
      ];

      if (
        plan.targetStatus === 'FORWARDED_TO_HOD' ||
        plan.targetStatus === 'FORWARDED_TO_DEAN' ||
        plan.targetStatus === 'FORWARDED_TO_PRINCIPAL' ||
        plan.targetStatus === 'PUBLISHED'
      ) {
        chain.push({
          stage: 'INSTITUTE_COORDINATOR',
          uid: 'demo-inst-coord',
          role: 'INSTITUTE_COORDINATOR',
          action: 'APPROVE_FORWARD',
          remarks: 'Shared rooms and cross-department faculty verified conflict-free.',
        });
      }
      if (
        plan.targetStatus === 'FORWARDED_TO_DEAN' ||
        plan.targetStatus === 'FORWARDED_TO_PRINCIPAL' ||
        plan.targetStatus === 'PUBLISHED'
      ) {
        chain.push({
          stage: 'HOD',
          uid: 'demo-hod-cse',
          role: 'HOD',
          action: 'APPROVE_FORWARD',
          remarks: 'Department credit hours and faculty workloads verified.',
        });
      }
      if (plan.targetStatus === 'FORWARDED_TO_PRINCIPAL' || plan.targetStatus === 'PUBLISHED') {
        chain.push({
          stage: 'ACADEMIC_DEAN',
          uid: 'demo-dean',
          role: 'ACADEMIC_DEAN',
          action: 'APPROVE_FORWARD',
          remarks: 'Institutional academic calendar compliance verified.',
        });
      }
      if (plan.targetStatus === 'PUBLISHED') {
        chain.push(
          {
            stage: 'PRINCIPAL',
            uid: 'demo-principal',
            role: 'PRINCIPAL',
            action: 'APPROVE_FINAL',
            remarks: 'Final institutional authorization granted.',
          },
          {
            stage: 'PUBLISHED',
            uid: 'demo-principal',
            role: 'PRINCIPAL',
            action: 'PUBLISH',
            remarks: 'Published to student and faculty portals for Odd Semester 2026-27.',
          },
        );
      }

      for (const item of chain) {
        const sig = crypto
          .createHash('sha256')
          .update(`${ver.id}:${item.stage}:${item.uid}:${item.action}`)
          .digest('hex')
          .slice(0, 24);
        await db.insert(approvalRecords).values({
          submissionId: sub.id,
          timetableVersionId: ver.id,
          stage: item.stage,
          actorUserId: userByUid.get(item.uid)!,
          actorRoleCode: item.role,
          action: item.action,
          remarks: item.remarks,
          digitalSignatureHash: sig,
        });
      }
    }
  }

  // Notifications for pending queues
  await db.insert(notifications).values([
    {
      recipientUserId: userByUid.get('demo-inst-coord')!,
      title: 'Pending Institutional Review: CIVIL-3A',
      message: 'CIVIL-3A timetable has been submitted for shared resource coordination.',
      category: 'APPROVAL',
    },
    {
      recipientUserId: userByUid.get('demo-hod-cse')!,
      title: 'Forwarded for HOD Approval: CSE-3B',
      message: 'Institute Coordinator verified CSE-3B and forwarded it for departmental sign-off.',
      category: 'APPROVAL',
    },
    {
      recipientUserId: userByUid.get('demo-dean')!,
      title: 'Academic Compliance Review: MECH-3A',
      message: 'MECH-3A is awaiting Academic Dean compliance verification.',
      category: 'APPROVAL',
    },
    {
      recipientUserId: userByUid.get('demo-principal')!,
      title: 'Final Authorization Required: ECE-3A',
      message: 'Academic Dean recommended ECE-3A for final Principal approval.',
      category: 'APPROVAL',
    },
    {
      recipientUserId: userByUid.get('demo-student-cse3a')!,
      title: 'Official Timetable Published: CSE-3A',
      message: 'Your Odd Semester 2026-27 timetable has been authorized and published.',
      category: 'PUBLICATION',
    },
  ]);

  await db.insert(auditLogs).values([
    {
      actorUserId: userByUid.get('demo-principal')!,
      actorEmail: 'principal@niet.edu',
      actorRole: 'PRINCIPAL',
      action: 'TIMETABLE_PUBLISHED',
      entityType: 'timetable_version',
      entityId: '1',
      details: { section: 'CSE-3A', academicYear: '2026-27' },
    },
  ]);

  // Verify user count in DB
  await db.select({ id: users.id }).from(users).where(eq(users.isActive, true)).limit(1);
  await ensureSampleAdjustments();
}

async function ensureSampleAdjustments(): Promise<void> {
  const existing = await db.select({ id: scheduleAdjustments.id }).from(scheduleAdjustments).limit(1);
  if (existing.length > 0) return;

  const published = await db
    .select()
    .from(timetableVersions)
    .where(eq(timetableVersions.status, 'PUBLISHED'))
    .limit(1);
  if (published.length === 0) return;

  const pubVer = published[0];
  const entries = await db
    .select()
    .from(timetableEntries)
    .where(eq(timetableEntries.timetableVersionId, pubVer.id));
  const theoryEntries = entries.filter((e) => e.entryType === 'THEORY' && e.facultyId && e.subjectId);
  if (theoryEntries.length === 0) return;

  const allFac = await db.select().from(faculty).where(eq(faculty.departmentId, pubVer.departmentId));
  const allUsers = await db.select().from(users);
  const hodUser = allUsers.find((u) => u.uid === 'demo-hod-cse') ?? allUsers[0];
  const coordUser = allUsers.find((u) => u.uid === 'demo-dept-cse') ?? allUsers[0];
  if (!hodUser || !coordUser) return;

  const firstEntry = theoryEntries[0];
  const subFaculty = allFac.find((f) => f.id !== firstEntry.facultyId) ?? allFac[0];

  const today = new Date();
  const nextDate = new Date(today.getTime() + 86400000).toISOString().slice(0, 10);
  const futureDate = new Date(today.getTime() + 3 * 86400000).toISOString().slice(0, 10);

  if (subFaculty && subFaculty.id !== firstEntry.facultyId) {
    await db.insert(scheduleAdjustments).values({
      timetableVersionId: pubVer.id,
      timetableEntryId: firstEntry.id,
      departmentId: pubVer.departmentId,
      sectionId: pubVer.sectionId,
      adjustmentType: 'SUBSTITUTION',
      effectiveDate: nextDate,
      originalDay: firstEntry.dayOfWeek,
      originalSlot: firstEntry.slotNumber,
      durationSlots: firstEntry.durationSlots,
      subjectId: firstEntry.subjectId,
      originalFacultyId: firstEntry.facultyId,
      replacementFacultyId: subFaculty.id,
      targetDay: firstEntry.dayOfWeek,
      targetSlot: firstEntry.slotNumber,
      targetClassroomId: firstEntry.classroomId,
      reason: 'Academic conference travel coverage approved by HOD.',
      status: 'APPROVED',
      requestedById: coordUser.id,
      reviewedById: hodUser.id,
      reviewRemarks: 'Verified zero conflict across CSE and shared rooms.',
      reviewedAt: new Date(),
    });
  }

  const secondEntry = theoryEntries[1] ?? firstEntry;
  const altSub = allFac.find((f) => f.id !== secondEntry.facultyId);
  if (altSub) {
    await db.insert(scheduleAdjustments).values({
      timetableVersionId: pubVer.id,
      timetableEntryId: secondEntry.id,
      departmentId: pubVer.departmentId,
      sectionId: pubVer.sectionId,
      adjustmentType: 'SUBSTITUTION',
      effectiveDate: futureDate,
      originalDay: secondEntry.dayOfWeek,
      originalSlot: secondEntry.slotNumber,
      durationSlots: secondEntry.durationSlots,
      subjectId: secondEntry.subjectId,
      originalFacultyId: secondEntry.facultyId,
      replacementFacultyId: altSub.id,
      targetDay: secondEntry.dayOfWeek,
      targetSlot: secondEntry.slotNumber,
      targetClassroomId: secondEntry.classroomId,
      reason: 'NBA accreditation committee audit duty.',
      status: 'PENDING_APPROVAL',
      requestedById: coordUser.id,
      reviewRemarks: '',
    });
  }
}
