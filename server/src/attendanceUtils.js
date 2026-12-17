import * as XLSX from 'xlsx';
import { db } from './db.js';

function timeToMinutes(hhmm) {
  if (!hhmm || !hhmm.includes(':')) return null;
  const [h, m] = hhmm.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return null;
  return h * 60 + m;
}

export function computeDailyMetrics(emp, checkIn, checkOut, explicitStatus = null) {
  if (explicitStatus === 'absent' || (!checkIn && !checkOut)) {
    return {
      status: explicitStatus || 'absent',
      late_minutes: 0,
      early_leave_minutes: 0,
      overtime_minutes: 0,
    };
  }

  const shiftStartMin = timeToMinutes(emp.shift_start || '07:30') ?? 450;
  const shiftEndMin = timeToMinutes(emp.shift_end || '13:30') ?? 810;
  const grace = Number(emp.grace_minutes ?? 15);
  const inMin = timeToMinutes(checkIn);
  const outMin = timeToMinutes(checkOut);

  let late = 0;
  let early = 0;
  let overtime = 0;

  if (inMin !== null && inMin > shiftStartMin + grace) {
    late = inMin - (shiftStartMin + grace);
  }
  if (outMin !== null && outMin < shiftEndMin) {
    early = shiftEndMin - outMin;
  }
  if (outMin !== null && outMin > shiftEndMin) {
    overtime = outMin - shiftEndMin;
  }

  let status = explicitStatus;
  if (!status) {
    status = late > 0 ? 'late' : 'present';
  }

  return {
    status,
    late_minutes: late,
    early_leave_minutes: early,
    overtime_minutes: overtime,
  };
}

/**
 * Group raw punch records [{ biometric_id, date, time, check_in?, check_out?, status? }]
 * by employee & date, and upsert into attendance_logs.
 */
export function ingestPunchRecords(rawRecords, source = 'biometric_api', deviceId = null) {
  const employees = db.prepare('SELECT * FROM employees').all();
  const byBio = new Map();
  const byCode = new Map();
  for (const e of employees) {
    byBio.set(String(e.biometric_id).trim().toLowerCase(), e);
    byCode.set(String(e.emp_code).trim().toLowerCase(), e);
  }

  // Group punches per (employee_id, date)
  const grouped = new Map();
  let unmatched = 0;

  for (const rec of rawRecords) {
    const keyId = String(rec.biometric_id || rec.emp_code || '').trim().toLowerCase();
    const emp = byBio.get(keyId) || byCode.get(keyId);
    if (!emp) {
      unmatched++;
      continue;
    }
    const date = String(rec.date || '').trim().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;

    const mapKey = `${emp.id}__${date}`;
    if (!grouped.has(mapKey)) {
      grouped.set(mapKey, { emp, date, times: [], explicitCheckIn: '', explicitCheckOut: '', explicitStatus: rec.status || null });
    }
    const entry = grouped.get(mapKey);
    if (rec.check_in) entry.explicitCheckIn = rec.check_in.slice(0, 5);
    if (rec.check_out) entry.explicitCheckOut = rec.check_out.slice(0, 5);
    if (rec.time) entry.times.push(rec.time.slice(0, 5));
    if (rec.status) entry.explicitStatus = rec.status;
  }

  const upsert = db.prepare(`
    INSERT INTO attendance_logs (employee_id, date, check_in, check_out, status, late_minutes, early_leave_minutes, overtime_minutes, source, device_id, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(employee_id, date) DO UPDATE SET
      check_in = CASE WHEN excluded.check_in != '' THEN excluded.check_in ELSE attendance_logs.check_in END,
      check_out = CASE WHEN excluded.check_out != '' THEN excluded.check_out ELSE attendance_logs.check_out END,
      status = excluded.status,
      late_minutes = excluded.late_minutes,
      early_leave_minutes = excluded.early_leave_minutes,
      overtime_minutes = excluded.overtime_minutes,
      source = excluded.source,
      device_id = COALESCE(excluded.device_id, attendance_logs.device_id)
  `);

  let processed = 0;
  for (const item of grouped.values()) {
    const sorted = [...new Set(item.times)].sort();
    const checkIn = item.explicitCheckIn || (sorted.length > 0 ? sorted[0] : '');
    const checkOut = item.explicitCheckOut || (sorted.length > 1 ? sorted[sorted.length - 1] : '');
    const metrics = computeDailyMetrics(item.emp, checkIn, checkOut, item.explicitStatus);
    upsert.run(
      item.emp.id,
      item.date,
      checkIn,
      checkOut,
      metrics.status,
      metrics.late_minutes,
      metrics.early_leave_minutes,
      metrics.overtime_minutes,
      source,
      deviceId,
      ''
    );
    processed++;
  }

  return { processed, unmatched, totalRaw: rawRecords.length };
}

