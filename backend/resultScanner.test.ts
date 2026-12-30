import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_SCAN_RAW_BYTES,
  sanitizeScannedResult,
  scanResultDocument,
  ScanError,
  validateScanInput,
} from './resultScanner.js';

test('validateScanInput rejects empty requests, unsupported MIME types, and oversized payloads', () => {
  assert.throws(() => validateScanInput({}), (err: unknown) => err instanceof ScanError && err.status === 400);

  assert.throws(
    () => validateScanInput({ fileDataBase64: 'YWJjZGVmZ2hpamtsbW5vcA==', mimeType: 'text/html' }),
    (err: unknown) => err instanceof ScanError && err.status === 400,
  );

  const oversized = 'A'.repeat(Math.ceil((MAX_SCAN_RAW_BYTES * 4) / 3) + 100);
  assert.throws(
    () => validateScanInput({ fileDataBase64: oversized, mimeType: 'image/png' }),
    (err: unknown) => err instanceof ScanError && err.status === 400,
  );

  const okText = validateScanInput({ pastedText: 'CS501 ALGORITHMS 4 A+ 10' });
  assert.equal(okText.mode, 'text');
});

test('sanitizeScannedResult normalizes grades, infers lab mode, clamps marks, and deduplicates codes', () => {
  const result = sanitizeScannedResult({
    sourceSummary: 'Semester 3 Official Grade Card',
    student: {
      name: '  kande charan  ',
      hallTicketNo: '2025dcsbt10448',
      branch: 'cse',
      semesterNumber: 3,
      sgpa: 9.15,
    },
    subjects: [
      {
        code: 'cs301',
        name: 'data structures',
        credits: 3,
        courseMode: 'regular',
        marks: { cat1: 52, cat2: 38, abl: 34, lab: null, sem: 112 },
        actualGrade: 'a+',
        actualGradePoint: 10,
        status: 'graded',
      },
      {
        code: 'CS301',
        name: 'DUPLICATE ROW',
        credits: 3,
        courseMode: 'regular',
        marks: { cat1: 20, cat2: 20, abl: 20, lab: null, sem: 70 },
        actualGrade: 'B',
        actualGradePoint: 7,
        status: 'graded',
      },
      {
        code: 'cs305l',
        name: 'data structures lab',
        credits: null,
        courseMode: 'regular',
        marks: { cat1: null, cat2: null, abl: null, lab: 36, sem: 88 },
        actualGrade: 'AB',
        actualGradePoint: null,
        status: 'graded',
      },
      {
        code: 'cs309',
        name: 'discrete math',
        credits: 3,
        courseMode: 'regular',
        marks: { cat1: null, cat2: null, abl: null, lab: null, sem: null },
        actualGrade: 'O', // Not in VVITU A+(10)..F(0) scale
        actualGradePoint: 9,
        status: 'graded',
      },
    ],
    warnings: ['One row was slightly blurry'],
  });

  assert.equal(result.student.name, 'KANDE CHARAN');
  assert.equal(result.student.hallTicketNo, '2025DCSBT10448');
  assert.equal(result.student.semesterNumber, 3);
  assert.equal(result.student.sgpa, 9.15);

  assert.equal(result.subjects.length, 3); // duplicate removed

  // Marks clamped strictly to VVITU max marks
  assert.equal(result.subjects[0].marks.cat1, 45);
  assert.equal(result.subjects[0].marks.abl, 30);
  assert.equal(result.subjects[0].marks.sem, 100);
  assert.equal(result.subjects[0].actualGrade, 'A+');
  assert.equal(result.subjects[0].actualGradePoint, 10);

  // Lab inferred from lab marks + L suffix; missing credits defaulted with warning; AB -> absent/F/0
  assert.equal(result.subjects[1].courseMode, 'lab');
  assert.equal(result.subjects[1].status, 'absent');
  assert.equal(result.subjects[1].actualGrade, 'F');
  assert.equal(result.subjects[1].actualGradePoint, 0);
  assert.ok(result.warnings.some((w) => w.includes('CS305L')));

  // Unlisted letter falls back to valid grade point mapping (9 -> A)
  assert.equal(result.subjects[2].actualGrade, 'A');
  assert.equal(result.subjects[2].actualGradePoint, 9);
});

test('scanResultDocument fails cleanly when GEMINI_API_KEY is not configured', async () => {
  const prev = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  try {
    await assert.rejects(
      () => scanResultDocument({ pastedText: 'CS301 DATA STRUCTURES 3 A+ 10' }),
      (err: unknown) => err instanceof ScanError && err.status === 503,
    );
  } finally {
    if (prev !== undefined) process.env.GEMINI_API_KEY = prev;
  }
});
