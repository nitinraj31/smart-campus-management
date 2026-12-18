import assert from 'node:assert/strict';
import test from 'node:test';
import { buildIcsCalendar } from './icsCalendar.ts';

test('buildIcsCalendar emits valid RFC 5545 VCALENDAR with weekly recurrence and approved overrides', () => {
  const ics = buildIcsCalendar({
    calendarTitle: 'CSE-3A Official Timetable',
    weekStartDate: '2026-12-21',
    timeSlots: [
      { slotNumber: 1, startTime: '08:30', endTime: '09:30', isBreak: false },
      { slotNumber: 2, startTime: '09:30', endTime: '10:30', isBreak: false },
    ],
    entries: [
      {
        dayOfWeek: 'MON',
        slotNumber: 1,
        durationSlots: 2,
        subjectCode: 'CS301',
        subjectName: 'Data Structures, Lab',
        facultyName: 'Dr. Ananya Sharma',
        sectionName: 'CSE-3A',
        laboratoryCode: 'CSE-CL1',
        entryType: 'PRACTICAL',
      },
    ],
    adjustments: [
      {
        id: 7,
        adjustmentType: 'SUBSTITUTION',
        effectiveDate: '2026-12-28',
        originalDay: 'MON',
        originalSlot: 1,
        targetDay: 'MON',
        targetSlot: 1,
        durationSlots: 2,
        subjectCode: 'CS301',
        subjectName: 'Data Structures',
        sectionName: 'CSE-3A',
        originalFacultyName: 'Dr. Ananya Sharma',
        replacementFacultyName: 'Prof. Rajesh Nair',
        roomLabel: 'CSE-CL1',
        reason: 'Conference coverage',
      },
    ],
  });

  assert.match(ics, /^BEGIN:VCALENDAR/);
  assert.match(ics, /BEGIN:VEVENT/);
  assert.match(ics, /DTSTART:20261221T083000/);
  assert.match(ics, /DTEND:20261221T103000/);
  assert.match(ics, /RRULE:FREQ=WEEKLY;COUNT=16/);
  assert.match(ics, /SUMMARY:CS301 · Data Structures\\, Lab \(CSE-3A\)/);
  assert.match(ics, /\[SUBSTITUTE: Prof\. Rajesh Nair\]/);
  assert.match(ics, /END:VCALENDAR\r\n$/);
});