function normalizeExcelDate(val) {
  if (val === undefined || val === null || val === '') return '';
  if (typeof val === 'number') {
    const parsed = XLSX.SSF.parse_date_code(val);
    if (parsed) {
      return `${parsed.y}-${String(parsed.m).padStart(2, '0')}-${String(parsed.d).padStart(2, '0')}`;
    }
  }
  const s = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const slashMatch = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (slashMatch) {
    const [, d, m, y] = slashMatch;
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }
  return s.slice(0, 10);
}

function normalizeExcelTime(val) {
  if (val === undefined || val === null || val === '') return '';
  if (typeof val === 'number') {
    const totalMinutes = Math.round(val * 24 * 60);
    const h = Math.floor(totalMinutes / 60) % 24;
    const m = totalMinutes % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }
  const s = String(val).trim();
  const match = s.match(/(\d{1,2}):(\d{2})/);
  if (match) {
    return `${match[1].padStart(2, '0')}:${match[2]}`;
  }
  return '';
}

export function parseAttendanceExcelBuffer(buffer) {
  const wb = XLSX.read(buffer, { type: 'buffer' });
  const firstSheet = wb.Sheets[wb.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json(firstSheet, { defval: '' });

  const records = [];
  for (const row of rows) {
    // Support flexible English & Arabic column names from standard biometric exports
    const bioId =
      row.biometric_id ??
      row.BiometricID ??
      row['رقم البصمة'] ??
      row['كود الموظف'] ??
      row.emp_code ??
      row.EmpCode ??
      row.ID ??
      row.UserID ??
      row.PIN ??
      '';

    const dateRaw = row.date ?? row.Date ?? row['التاريخ'] ?? '';
    const timeRaw = row.time ?? row.Time ?? row['الوقت'] ?? '';
    const checkInRaw = row.check_in ?? row.CheckIn ?? row['وقت الحضور'] ?? row['الحضور'] ?? '';
    const checkOutRaw = row.check_out ?? row.CheckOut ?? row['وقت الانصراف'] ?? row['الانصراف'] ?? '';
    const statusRaw = row.status ?? row.Status ?? row['الحالة'] ?? '';

    const date = normalizeExcelDate(dateRaw);
    if (!String(bioId).trim() || !date) continue;

    let status = null;
    const st = String(statusRaw).trim().toLowerCase();
    if (st === 'absent' || st === 'غياب' || st === 'غائب') status = 'absent';
    else if (st === 'present' || st === 'حضور' || st === 'حاضر') status = 'present';
    else if (st === 'late' || st === 'تأخير') status = 'late';

    records.push({
      biometric_id: String(bioId).trim(),
      date,
      time: normalizeExcelTime(timeRaw),
      check_in: normalizeExcelTime(checkInRaw),
      check_out: normalizeExcelTime(checkOutRaw),
      status,
    });
  }

  return records;
}

export function buildAttendanceTemplateBuffer() {
  const today = new Date().toISOString().slice(0, 10);
  const sampleRows = [
    { biometric_id: '101', date: today, check_in: '08:55', check_out: '17:10', status: 'present' },
    { biometric_id: '102', date: today, check_in: '09:30', check_out: '17:05', status: 'late' },
    { biometric_id: '103', date: today, check_in: '', check_out: '', status: 'absent' },
  ];
  const ws = XLSX.utils.json_to_sheet(sampleRows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Attendance_Template');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
}

/**
 * Build an Excel (.xlsx) workbook directly from raw device punch records.
 * Includes two sheets: raw punches (compatible with Excel re-upload) and daily summary.
 */
export function buildDevicePunchesExcelBuffer(rawRecords = [], employees = []) {
  const byBio = new Map();
  const byCode = new Map();
  for (const e of employees) {
    if (e.biometric_id !== undefined && e.biometric_id !== null && String(e.biometric_id).trim()) {
      byBio.set(String(e.biometric_id).trim().toLowerCase(), e);
    }
    if (e.emp_code) {
      byCode.set(String(e.emp_code).trim().toLowerCase(), e);
    }
  }

  const findEmp = (bioId) => {
    const k = String(bioId || '').trim().toLowerCase();
    return byBio.get(k) || byCode.get(k) || null;
  };

  const sorted = [...rawRecords].sort((a, b) => {
    const dCmp = String(b.date || '').localeCompare(String(a.date || ''));
    if (dCmp !== 0) return dCmp;
    const idCmp = String(a.biometric_id || '').localeCompare(String(b.biometric_id || ''), undefined, { numeric: true });
    if (idCmp !== 0) return idCmp;
    return String(a.time || '').localeCompare(String(b.time || ''));
  });

  const rawRows = sorted.map((rec) => {
    const emp = findEmp(rec.biometric_id);
    return {
      'رقم البصمة': rec.biometric_id || '',
      'كود الموظف': emp?.emp_code || '',
      'اسم الموظف': emp?.full_name || 'غير مسجل بالنظام',
      'التاريخ': rec.date || '',
      'الوقت': rec.time || rec.check_in || '',
    };
  });

  const grouped = new Map();
  for (const rec of sorted) {
    const bioId = String(rec.biometric_id || '').trim();
    const date = String(rec.date || '').trim();
    if (!bioId || !date) continue;
    const key = `${bioId}__${date}`;
    if (!grouped.has(key)) {
      grouped.set(key, { biometric_id: bioId, emp: findEmp(bioId), date, times: [] });
    }
    if (rec.time) grouped.get(key).times.push(rec.time.slice(0, 5));
    else {
      if (rec.check_in) grouped.get(key).times.push(rec.check_in.slice(0, 5));
      if (rec.check_out) grouped.get(key).times.push(rec.check_out.slice(0, 5));
    }
  }

  const summaryRows = [];
  for (const item of grouped.values()) {
    const times = [...new Set(item.times)].sort();
    const checkIn = times.length > 0 ? times[0] : '';
    const checkOut = times.length > 1 ? times[times.length - 1] : '';
    let statusLabel = 'مسجل بالجهاز';
    if (item.emp) {
      const m = computeDailyMetrics(item.emp, checkIn, checkOut);
      statusLabel = m.status === 'late' ? 'تأخير' : m.status === 'present' ? 'حضور' : 'غياب';
    }
    summaryRows.push({
      'رقم البصمة': item.biometric_id,
      'كود الموظف': item.emp?.emp_code || '',
      'اسم الموظف': item.emp?.full_name || 'غير مسجل بالنظام',
      'التاريخ': item.date,
      'وقت الحضور': checkIn,
      'وقت الانصراف': checkOut,
      'عدد البصمات': times.length,
      'الحالة': statusLabel,
    });
  }

  const emptyRaw = [{ 'رقم البصمة': '', 'كود الموظف': '', 'اسم الموظف': '', 'التاريخ': '', 'الوقت': '' }];
  const emptySummary = [{ 'رقم البصمة': '', 'كود الموظف': '', 'اسم الموظف': '', 'التاريخ': '', 'وقت الحضور': '', 'وقت الانصراف': '', 'عدد البصمات': 0, 'الحالة': '' }];

  const wsRaw = XLSX.utils.json_to_sheet(rawRows.length ? rawRows : emptyRaw);
  wsRaw['!cols'] = [{ wch: 14 }, { wch: 14 }, { wch: 28 }, { wch: 14 }, { wch: 12 }];

  const wsSummary = XLSX.utils.json_to_sheet(summaryRows.length ? summaryRows : emptySummary);
  wsSummary['!cols'] = [{ wch: 14 }, { wch: 14 }, { wch: 28 }, { wch: 14 }, { wch: 14 }, { wch: 14 }, { wch: 14 }, { wch: 16 }];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, wsRaw, 'البصمات الخام');
  XLSX.utils.book_append_sheet(wb, wsSummary, 'ملخص الحضور اليومي');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx', compression: true });
}
