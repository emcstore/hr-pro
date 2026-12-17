import express from 'express';
import cors from 'cors';
import multer from 'multer';
import bcrypt from 'bcryptjs';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import * as XLSX from 'xlsx';

import {
  db,
  initDatabase,
  getSetting,
  setSetting,
  ALL_PERMISSIONS,
  ROLE_PRESETS,
  getEmployeeInsuranceProfile,
  upsertEmployeeInsuranceProfile,
  calculateInsuredSalaryBreakdown,
  round2,
  round4,
} from './db.js';
import { authenticate, authenticateEmployee, requirePermission, signToken, signEmployeeToken } from './auth.js';
import { testDeviceConnection, fetchAttendanceFromDevice } from './biometric.js';
import { ingestPunchRecords, parseAttendanceExcelBuffer, buildAttendanceTemplateBuffer, buildDevicePunchesExcelBuffer, computeDailyMetrics } from './attendanceUtils.js';
import { calculateMonthlyPayroll, getDaysForMonth } from './payroll.js';
import { sendEmailToEmployee, sendWhatsAppToEmployee } from './communications.js';
import { getWhatsAppStatus, connectWhatsAppWeb, disconnectWhatsAppWeb, initWhatsAppIfLinked } from './whatsappWeb.js';
import { auditMiddleware, logSystemError } from './audit.js';

initDatabase();
initWhatsAppIfLinked();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024 } });
const cvUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 2 * 1024 * 1024 } });

app.use(cors());
app.use(express.json({ limit: '5mb' }));
app.use(auditMiddleware);

const REQUEST_TYPE_LABELS_AR = {
  casual_leave: 'إجازة عارضة',
  annual_leave: 'إجازة اعتيادي',
  sick_leave: 'إجازة مرضي',
  unpaid_leave: 'إجازة بدون مرتب',
  maternity_leave: 'إجازة وضع',
  childcare_leave: 'إجازة رعاية طفل',
  work_mission: 'مأمورية عمل',
  paid_leave: 'إجازة مدفوعة الأجر',
  late_arrival_permission: 'إذن تأخير صباحي',
  early_leave_permission: 'إذن انصراف مبكر',
  personal_hours_permission: 'إذن ساعات شخصية',
};

function parseEgyptianNationalId(nid) {
  const s = String(nid || '').trim();
  if (!/^[23]\d{13}$/.test(s)) return { birth_date: '', gender: '' };
  const century = s[0] === '2' ? 1900 : 2000;
  const year = century + Number(s.slice(1, 3));
  const month = Number(s.slice(3, 5));
  const day = Number(s.slice(5, 7));
  const birth_date =
    month >= 1 && month <= 12 && day >= 1 && day <= 31
      ? `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
      : '';
  const genderDigit = Number(s[12]);
  const gender = genderDigit % 2 === 0 ? 'female' : 'male';
  return { birth_date, gender };
}

function resolveEmployeePaymentMethod(b = {}, existing = null) {
  if (b.payment_method && ['bank_transfer', 'cash', 'cheque'].includes(b.payment_method)) {
    return {
      paymentMethod: b.payment_method,
      hasVisa: b.payment_method === 'bank_transfer' ? 1 : 0,
    };
  }
  if (b.has_visa !== undefined) {
    const hv = b.has_visa ? 1 : 0;
    return { paymentMethod: hv ? 'bank_transfer' : 'cash', hasVisa: hv };
  }
  if (existing) {
    const pm = ['bank_transfer', 'cash', 'cheque'].includes(existing.payment_method)
      ? existing.payment_method
      : (existing.has_visa ? 'bank_transfer' : 'cash');
    return { paymentMethod: pm, hasVisa: pm === 'bank_transfer' ? 1 : 0 };
  }
  return { paymentMethod: 'cash', hasVisa: 0 };
}

function formatPaymentMethodAr(pm) {
  if (pm === 'bank_transfer') return 'تحويل بنكي (فيزا)';
  if (pm === 'cheque') return 'شيك';
  return 'نقدي (كاش)';
}

const notificationClients = new Set();
const employeeNotificationClients = new Map(); // employeeId -> Set<res>

function createAndBroadcastNotification({ type, title, message, employee_id, reference_id }) {
  const r = db.prepare(`
    INSERT INTO notifications (target_role, type, title, message, employee_id, reference_id)
    VALUES ('admin', ?, ?, ?, ?, ?)
  `).run(type, title, message, employee_id || null, reference_id || null);

  const notif = db.prepare('SELECT * FROM notifications WHERE id = ?').get(Number(r.lastInsertRowid));
  const payload = `data: ${JSON.stringify(notif)}\n\n`;
  for (const clientRes of notificationClients) {
    try {
      clientRes.write(payload);
    } catch {
      notificationClients.delete(clientRes);
    }
  }
  return notif;
}

function createEmployeeNotification({ employee_id, type, title, message, reference_id }) {
  if (!employee_id) return null;
  const r = db.prepare(`
    INSERT INTO notifications (target_role, type, title, message, employee_id, reference_id)
    VALUES ('employee', ?, ?, ?, ?, ?)
  `).run(type, title, message, employee_id, reference_id || null);

  const notif = db.prepare('SELECT * FROM notifications WHERE id = ?').get(Number(r.lastInsertRowid));
  const clients = employeeNotificationClients.get(Number(employee_id));
  if (clients) {
    const payload = `data: ${JSON.stringify(notif)}\n\n`;
    for (const clientRes of clients) {
      try {
        clientRes.write(payload);
      } catch {
        clients.delete(clientRes);
      }
    }
  }
  return notif;
}

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, time: new Date().toISOString() });
});

// ======================== NOTIFICATIONS ========================
app.get('/api/notifications', authenticate, (_req, res) => {
  const rows = db.prepare("SELECT * FROM notifications WHERE target_role = 'admin' ORDER BY id DESC LIMIT 40").all();
  const unreadCount = db.prepare("SELECT COUNT(*) as c FROM notifications WHERE target_role = 'admin' AND is_read = 0").get().c;
  res.json({ notifications: rows, unreadCount });
});

app.get('/api/notifications/stream', authenticate, (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();
  res.write('retry: 3000\n\n');

  notificationClients.add(res);
  const heartbeat = setInterval(() => {
    try { res.write(': ping\n\n'); } catch {}
  }, 25000);

  req.on('close', () => {
    clearInterval(heartbeat);
    notificationClients.delete(res);
  });
});

app.patch('/api/notifications/:id/read', authenticate, (req, res) => {
  db.prepare("UPDATE notifications SET is_read = 1 WHERE id = ? AND target_role = 'admin'").run(Number(req.params.id));
  res.json({ ok: true });
});

app.post('/api/notifications/read-all', authenticate, (_req, res) => {
  db.prepare("UPDATE notifications SET is_read = 1 WHERE target_role = 'admin' AND is_read = 0").run();
  res.json({ ok: true });
});

// ======================== AUTH ========================
app.post('/api/auth/login', (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) {
    return res.status(400).json({ error: 'Username and password are required' });
  }
  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(username.trim());
  if (!user || !user.is_active || !bcrypt.compareSync(password, user.password_hash)) {
    return res.status(401).json({ error: 'بيانات الدخول غير صحيحة أو الحساب معطّل' });
  }
  db.prepare("UPDATE users SET last_login = datetime('now') WHERE id = ?").run(user.id);
  let permissions = [];
  try { permissions = JSON.parse(user.permissions || '[]'); } catch {}
  const token = signToken(user);
  res.json({
    token,
    user: {
      id: user.id,
      username: user.username,
      full_name: user.full_name,
      email: user.email,
      role: user.role,
      permissions,
    },
  });
});

app.get('/api/auth/me', authenticate, (req, res) => {
  res.json({ user: req.user });
});

// ======================== DASHBOARD ========================
app.get('/api/dashboard', authenticate, requirePermission('dashboard.view'), (req, res) => {
  const month = req.query.month || new Date().toISOString().slice(0, 7);
  const totalEmployees = db.prepare("SELECT COUNT(*) as c FROM employees WHERE status = 'active'").get().c;
  const visaCount = db.prepare("SELECT COUNT(*) as c FROM employees WHERE status = 'active' AND payment_method = 'bank_transfer'").get().c;
  const cashCount = db.prepare("SELECT COUNT(*) as c FROM employees WHERE status = 'active' AND payment_method = 'cash'").get().c;
  const chequeCount = db.prepare("SELECT COUNT(*) as c FROM employees WHERE status = 'active' AND payment_method = 'cheque'").get().c;
  const pendingPerms = db.prepare("SELECT COUNT(*) as c FROM leave_permissions WHERE status = 'pending'").get().c;
  const onlineDevices = db.prepare("SELECT COUNT(*) as c FROM biometric_devices WHERE status = 'online'").get().c;
  const totalDevices = db.prepare('SELECT COUNT(*) as c FROM biometric_devices').get().c;

  const attSummary = db
    .prepare(
      `SELECT
        SUM(CASE WHEN status IN ('present', 'late') THEN 1 ELSE 0 END) as present_count,
        SUM(CASE WHEN status = 'absent' THEN 1 ELSE 0 END) as absent_count,
        SUM(CASE WHEN status = 'late' THEN 1 ELSE 0 END) as late_count
       FROM attendance_logs WHERE date LIKE ?`
    )
    .get(`${month}-%`);

  const latestRun = db.prepare('SELECT * FROM payroll_runs WHERE month = ?').get(month) ||
    db.prepare('SELECT * FROM payroll_runs ORDER BY month DESC LIMIT 1').get();

  const deptDistribution = db
    .prepare(
      `SELECT d.name_ar, d.name_en, COUNT(e.id) as count
       FROM departments d
       LEFT JOIN employees e ON e.department_id = d.id AND e.status = 'active'
       GROUP BY d.id ORDER BY count DESC`
    )
    .all();

  const recentLogs = db
    .prepare(
      `SELECT a.*, e.full_name, e.emp_code
       FROM attendance_logs a
       JOIN employees e ON e.id = a.employee_id
       ORDER BY a.date DESC, a.id DESC LIMIT 8`
    )
    .all();

  res.json({
    month,
    kpis: {
      totalEmployees,
      visaCount,
      cashCount,
      chequeCount,
      pendingPerms,
      onlineDevices,
      totalDevices,
      presentCount: attSummary?.present_count || 0,
      absentCount: attSummary?.absent_count || 0,
      lateCount: attSummary?.late_count || 0,
    },
    latestRun: latestRun || null,
    deptDistribution,
    recentLogs,
  });
});

// ======================== DEPARTMENTS ========================
app.get('/api/departments', authenticate, (_req, res) => {
  const rows = db.prepare(`
    SELECT d.*, COUNT(e.id) as employee_count
    FROM departments d
    LEFT JOIN employees e ON e.department_id = d.id AND e.status = 'active'
    GROUP BY d.id ORDER BY d.id ASC
  `).all();
  res.json(rows);
});

app.post('/api/departments', authenticate, requirePermission('employees.manage'), (req, res) => {
  const { name_ar, name_en, manager_name } = req.body || {};
  const arName = String(name_ar || '').trim();
  const enName = String(name_en || '').trim();
  const mgrName = String(manager_name || '').trim();
  if (!arName) return res.status(400).json({ error: 'اسم القسم بالعربية مطلوب' });
  const r = db
    .prepare('INSERT INTO departments (name_ar, name_en, manager_name) VALUES (?, ?, ?)')
    .run(arName, enName || arName, mgrName);
  const created = db.prepare('SELECT * FROM departments WHERE id = ?').get(Number(r.lastInsertRowid));
  res.status(201).json({ ...created, employee_count: 0 });
});

app.put('/api/departments/:id', authenticate, requirePermission('employees.manage'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM departments WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'القسم غير موجود' });

  const { name_ar, name_en, manager_name } = req.body || {};
  const arName = String(name_ar ?? existing.name_ar).trim();
  const enName = String(name_en ?? existing.name_en ?? '').trim();
  const mgrName = String(manager_name ?? existing.manager_name ?? '').trim();
  if (!arName) return res.status(400).json({ error: 'اسم القسم بالعربية مطلوب' });

  db.prepare('UPDATE departments SET name_ar = ?, name_en = ?, manager_name = ? WHERE id = ?')
    .run(arName, enName || arName, mgrName, id);
  const updated = db.prepare(`
    SELECT d.*, COUNT(e.id) as employee_count
    FROM departments d
    LEFT JOIN employees e ON e.department_id = d.id AND e.status = 'active'
    WHERE d.id = ?
    GROUP BY d.id
  `).get(id);
  res.json(updated);
});

app.delete('/api/departments/:id', authenticate, requirePermission('employees.manage'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM departments WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'القسم غير موجود' });

  db.prepare('UPDATE employees SET department_id = NULL WHERE department_id = ?').run(id);
  db.prepare('DELETE FROM departments WHERE id = ?').run(id);
  res.json({ ok: true });
});

// ======================== EMPLOYEES ========================
app.get('/api/employees', authenticate, requirePermission('employees.view'), (req, res) => {
  const { search = '', department_id = '', payment_method = '', status = '' } = req.query;
  let sql = `
    SELECT e.*, d.name_ar as department_name_ar, d.name_en as department_name_en
    FROM employees e
    LEFT JOIN departments d ON d.id = e.department_id
    WHERE 1=1
  `;
  const params = [];
  if (search) {
    sql += ' AND (e.full_name LIKE ? OR e.full_name_en LIKE ? OR e.emp_code LIKE ? OR e.biometric_id LIKE ? OR e.phone LIKE ?)';
    const q = `%${search}%`;
    params.push(q, q, q, q, q);
  }
  if (department_id) {
    sql += ' AND e.department_id = ?';
    params.push(Number(department_id));
  }
  if (payment_method) {
    sql += ' AND e.payment_method = ?';
    params.push(payment_method);
  }
  if (status) {
    sql += ' AND e.status = ?';
    params.push(status);
  }
  sql += ' ORDER BY e.id DESC';
  const rows = db.prepare(sql).all(...params).map(({ portal_password_hash, ...safe }) => safe);
  res.json(rows);
});

app.get('/api/employees/:id', authenticate, requirePermission('employees.view'), (req, res) => {
  const id = Number(req.params.id);
  const emp = db.prepare(`
    SELECT e.*, d.name_ar as department_name_ar, d.name_en as department_name_en
    FROM employees e
    LEFT JOIN departments d ON d.id = e.department_id
    WHERE e.id = ?
  `).get(id);
  if (!emp) return res.status(404).json({ error: 'Employee not found' });
  const { portal_password_hash: _hidden, ...safeEmp } = emp;
  res.json({
    ...safeEmp,
    balances: getEmployeeLeaveBalances(id),
    insurance_profile: getEmployeeInsuranceProfile(id),
  });
});

app.post('/api/employees', authenticate, requirePermission('employees.manage'), (req, res) => {
  const b = req.body || {};
  if (!b.emp_code || !b.biometric_id || !b.full_name) {
    return res.status(400).json({ error: 'كود الموظف ورقم البصمة والاسم الكامل حقول مطلوبة' });
  }
  const cleanNid = String(b.national_id || '').trim();
  const cleanPhone = String(b.phone || '').trim();
  if (cleanNid && !/^\d{14}$/.test(cleanNid)) {
    return res.status(400).json({ error: 'الرقم القومي / الهوية يجب أن يتكون من 14 رقماً' });
  }
  if (cleanPhone && !/^\d{11}$/.test(cleanPhone)) {
    return res.status(400).json({ error: 'رقم الهاتف يجب أن يتكون من 11 رقماً' });
  }
  const { paymentMethod, hasVisa } = resolveEmployeePaymentMethod(b);
  const parsedNid = parseEgyptianNationalId(b.national_id);
  const birthDate = b.birth_date || parsedNid.birth_date || '';
  const gender = b.gender || parsedNid.gender || 'male';
  const isInsured = b.is_insured ? 1 : 0;
  try {
    const r = db.prepare(`
      INSERT INTO employees (
        emp_code, biometric_id, full_name, full_name_en, national_id, birth_date, gender,
        address, nationality, religion, is_insured, insurance_number,
        phone, whatsapp_number, email,
        department_id, job_title, hire_date, employment_type, status,
        base_salary, housing_allowance, transport_allowance, other_allowances,
        work_hours_per_day, shift_start, shift_end, grace_minutes,
        has_visa, payment_method, bank_name, visa_card_last4, iban_or_account,
        marital_status, qualification_name, graduation_year, qualification_institution,
        other_qualifications, work_experience, training_courses,
        casual_leave_quota, annual_leave_quota, monthly_permissions_quota, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      b.emp_code.trim(),
      String(b.biometric_id).trim(),
      b.full_name.trim(),
      b.full_name_en || '',
      b.national_id || '',
      birthDate,
      gender,
      b.address || '',
      b.nationality || 'مصري',
      b.religion || 'مسلم',
      isInsured,
      isInsured ? (b.insurance_number || '') : '',
      b.phone || '',
      b.whatsapp_number || b.phone || '',
      b.email || '',
      b.department_id ? Number(b.department_id) : null,
      b.job_title || '',
      b.hire_date || new Date().toISOString().slice(0, 10),
      b.employment_type || 'full_time',
      b.status || 'active',
      Number(b.base_salary || 0),
      Number(b.housing_allowance || 0),
      Number(b.transport_allowance || 0),
      Number(b.other_allowances || 0),
      Number(b.work_hours_per_day || 6),
      b.shift_start || '07:30',
      b.shift_end || '13:30',
      Number(b.grace_minutes ?? 15),
      hasVisa,
      paymentMethod,
      (hasVisa || paymentMethod === 'cheque') ? (b.bank_name || '') : '',
      hasVisa ? (b.visa_card_last4 || '') : '',
      hasVisa ? (b.iban_or_account || '') : '',
      b.marital_status || 'single',
      b.qualification_name || '',
      b.graduation_year || '',
      b.qualification_institution || '',
      b.other_qualifications || '',
      b.work_experience || '',
      b.training_courses || '',
      Number(b.casual_leave_quota ?? 6),
      Number(b.annual_leave_quota ?? (b.is_insured ? 24 : 0)),
      Number(b.monthly_permissions_quota ?? 2),
      b.notes || ''
    );
    const newEmpId = Number(r.lastInsertRowid);
    if (b.is_insured) {
      upsertEmployeeInsuranceProfile(newEmpId, b.insurance_profile || { basic_salary: b.base_salary });
    }
    res.status(201).json(db.prepare('SELECT * FROM employees WHERE id = ?').get(newEmpId));
  } catch (err) {
    res.status(400).json({ error: err.message.includes('UNIQUE') ? 'كود الموظف أو رقم البصمة مسجل مسبقاً' : err.message });
  }
});

app.put('/api/employees/:id', authenticate, requirePermission('employees.manage'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM employees WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Employee not found' });

  const b = req.body || {};
  if (b.national_id !== undefined && String(b.national_id).trim() !== '' && !/^\d{14}$/.test(String(b.national_id).trim())) {
    return res.status(400).json({ error: 'الرقم القومي / الهوية يجب أن يتكون من 14 رقماً' });
  }
  if (b.phone !== undefined && String(b.phone).trim() !== '' && !/^\d{11}$/.test(String(b.phone).trim())) {
    return res.status(400).json({ error: 'رقم الهاتف يجب أن يتكون من 11 رقماً' });
  }
  const { paymentMethod, hasVisa } = resolveEmployeePaymentMethod(b, existing);
  const parsedNid = parseEgyptianNationalId(b.national_id ?? existing.national_id);
  const birthDate = b.birth_date !== undefined ? b.birth_date : (existing.birth_date || parsedNid.birth_date || '');
  const gender = b.gender !== undefined ? b.gender : (existing.gender || parsedNid.gender || 'male');
  const isInsured = b.is_insured !== undefined ? (b.is_insured ? 1 : 0) : existing.is_insured;

  try {
    db.prepare(`
      UPDATE employees SET
        emp_code = ?, biometric_id = ?, full_name = ?, full_name_en = ?, national_id = ?,
        birth_date = ?, gender = ?, address = ?, nationality = ?, religion = ?, is_insured = ?, insurance_number = ?,
        phone = ?, whatsapp_number = ?, email = ?, department_id = ?, job_title = ?,
        hire_date = ?, employment_type = ?, status = ?,
        base_salary = ?, housing_allowance = ?, transport_allowance = ?, other_allowances = ?,
        work_hours_per_day = ?, shift_start = ?, shift_end = ?, grace_minutes = ?,
        has_visa = ?, payment_method = ?, bank_name = ?, visa_card_last4 = ?, iban_or_account = ?,
        marital_status = ?, qualification_name = ?, graduation_year = ?, qualification_institution = ?,
        other_qualifications = ?, work_experience = ?, training_courses = ?,
        casual_leave_quota = ?, annual_leave_quota = ?, monthly_permissions_quota = ?,
        notes = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(
      b.emp_code ?? existing.emp_code,
      String(b.biometric_id ?? existing.biometric_id),
      b.full_name ?? existing.full_name,
      b.full_name_en ?? existing.full_name_en,
      b.national_id ?? existing.national_id,
      birthDate,
      gender,
      b.address ?? existing.address ?? '',
      b.nationality ?? existing.nationality ?? 'مصري',
      b.religion ?? existing.religion ?? 'مسلم',
      isInsured,
      isInsured ? (b.insurance_number ?? existing.insurance_number ?? '') : '',
      b.phone ?? existing.phone,
      b.whatsapp_number ?? existing.whatsapp_number,
      b.email ?? existing.email,
      b.department_id !== undefined ? (b.department_id ? Number(b.department_id) : null) : existing.department_id,
      b.job_title ?? existing.job_title,
      b.hire_date ?? existing.hire_date,
      b.employment_type ?? existing.employment_type,
      b.status ?? existing.status,
      Number(b.base_salary ?? existing.base_salary),
      Number(b.housing_allowance ?? existing.housing_allowance),
      Number(b.transport_allowance ?? existing.transport_allowance),
      Number(b.other_allowances ?? existing.other_allowances),
      Number(b.work_hours_per_day ?? existing.work_hours_per_day),
      b.shift_start ?? existing.shift_start,
      b.shift_end ?? existing.shift_end,
      Number(b.grace_minutes ?? existing.grace_minutes),
      hasVisa,
      paymentMethod,
      (hasVisa || paymentMethod === 'cheque') ? (b.bank_name ?? existing.bank_name) : '',
      hasVisa ? (b.visa_card_last4 ?? existing.visa_card_last4) : '',
      hasVisa ? (b.iban_or_account ?? existing.iban_or_account) : '',
      b.marital_status ?? existing.marital_status ?? 'single',
      b.qualification_name ?? existing.qualification_name ?? '',
      b.graduation_year ?? existing.graduation_year ?? '',
      b.qualification_institution ?? existing.qualification_institution ?? '',
      b.other_qualifications ?? existing.other_qualifications ?? '',
      b.work_experience ?? existing.work_experience ?? '',
      b.training_courses ?? existing.training_courses ?? '',
      Number(b.casual_leave_quota ?? existing.casual_leave_quota ?? 6),
      Number(b.annual_leave_quota ?? existing.annual_leave_quota ?? (isInsured ? 24 : 0)),
      Number(b.monthly_permissions_quota ?? existing.monthly_permissions_quota ?? 2),
      b.notes ?? existing.notes,
      id
    );
    if (isInsured && b.insurance_profile) {
      upsertEmployeeInsuranceProfile(id, b.insurance_profile);
    }
    res.json(db.prepare('SELECT * FROM employees WHERE id = ?').get(id));
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.get('/api/employees/:id/insurance-profile', authenticate, requirePermission('employees.view'), (req, res) => {
  const id = Number(req.params.id);
  const profile = getEmployeeInsuranceProfile(id);
  if (!profile) return res.status(404).json({ error: 'Employee not found' });
  res.json(profile);
});

app.put('/api/employees/:id/insurance-profile', authenticate, requirePermission('employees.manage'), (req, res) => {
  const id = Number(req.params.id);
  const profile = upsertEmployeeInsuranceProfile(id, req.body || {});
  res.json(profile);
});

app.delete('/api/employees/:id', authenticate, requirePermission('employees.manage'), (req, res) => {
  db.prepare('DELETE FROM employees WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

app.post('/api/employees/:id/reset-portal-password', authenticate, requirePermission('employees.manage'), (req, res) => {
  const id = Number(req.params.id);
  const emp = db.prepare('SELECT id, full_name FROM employees WHERE id = ?').get(id);
  if (!emp) return res.status(404).json({ error: 'Employee not found' });
  db.prepare("UPDATE employees SET portal_password_hash = '', portal_password_set = 0, updated_at = datetime('now') WHERE id = ?").run(id);
  res.json({ ok: true, message: `تمت إعادة تعيين كلمة مرور بوابة الموظف (${emp.full_name}) بنجاح` });
});

// ======================== EMPLOYEE ATTACHMENTS (مرفقات العاملين) ========================
const ATTACHMENT_DOC_TYPES = [
  { key: 'cv', label_ar: 'السيرة الذاتية (CV)', label_en: 'Resume / CV', required: true },
  { key: 'graduation_certificate', label_ar: 'شهادة التخرج', label_en: 'Graduation Certificate', required: true },
  { key: 'birth_certificate', label_ar: 'شهادة الميلاد', label_en: 'Birth Certificate', required: true },
  { key: 'national_id_card', label_ar: 'بطاقة الرقم القومي', label_en: 'National ID Card', required: true },
  { key: 'personal_photo', label_ar: 'صور شخصية', label_en: 'Personal Photos', required: true },
  { key: 'criminal_record', label_ar: 'الفيش والتشبيه', label_en: 'Criminal Record Check', required: true },
  { key: 'medical_exam', label_ar: 'الكشف الطبي', label_en: 'Medical Examination', required: true },
  { key: 'experience_certificates', label_ar: 'شهادات الخبرة', label_en: 'Experience Certificates', required: true },
  { key: 'postgraduate_certificates', label_ar: 'شهادات الدراسات العليا', label_en: 'Postgraduate Certificates', required: true },
  { key: 'other', label_ar: 'مرفق آخر', label_en: 'Other Document', required: false },
];
const ATTACHMENT_TYPE_MAP = new Map(ATTACHMENT_DOC_TYPES.map((t) => [t.key, t]));
const REQUIRED_ATTACHMENT_TYPES = ATTACHMENT_DOC_TYPES.filter((t) => t.required);

function buildAttachmentsCompletenessReport({ department_id = '', status = '', search = '' } = {}) {
  let empSql = `
    SELECT e.id, e.emp_code, e.full_name, e.job_title, e.department_id,
           d.name_ar as department_name_ar, d.name_en as department_name_en
    FROM employees e
    LEFT JOIN departments d ON d.id = e.department_id
    WHERE e.status != 'terminated'
  `;
  const empParams = [];
  if (department_id) {
    empSql += ' AND e.department_id = ?';
    empParams.push(Number(department_id));
  }
  if (search && String(search).trim()) {
    const like = `%${String(search).trim()}%`;
    empSql += ' AND (e.full_name LIKE ? OR e.emp_code LIKE ? OR e.job_title LIKE ? OR d.name_ar LIKE ?)';
    empParams.push(like, like, like, like);
  }
  empSql += ' ORDER BY e.emp_code ASC';
  const emps = db.prepare(empSql).all(...empParams);

  const attCounts = db.prepare(`
    SELECT employee_id, doc_type, COUNT(*) as cnt
    FROM employee_attachments
    GROUP BY employee_id, doc_type
  `).all();

  const countByEmp = new Map();
  let totalFiles = 0;
  for (const r of attCounts) {
    if (!countByEmp.has(r.employee_id)) countByEmp.set(r.employee_id, new Map());
    countByEmp.get(r.employee_id).set(r.doc_type, Number(r.cnt || 0));
    totalFiles += Number(r.cnt || 0);
  }

  let rows = emps.map((emp) => {
    const empMap = countByEmp.get(emp.id) || new Map();
    const uploadedTypes = [];
    const missingTypes = [];
    for (const dt of REQUIRED_ATTACHMENT_TYPES) {
      const cnt = empMap.get(dt.key) || 0;
      if (cnt > 0) {
        uploadedTypes.push({ key: dt.key, label_ar: dt.label_ar, label_en: dt.label_en, count: cnt });
      } else {
        missingTypes.push({ key: dt.key, label_ar: dt.label_ar, label_en: dt.label_en });
      }
    }
    const extraCount = empMap.get('other') || 0;
    const totalEmpFiles = Array.from(empMap.values()).reduce((s, n) => s + n, 0);
    const uploadedCount = uploadedTypes.length;
    const requiredCount = REQUIRED_ATTACHMENT_TYPES.length;
    const isComplete = missingTypes.length === 0;
    return {
      employee_id: emp.id,
      emp_code: emp.emp_code,
      full_name: emp.full_name,
      job_title: emp.job_title || '',
      department_name_ar: emp.department_name_ar || '',
      department_name_en: emp.department_name_en || '',
      uploaded_count: uploadedCount,
      required_count: requiredCount,
      extra_count: extraCount,
      total_files: totalEmpFiles,
      completion_percent: Math.round((uploadedCount / requiredCount) * 100),
      is_complete: isComplete,
      uploaded_types: uploadedTypes,
      missing_types: missingTypes,
      uploaded_names_ar: uploadedTypes.map((u) => u.label_ar).join('، '),
      missing_names_ar: missingTypes.map((m) => m.label_ar).join('، '),
    };
  });

  if (status === 'complete') {
    rows = rows.filter((r) => r.is_complete);
  } else if (status === 'incomplete') {
    rows = rows.filter((r) => !r.is_complete);
  }

  return {
    types: ATTACHMENT_DOC_TYPES,
    rows,
    summary: {
      total_employees: rows.length,
      complete_count: rows.filter((r) => r.is_complete).length,
      incomplete_count: rows.filter((r) => !r.is_complete).length,
      total_files: totalFiles,
    },
  };
}

app.get('/api/attachments/types', authenticate, (_req, res) => {
  res.json(ATTACHMENT_DOC_TYPES);
});

app.get('/api/attachments/report', authenticate, requirePermission('employees.view'), (req, res) => {
  res.json(buildAttachmentsCompletenessReport(req.query));
});

app.get('/api/attachments/report/export', authenticate, requirePermission('employees.view'), (req, res) => {
  const data = buildAttachmentsCompletenessReport(req.query);
  const sheetRows = data.rows.map((r, idx) => ({
    'م': idx + 1,
    'كود الموظف': r.emp_code,
    'اسم الموظف': r.full_name,
    'القسم': r.department_name_ar,
    'المسمى الوظيفي': r.job_title,
    'الحالة': r.is_complete ? 'مكتمل بالكامل' : 'ناقص مستندات',
    'المرفوع': r.uploaded_count,
    'المطلوب': r.required_count,
    'نسبة الاكتمال %': r.completion_percent,
    'المرفقات الموجودة': r.uploaded_names_ar || 'لا يوجد',
    'المرفقات الناقصة': r.missing_names_ar || 'لا توجد نواقص',
  }));
  const ws = XLSX.utils.json_to_sheet(sheetRows.length ? sheetRows : [{ 'تنبيه': 'لا توجد بيانات' }]);
  ws['!views'] = [{ rightToLeft: true }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Attachments_Report');
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx', compression: true });
  res.setHeader('Content-Disposition', 'attachment; filename="employee_attachments_report.xlsx"');
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.send(buf);
});

app.get('/api/attachments', authenticate, requirePermission('employees.view'), (req, res) => {
  const { employee_id = '', doc_type = '', department_id = '', search = '' } = req.query;
  let sql = `
    SELECT a.id, a.employee_id, a.doc_type, a.doc_title, a.file_name, a.file_mime, a.file_size, a.notes,
           a.uploaded_by, a.created_at,
           e.emp_code, e.full_name, e.job_title, d.name_ar as department_name_ar, u.full_name as uploaded_by_name
    FROM employee_attachments a
    JOIN employees e ON e.id = a.employee_id
    LEFT JOIN departments d ON d.id = e.department_id
    LEFT JOIN users u ON u.id = a.uploaded_by
    WHERE 1=1
  `;
  const params = [];
  if (employee_id) {
    sql += ' AND a.employee_id = ?';
    params.push(Number(employee_id));
  }
  if (doc_type) {
    sql += ' AND a.doc_type = ?';
    params.push(String(doc_type));
  }
  if (department_id) {
    sql += ' AND e.department_id = ?';
    params.push(Number(department_id));
  }
  if (search && String(search).trim()) {
    const like = `%${String(search).trim()}%`;
    sql += ' AND (e.full_name LIKE ? OR e.emp_code LIKE ? OR a.file_name LIKE ? OR a.doc_title LIKE ? OR a.notes LIKE ?)';
    params.push(like, like, like, like, like);
  }
  sql += ' ORDER BY a.created_at DESC, a.id DESC';
  const rows = db.prepare(sql).all(...params).map((r) => {
    const meta = ATTACHMENT_TYPE_MAP.get(r.doc_type);
    return {
      ...r,
      doc_label_ar: meta ? meta.label_ar : r.doc_title || r.doc_type,
      doc_label_en: meta ? meta.label_en : r.doc_title || r.doc_type,
    };
  });

  let employeeSummary = null;
  if (employee_id) {
    const rep = buildAttachmentsCompletenessReport({});
    employeeSummary = rep.rows.find((r) => r.employee_id === Number(employee_id)) || null;
  }

  res.json({ types: ATTACHMENT_DOC_TYPES, items: rows, employeeSummary });
});

app.post('/api/attachments', authenticate, requirePermission('employees.manage'), upload.single('file'), (req, res) => {
  const employeeId = Number(req.body?.employee_id);
  const docType = String(req.body?.doc_type || '').trim();
  const docTitle = String(req.body?.doc_title || '').trim();
  const notes = String(req.body?.notes || '').trim();

  if (!employeeId) {
    return res.status(400).json({ error: 'يرجى اختيار الموظف' });
  }
  const emp = db.prepare('SELECT id, emp_code, full_name FROM employees WHERE id = ?').get(employeeId);
  if (!emp) {
    return res.status(404).json({ error: 'الموظف غير موجود' });
  }
  const typeMeta = ATTACHMENT_TYPE_MAP.get(docType);
  if (!typeMeta) {
    return res.status(400).json({ error: 'يرجى تحديد نوع المرفق بشكل صحيح' });
  }
  if (!req.file || !req.file.buffer || req.file.buffer.length === 0) {
    return res.status(400).json({ error: 'يرجى اختيار الملف المراد رفعه' });
  }

  const r = db.prepare(`
    INSERT INTO employee_attachments (
      employee_id, doc_type, doc_title, file_name, file_mime, file_size, file_data, notes, uploaded_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    employeeId,
    docType,
    docTitle || typeMeta.label_ar,
    req.file.originalname || 'attachment',
    req.file.mimetype || 'application/octet-stream',
    req.file.size || req.file.buffer.length,
    req.file.buffer,
    notes,
    req.user.id
  );

  const createdId = Number(r.lastInsertRowid);
  const created = db.prepare(`
    SELECT a.id, a.employee_id, a.doc_type, a.doc_title, a.file_name, a.file_mime, a.file_size, a.notes, a.created_at,
           e.emp_code, e.full_name
    FROM employee_attachments a
    JOIN employees e ON e.id = a.employee_id
    WHERE a.id = ?
  `).get(createdId);

  res.status(201).json({
    ...created,
    doc_label_ar: typeMeta.label_ar,
    doc_label_en: typeMeta.label_en,
  });
});

app.get('/api/attachments/:id/file', authenticate, requirePermission('employees.view'), (req, res) => {
  const row = db.prepare('SELECT id, file_name, file_mime, file_data FROM employee_attachments WHERE id = ?').get(Number(req.params.id));
  if (!row || !row.file_data) {
    return res.status(404).json({ error: 'المرفق غير موجود' });
  }
  const buf = Buffer.from(row.file_data);
  if (req.query.format === 'json') {
    return res.json({
      id: row.id,
      file_name: row.file_name,
      file_mime: row.file_mime || 'application/octet-stream',
      data_base64: buf.toString('base64'),
    });
  }
  const disposition = req.query.inline === '1' ? 'inline' : 'attachment';
  res.setHeader('Content-Type', row.file_mime || 'application/octet-stream');
  const safeName = encodeURIComponent(row.file_name || 'attachment');
  res.setHeader('Content-Disposition', `${disposition}; filename*=UTF-8''${safeName}`);
  res.send(buf);
});

app.delete('/api/attachments/:id', authenticate, requirePermission('employees.manage'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT id FROM employee_attachments WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'المرفق غير موجود' });
  db.prepare('DELETE FROM employee_attachments WHERE id = ?').run(id);
  res.json({ ok: true });
});

// ======================== EMPLOYEE SELF-SERVICE PORTAL ========================
const EMPLOYEE_PORTAL_REQUEST_TYPES = new Set([
  'casual_leave',
  'annual_leave',
  'sick_leave',
  'unpaid_leave',
  'maternity_leave',
  'childcare_leave',
  'work_mission',
  'late_arrival_permission',
  'early_leave_permission',
  'personal_hours_permission',
]);

app.post('/api/employee-portal/check-national-id', (req, res) => {
  const nationalId = String(req.body?.national_id || '').trim();
  if (!nationalId) {
    return res.status(400).json({ error: 'يرجى إدخال الرقم القومي' });
  }
  const emp = db.prepare(`
    SELECT e.id, e.emp_code, e.full_name, e.full_name_en, e.national_id, e.job_title, e.status, e.portal_password_set,
           d.name_ar as department_name_ar, d.name_en as department_name_en
    FROM employees e
    LEFT JOIN departments d ON d.id = e.department_id
    WHERE e.national_id = ?
  `).get(nationalId);

  if (!emp) {
    return res.status(404).json({ error: 'الرقم القومي غير مسجل في قاعدة بيانات الموظفين' });
  }
  if (emp.status === 'terminated') {
    return res.status(403).json({ error: 'هذا الحساب منتهي الخدمة ولا يمكنه تسجيل الدخول' });
  }

  res.json({
    exists: true,
    full_name: emp.full_name,
    emp_code: emp.emp_code,
    job_title: emp.job_title,
    department_name_ar: emp.department_name_ar,
    needsPasswordSetup: !emp.portal_password_set,
  });
});

app.post('/api/employee-portal/setup-password', (req, res) => {
  const { national_id, password, confirm_password } = req.body || {};
  const nid = String(national_id || '').trim();
  if (!nid || !password || !confirm_password) {
    return res.status(400).json({ error: 'يرجى إدخال الرقم القومي وكلمة المرور وتأكيدها' });
  }
  if (password.length < 6) {
    return res.status(400).json({ error: 'يجب أن تتكون كلمة المرور من 6 أحرف على الأقل' });
  }
  if (password !== confirm_password) {
    return res.status(400).json({ error: 'كلمة المرور وتأكيدها غير متطابقين' });
  }

  const emp = db.prepare(`
    SELECT e.*, d.name_ar as department_name_ar, d.name_en as department_name_en
    FROM employees e
    LEFT JOIN departments d ON d.id = e.department_id
    WHERE e.national_id = ?
  `).get(nid);

  if (!emp || emp.status === 'terminated') {
    return res.status(404).json({ error: 'الموظف غير موجود أو غير نشط' });
  }
  if (emp.portal_password_set) {
    return res.status(400).json({ error: 'كلمة المرور مضبوطة بالفعل؛ يرجى تسجيل الدخول أو طلب إعادة تعيين من الموارد البشرية' });
  }

  const hash = bcrypt.hashSync(password, 10);
  db.prepare("UPDATE employees SET portal_password_hash = ?, portal_password_set = 1, updated_at = datetime('now') WHERE id = ?").run(hash, emp.id);

  const token = signEmployeeToken(emp);
  res.json({
    token,
    employee: {
      id: emp.id,
      emp_code: emp.emp_code,
      full_name: emp.full_name,
      full_name_en: emp.full_name_en,
      national_id: emp.national_id,
      birth_date: emp.birth_date,
      gender: emp.gender || parseEgyptianNationalId(emp.national_id).gender || 'male',
      job_title: emp.job_title,
      department_name_ar: emp.department_name_ar,
      department_name_en: emp.department_name_en,
    },
  });
});

app.post('/api/employee-portal/login', (req, res) => {
  const { national_id, password } = req.body || {};
  const nid = String(national_id || '').trim();
  if (!nid || !password) {
    return res.status(400).json({ error: 'يرجى إدخال الرقم القومي وكلمة المرور' });
  }

  const emp = db.prepare(`
    SELECT e.*, d.name_ar as department_name_ar, d.name_en as department_name_en
    FROM employees e
    LEFT JOIN departments d ON d.id = e.department_id
    WHERE e.national_id = ?
  `).get(nid);

  if (!emp || emp.status === 'terminated') {
    return res.status(401).json({ error: 'الرقم القومي غير مسجل أو الحساب غير نشط' });
  }
  if (!emp.portal_password_set || !emp.portal_password_hash) {
    return res.status(409).json({
      error: 'لم يتم تعيين كلمة مرور بعد؛ يرجى إنشاء كلمة مرور جديدة',
      needsPasswordSetup: true,
    });
  }
  if (!bcrypt.compareSync(password, emp.portal_password_hash)) {
    return res.status(401).json({ error: 'كلمة المرور غير صحيحة' });
  }

  const token = signEmployeeToken(emp);
  res.json({
    token,
    employee: {
      id: emp.id,
      emp_code: emp.emp_code,
      full_name: emp.full_name,
      full_name_en: emp.full_name_en,
      national_id: emp.national_id,
      birth_date: emp.birth_date,
      gender: emp.gender || parseEgyptianNationalId(emp.national_id).gender || 'male',
      job_title: emp.job_title,
      department_name_ar: emp.department_name_ar,
      department_name_en: emp.department_name_en,
    },
  });
});

function getAcademicYearRange(targetDateStr) {
  const company = getSetting('company', {});
  if (company.academic_year_start && company.academic_year_end) {
    return { start: company.academic_year_start, end: company.academic_year_end };
  }
  const ref = targetDateStr ? new Date(targetDateStr) : new Date();
  const y = Number.isNaN(ref.getTime()) ? new Date().getFullYear() : ref.getFullYear();
  const m = Number.isNaN(ref.getTime()) ? new Date().getMonth() + 1 : ref.getMonth() + 1;
  const startYear = m >= 9 ? y : y - 1;
  return { start: `${startYear}-09-01`, end: `${startYear + 1}-08-31` };
}

function getEmployeeLeaveBalances(employeeId, targetDateStr) {
  const emp = db
    .prepare('SELECT id, is_insured, casual_leave_quota, annual_leave_quota, monthly_permissions_quota FROM employees WHERE id = ?')
    .get(employeeId);
  if (!emp) return null;

  const refDate = targetDateStr && /^\d{4}-\d{2}-\d{2}$/.test(targetDateStr)
    ? targetDateStr
    : new Date().toISOString().slice(0, 10);
  const monthPrefix = refDate.slice(0, 7);
  const { start, end } = getAcademicYearRange(refDate);

  const casualUsed = db.prepare(`
    SELECT COALESCE(SUM(COALESCE(days_count, 1)), 0) as c FROM leave_permissions
    WHERE employee_id = ? AND type = 'casual_leave' AND status IN ('approved', 'pending')
      AND date >= ? AND date <= ?
  `).get(employeeId, start, end).c;

  const annualUsed = db.prepare(`
    SELECT COALESCE(SUM(COALESCE(days_count, 1)), 0) as c FROM leave_permissions
    WHERE employee_id = ? AND type = 'annual_leave' AND status IN ('approved', 'pending')
      AND date >= ? AND date <= ?
  `).get(employeeId, start, end).c;

  const permsUsed = db.prepare(`
    SELECT COUNT(*) as c FROM leave_permissions
    WHERE employee_id = ?
      AND type IN ('late_arrival_permission', 'early_leave_permission', 'personal_hours_permission')
      AND status IN ('approved', 'pending')
      AND date LIKE ?
  `).get(employeeId, `${monthPrefix}-%`).c;

  const sickUsed = db.prepare(`
    SELECT COUNT(*) as c FROM leave_permissions
    WHERE employee_id = ? AND type = 'sick_leave' AND status IN ('approved', 'pending')
      AND date >= ? AND date <= ?
  `).get(employeeId, start, end).c;

  const casualQuota = Number(emp.casual_leave_quota ?? 6);
  const annualQuota = Number(emp.annual_leave_quota ?? (emp.is_insured ? 24 : 0));
  const permsQuota = Number(emp.monthly_permissions_quota ?? 2);

  return {
    academicYear: { start, end },
    month: monthPrefix,
    casual_leave: {
      quota: casualQuota,
      used: casualUsed,
      remaining: Math.max(0, casualQuota - casualUsed),
    },
    annual_leave: {
      quota: annualQuota,
      used: annualUsed,
      remaining: Math.max(0, annualQuota - annualUsed),
    },
    permissions: {
      quota: permsQuota,
      used: permsUsed,
      remaining: Math.max(0, permsQuota - permsUsed),
    },
    sick_leave: {
      unlimited: true,
      used: sickUsed,
    },
  };
}

app.get('/api/employee-portal/me', authenticateEmployee, (req, res) => {
  const balances = getEmployeeLeaveBalances(req.employee.id, req.query.date);
  res.json({ employee: req.employee, balances });
});

app.get('/api/employee-portal/photo', authenticateEmployee, (req, res) => {
  const photo = db.prepare(`
    SELECT id, file_name, file_mime, file_data
    FROM employee_attachments
    WHERE employee_id = ? AND doc_type = 'personal_photo'
    ORDER BY id DESC LIMIT 1
  `).get(req.employee.id);

  if (!photo || !photo.file_data) {
    return res.json({ has_photo: false, data_url: null });
  }
  const mime = photo.file_mime && photo.file_mime.startsWith('image/') ? photo.file_mime : 'image/jpeg';
  const b64 = Buffer.from(photo.file_data).toString('base64');
  res.json({
    has_photo: true,
    file_name: photo.file_name,
    file_mime: mime,
    data_url: `data:${mime};base64,${b64}`,
  });
});

app.get('/api/employee-portal/balances', authenticateEmployee, (req, res) => {
  const balances = getEmployeeLeaveBalances(req.employee.id, req.query.date);
  res.json(balances);
});

app.get('/api/employee-portal/notifications', authenticateEmployee, (req, res) => {
  const rows = db
    .prepare("SELECT * FROM notifications WHERE target_role = 'employee' AND employee_id = ? ORDER BY id DESC LIMIT 30")
    .all(req.employee.id);
  const unreadCount = db
    .prepare("SELECT COUNT(*) as c FROM notifications WHERE target_role = 'employee' AND employee_id = ? AND is_read = 0")
    .get(req.employee.id).c;
  res.json({ notifications: rows, unreadCount });
});

app.get('/api/employee-portal/notifications/stream', authenticateEmployee, (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();
  res.write('retry: 3000\n\n');

  const empId = Number(req.employee.id);
  if (!employeeNotificationClients.has(empId)) {
    employeeNotificationClients.set(empId, new Set());
  }
  const set = employeeNotificationClients.get(empId);
  set.add(res);

  const heartbeat = setInterval(() => {
    try { res.write(': ping\n\n'); } catch {}
  }, 25000);

  req.on('close', () => {
    clearInterval(heartbeat);
    set.delete(res);
  });
});

app.patch('/api/employee-portal/notifications/:id/read', authenticateEmployee, (req, res) => {
  db.prepare("UPDATE notifications SET is_read = 1 WHERE id = ? AND target_role = 'employee' AND employee_id = ?")
    .run(Number(req.params.id), req.employee.id);
  res.json({ ok: true });
});

app.post('/api/employee-portal/notifications/read-all', authenticateEmployee, (req, res) => {
  db.prepare("UPDATE notifications SET is_read = 1 WHERE target_role = 'employee' AND employee_id = ? AND is_read = 0")
    .run(req.employee.id);
  res.json({ ok: true });
});

app.get('/api/employee-portal/requests', authenticateEmployee, (req, res) => {
  const rows = db.prepare(`
    SELECT p.*, u.full_name as approved_by_name
    FROM leave_permissions p
    LEFT JOIN users u ON u.id = p.approved_by
    WHERE p.employee_id = ?
    ORDER BY p.date DESC, p.id DESC
  `).all(req.employee.id);
  const missions = db.prepare(`
    SELECT m.*, u.full_name as approved_by_name
    FROM work_missions m
    LEFT JOIN users u ON u.id = m.approved_by
    WHERE m.employee_id = ?
    ORDER BY m.date DESC, m.id DESC
  `).all(req.employee.id);
  res.json({ leaves: rows, missions, all: rows });
});

app.get('/api/employee-portal/work-missions', authenticateEmployee, (req, res) => {
  const rows = db.prepare(`
    SELECT m.*, u.full_name as approved_by_name
    FROM work_missions m
    LEFT JOIN users u ON u.id = m.approved_by
    WHERE m.employee_id = ?
    ORDER BY m.date DESC, m.id DESC
  `).all(req.employee.id);
  res.json(rows);
});

app.post('/api/employee-portal/work-missions', authenticateEmployee, (req, res) => {
  const { date, from_time, to_time, destination, reason } = req.body || {};
  if (!date || !from_time || !to_time || !String(destination || '').trim() || !String(reason || '').trim()) {
    return res.status(400).json({ error: 'يرجى تحديد التاريخ ومن الساعة إلى الساعة وجهة المأمورية وسببها' });
  }
  const [fh, fm] = from_time.split(':').map(Number);
  const [th, tm] = to_time.split(':').map(Number);
  if (Number.isNaN(fh) || Number.isNaN(th) || (th * 60 + tm) <= (fh * 60 + fm)) {
    return res.status(400).json({ error: 'يجب أن يكون وقت الانتهاء بعد وقت البداية' });
  }
  const hours = Math.round((((th * 60 + tm) - (fh * 60 + fm)) / 60) * 100) / 100;

  const r = db.prepare(`
    INSERT INTO work_missions (employee_id, date, from_time, to_time, hours, destination, reason, status, approved_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', NULL)
  `).run(req.employee.id, date, from_time, to_time, hours, destination.trim(), reason.trim());

  const created = db.prepare('SELECT * FROM work_missions WHERE id = ?').get(Number(r.lastInsertRowid));
  createAndBroadcastNotification({
    type: 'work_mission',
    title: 'طلب مأمورية عمل جديد',
    message: `قدّم الموظف ${req.employee.full_name} (${req.employee.emp_code}) مأمورية عمل بتاريخ ${date} من ${from_time} إلى ${to_time} (${hours} ساعة) — الجهة: ${destination.trim()} — السبب: ${reason.trim()}`,
    employee_id: req.employee.id,
    reference_id: created.id,
  });

  res.status(201).json(created);
});

app.post('/api/employee-portal/requests', authenticateEmployee, (req, res) => {
  const { type, date, end_date, from_time, to_time, hours, reason } = req.body || {};
  if (!type || !date || !EMPLOYEE_PORTAL_REQUEST_TYPES.has(type)) {
    return res.status(400).json({ error: 'يرجى اختيار نوع الطلب والتاريخ بشكل صحيح' });
  }

  const isDateRangeLeave = ['unpaid_leave', 'maternity_leave', 'childcare_leave', 'work_mission'].includes(type);
  const resolvedEndDate = isDateRangeLeave ? (end_date || date) : date;
  if (resolvedEndDate < date) {
    return res.status(400).json({ error: 'تاريخ النهاية يجب أن يكون مساوياً أو بعد تاريخ البداية' });
  }
  const daysCount = isDateRangeLeave
    ? Math.floor((new Date(resolvedEndDate) - new Date(date)) / 86400000) + 1
    : 1;

  // Enforce academic-year quota for casual/annual leaves & monthly quota for permissions (sick_leave has no limit)
  const balances = getEmployeeLeaveBalances(req.employee.id, date);
  if (type === 'casual_leave' && balances.casual_leave.remaining <= 0) {
    return res.status(400).json({
      code: 'QUOTA_EXCEEDED',
      balances,
      error: `عفواً، لقد استنفدت رصيد الإجازة العارضة للعام الدراسي (${balances.academicYear.start} إلى ${balances.academicYear.end}). الرصيد المسموح: ${balances.casual_leave.quota} يوم | المستخدم: ${balances.casual_leave.used} يوم | المتبقي: 0 يوم.`,
    });
  }
  if (type === 'annual_leave' && balances.annual_leave.remaining <= 0) {
    return res.status(400).json({
      code: 'QUOTA_EXCEEDED',
      balances,
      error: `عفواً، لقد استنفدت رصيد الإجازة الاعتيادية للعام الدراسي (${balances.academicYear.start} إلى ${balances.academicYear.end}). الرصيد المسموح: ${balances.annual_leave.quota} يوم | المستخدم: ${balances.annual_leave.used} يوم | المتبقي: 0 يوم.`,
    });
  }
  if (
    ['late_arrival_permission', 'early_leave_permission', 'personal_hours_permission'].includes(type) &&
    balances.permissions.remaining <= 0
  ) {
    return res.status(400).json({
      code: 'QUOTA_EXCEEDED',
      balances,
      error: `عفواً، لقد تعدّيت الحد الشهري المسموح للأذونات لشهر ${balances.month}. الحد الشهري: ${balances.permissions.quota} إذن | المستخدم هذا الشهر: ${balances.permissions.used} إذن | المتبقي: 0 إذن.`,
    });
  }

  // Female-only statutory leaves
  const empGender = req.employee.gender || parseEgyptianNationalId(req.employee.national_id).gender || 'male';
  if ((type === 'maternity_leave' || type === 'childcare_leave') && empGender !== 'female') {
    return res.status(403).json({ error: 'عفواً، إجازة الوضع وإجازة رعاية الطفل مخصصة للسيدات فقط.' });
  }

  const isLeave = ['casual_leave', 'annual_leave', 'sick_leave', 'unpaid_leave', 'maternity_leave', 'childcare_leave', 'work_mission'].includes(type);
  const isPaid = type === 'unpaid_leave' || type === 'childcare_leave' ? 0 : 1;
  let computedHours = isLeave ? 0 : Number(hours || 0);
  if (!isLeave && !computedHours && from_time && to_time) {
    const [fh, fm] = from_time.split(':').map(Number);
    const [th, tm] = to_time.split(':').map(Number);
    if (!Number.isNaN(fh) && !Number.isNaN(th)) {
      computedHours = Math.max(0, Math.round((((th * 60 + tm) - (fh * 60 + fm)) / 60) * 100) / 100);
    }
  }

  const r = db.prepare(`
    INSERT INTO leave_permissions (employee_id, type, date, end_date, days_count, from_time, to_time, hours, is_paid, reason, status, approved_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', NULL)
  `).run(
    req.employee.id,
    type,
    date,
    resolvedEndDate,
    daysCount,
    isLeave ? '' : (from_time || ''),
    isLeave ? '' : (to_time || ''),
    computedHours,
    isPaid,
    reason || ''
  );

  const created = db.prepare('SELECT * FROM leave_permissions WHERE id = ?').get(Number(r.lastInsertRowid));
  const typeLabel = REQUEST_TYPE_LABELS_AR[type] || type;
  const dateRangeText = isDateRangeLeave && resolvedEndDate !== date
    ? `من ${date} إلى ${resolvedEndDate} (${daysCount} يوم)`
    : `بتاريخ ${date}`;
  const timeInfo = !isLeave && computedHours ? ` (${computedHours} ساعة)` : '';
  const reasonInfo = reason ? ` — السبب: ${reason}` : '';

  createAndBroadcastNotification({
    type: isLeave ? 'leave_request' : 'permission_request',
    title: `طلب ${typeLabel} جديد`,
    message: `قدّم الموظف ${req.employee.full_name} (${req.employee.emp_code}) طلب ${typeLabel} ${dateRangeText}${timeInfo}${reasonInfo}`,
    employee_id: req.employee.id,
    reference_id: created.id,
  });

  res.status(201).json(created);
});

// ======================== BIOMETRIC DEVICES ========================
app.get('/api/devices', authenticate, requirePermission('attendance.view'), (_req, res) => {
  res.json(db.prepare('SELECT * FROM biometric_devices ORDER BY id ASC').all());
});

app.post('/api/devices', authenticate, requirePermission('attendance.sync'), (req, res) => {
  const b = req.body || {};
  if (!b.name || !b.ip_address) {
    return res.status(400).json({ error: 'اسم الجهاز وعنوان IP أو الدومين حقول مطلوبة' });
  }
  const r = db.prepare(`
    INSERT INTO biometric_devices (name, protocol, connection_scope, ip_address, port, use_https, api_endpoint, api_token, device_username, device_password, timeout_ms, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'offline')
  `).run(
    b.name.trim(),
    b.protocol || 'zkteco_tcp',
    b.connection_scope || 'local',
    b.ip_address.trim(),
    Number(b.port || (b.protocol === 'http_rest' ? 80 : 4370)),
    b.use_https ? 1 : 0,
    b.api_endpoint || '/api/attendance/logs',
    b.api_token || '',
    b.device_username || '',
    b.device_password || '',
    Number(b.timeout_ms || 5000)
  );
  res.status(201).json(db.prepare('SELECT * FROM biometric_devices WHERE id = ?').get(Number(r.lastInsertRowid)));
});

app.put('/api/devices/:id', authenticate, requirePermission('attendance.sync'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM biometric_devices WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Device not found' });
  const b = req.body || {};
  db.prepare(`
    UPDATE biometric_devices SET
      name = ?, protocol = ?, connection_scope = ?, ip_address = ?, port = ?,
      use_https = ?, api_endpoint = ?, api_token = ?, device_username = ?, device_password = ?, timeout_ms = ?
    WHERE id = ?
  `).run(
    b.name ?? existing.name,
    b.protocol ?? existing.protocol,
    b.connection_scope ?? existing.connection_scope,
    b.ip_address ?? existing.ip_address,
    Number(b.port ?? existing.port),
    b.use_https !== undefined ? (b.use_https ? 1 : 0) : existing.use_https,
    b.api_endpoint ?? existing.api_endpoint,
    b.api_token ?? existing.api_token,
    b.device_username ?? existing.device_username,
    b.device_password ?? existing.device_password,
    Number(b.timeout_ms ?? existing.timeout_ms),
    id
  );
  res.json(db.prepare('SELECT * FROM biometric_devices WHERE id = ?').get(id));
});

app.delete('/api/devices/:id', authenticate, requirePermission('attendance.sync'), (req, res) => {
  db.prepare('DELETE FROM biometric_devices WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

app.post('/api/devices/:id/test', authenticate, requirePermission('attendance.sync'), async (req, res) => {
  const id = Number(req.params.id);
  const device = db.prepare('SELECT * FROM biometric_devices WHERE id = ?').get(id);
  if (!device) return res.status(404).json({ error: 'Device not found' });
  const result = await testDeviceConnection(device);
  if (!result.ok) {
    logSystemError({
      source: 'biometric',
      severity: 'error',
      req,
      message: result.message || 'Biometric connection test failed',
      context: { device_id: id, ip: device.ip_address, port: device.port, protocol: device.protocol },
    });
  }
  db.prepare('UPDATE biometric_devices SET status = ?, last_sync_message = ? WHERE id = ?').run(
    result.ok ? 'online' : 'error',
    result.message,
    id
  );
  res.json(result);
});

app.post('/api/devices/:id/sync', authenticate, requirePermission('attendance.sync'), async (req, res) => {
  const id = Number(req.params.id);
  const device = db.prepare('SELECT * FROM biometric_devices WHERE id = ?').get(id);
  if (!device) return res.status(404).json({ error: 'Device not found' });

  const employees = db.prepare('SELECT * FROM employees').all();
  const result = await fetchAttendanceFromDevice(device, employees);
  if (!result.ok) {
    db.prepare("UPDATE biometric_devices SET status = 'error', last_sync_message = ? WHERE id = ?").run(result.message, id);
    return res.status(502).json({ ok: false, message: result.message });
  }

  const stats = ingestPunchRecords(result.records, device.protocol === 'simulator' ? 'simulator' : 'biometric_api', id);
  const finalMsg = `${result.message} — تم تسجيل/تحديث ${stats.processed} سجل يومي`;
  db.prepare("UPDATE biometric_devices SET status = 'online', last_sync_at = datetime('now'), last_sync_message = ? WHERE id = ?").run(finalMsg, id);
  res.json({ ok: true, message: finalMsg, stats });
});

app.get('/api/devices/:id/export', authenticate, requirePermission('attendance.sync'), async (req, res) => {
  const id = Number(req.params.id);
  const device = db.prepare('SELECT * FROM biometric_devices WHERE id = ?').get(id);
  if (!device) return res.status(404).json({ error: 'Device not found' });

  const employees = db.prepare('SELECT * FROM employees').all();
  const result = await fetchAttendanceFromDevice(device, employees);
  if (!result.ok) {
    db.prepare("UPDATE biometric_devices SET status = 'error', last_sync_message = ? WHERE id = ?").run(result.message, id);
    return res.status(502).json({ error: result.message, message: result.message });
  }

  const buf = buildDevicePunchesExcelBuffer(result.records, employees);
  const exportMsg = `${result.message} — تم تجهيز ملف إكسل (${result.records.length} حركة بصمة)`;
  db.prepare("UPDATE biometric_devices SET status = 'online', last_sync_at = datetime('now'), last_sync_message = ? WHERE id = ?").run(exportMsg, id);

  const safeName = String(device.name || `device_${id}`).replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '') || `device_${id}`;
  const today = new Date().toISOString().slice(0, 10);
  res.setHeader('Content-Disposition', `attachment; filename="biometric_${safeName}_${today}.xlsx"`);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('X-Export-Count', String(result.records.length));
  res.send(buf);
});

// ======================== ATTENDANCE & EXCEL UPLOAD ========================
app.get('/api/attendance', authenticate, requirePermission('attendance.view'), (req, res) => {
  const { month = '', date = '', employee_id = '', status = '' } = req.query;
  let sql = `
    SELECT a.*, e.emp_code, e.biometric_id, e.full_name, e.department_id, d.name_ar as department_name_ar
    FROM attendance_logs a
    JOIN employees e ON e.id = a.employee_id
    LEFT JOIN departments d ON d.id = e.department_id
    WHERE 1=1
  `;
  const params = [];
  if (date) {
    sql += ' AND a.date = ?';
    params.push(date);
  } else if (month) {
    sql += ' AND a.date LIKE ?';
    params.push(`${month}-%`);
  }
  if (employee_id) {
    sql += ' AND a.employee_id = ?';
    params.push(Number(employee_id));
  }
  if (status) {
    sql += ' AND a.status = ?';
    params.push(status);
  }
  sql += ' ORDER BY a.date DESC, e.id ASC';
  res.json(db.prepare(sql).all(...params));
});

app.post('/api/attendance', authenticate, requirePermission('attendance.upload'), (req, res) => {
  const { employee_id, date, check_in, check_out, status, notes } = req.body || {};
  const emp = db.prepare('SELECT * FROM employees WHERE id = ?').get(Number(employee_id));
  if (!emp || !date) return res.status(400).json({ error: 'Employee and date are required' });

  const metrics = computeDailyMetrics(emp, check_in || '', check_out || '', status || null);
  db.prepare(`
    INSERT INTO attendance_logs (employee_id, date, check_in, check_out, status, late_minutes, early_leave_minutes, overtime_minutes, source, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'manual', ?)
    ON CONFLICT(employee_id, date) DO UPDATE SET
      check_in = excluded.check_in, check_out = excluded.check_out, status = excluded.status,
      late_minutes = excluded.late_minutes, early_leave_minutes = excluded.early_leave_minutes,
      overtime_minutes = excluded.overtime_minutes, source = 'manual', notes = excluded.notes
  `).run(emp.id, date, check_in || '', check_out || '', metrics.status, metrics.late_minutes, metrics.early_leave_minutes, metrics.overtime_minutes, notes || '');

  res.json({ ok: true });
});

app.get('/api/attendance/template', authenticate, (_req, res) => {
  const buf = buildAttendanceTemplateBuffer();
  res.setHeader('Content-Disposition', 'attachment; filename="attendance_template.xlsx"');
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.send(buf);
});

app.post('/api/attendance/upload', authenticate, requirePermission('attendance.upload'), upload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'لم يتم إرفاق ملف إكسل' });
  try {
    const records = parseAttendanceExcelBuffer(req.file.buffer);
    if (records.length === 0) {
      return res.status(400).json({ error: 'الملف لا يحتوي على صفوف صالحة (تأكد من أعمدة biometric_id و date)' });
    }
    const stats = ingestPunchRecords(records, 'excel_upload', null);
    res.json({
      ok: true,
      message: `تم استيراد ملف البصمة بنجاح: ${stats.processed} سجل يومي (${stats.unmatched} سجل غير مطابق لرقم بصمة موظف)`,
      stats,
    });
  } catch (err) {
    res.status(400).json({ error: `فشل قراءة ملف الإكسل: ${err.message}` });
  }
});

// ======================== LEAVE & PERMISSIONS (الأذونات) ========================
app.get('/api/permissions', authenticate, requirePermission('permissions.view'), (req, res) => {
  const { month = '', status = '' } = req.query;
  let sql = `
    SELECT p.*, e.emp_code, e.full_name, e.department_id, u.full_name as approved_by_name
    FROM leave_permissions p
    JOIN employees e ON e.id = p.employee_id
    LEFT JOIN users u ON u.id = p.approved_by
    WHERE 1=1
  `;
  const params = [];
  if (month) {
    sql += ' AND p.date LIKE ?';
    params.push(`${month}-%`);
  }
  if (status) {
    sql += ' AND p.status = ?';
    params.push(status);
  }
  sql += ' ORDER BY p.date DESC, p.id DESC';
  res.json(db.prepare(sql).all(...params));
});

app.post('/api/permissions', authenticate, requirePermission('permissions.manage'), (req, res) => {
  const { employee_id, type, date, end_date, from_time, to_time, hours, is_paid, reason, status } = req.body || {};
  if (!employee_id || !type || !date) {
    return res.status(400).json({ error: 'الموظف ونوع الإذن والتاريخ حقول مطلوبة' });
  }
  const isDateRangeLeave = ['unpaid_leave', 'maternity_leave', 'childcare_leave', 'work_mission', 'paid_leave', 'sick_leave', 'casual_leave', 'annual_leave'].includes(type);
  const resolvedEndDate = isDateRangeLeave ? (end_date || date) : date;
  const daysCount = resolvedEndDate >= date
    ? Math.floor((new Date(resolvedEndDate) - new Date(date)) / 86400000) + 1
    : 1;
  const r = db.prepare(`
    INSERT INTO leave_permissions (employee_id, type, date, end_date, days_count, from_time, to_time, hours, is_paid, reason, status, approved_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    Number(employee_id),
    type,
    date,
    resolvedEndDate,
    daysCount,
    isDateRangeLeave ? '' : (from_time || ''),
    isDateRangeLeave ? '' : (to_time || ''),
    isDateRangeLeave ? 0 : Number(hours || 0),
    is_paid ? 1 : 0,
    reason || '',
    status || 'pending',
    status === 'approved' ? req.user.id : null
  );
  res.status(201).json(db.prepare('SELECT * FROM leave_permissions WHERE id = ?').get(Number(r.lastInsertRowid)));
});

app.patch('/api/permissions/:id/status', authenticate, requirePermission('permissions.manage'), async (req, res) => {
  const id = Number(req.params.id);
  const { status } = req.body || {};
  if (!['approved', 'rejected', 'pending'].includes(status)) {
    return res.status(400).json({ error: 'Invalid status' });
  }
  db.prepare('UPDATE leave_permissions SET status = ?, approved_by = ? WHERE id = ?').run(
    status,
    status === 'pending' ? null : req.user.id,
    id
  );

  let autoWhatsApp = null;
  if (status === 'approved' || status === 'rejected') {
    const perm = db.prepare(`
      SELECT p.*, e.id as emp_id, e.full_name, e.phone, e.whatsapp_number, e.emp_code
      FROM leave_permissions p
      JOIN employees e ON e.id = p.employee_id
      WHERE p.id = ?
    `).get(id);

    if (perm) {
      const typeLabel = REQUEST_TYPE_LABELS_AR[perm.type] || perm.type;
      const decisionText = status === 'approved' ? 'تمت الموافقة على طلبك ✅' : 'تم رفض طلبك ❌';
      const timeDetails = perm.hours > 0 ? ` (${perm.hours} ساعة)` : '';
      const dateText = perm.end_date && perm.end_date !== perm.date
        ? `من ${perm.date} إلى ${perm.end_date} (${perm.days_count || 1} يوم)`
        : perm.date;

      createEmployeeNotification({
        employee_id: perm.emp_id,
        type: 'leave_decision',
        title: status === 'approved' ? `اعتماد طلب ${typeLabel}` : `رفض طلب ${typeLabel}`,
        message: `${decisionText} — ${typeLabel} (${dateText}${timeDetails})`,
        reference_id: perm.id,
      });

      const waCfg = getSetting('whatsapp', { mode: 'wa_me', auto_notify_leave_decision: true });
      const shouldAutoNotify = waCfg.auto_notify_leave_decision !== false;
      const waLinked = getWhatsAppStatus().status === 'connected';
      const hasAutomatedTransport = waLinked || waCfg.mode === 'cloud_api' || waCfg.mode === 'webhook';

      if (shouldAutoNotify && hasAutomatedTransport && (perm.whatsapp_number || perm.phone)) {
        const msg = `مرحباً ${perm.full_name}،\n${decisionText}\nنوع الطلب: ${typeLabel}\nالتاريخ: ${dateText}${timeDetails}\nمع تحيات إدارة الموارد البشرية.`;
        try {
          autoWhatsApp = await sendWhatsAppToEmployee({
            employee: { ...perm, id: perm.emp_id },
            message: msg,
            modeOverride: waLinked ? 'whatsapp_web' : waCfg.mode,
            sentBy: req.user.id,
          });
        } catch (err) {
          autoWhatsApp = { ok: false, error: err.message };
        }
      }
    }
  }

  res.json({ ok: true, autoWhatsApp });
});

app.delete('/api/permissions/:id', authenticate, requirePermission('permissions.manage'), (req, res) => {
  db.prepare('DELETE FROM leave_permissions WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

// ======================== WORK MISSIONS (مأموريات العمل) ========================
app.get('/api/work-missions', authenticate, requirePermission('attendance.view'), (req, res) => {
  const { month = '', status = '', employee_id = '' } = req.query;
  let sql = `
    SELECT m.*, e.emp_code, e.full_name, e.department_id, d.name_ar as department_name_ar, u.full_name as approved_by_name
    FROM work_missions m
    JOIN employees e ON e.id = m.employee_id
    LEFT JOIN departments d ON d.id = e.department_id
    LEFT JOIN users u ON u.id = m.approved_by
    WHERE 1=1
  `;
  const params = [];
  if (month) {
    sql += ' AND m.date LIKE ?';
    params.push(`${month}-%`);
  }
  if (status) {
    sql += ' AND m.status = ?';
    params.push(status);
  }
  if (employee_id) {
    sql += ' AND m.employee_id = ?';
    params.push(Number(employee_id));
  }
  sql += ' ORDER BY m.date DESC, m.id DESC';
  res.json(db.prepare(sql).all(...params));
});

app.post('/api/work-missions', authenticate, requirePermission('permissions.manage'), (req, res) => {
  const { employee_id, date, from_time, to_time, destination, reason, status, notes } = req.body || {};
  if (!employee_id || !date || !from_time || !to_time || !String(destination || '').trim() || !String(reason || '').trim()) {
    return res.status(400).json({ error: 'الموظف والتاريخ ومن/إلى الساعة وجهة المأمورية وسببها حقول مطلوبة' });
  }
  const [fh, fm] = from_time.split(':').map(Number);
  const [th, tm] = to_time.split(':').map(Number);
  if (Number.isNaN(fh) || Number.isNaN(th) || (th * 60 + tm) <= (fh * 60 + fm)) {
    return res.status(400).json({ error: 'يجب أن يكون وقت انتهاء المأمورية بعد وقت البداية' });
  }
  const hours = Math.round((((th * 60 + tm) - (fh * 60 + fm)) / 60) * 100) / 100;
  const st = status || 'approved';

  const r = db.prepare(`
    INSERT INTO work_missions (employee_id, date, from_time, to_time, hours, destination, reason, status, approved_by, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    Number(employee_id),
    date,
    from_time,
    to_time,
    hours,
    destination.trim(),
    reason.trim(),
    st,
    st === 'approved' ? req.user.id : null,
    notes || ''
  );
  res.status(201).json(db.prepare('SELECT * FROM work_missions WHERE id = ?').get(Number(r.lastInsertRowid)));
});

app.patch('/api/work-missions/:id/status', authenticate, requirePermission('permissions.manage'), async (req, res) => {
  const id = Number(req.params.id);
  const { status } = req.body || {};
  if (!['approved', 'rejected', 'pending'].includes(status)) {
    return res.status(400).json({ error: 'Invalid status' });
  }
  db.prepare('UPDATE work_missions SET status = ?, approved_by = ? WHERE id = ?').run(
    status,
    status === 'pending' ? null : req.user.id,
    id
  );

  let autoWhatsApp = null;
  if (status === 'approved' || status === 'rejected') {
    const m = db.prepare(`
      SELECT m.*, e.id as emp_id, e.full_name, e.phone, e.whatsapp_number
      FROM work_missions m
      JOIN employees e ON e.id = m.employee_id
      WHERE m.id = ?
    `).get(id);

    if (m) {
      const decisionText = status === 'approved' ? 'تمت الموافقة على مأمورية العمل ✅' : 'تم رفض طلب مأمورية العمل ❌';
      createEmployeeNotification({
        employee_id: m.emp_id,
        type: 'mission_decision',
        title: status === 'approved' ? 'اعتماد مأمورية عمل' : 'رفض مأمورية عمل',
        message: `${decisionText} — ${m.date} (${m.from_time} ← ${m.to_time}) — الجهة: ${m.destination}`,
        reference_id: m.id,
      });

      const waCfg = getSetting('whatsapp', { mode: 'wa_me', auto_notify_leave_decision: true });
      const shouldAutoNotify = waCfg.auto_notify_leave_decision !== false;
      const waLinked = getWhatsAppStatus().status === 'connected';
      const hasAutomatedTransport = waLinked || waCfg.mode === 'cloud_api' || waCfg.mode === 'webhook';

      if (shouldAutoNotify && hasAutomatedTransport && (m.whatsapp_number || m.phone)) {
        const msg = `مرحباً ${m.full_name}،\n${decisionText}\nالتاريخ: ${m.date} (من ${m.from_time} إلى ${m.to_time})\nجهة المأمورية: ${m.destination}\nالسبب: ${m.reason}`;
        try {
          autoWhatsApp = await sendWhatsAppToEmployee({
            employee: { ...m, id: m.emp_id },
            message: msg,
            modeOverride: waLinked ? 'whatsapp_web' : waCfg.mode,
            sentBy: req.user.id,
          });
        } catch (err) {
          autoWhatsApp = { ok: false, error: err.message };
        }
      }
    }
  }
  res.json({ ok: true, autoWhatsApp });
});

app.delete('/api/work-missions/:id', authenticate, requirePermission('permissions.manage'), (req, res) => {
  db.prepare('DELETE FROM work_missions WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

// ======================== PAYROLL ========================
app.get('/api/payroll/runs', authenticate, requirePermission('payroll.view'), (_req, res) => {
  res.json(db.prepare('SELECT * FROM payroll_runs ORDER BY month DESC').all());
});

app.post('/api/payroll/calculate', authenticate, requirePermission('payroll.calculate'), (req, res) => {
  const { month, working_days } = req.body || {};
  if (!month || !/^\d{4}-\d{2}$/.test(month)) {
    return res.status(400).json({ error: 'يرجى تحديد الشهر بصيغة YYYY-MM' });
  }
  try {
    const result = calculateMonthlyPayroll(month, req.user.id, { working_days });
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.get('/api/payroll/runs/:month', authenticate, requirePermission('payroll.view'), (req, res) => {
  const month = req.params.month;
  const run = db.prepare('SELECT * FROM payroll_runs WHERE month = ?').get(month);
  if (!run) return res.json({ run: null, items: [] });

  const items = db.prepare(`
    SELECT p.*, e.emp_code, e.full_name, e.full_name_en, e.email, e.phone, e.whatsapp_number, e.job_title, e.is_insured, e.hire_date, d.name_ar as department_name_ar
    FROM payroll_items p
    JOIN employees e ON e.id = p.employee_id
    LEFT JOIN departments d ON d.id = e.department_id
    WHERE p.run_id = ?
    ORDER BY p.payment_method ASC, e.emp_code ASC
  `).all(run.id);

  res.json({ run, items });
});

app.patch('/api/payroll/items/:id', authenticate, requirePermission('payroll.calculate'), (req, res) => {
  const id = Number(req.params.id);
  const item = db.prepare('SELECT * FROM payroll_items WHERE id = ?').get(id);
  if (!item) return res.status(404).json({ error: 'Payroll item not found' });

  const bonuses = Number(req.body.bonuses ?? item.bonuses);
  const otherDeductions = Number(req.body.other_deductions ?? item.other_deductions);
  const grossSalary = Math.round((item.base_salary + item.allowances + item.overtime_amount + bonuses) * 100) / 100;
  const totalDed =
    Number(item.absence_deduction || 0) +
    Number(item.unpaid_leave_deduction || 0) +
    Number(item.settlement_deduction || 0) +
    Number(item.insurance_deduction || 0) +
    Number(item.permission_deduction || 0) +
    Number(item.late_deduction || 0) +
    otherDeductions;
  const netSalary = Math.round(Math.max(0, grossSalary - totalDed) * 100) / 100;

  db.prepare('UPDATE payroll_items SET bonuses = ?, other_deductions = ?, gross_salary = ?, net_salary = ?, notes = ? WHERE id = ?').run(
    bonuses,
    otherDeductions,
    grossSalary,
    netSalary,
    req.body.notes ?? item.notes,
    id
  );

  // Recompute run totals
  const totals = db
    .prepare(`
      SELECT
        SUM(gross_salary) as tg,
        SUM(absence_deduction + COALESCE(unpaid_leave_deduction, 0) + COALESCE(settlement_deduction, 0) + COALESCE(insurance_deduction, 0) + permission_deduction + late_deduction + other_deductions) as td,
        SUM(net_salary) as tn,
        SUM(CASE WHEN payment_method = 'bank_transfer' THEN net_salary ELSE 0 END) as tb,
        SUM(CASE WHEN payment_method = 'cash' THEN net_salary ELSE 0 END) as tc,
        SUM(CASE WHEN payment_method = 'cheque' THEN net_salary ELSE 0 END) as tq
      FROM payroll_items WHERE run_id = ?
    `)
    .get(item.run_id);

  db.prepare(`
    UPDATE payroll_runs SET total_gross = ?, total_deductions = ?, total_net = ?, total_bank_transfer = ?, total_cash = ?, total_cheque = ? WHERE id = ?
  `).run(totals.tg || 0, totals.td || 0, totals.tn || 0, totals.tb || 0, totals.tc || 0, totals.tq || 0, item.run_id);

  res.json(db.prepare('SELECT * FROM payroll_items WHERE id = ?').get(id));
});

app.patch('/api/payroll/runs/:month/status', authenticate, requirePermission('payroll.approve'), (req, res) => {
  const month = req.params.month;
  const { status } = req.body || {};
  if (!['draft', 'approved', 'paid'].includes(status)) {
    return res.status(400).json({ error: 'Invalid status' });
  }
  db.prepare('UPDATE payroll_runs SET status = ? WHERE month = ?').run(status, month);
  if (status === 'paid') {
    db.prepare("UPDATE payroll_items SET status = 'paid' WHERE month = ?").run(month);
    const paidDate = new Date().toISOString().slice(0, 10);
    const affectedLoans = db.prepare(`
      SELECT DISTINCT li.loan_id FROM loan_installments li
      JOIN employee_loans l ON l.id = li.loan_id
      WHERE li.month = ? AND li.status = 'pending' AND l.status = 'active'
    `).all(month);
    db.prepare(`
      UPDATE loan_installments SET status = 'deducted', paid_date = ?
      WHERE month = ? AND status = 'pending'
        AND loan_id IN (SELECT id FROM employee_loans WHERE status = 'active')
    `).run(paidDate, month);
    for (const row of affectedLoans) {
      recalcLoanBalance(row.loan_id);
    }
    db.prepare("UPDATE employee_penalties SET status = 'deducted', updated_at = datetime('now') WHERE month = ? AND status = 'approved'").run(month);
  }
  res.json({ ok: true });
});

app.get('/api/payroll/runs/:month/export', authenticate, requirePermission('payroll.view'), (req, res) => {
  const month = req.params.month;
  const run = db.prepare('SELECT * FROM payroll_runs WHERE month = ?').get(month);
  if (!run) return res.status(404).json({ error: 'Payroll run not found' });
  const rawAll = db.prepare(`
    SELECT p.*, e.emp_code, e.full_name, e.hire_date, e.is_insured
    FROM payroll_items p
    JOIN employees e ON e.id = p.employee_id
    WHERE p.run_id = ?
    ORDER BY e.emp_code ASC
  `).all(run.id);

  const items = rawAll.map((item, idx) => {
    const mapped = mapPayrollReportItem(item);
    return {
      "م": idx + 1,
      "كود الموظف": mapped.emp_code,
      "اسم الموظف": mapped.full_name,
      "تاريخ التعيين": mapped.hire_date,
      "استراتيجية الحساب": mapped.is_insured === 1 ? 'مؤمن عليه (كادر التأمينات)' : 'غير مؤمن عليه (مباشر)',
      "إجمالي المرتب": mapped.gross_salary,
      "أيام الغياب": mapped.absent_days,
      "خصومات الغياب": mapped.absence_deduction,
      "أيام التسوية": mapped.settlement_days,
      "قيمة التسوية": mapped.settlement_deduction,
      "حصة العمل 18.75%": mapped.employer_insurance_1875,
      "تأمينات 11%": mapped.emp_insurance_11,
      "ص. زمالة 7%": mapped.fellowship_7,
      "الدمغة": mapped.stamp_duty,
      "النقابة": mapped.syndicate,
      "جملة الاستقطاعات": mapped.total_deductions,
      "الصافي المستحق": mapped.net_salary,
      "طريقة الصرف": formatPaymentMethodAr(mapped.payment_method),
      "اسم البنك": mapped.bank_name,
      "رقم الحساب / IBAN": item.iban_or_account || '',
    };
  });
  if (items.length > 0) {
    const sumCol = (k) => round2(items.reduce((s, r) => s + Number(r[k] || 0), 0));
    items.push({
      "م": "",
      "كود الموظف": "",
      "اسم الموظف": "الإجمالي",
      "تاريخ التعيين": "",
      "استراتيجية الحساب": "",
      "إجمالي المرتب": sumCol("إجمالي المرتب"),
      "أيام الغياب": sumCol("أيام الغياب"),
      "خصومات الغياب": sumCol("خصومات الغياب"),
      "أيام التسوية": sumCol("أيام التسوية"),
      "قيمة التسوية": sumCol("قيمة التسوية"),
      "حصة العمل 18.75%": sumCol("حصة العمل 18.75%"),
      "تأمينات 11%": sumCol("تأمينات 11%"),
      "ص. زمالة 7%": sumCol("ص. زمالة 7%"),
      "الدمغة": sumCol("الدمغة"),
      "النقابة": sumCol("النقابة"),
      "جملة الاستقطاعات": sumCol("جملة الاستقطاعات"),
      "الصافي المستحق": sumCol("الصافي المستحق"),
      "طريقة الصرف": "",
      "اسم البنك": "",
      "رقم الحساب / IBAN": "",
    });
  }
  const ws = XLSX.utils.json_to_sheet(items);
  ws['!views'] = [{ rightToLeft: true }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, `كشف_المرتبات_الشامل_${month}`);

  // If there are insured employees, also append an Insured Sheet
  const insuredItems = db.prepare(`
    SELECT p.*, e.emp_code, e.full_name, e.job_title
    FROM payroll_items p
    JOIN employees e ON e.id = p.employee_id
    WHERE p.run_id = ? AND (e.is_insured = 1 OR p.insurance_breakdown != '')
    ORDER BY e.emp_code ASC
  `).all(run.id);

  if (insuredItems.length > 0) {
    const insuredRows = insuredItems.map((item, idx) => {
      let b = {};
      try {
        b = item.insurance_breakdown ? JSON.parse(item.insurance_breakdown) : {};
      } catch {
        b = {};
      }
      return {
        "م": idx + 1,
        "كود الموظف": item.emp_code,
        "اسم الموظف": item.full_name,
        "الماهية الأصلية": Number(b.basic_salary ?? item.base_salary ?? 0),
        "منحة": Number(b.grant_amount ?? 10),
        "ع. اجتماعية": Number(b.social_allowance ?? 2),
        "ع. إضافية": Number(b.additional_allowance ?? 4),
        "حوافز 15%": Number(b.incentive_15 ?? 0),
        "نشاط": Number(b.activity_allowance ?? 8),
        "2007 %15 ع.خ": b.special_2007 ? Number(b.special_2007) : "",
        "2008 %30 ع.خ": b.special_2008 ? Number(b.special_2008) : "",
        "2009 %10 ع.خ": b.special_2009 ? Number(b.special_2009) : "",
        "2010 %10 ع.خ": b.special_2010 ? Number(b.special_2010) : "",
        "الكادر": b.cadre_allowance ? Number(b.cadre_allowance) : "",
        "كادر معلم بدل اعتماد": Number(b.teacher_cadre_accreditation ?? 0),
        "علاوة 2023": Number(b.allowance_2023 ?? 245),
        "علاوة 2017": Number(b.allowance_2017 ?? 165),
        "فرق الحد الادنى": b.min_wage_diff ? Number(b.min_wage_diff) : "",
        "علاوة اجتماعية 2020": Number(b.social_allowance_2020 ?? 245),
        "18.75%": Number(b.gov_insurance_earning ?? 0),
        "الجملة الأصلية": Number(b.orig_total ?? 0),
        "إجمالي المرتب": Number(b.gross_salary ?? item.gross_salary ?? 0),
        "18.75% ": Number(b.gov_insurance_ded ?? b.gov_insurance_earning ?? 0),
        "11%": Number(b.emp_insurance_ded ?? item.insurance_deduction ?? 0),
        "نقابة": b.syndicate_ded ? Number(b.syndicate_ded) : "",
        "ص.زمالة 7%": b.fellowship_ded ? Number(b.fellowship_ded) : 0,
        "دمغة عادية": Number(b.stamp_duty ?? 16.72),
        "استبعاد غياب": b.absence_deduction ? Number(b.absence_deduction) : "",
        "تسوية تعيين (أيام)": item.settlement_days ? Number(item.settlement_days) : "",
        "قيمة التسوية": item.settlement_deduction ? Number(item.settlement_deduction) : "",
        "جملة الاستقطاع": Number(b.total_deductions ?? (item.gross_salary - item.net_salary)),
        "الصافي المقتضى صرفه": Number(b.net_payable ?? item.net_salary ?? 0),
      };
    });
    const wsIns = XLSX.utils.json_to_sheet(insuredRows);
    wsIns['!views'] = [{ rightToLeft: true }];
    XLSX.utils.book_append_sheet(wb, wsIns, "مرتبات المؤمن عليهم");
  }

  // If there are uninsured employees, also append an Uninsured Sheet
  const uninsuredItems = db.prepare(`
    SELECT p.*, e.emp_code, e.full_name, e.job_title
    FROM payroll_items p
    JOIN employees e ON e.id = p.employee_id
    WHERE p.run_id = ? AND e.is_insured = 0 AND (p.insurance_breakdown IS NULL OR p.insurance_breakdown = '')
    ORDER BY e.emp_code ASC
  `).all(run.id);

  if (uninsuredItems.length > 0) {
    const uninsuredRows = uninsuredItems.map((item, idx) => ({
      "م": idx + 1,
      "اسم الموظف": item.full_name,
      "كود الموظف": item.emp_code,
      "اجمالى": Number(item.gross_salary || 0),
      "أيام الغياب": Number(item.absent_days || 0) + Number(item.unpaid_leave_days || 0),
      "خصومات الغياب": round2(Number(item.absence_deduction || 0) + Number(item.unpaid_leave_deduction || 0)),
      "أيام التسوية": Number(item.settlement_days || 0),
      "قيمة التسوية": Number(item.settlement_deduction || 0),
      "الصافى": Number(item.net_salary || 0),
      "طريقة الصرف": formatPaymentMethodAr(item.payment_method),
    }));
    const wsUnins = XLSX.utils.json_to_sheet(uninsuredRows);
    wsUnins['!views'] = [{ rightToLeft: true }];
    XLSX.utils.book_append_sheet(wb, wsUnins, "مرتبات غير المؤمن عليهم");
  }

  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  res.setHeader('Content-Disposition', `attachment; filename="payroll_${month}.xlsx"`);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.send(buf);
});

app.get('/api/payroll/runs/:month/export-insured', authenticate, requirePermission('payroll.view'), (req, res) => {
  const month = req.params.month;
  const run = db.prepare('SELECT * FROM payroll_runs WHERE month = ?').get(month);
  if (!run) return res.status(404).json({ error: 'Payroll run not found' });

  const items = db.prepare(`
    SELECT p.*, e.emp_code, e.full_name, e.job_title
    FROM payroll_items p
    JOIN employees e ON e.id = p.employee_id
    WHERE p.run_id = ? AND (e.is_insured = 1 OR p.insurance_breakdown != '')
    ORDER BY e.emp_code ASC
  `).all(run.id);

  const rows = items.map((item, idx) => {
    let b = {};
    try {
      b = item.insurance_breakdown ? JSON.parse(item.insurance_breakdown) : {};
    } catch {
      b = {};
    }
    return {
      "م": idx + 1,
      "كود الموظف": item.emp_code,
      "اسم الموظف": item.full_name,
      "الماهية الأصلية": Number(b.basic_salary ?? item.base_salary ?? 0),
      "منحة": Number(b.grant_amount ?? 10),
      "ع. اجتماعية": Number(b.social_allowance ?? 2),
      "ع. إضافية": Number(b.additional_allowance ?? 4),
      "حوافز 15%": Number(b.incentive_15 ?? 0),
      "نشاط": Number(b.activity_allowance ?? 8),
      "2007 %15 ع.خ": b.special_2007 ? Number(b.special_2007) : "",
      "2008 %30 ع.خ": b.special_2008 ? Number(b.special_2008) : "",
      "2009 %10 ع.خ": b.special_2009 ? Number(b.special_2009) : "",
      "2010 %10 ع.خ": b.special_2010 ? Number(b.special_2010) : "",
      "الكادر": b.cadre_allowance ? Number(b.cadre_allowance) : "",
      "كادر معلم بدل اعتماد": Number(b.teacher_cadre_accreditation ?? 0),
      "علاوة 2023": Number(b.allowance_2023 ?? 245),
      "علاوة 2017": Number(b.allowance_2017 ?? 165),
      "فرق الحد الادنى": b.min_wage_diff ? Number(b.min_wage_diff) : "",
      "علاوة اجتماعية 2020": Number(b.social_allowance_2020 ?? 245),
      "18.75%": Number(b.gov_insurance_earning ?? 0),
      "الجملة الأصلية": Number(b.orig_total ?? 0),
      "إجمالي المرتب": Number(b.gross_salary ?? item.gross_salary ?? 0),
      "18.75% ": Number(b.gov_insurance_ded ?? b.gov_insurance_earning ?? 0),
      "11%": Number(b.emp_insurance_ded ?? item.insurance_deduction ?? 0),
      "نقابة": b.syndicate_ded ? Number(b.syndicate_ded) : "",
      "ص.زمالة 7%": b.fellowship_ded ? Number(b.fellowship_ded) : 0,
      "دمغة عادية": Number(b.stamp_duty ?? 16.72),
      "استبعاد غياب": b.absence_deduction ? Number(b.absence_deduction) : "",
      "تسوية تعيين (أيام)": item.settlement_days ? Number(item.settlement_days) : "",
      "قيمة التسوية": item.settlement_deduction ? Number(item.settlement_deduction) : "",
      "جملة الاستقطاع": Number(b.total_deductions ?? (item.gross_salary - item.net_salary)),
      "الصافي المقتضى صرفه": Number(b.net_payable ?? item.net_salary ?? 0),
    };
  });

  const sumField = (rowsArr, key) => round2(rowsArr.reduce((s, r) => s + Number(r[key] || 0), 0));
  if (rows.length > 0) {
    rows.push({
      "م": "",
      "كود الموظف": "",
      "اسم الموظف": "الإجمالي",
      "الماهية الأصلية": sumField(rows, "الماهية الأصلية"),
      "منحة": sumField(rows, "منحة"),
      "ع. اجتماعية": sumField(rows, "ع. اجتماعية"),
      "ع. إضافية": sumField(rows, "ع. إضافية"),
      "حوافز 15%": sumField(rows, "حوافز 15%"),
      "نشاط": sumField(rows, "نشاط"),
      "2007 %15 ع.خ": sumField(rows, "2007 %15 ع.خ"),
      "2008 %30 ع.خ": sumField(rows, "2008 %30 ع.خ"),
      "2009 %10 ع.خ": sumField(rows, "2009 %10 ع.خ"),
      "2010 %10 ع.خ": sumField(rows, "2010 %10 ع.خ"),
      "الكادر": sumField(rows, "الكادر"),
      "كادر معلم بدل اعتماد": sumField(rows, "كادر معلم بدل اعتماد"),
      "علاوة 2023": sumField(rows, "علاوة 2023"),
      "علاوة 2017": sumField(rows, "علاوة 2017"),
      "فرق الحد الادنى": sumField(rows, "فرق الحد الادنى"),
      "علاوة اجتماعية 2020": sumField(rows, "علاوة اجتماعية 2020"),
      "18.75%": sumField(rows, "18.75%"),
      "الجملة الأصلية": sumField(rows, "الجملة الأصلية"),
      "إجمالي المرتب": sumField(rows, "إجمالي المرتب"),
      "18.75% ": sumField(rows, "18.75% "),
      "11%": sumField(rows, "11%"),
      "نقابة": sumField(rows, "نقابة"),
      "ص.زمالة 7%": sumField(rows, "ص.زمالة 7%"),
      "دمغة عادية": sumField(rows, "دمغة عادية"),
      "استبعاد غياب": sumField(rows, "استبعاد غياب"),
      "تسوية تعيين (أيام)": sumField(rows, "تسوية تعيين (أيام)"),
      "قيمة التسوية": sumField(rows, "قيمة التسوية"),
      "جملة الاستقطاع": sumField(rows, "جملة الاستقطاع"),
      "الصافي المقتضى صرفه": sumField(rows, "الصافي المقتضى صرفه"),
    });
  }

  const ws = XLSX.utils.json_to_sheet(rows);
  ws['!views'] = [{ rightToLeft: true }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, `مرتبات المؤمن عليهم ${month}`);
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  res.setHeader('Content-Disposition', `attachment; filename="insured_payroll_${month}.xlsx"`);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.send(buf);
});

app.get('/api/payroll/runs/:month/export-uninsured', authenticate, requirePermission('payroll.view'), (req, res) => {
  const month = req.params.month;
  const run = db.prepare('SELECT * FROM payroll_runs WHERE month = ?').get(month);
  if (!run) return res.status(404).json({ error: 'Payroll run not found' });

  const items = db.prepare(`
    SELECT p.*, e.emp_code, e.full_name, e.job_title
    FROM payroll_items p
    JOIN employees e ON e.id = p.employee_id
    WHERE p.run_id = ? AND e.is_insured = 0 AND (p.insurance_breakdown IS NULL OR p.insurance_breakdown = '')
    ORDER BY e.emp_code ASC
  `).all(run.id);

  const rows = items.map((item, idx) => ({
    "م": idx + 1,
    "اسم الموظف": item.full_name,
    "كود الموظف": item.emp_code,
    "اجمالى": Number(item.gross_salary || 0),
    "أيام الغياب": Number(item.absent_days || 0) + Number(item.unpaid_leave_days || 0),
    "خصومات الغياب": round2(Number(item.absence_deduction || 0) + Number(item.unpaid_leave_deduction || 0)),
    "أيام التسوية": Number(item.settlement_days || 0),
    "قيمة التسوية": Number(item.settlement_deduction || 0),
    "الصافى": Number(item.net_salary || 0),
    "طريقة الصرف": formatPaymentMethodAr(item.payment_method),
  }));

  if (rows.length > 0) {
    rows.push({
      "م": "",
      "اسم الموظف": "الإجمالي",
      "كود الموظف": "",
      "اجمالى": round2(rows.reduce((s, r) => s + Number(r["اجمالى"] || 0), 0)),
      "أيام الغياب": round2(rows.reduce((s, r) => s + Number(r["أيام الغياب"] || 0), 0)),
      "خصومات الغياب": round2(rows.reduce((s, r) => s + Number(r["خصومات الغياب"] || 0), 0)),
      "أيام التسوية": round2(rows.reduce((s, r) => s + Number(r["أيام التسوية"] || 0), 0)),
      "قيمة التسوية": round2(rows.reduce((s, r) => s + Number(r["قيمة التسوية"] || 0), 0)),
      "الصافى": round2(rows.reduce((s, r) => s + Number(r["الصافى"] || 0), 0)),
      "طريقة الصرف": "",
    });
  }

  const ws = XLSX.utils.json_to_sheet(rows);
  ws['!views'] = [{ rightToLeft: true }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, `مرتبات غير المؤمن عليهم ${month}`);
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  res.setHeader('Content-Disposition', `attachment; filename="uninsured_payroll_${month}.xlsx"`);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.send(buf);
});

app.patch('/api/payroll/items/:id/uninsured-adjust', authenticate, requirePermission('payroll.calculate'), (req, res) => {
  const id = Number(req.params.id);
  const item = db.prepare('SELECT * FROM payroll_items WHERE id = ?').get(id);
  if (!item) return res.status(404).json({ error: 'Payroll item not found' });

  const run = db.prepare('SELECT * FROM payroll_runs WHERE id = ?').get(item.run_id);
  if (run && run.status === 'paid') {
    return res.status(400).json({ error: 'لا يمكن تعديل مسير رواتب تم إقفاله وصرفه' });
  }

  const grossSalary = req.body.gross_salary !== undefined ? Number(req.body.gross_salary) : Number(item.gross_salary);
  const absentDays = req.body.absent_days !== undefined ? Number(req.body.absent_days) : Number(item.absent_days);
  const settlementDays = req.body.settlement_days !== undefined ? Number(req.body.settlement_days) : Number(item.settlement_days || 0);
  const workingDays = run ? run.working_days : getDaysForMonth(item.month);
  const autoAbsenceDeduction = workingDays > 0 ? round2(absentDays * (grossSalary / workingDays)) : 0;
  const absenceDeduction = req.body.absence_deduction !== undefined ? Number(req.body.absence_deduction) : autoAbsenceDeduction;
  const autoSettlementDeduction = workingDays > 0 ? round2(settlementDays * (grossSalary / workingDays)) : 0;
  const settlementDeduction = req.body.settlement_deduction !== undefined ? Number(req.body.settlement_deduction) : autoSettlementDeduction;
  const hasSettlement = settlementDays > 0 || settlementDeduction > 0 ? 1 : 0;
  const netSalary = round2(Math.max(0, grossSalary - absenceDeduction - settlementDeduction - Number(item.other_deductions || 0)));

  db.prepare(`
    UPDATE payroll_items SET
      base_salary = ?,
      absent_days = ?,
      absence_deduction = ?,
      unpaid_leave_days = 0,
      unpaid_leave_deduction = 0,
      has_settlement = ?,
      settlement_days = ?,
      settlement_deduction = ?,
      gross_salary = ?,
      net_salary = ?
    WHERE id = ?
  `).run(
    grossSalary,
    absentDays,
    absenceDeduction,
    hasSettlement,
    settlementDays,
    settlementDeduction,
    grossSalary,
    netSalary,
    id
  );

  // Recompute run totals
  const totals = db.prepare(`
    SELECT
      SUM(gross_salary) as tg,
      SUM(absence_deduction + COALESCE(unpaid_leave_deduction, 0) + COALESCE(settlement_deduction, 0) + COALESCE(insurance_deduction, 0) + permission_deduction + late_deduction + other_deductions) as td,
      SUM(net_salary) as tn,
      SUM(CASE WHEN payment_method = 'bank_transfer' THEN net_salary ELSE 0 END) as tb,
      SUM(CASE WHEN payment_method = 'cash' THEN net_salary ELSE 0 END) as tc,
      SUM(CASE WHEN payment_method = 'cheque' THEN net_salary ELSE 0 END) as tq
    FROM payroll_items WHERE run_id = ?
  `).get(item.run_id);

  db.prepare(`
    UPDATE payroll_runs SET total_gross = ?, total_deductions = ?, total_net = ?, total_bank_transfer = ?, total_cash = ?, total_cheque = ? WHERE id = ?
  `).run(totals.tg || 0, totals.td || 0, totals.tn || 0, totals.tb || 0, totals.tc || 0, totals.tq || 0, item.run_id);

  res.json(db.prepare('SELECT * FROM payroll_items WHERE id = ?').get(id));
});

app.patch('/api/payroll/items/:id/insurance-breakdown', authenticate, requirePermission('payroll.calculate'), (req, res) => {
  const id = Number(req.params.id);
  const item = db.prepare('SELECT * FROM payroll_items WHERE id = ?').get(id);
  if (!item) return res.status(404).json({ error: 'Payroll item not found' });

  const run = db.prepare('SELECT * FROM payroll_runs WHERE id = ?').get(item.run_id);
  if (run && run.status === 'paid') {
    return res.status(400).json({ error: 'لا يمكن تعديل مسير رواتب تم إقفاله وصرفه' });
  }

  const emp = db.prepare('SELECT * FROM employees WHERE id = ?').get(item.employee_id);
  let currentBreakdown = {};
  try {
    currentBreakdown = item.insurance_breakdown ? JSON.parse(item.insurance_breakdown) : {};
  } catch {
    currentBreakdown = {};
  }

  const workingDays = run ? run.working_days : getDaysForMonth(item.month);
  const updatedData = { ...currentBreakdown, ...req.body };
  const newBreakdown = calculateInsuredSalaryBreakdown(
    emp,
    updatedData,
    workingDays,
    item.absent_days || 0
  );

  const baseSalary = newBreakdown.basic_salary;
  const allowances = round2(newBreakdown.orig_total - newBreakdown.basic_salary);
  const insuranceDeduction = newBreakdown.emp_insurance_ded;
  const absenceDeduction = newBreakdown.absence_deduction;
  const otherDeductions = round2(newBreakdown.syndicate_ded + newBreakdown.fellowship_ded + newBreakdown.stamp_duty);
  const settlementDays = req.body.settlement_days !== undefined ? Number(req.body.settlement_days) : Number(item.settlement_days || 0);
  const settlementDeduction = req.body.settlement_deduction !== undefined
    ? Number(req.body.settlement_deduction)
    : (settlementDays > 0 && workingDays > 0 ? round2(settlementDays * (newBreakdown.orig_total / workingDays)) : 0);
  const hasSettlement = settlementDays > 0 || settlementDeduction > 0 ? 1 : 0;
  const grossSalary = newBreakdown.gross_salary;
  const totalDeductionsWithExtra = round2(newBreakdown.total_deductions + Number(item.unpaid_leave_deduction || 0) + settlementDeduction);
  const netSalary = round4(Math.max(0, grossSalary - totalDeductionsWithExtra));
  newBreakdown.has_settlement = hasSettlement;
  newBreakdown.settlement_days = settlementDays;
  newBreakdown.settlement_deduction = settlementDeduction;
  newBreakdown.settlement_reason = item.settlement_reason || '';
  newBreakdown.total_deductions = totalDeductionsWithExtra;
  newBreakdown.net_payable = netSalary;

  db.prepare(`
    UPDATE payroll_items SET
      base_salary = ?,
      allowances = ?,
      insurance_deduction = ?,
      absence_deduction = ?,
      has_settlement = ?,
      settlement_days = ?,
      settlement_deduction = ?,
      other_deductions = ?,
      gross_salary = ?,
      net_salary = ?,
      insurance_breakdown = ?
    WHERE id = ?
  `).run(
    baseSalary,
    allowances,
    insuranceDeduction,
    absenceDeduction,
    hasSettlement,
    settlementDays,
    settlementDeduction,
    otherDeductions,
    grossSalary,
    netSalary,
    JSON.stringify(newBreakdown),
    id
  );

  // Also update employee insurance profile so it persists
  upsertEmployeeInsuranceProfile(emp.id, updatedData);

  // Recompute run totals
  const totals = db.prepare(`
    SELECT
      SUM(gross_salary) as tg,
      SUM(absence_deduction + COALESCE(unpaid_leave_deduction, 0) + COALESCE(settlement_deduction, 0) + COALESCE(insurance_deduction, 0) + permission_deduction + late_deduction + other_deductions) as td,
      SUM(net_salary) as tn,
      SUM(CASE WHEN payment_method = 'bank_transfer' THEN net_salary ELSE 0 END) as tb,
      SUM(CASE WHEN payment_method = 'cash' THEN net_salary ELSE 0 END) as tc,
      SUM(CASE WHEN payment_method = 'cheque' THEN net_salary ELSE 0 END) as tq
    FROM payroll_items WHERE run_id = ?
  `).get(item.run_id);

  db.prepare(`
    UPDATE payroll_runs SET total_gross = ?, total_deductions = ?, total_net = ?, total_bank_transfer = ?, total_cash = ?, total_cheque = ? WHERE id = ?
  `).run(totals.tg || 0, totals.td || 0, totals.tn || 0, totals.tb || 0, totals.tc || 0, totals.tq || 0, item.run_id);

  const updatedItem = db.prepare(`
    SELECT p.*, e.emp_code, e.full_name, e.full_name_en, e.email, e.phone, e.whatsapp_number, e.job_title, e.is_insured, d.name_ar as department_name_ar
    FROM payroll_items p
    JOIN employees e ON e.id = p.employee_id
    LEFT JOIN departments d ON d.id = e.department_id
    WHERE p.id = ?
  `).get(id);

  res.json(updatedItem);
});

// ======================== COMMUNICATIONS (EMAIL & WHATSAPP) ========================
app.get('/api/communications/logs', authenticate, requirePermission('communications.send'), (_req, res) => {
  res.json(db.prepare('SELECT * FROM communication_logs ORDER BY id DESC LIMIT 100').all());
});

app.post('/api/communications/email', authenticate, requirePermission('communications.send'), async (req, res) => {
  const { employee_ids = [], to_email = '', subject = '', message = '' } = req.body || {};
  if (!subject || !message) {
    return res.status(400).json({ error: 'عنوان الرسالة والمحتوى مطلوبان' });
  }
  const results = [];
  if (employee_ids.length > 0) {
    const stmt = db.prepare('SELECT * FROM employees WHERE id = ?');
    for (const empId of employee_ids) {
      const emp = stmt.get(Number(empId));
      if (!emp || !emp.email) {
        results.push({ employee_id: empId, ok: false, error: 'لا يوجد بريد إلكتروني للموظف' });
        continue;
      }
      const r = await sendEmailToEmployee({ employee: emp, subject, message, sentBy: req.user.id });
      if (!r.ok) {
        logSystemError({ source: 'email', severity: 'error', req, message: r.error || 'Email delivery failed', context: { employee_id: emp.id, email: emp.email, subject } });
      }
      results.push({ employee_id: emp.id, name: emp.full_name, ...r });
    }
  } else if (to_email) {
    const r = await sendEmailToEmployee({ toEmail: to_email, subject, message, sentBy: req.user.id });
    if (!r.ok) {
      logSystemError({ source: 'email', severity: 'error', req, message: r.error || 'Email delivery failed', context: { to_email, subject } });
    }
    results.push({ to_email, ...r });
  } else {
    return res.status(400).json({ error: 'يرجى اختيار موظف واحد على الأقل أو كتابة البريد الإلكتروني' });
  }
  res.json({ ok: results.some((x) => x.ok), results });
});

app.post('/api/communications/whatsapp', authenticate, requirePermission('communications.send'), async (req, res) => {
  const { employee_ids = [], phone = '', message = '', mode_override = '' } = req.body || {};
  if (!message) return res.status(400).json({ error: 'نص رسالة الواتساب مطلوب' });

  const results = [];
  if (employee_ids.length > 0) {
    const stmt = db.prepare('SELECT * FROM employees WHERE id = ?');
    for (const empId of employee_ids) {
      const emp = stmt.get(Number(empId));
      if (!emp || (!emp.whatsapp_number && !emp.phone)) {
        results.push({ employee_id: empId, ok: false, error: 'لا يوجد رقم واتساب/هاتف للموظف' });
        continue;
      }
      const r = await sendWhatsAppToEmployee({ employee: emp, message, modeOverride: mode_override, sentBy: req.user.id });
      if (!r.ok) {
        logSystemError({ source: 'whatsapp', severity: 'error', req, message: r.error || 'WhatsApp delivery failed', context: { employee_id: emp.id, phone: emp.whatsapp_number || emp.phone } });
      }
      results.push({ employee_id: emp.id, name: emp.full_name, ...r });
    }
  } else if (phone) {
    const r = await sendWhatsAppToEmployee({ phone, message, modeOverride: mode_override, sentBy: req.user.id });
    if (!r.ok) {
      logSystemError({ source: 'whatsapp', severity: 'error', req, message: r.error || 'WhatsApp delivery failed', context: { phone } });
    }
    results.push({ phone, ...r });
  } else {
    return res.status(400).json({ error: 'يرجى اختيار موظف أو إدخال رقم هاتف' });
  }
  res.json({ ok: results.some((x) => x.ok), results });
});

app.post('/api/communications/payslip-notify', authenticate, requirePermission('communications.send'), async (req, res) => {
  const { payroll_item_id, channel } = req.body || {};
  const item = db.prepare(`
    SELECT p.*, e.full_name, e.email, e.phone, e.whatsapp_number, e.emp_code
    FROM payroll_items p
    JOIN employees e ON e.id = p.employee_id
    WHERE p.id = ?
  `).get(Number(payroll_item_id));
  if (!item) return res.status(404).json({ error: 'Payslip item not found' });

  const company = getSetting('company', { name_ar: 'الشركة', currency: 'EGP' });
  const payLabel =
    item.payment_method === 'bank_transfer'
      ? `تحويل بنكي (${item.bank_name || 'فيزا'})`
      : item.payment_method === 'cheque'
      ? `شيك${item.bank_name ? ` (${item.bank_name})` : ''}`
      : 'نقدي (كاش)';
  const totalDed =
    Number(item.absence_deduction || 0) +
    Number(item.unpaid_leave_deduction || 0) +
    Number(item.settlement_deduction || 0) +
    Number(item.insurance_deduction || 0) +
    Number(item.permission_deduction || 0) +
    Number(item.late_deduction || 0) +
    Number(item.other_deductions || 0);
  const msg = `مرحباً ${item.full_name} (${item.emp_code}),\nتفاصيل راتب شهر ${item.month} من ${company.name_ar}:\n- الراتب الأساسي والبدلات: ${item.base_salary + item.allowances} ${company.currency}\n- أيام الحضور: ${item.present_days} | أيام الغياب: ${item.absent_days} | إجازات بدون مرتب: ${item.unpaid_leave_days || 0}\n- خصم التأمينات (11%): ${item.insurance_deduction || 0} ${company.currency}\n- إجمالي الخصومات والاستقطاعات: ${Math.round(totalDed * 100) / 100} ${company.currency}\n- صافي الراتب المستحق: ${item.net_salary} ${company.currency}\n- طريقة الصرف: ${payLabel}`;

  const empPayload = { ...item, id: item.employee_id };
  if (channel === 'email') {
    const r = await sendEmailToEmployee({
      employee: empPayload,
      subject: `قسيمة راتب شهر ${item.month} - ${company.name_ar}`,
      message: msg,
      sentBy: req.user.id,
    });
    return res.json(r);
  }
  const r = await sendWhatsAppToEmployee({ employee: empPayload, message: msg, sentBy: req.user.id });
  return res.json(r);
});

// ======================== EMPLOYEES INSURANCE (تأمينات الموظفين) ========================
function extractInsuranceValues(emp, payrollItem = null) {
  let b = {};
  if (payrollItem?.insurance_breakdown) {
    try { b = JSON.parse(payrollItem.insurance_breakdown); } catch {}
  }
  const profile = getEmployeeInsuranceProfile(emp.id) || {};
  const calc = Object.keys(b).length > 0 ? b : calculateInsuredSalaryBreakdown(emp, profile);
  const employer1875 = round2(Number(calc.gov_insurance_earning ?? 0));
  const employee11 = round2(Number(calc.emp_insurance_ded ?? payrollItem?.insurance_deduction ?? 0));
  return {
    basic_salary: round2(Number(calc.basic_salary ?? emp.base_salary ?? 0)),
    orig_total: round2(Number(calc.orig_total ?? 0)),
    employer_1875: employer1875,
    employee_11: employee11,
    total_insurance: round2(employer1875 + employee11),
    fellowship_7: round2(Number(calc.fellowship_ded ?? 0)),
    stamp_duty: round2(Number(calc.stamp_duty ?? 0)),
    syndicate: round2(Number(calc.syndicate_ded ?? 0)),
  };
}

function summarizeInsuranceList(list) {
  const sum = list.reduce(
    (acc, r) => {
      acc.basic_salary += Number(r.basic_salary || 0);
      acc.orig_total += Number(r.orig_total || 0);
      acc.employer_1875 += Number(r.employer_1875 || 0);
      acc.employee_11 += Number(r.employee_11 || 0);
      acc.total_insurance += Number(r.total_insurance || 0);
      acc.fellowship_7 += Number(r.fellowship_7 || 0);
      acc.stamp_duty += Number(r.stamp_duty || 0);
      acc.syndicate += Number(r.syndicate || 0);
      return acc;
    },
    { basic_salary: 0, orig_total: 0, employer_1875: 0, employee_11: 0, total_insurance: 0, fellowship_7: 0, stamp_duty: 0, syndicate: 0 }
  );
  for (const k of Object.keys(sum)) sum[k] = round2(sum[k]);
  return sum;
}

function buildMonthlyInsuranceData({ month, department_id = '', search = '', employee_id = '', only_calculated = false }) {
  const targetMonth = month || new Date().toISOString().slice(0, 7);
  let sql = `
    SELECT e.*, d.name_ar as department_name_ar, d.name_en as department_name_en
    FROM employees e
    LEFT JOIN departments d ON d.id = e.department_id
    WHERE e.is_insured = 1 AND e.status != 'terminated'
  `;
  const params = [];
  if (department_id) {
    sql += ' AND e.department_id = ?';
    params.push(Number(department_id));
  }
  if (employee_id) {
    sql += ' AND e.id = ?';
    params.push(Number(employee_id));
  }
  if (search) {
    const q = `%${String(search).trim()}%`;
    sql += ' AND (e.full_name LIKE ? OR e.emp_code LIKE ? OR e.insurance_number LIKE ?)';
    params.push(q, q, q);
  }
  sql += ' ORDER BY e.emp_code ASC';
  const emps = db.prepare(sql).all(...params);

  const run = db.prepare('SELECT id FROM payroll_runs WHERE month = ?').get(targetMonth);
  const pStmt = db.prepare('SELECT * FROM payroll_items WHERE employee_id = ? AND month = ?');

  const items = [];
  for (const emp of emps) {
    const pItem = pStmt.get(emp.id, targetMonth) || null;
    if (only_calculated && !pItem) continue;
    const vals = extractInsuranceValues(emp, pItem);
    items.push({
      employee_id: emp.id,
      emp_code: emp.emp_code,
      full_name: emp.full_name,
      department_name_ar: emp.department_name_ar || '',
      department_name_en: emp.department_name_en || '',
      insurance_number: emp.insurance_number || '',
      month: targetMonth,
      calculated: Boolean(pItem),
      ...vals,
    });
  }

  return {
    month: targetMonth,
    hasPayrollRun: Boolean(run),
    items,
    summary: summarizeInsuranceList(items),
  };
}

function buildEmployeeAnnualInsurance({ employeeId, year, includeEstimated = false }) {
  const emp = db.prepare(`
    SELECT e.*, d.name_ar as department_name_ar, d.name_en as department_name_en
    FROM employees e
    LEFT JOIN departments d ON d.id = e.department_id
    WHERE e.id = ?
  `).get(Number(employeeId));
  if (!emp) return null;

  const targetYear = String(year || new Date().getFullYear());
  const profile = getEmployeeInsuranceProfile(emp.id) || {};
  const monthlyCalc = calculateInsuredSalaryBreakdown(emp, profile);
  const pRows = db.prepare('SELECT * FROM payroll_items WHERE employee_id = ? AND month LIKE ?').all(emp.id, `${targetYear}-%`);
  const byMonth = new Map(pRows.map((r) => [r.month, r]));

  const months = [];
  for (let m = 1; m <= 12; m++) {
    const mm = String(m).padStart(2, '0');
    const ym = `${targetYear}-${mm}`;
    const pItem = byMonth.get(ym) || null;
    const calculated = Boolean(pItem);
    const included = calculated || includeEstimated;
    const vals = included
      ? extractInsuranceValues(emp, pItem)
      : { basic_salary: 0, orig_total: 0, employer_1875: 0, employee_11: 0, total_insurance: 0, fellowship_7: 0, stamp_duty: 0, syndicate: 0 };
    months.push({
      month: ym,
      month_num: mm,
      calculated,
      included,
      ...vals,
    });
  }

  const includedRows = months.filter((r) => r.included);
  const summary = {
    ...summarizeInsuranceList(includedRows),
    months_count: includedRows.length,
  };

  const { portal_password_hash: _hidden, ...safeEmp } = emp;
  return { employee: safeEmp, profile, monthlyCalc, year: targetYear, months, summary };
}

function buildInsuranceReport({ scope = 'monthly', month, year, department_id = '', employee_id = '', include_estimated = '0' }) {
  const includeEst = include_estimated === '1' || include_estimated === 'true';
  if (scope === 'monthly') {
    const data = buildMonthlyInsuranceData({
      month,
      department_id,
      employee_id,
      only_calculated: !includeEst,
    });
    return { scope: 'monthly', month: data.month, rows: data.items, summary: data.summary };
  }

  const targetYear = String(year || new Date().getFullYear());
  let sql = `
    SELECT e.*, d.name_ar as department_name_ar, d.name_en as department_name_en
    FROM employees e
    LEFT JOIN departments d ON d.id = e.department_id
    WHERE e.is_insured = 1 AND e.status != 'terminated'
  `;
  const params = [];
  if (department_id) {
    sql += ' AND e.department_id = ?';
    params.push(Number(department_id));
  }
  if (employee_id) {
    sql += ' AND e.id = ?';
    params.push(Number(employee_id));
  }
  sql += ' ORDER BY e.emp_code ASC';
  const emps = db.prepare(sql).all(...params);

  const rows = [];
  for (const emp of emps) {
    const annual = buildEmployeeAnnualInsurance({ employeeId: emp.id, year: targetYear, includeEstimated: includeEst });
    if (!annual || annual.summary.months_count === 0) continue;
    rows.push({
      employee_id: emp.id,
      emp_code: emp.emp_code,
      full_name: emp.full_name,
      department_name_ar: emp.department_name_ar || '',
      insurance_number: emp.insurance_number || '',
      months_count: annual.summary.months_count,
      orig_total: annual.summary.orig_total,
      employer_1875: annual.summary.employer_1875,
      employee_11: annual.summary.employee_11,
      total_insurance: annual.summary.total_insurance,
      fellowship_7: annual.summary.fellowship_7,
      stamp_duty: annual.summary.stamp_duty,
      syndicate: annual.summary.syndicate,
    });
  }

  return { scope: 'yearly', year: targetYear, rows, summary: summarizeInsuranceList(rows) };
}

app.get('/api/insurance/monthly', authenticate, requirePermission('payroll.view'), (req, res) => {
  res.json(buildMonthlyInsuranceData(req.query));
});

app.get('/api/insurance/employee/:id', authenticate, requirePermission('payroll.view'), (req, res) => {
  const data = buildEmployeeAnnualInsurance({
    employeeId: req.params.id,
    year: req.query.year,
    includeEstimated: req.query.include_estimated === '1',
  });
  if (!data) return res.status(404).json({ error: 'Employee not found' });
  res.json(data);
});

app.get('/api/insurance/reports', authenticate, requirePermission('payroll.view'), (req, res) => {
  res.json(buildInsuranceReport(req.query));
});

app.get('/api/insurance/export', authenticate, requirePermission('payroll.view'), (req, res) => {
  const mode = String(req.query.mode || 'monthly');
  let sheetRows = [];
  let sheetName = 'Insurance';
  let fileName = 'insurance_export.xlsx';

  if (mode === 'employee' && req.query.employee_id) {
    const data = buildEmployeeAnnualInsurance({
      employeeId: req.query.employee_id,
      year: req.query.year,
      includeEstimated: req.query.include_estimated === '1',
    });
    if (!data) return res.status(404).json({ error: 'Employee not found' });
    sheetRows = data.months.map((m) => ({
      'الشهر': m.month,
      'الحالة': m.calculated ? 'محسوب بالمسير' : m.included ? 'تقديري من الملف' : 'غير محسوب',
      'الماهية الأصلية': m.basic_salary,
      'الوعاء التأميني (الجملة الأصلية)': m.orig_total,
      'حصة جهة العمل (18.75%)': m.employer_1875,
      'حصة الموظف (11%)': m.employee_11,
      'إجمالي التأمين (29.75%)': m.total_insurance,
      'ص. زمالة 7%': m.fellowship_7,
      'دمغة عادية': m.stamp_duty,
      'نقابة': m.syndicate,
    }));
    sheetName = `Insurance_${data.year}`;
    fileName = `insurance_emp_${data.employee.emp_code}_${data.year}.xlsx`;
  } else if (mode === 'report') {
    const data = buildInsuranceReport(req.query);
    sheetRows = data.rows.map((r, idx) => ({
      'م': idx + 1,
      'الكود': r.emp_code,
      'اسم الموظف': r.full_name,
      'القسم': r.department_name_ar,
      'الرقم التأميني': r.insurance_number,
      ...(data.scope === 'yearly' ? { 'عدد الشهور': r.months_count } : {}),
      'الوعاء التأميني (الجملة الأصلية)': r.orig_total,
      'حصة جهة العمل (18.75%)': r.employer_1875,
      'حصة الموظف (11%)': r.employee_11,
      'إجمالي التأمين (29.75%)': r.total_insurance,
      'ص. زمالة 7%': r.fellowship_7,
      'دمغة عادية': r.stamp_duty,
      'نقابة': r.syndicate,
    }));
    sheetName = `Insurance_Report`;
    fileName = `insurance_report_${data.scope}_${data.scope === 'monthly' ? data.month : data.year}.xlsx`;
  } else {
    const data = buildMonthlyInsuranceData(req.query);
    sheetRows = data.items.map((r, idx) => ({
      'م': idx + 1,
      'الكود': r.emp_code,
      'اسم الموظف': r.full_name,
      'القسم': r.department_name_ar,
      'الرقم التأميني': r.insurance_number,
      'الماهية الأصلية': r.basic_salary,
      'الوعاء التأميني (الجملة الأصلية)': r.orig_total,
      'حصة جهة العمل (18.75%)': r.employer_1875,
      'حصة الموظف (11%)': r.employee_11,
      'إجمالي التأمين (29.75%)': r.total_insurance,
      'ص. زمالة 7%': r.fellowship_7,
      'دمغة عادية': r.stamp_duty,
      'نقابة': r.syndicate,
      'الحالة': r.calculated ? 'مسير محسوب' : 'ملف التأمين',
    }));
    sheetName = `Insurance_${data.month}`;
    fileName = `insurance_monthly_${data.month}.xlsx`;
  }

  const ws = XLSX.utils.json_to_sheet(sheetRows.length ? sheetRows : [{ 'تنبيه': 'لا توجد بيانات' }]);
  ws['!views'] = [{ rightToLeft: true }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName);
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx', compression: true });
  res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.send(buf);
});

// ======================== COMPREHENSIVE PAYROLL REPORTS (تقارير المرتبات شهرية/سنوية) ========================
function mapPayrollReportItem(p) {
  let b = {};
  if (p.insurance_breakdown) {
    try { b = JSON.parse(p.insurance_breakdown); } catch {}
  }
  const absenceDed = round2(Number(p.absence_deduction || 0) + Number(p.unpaid_leave_deduction || 0));
  const settlementDays = Number(p.settlement_days || 0);
  const settlementDed = round2(Number(p.settlement_deduction || 0));
  const empInsurance11 = round2(Number(p.insurance_deduction ?? b.emp_insurance_ded ?? 0));
  const employerInsurance1875 = round2(Number(b.gov_insurance_earning ?? 0));
  const fellowship7 = round2(Number(b.fellowship_ded ?? 0));
  const stampDuty = round2(Number(b.stamp_duty ?? 0));
  const syndicate = round2(Number(b.syndicate_ded ?? 0));
  const otherDed = round2(
    Number(p.other_deductions || 0) + Number(p.permission_deduction || 0) + Number(p.late_deduction || 0)
  );
  const totalDed = p.insurance_breakdown && b.total_deductions !== undefined
    ? round2(Number(b.total_deductions))
    : round2(absenceDed + settlementDed + empInsurance11 + otherDed);

  return {
    id: p.id,
    employee_id: p.employee_id,
    emp_code: p.emp_code,
    full_name: p.full_name,
    job_title: p.job_title || '',
    department_name_ar: p.department_name_ar || '',
    department_name_en: p.department_name_en || '',
    is_insured: Number(p.is_insured || 0),
    hire_date: p.hire_date || '',
    month: p.month,
    payment_method: p.payment_method,
    bank_name: p.bank_name || '',
    status: p.status,
    base_salary: round2(Number(p.base_salary || 0)),
    allowances: round2(Number(p.allowances || 0)),
    bonuses: round2(Number(p.bonuses || 0)),
    gross_salary: round2(Number(p.gross_salary || 0)),
    present_days: Number(p.present_days || 0),
    absent_days: Number(p.absent_days || 0) + Number(p.unpaid_leave_days || 0),
    absence_deduction: absenceDed,
    settlement_days: settlementDays,
    settlement_deduction: settlementDed,
    employer_insurance_1875: employerInsurance1875,
    emp_insurance_11: empInsurance11,
    fellowship_7: fellowship7,
    stamp_duty: stampDuty,
    syndicate: syndicate,
    other_deductions: otherDed,
    total_deductions: totalDed,
    net_salary: round2(Number(p.net_salary || 0)),
  };
}

function summarizePayrollReportRows(rows) {
  const sum = {
    records_count: rows.length,
    employees_count: new Set(rows.map((r) => r.employee_id)).size,
    insured_count: new Set(rows.filter((r) => r.is_insured === 1).map((r) => r.employee_id)).size,
    uninsured_count: new Set(rows.filter((r) => r.is_insured !== 1).map((r) => r.employee_id)).size,
    total_gross: 0,
    total_absent_days: 0,
    total_absence_deduction: 0,
    total_settlement_days: 0,
    total_settlement_deduction: 0,
    total_employer_1875: 0,
    total_emp_11: 0,
    total_fellowship_7: 0,
    total_stamp_duty: 0,
    total_syndicate: 0,
    total_deductions: 0,
    total_net: 0,
    total_bank: 0,
    total_cash: 0,
    total_cheque: 0,
  };
  for (const r of rows) {
    sum.total_gross += Number(r.gross_salary || 0);
    sum.total_absent_days += Number(r.absent_days || 0);
    sum.total_absence_deduction += Number(r.absence_deduction || 0);
    sum.total_settlement_days += Number(r.settlement_days || 0);
    sum.total_settlement_deduction += Number(r.settlement_deduction || 0);
    sum.total_employer_1875 += Number(r.employer_insurance_1875 || 0);
    sum.total_emp_11 += Number(r.emp_insurance_11 || 0);
    sum.total_fellowship_7 += Number(r.fellowship_7 || 0);
    sum.total_stamp_duty += Number(r.stamp_duty || 0);
    sum.total_syndicate += Number(r.syndicate || 0);
    sum.total_deductions += Number(r.total_deductions || 0);
    sum.total_net += Number(r.net_salary || 0);
    if (r.payment_method === 'bank_transfer') sum.total_bank += Number(r.net_salary || 0);
    else if (r.payment_method === 'cheque') sum.total_cheque += Number(r.net_salary || 0);
    else sum.total_cash += Number(r.net_salary || 0);
  }
  for (const k of Object.keys(sum)) {
    if (k.endsWith('_count')) continue;
    sum[k] = round2(sum[k]);
  }
  return sum;
}

function buildComprehensivePayrollReport({
  scope = 'monthly',
  month = '',
  year = '',
  department_id = '',
  payment_method = '',
  is_insured = '',
  search = '',
} = {}) {
  const targetMonth = month || new Date().toISOString().slice(0, 7);
  const targetYear = String(year || targetMonth.slice(0, 4));

  let sql = `
    SELECT p.*, e.emp_code, e.full_name, e.job_title, e.is_insured, e.hire_date,
           d.name_ar as department_name_ar, d.name_en as department_name_en
    FROM payroll_items p
    JOIN employees e ON e.id = p.employee_id
    LEFT JOIN departments d ON d.id = e.department_id
    WHERE 1=1
  `;
  const params = [];
  if (scope === 'yearly') {
    sql += ' AND p.month LIKE ?';
    params.push(`${targetYear}-%`);
  } else {
    sql += ' AND p.month = ?';
    params.push(targetMonth);
  }
  if (department_id) {
    sql += ' AND e.department_id = ?';
    params.push(Number(department_id));
  }
  if (payment_method) {
    sql += ' AND p.payment_method = ?';
    params.push(String(payment_method));
  }
  if (is_insured === '1' || is_insured === '0') {
    sql += ' AND e.is_insured = ?';
    params.push(Number(is_insured));
  }
  if (search && String(search).trim()) {
    const q = `%${String(search).trim()}%`;
    sql += ' AND (e.full_name LIKE ? OR e.emp_code LIKE ? OR e.job_title LIKE ? OR d.name_ar LIKE ?)';
    params.push(q, q, q, q);
  }
  sql += ' ORDER BY p.month ASC, e.emp_code ASC';

  const mapped = db.prepare(sql).all(...params).map(mapPayrollReportItem);
  const summary = summarizePayrollReportRows(mapped);

  if (scope !== 'yearly') {
    const run = db.prepare('SELECT id, status, working_days FROM payroll_runs WHERE month = ?').get(targetMonth);
    return {
      scope: 'monthly',
      month: targetMonth,
      hasPayrollRun: Boolean(run),
      runStatus: run?.status || '',
      rows: mapped,
      summary,
    };
  }

  // Group by employee across the year
  const byEmp = new Map();
  for (const r of mapped) {
    if (!byEmp.has(r.employee_id)) {
      byEmp.set(r.employee_id, {
        employee_id: r.employee_id,
        emp_code: r.emp_code,
        full_name: r.full_name,
        job_title: r.job_title,
        department_name_ar: r.department_name_ar,
        department_name_en: r.department_name_en,
        is_insured: r.is_insured,
        payment_method: r.payment_method,
        months_count: 0,
        gross_salary: 0,
        absent_days: 0,
        absence_deduction: 0,
        settlement_days: 0,
        settlement_deduction: 0,
        employer_insurance_1875: 0,
        emp_insurance_11: 0,
        fellowship_7: 0,
        stamp_duty: 0,
        syndicate: 0,
        total_deductions: 0,
        net_salary: 0,
      });
    }
    const agg = byEmp.get(r.employee_id);
    agg.months_count += 1;
    agg.gross_salary += r.gross_salary;
    agg.absent_days += r.absent_days;
    agg.absence_deduction += r.absence_deduction;
    agg.settlement_days += r.settlement_days;
    agg.settlement_deduction += r.settlement_deduction;
    agg.employer_insurance_1875 += r.employer_insurance_1875;
    agg.emp_insurance_11 += r.emp_insurance_11;
    agg.fellowship_7 += r.fellowship_7;
    agg.stamp_duty += r.stamp_duty;
    agg.syndicate += r.syndicate;
    agg.total_deductions += r.total_deductions;
    agg.net_salary += r.net_salary;
  }

  const empRows = Array.from(byEmp.values()).map((a) => ({
    ...a,
    gross_salary: round2(a.gross_salary),
    absent_days: round2(a.absent_days),
    absence_deduction: round2(a.absence_deduction),
    settlement_days: round2(a.settlement_days),
    settlement_deduction: round2(a.settlement_deduction),
    employer_insurance_1875: round2(a.employer_insurance_1875),
    emp_insurance_11: round2(a.emp_insurance_11),
    fellowship_7: round2(a.fellowship_7),
    stamp_duty: round2(a.stamp_duty),
    syndicate: round2(a.syndicate),
    total_deductions: round2(a.total_deductions),
    net_salary: round2(a.net_salary),
  }));

  // Monthly breakdown (01..12)
  const monthlyMap = new Map();
  for (const r of mapped) {
    if (!monthlyMap.has(r.month)) monthlyMap.set(r.month, []);
    monthlyMap.get(r.month).push(r);
  }
  const monthlyBreakdown = [];
  for (let m = 1; m <= 12; m++) {
    const mm = String(m).padStart(2, '0');
    const ym = `${targetYear}-${mm}`;
    const list = monthlyMap.get(ym) || [];
    monthlyBreakdown.push({
      month: ym,
      month_num: mm,
      has_data: list.length > 0,
      ...summarizePayrollReportRows(list),
    });
  }

  return {
    scope: 'yearly',
    year: targetYear,
    rows: empRows,
    monthlyBreakdown,
    summary,
  };
}

app.get('/api/payroll/reports', authenticate, requirePermission('payroll.view'), (req, res) => {
  res.json(buildComprehensivePayrollReport(req.query));
});

app.get('/api/payroll/reports/export', authenticate, requirePermission('payroll.view'), (req, res) => {
  const data = buildComprehensivePayrollReport(req.query);
  const wb = XLSX.utils.book_new();

  const mapRow = (r, idx) => ({
    'م': idx + 1,
    'كود الموظف': r.emp_code,
    'اسم الموظف': r.full_name,
    'القسم': r.department_name_ar || '',
    'التأمين': r.is_insured === 1 ? 'مؤمن عليه' : 'غير مؤمن عليه',
    ...(data.scope === 'yearly' ? { 'عدد الشهور': r.months_count } : { 'الشهر': r.month }),
    'إجمالي المرتب': r.gross_salary,
    'أيام الغياب': r.absent_days,
    'خصم الغياب': r.absence_deduction,
    'أيام التسوية': r.settlement_days,
    'قيمة التسوية': r.settlement_deduction,
    'تأمين الموظف 11%': r.emp_insurance_11,
    'الزمالة 7%': r.fellowship_7,
    'الدمغة': r.stamp_duty,
    'النقابة': r.syndicate,
    'إجمالي الاستقطاعات': r.total_deductions,
    'صافي الراتب': r.net_salary,
    'طريقة الصرف': formatPaymentMethodAr(r.payment_method),
  });

  const rows = data.rows.map(mapRow);
  if (rows.length > 0) {
    rows.push({
      'م': '',
      'كود الموظف': '',
      'اسم الموظف': 'الإجمالي',
      'القسم': '',
      'التأمين': '',
      ...(data.scope === 'yearly' ? { 'عدد الشهور': '' } : { 'الشهر': '' }),
      'إجمالي المرتب': data.summary.total_gross,
      'أيام الغياب': data.summary.total_absent_days,
      'خصم الغياب': data.summary.total_absence_deduction,
      'أيام التسوية': data.summary.total_settlement_days,
      'قيمة التسوية': data.summary.total_settlement_deduction,
      'تأمين الموظف 11%': data.summary.total_emp_11,
      'الزمالة 7%': data.summary.total_fellowship_7,
      'الدمغة': data.summary.total_stamp_duty,
      'النقابة': data.summary.total_syndicate,
      'إجمالي الاستقطاعات': data.summary.total_deductions,
      'صافي الراتب': data.summary.total_net,
      'طريقة الصرف': '',
    });
  }

  const wsMain = XLSX.utils.json_to_sheet(rows.length ? rows : [{ 'تنبيه': 'لا توجد بيانات' }]);
  wsMain['!views'] = [{ rightToLeft: true }];
  XLSX.utils.book_append_sheet(
    wb,
    wsMain,
    data.scope === 'yearly' ? `تقرير_المرتبات_${data.year}` : `تقرير_المرتبات_${data.month}`
  );

  if (data.scope === 'yearly' && Array.isArray(data.monthlyBreakdown)) {
    const mRows = data.monthlyBreakdown.map((m) => ({
      'الشهر': m.month,
      'عدد الموظفين': m.employees_count,
      'إجمالي المرتبات': m.total_gross,
      'أيام الغياب': m.total_absent_days,
      'خصم الغياب': m.total_absence_deduction,
      'أيام التسوية': m.total_settlement_days,
      'قيمة التسوية': m.total_settlement_deduction,
      'تأمينات 11%': m.total_emp_11,
      'إجمالي الاستقطاعات': m.total_deductions,
      'صافي الرواتب': m.total_net,
      'تحويل بنكي (فيزا)': m.total_bank,
      'نقدي (كاش)': m.total_cash,
      'شيك': m.total_cheque,
    }));
    mRows.push({
      'الشهر': 'الإجمالي السنوي',
      'عدد الموظفين': data.summary.employees_count,
      'إجمالي المرتبات': data.summary.total_gross,
      'أيام الغياب': data.summary.total_absent_days,
      'خصم الغياب': data.summary.total_absence_deduction,
      'أيام التسوية': data.summary.total_settlement_days,
      'قيمة التسوية': data.summary.total_settlement_deduction,
      'تأمينات 11%': data.summary.total_emp_11,
      'إجمالي الاستقطاعات': data.summary.total_deductions,
      'صافي الرواتب': data.summary.total_net,
      'تحويل بنكي (فيزا)': data.summary.total_bank,
      'نقدي (كاش)': data.summary.total_cash,
      'شيك': data.summary.total_cheque,
    });
    const wsMonths = XLSX.utils.json_to_sheet(mRows);
    wsMonths['!views'] = [{ rightToLeft: true }];
    XLSX.utils.book_append_sheet(wb, wsMonths, `ملخص_الشهور_${data.year}`);
  }

  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx', compression: true });
  const fileName = data.scope === 'yearly' ? `payroll_report_${data.year}.xlsx` : `payroll_report_${data.month}.xlsx`;
  res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.send(buf);
});

// ======================== PAYMENT DUES (مستحقات الدفع للموظفين والجهات) ========================
const PAYMENT_DUES_ENTITIES = [
  {
    key: 'employees_salaries',
    category: 'employees',
    title_ar: 'مستحقات الموظفين (صافي الرواتب)',
    title_en: 'Employees Net Salaries',
    authority_ar: 'الموظفون (فيزا وكاش)',
    authority_en: 'Employees (Bank & Cash)',
  },
  {
    key: 'social_insurance',
    category: 'authorities',
    title_ar: 'التأمينات الاجتماعية (29.75%)',
    title_en: 'Social Insurance (29.75%)',
    authority_ar: 'الهيئة القومية للتأمين الاجتماعي',
    authority_en: 'Social Insurance Authority',
  },
  {
    key: 'stamp_duty',
    category: 'authorities',
    title_ar: 'الدمغة العادية',
    title_en: 'Stamp Duty',
    authority_ar: 'مصلحة الضرائب — الدمغة',
    authority_en: 'Tax Authority — Stamp Duty',
  },
  {
    key: 'taxes',
    category: 'authorities',
    title_ar: 'الضرائب (كسب العمل)',
    title_en: 'Income Taxes',
    authority_ar: 'مصلحة الضرائب — الضرائب',
    authority_en: 'Tax Authority — Income Tax',
  },
  {
    key: 'syndicate',
    category: 'authorities',
    title_ar: 'اشتراك النقابة',
    title_en: 'Syndicate Dues',
    authority_ar: 'النقابة',
    authority_en: 'Syndicate',
  },
  {
    key: 'fellowship',
    category: 'authorities',
    title_ar: 'صندوق الزمالة (7%)',
    title_en: 'Fellowship Fund (7%)',
    authority_ar: 'صندوق الزمالة',
    authority_en: 'Fellowship Fund',
  },
];

function computeMonthPaymentDues(targetMonth) {
  const run = db.prepare('SELECT id, status, working_days FROM payroll_runs WHERE month = ?').get(targetMonth);
  const rawItems = db.prepare(`
    SELECT p.*, e.emp_code, e.full_name, e.job_title, e.is_insured, e.hire_date,
           d.name_ar as department_name_ar, d.name_en as department_name_en
    FROM payroll_items p
    JOIN employees e ON e.id = p.employee_id
    LEFT JOIN departments d ON d.id = e.department_id
    WHERE p.month = ?
    ORDER BY e.emp_code ASC
  `).all(targetMonth);

  const records = db.prepare('SELECT * FROM payment_dues_records WHERE month = ?').all(targetMonth);
  const recMap = new Map(records.map((r) => [r.entity_key, r]));

  let employeesGross = 0;
  let employeesNet = 0;
  let totalDeductions = 0;
  let totalBank = 0;
  let totalCash = 0;
  let totalCheque = 0;
  let insuredNet = 0;
  let uninsuredNet = 0;
  let insuredCount = 0;
  let uninsuredCount = 0;
  let employer1875 = 0;
  let emp11 = 0;
  let stampDuty = 0;
  let calculatedTaxes = 0;
  let syndicate = 0;
  let fellowship = 0;

  const employeeRows = rawItems.map((p) => {
    let b = {};
    if (p.insurance_breakdown) {
      try { b = JSON.parse(p.insurance_breakdown); } catch {}
    }
    const mapped = mapPayrollReportItem(p);
    const empInsTotal = round2(mapped.employer_insurance_1875 + mapped.emp_insurance_11);
    const empTax = round2(Number(b.tax_amount ?? b.income_tax ?? 0));
    const totalEmpDues = round2(
      mapped.net_salary + empInsTotal + mapped.stamp_duty + empTax + mapped.syndicate + mapped.fellowship_7
    );

    employeesGross += mapped.gross_salary;
    employeesNet += mapped.net_salary;
    totalDeductions += mapped.total_deductions;
    if (mapped.payment_method === 'bank_transfer') totalBank += mapped.net_salary;
    else if (mapped.payment_method === 'cheque') totalCheque += mapped.net_salary;
    else totalCash += mapped.net_salary;

    if (mapped.is_insured === 1) {
      insuredCount += 1;
      insuredNet += mapped.net_salary;
    } else {
      uninsuredCount += 1;
      uninsuredNet += mapped.net_salary;
    }

    employer1875 += mapped.employer_insurance_1875;
    emp11 += mapped.emp_insurance_11;
    stampDuty += mapped.stamp_duty;
    calculatedTaxes += empTax;
    syndicate += mapped.syndicate;
    fellowship += mapped.fellowship_7;

    return {
      employee_id: mapped.employee_id,
      emp_code: mapped.emp_code,
      full_name: mapped.full_name,
      job_title: mapped.job_title,
      department_name_ar: mapped.department_name_ar,
      department_name_en: mapped.department_name_en,
      is_insured: mapped.is_insured,
      payment_method: mapped.payment_method,
      gross_salary: mapped.gross_salary,
      net_salary: mapped.net_salary,
      employer_insurance_1875: mapped.employer_insurance_1875,
      emp_insurance_11: mapped.emp_insurance_11,
      social_insurance_total: empInsTotal,
      stamp_duty: mapped.stamp_duty,
      taxes: empTax,
      syndicate: mapped.syndicate,
      fellowship_7: mapped.fellowship_7,
      total_dues: totalEmpDues,
    };
  });

  employeesGross = round2(employeesGross);
  employeesNet = round2(employeesNet);
  totalDeductions = round2(totalDeductions);
  totalBank = round2(totalBank);
  totalCash = round2(totalCash);
  totalCheque = round2(totalCheque);
  insuredNet = round2(insuredNet);
  uninsuredNet = round2(uninsuredNet);
  employer1875 = round2(employer1875);
  emp11 = round2(emp11);
  const socialInsuranceTotal = round2(employer1875 + emp11);
  stampDuty = round2(stampDuty);
  calculatedTaxes = round2(calculatedTaxes);
  syndicate = round2(syndicate);
  fellowship = round2(fellowship);

  const taxRec = recMap.get('taxes');
  const taxes = taxRec && taxRec.override_amount !== null && taxRec.override_amount !== undefined
    ? round2(Number(taxRec.override_amount))
    : calculatedTaxes;

  const authoritiesTotal = round2(socialInsuranceTotal + stampDuty + taxes + syndicate + fellowship);
  const grandTotal = round2(employeesNet + authoritiesTotal);

  const rawAmounts = {
    employees_salaries: employeesNet,
    social_insurance: socialInsuranceTotal,
    stamp_duty: stampDuty,
    taxes,
    syndicate,
    fellowship,
  };

  const entityDetails = {
    employees_salaries: {
      bank_transfer: totalBank,
      cash: totalCash,
      cheque: totalCheque,
      insured_net: insuredNet,
      uninsured_net: uninsuredNet,
      employees_count: rawItems.length,
      gross_salary: employeesGross,
    },
    social_insurance: {
      employer_1875: employer1875,
      emp_11: emp11,
      insured_count: insuredCount,
    },
    stamp_duty: { insured_count: insuredCount },
    taxes: { calculated_taxes: calculatedTaxes, has_manual_override: Boolean(taxRec && taxRec.override_amount !== null) },
    syndicate: { insured_count: insuredCount },
    fellowship: { insured_count: insuredCount },
  };

  let totalPaid = 0;
  let totalRemaining = 0;

  const entities = PAYMENT_DUES_ENTITIES.map((meta) => {
    const rec = recMap.get(meta.key);
    const amount = rawAmounts[meta.key] || 0;
    const defaultPaid = meta.key === 'employees_salaries' && run?.status === 'paid' ? 1 : 0;
    const isPaid = rec ? Number(rec.is_paid || 0) : defaultPaid;
    const paidAmount = isPaid && amount > 0 ? amount : 0;
    const remainingAmount = isPaid ? 0 : amount;
    totalPaid += paidAmount;
    totalRemaining += remainingAmount;

    return {
      ...meta,
      amount,
      paid_amount: round2(paidAmount),
      remaining_amount: round2(remainingAmount),
      share_pct: grandTotal > 0 ? round2((amount / grandTotal) * 100) : 0,
      is_paid: isPaid,
      paid_date: rec?.paid_date || '',
      payment_reference: rec?.payment_reference || '',
      notes: rec?.notes || '',
      override_amount: rec?.override_amount ?? null,
      editable_amount: meta.key === 'taxes',
      details: entityDetails[meta.key] || {},
    };
  });

  totalPaid = round2(totalPaid);
  totalRemaining = round2(totalRemaining);

  return {
    scope: 'monthly',
    month: targetMonth,
    hasPayrollRun: Boolean(run) || rawItems.length > 0,
    runStatus: run?.status || '',
    hasData: rawItems.length > 0 || taxes > 0,
    entities,
    employeeRows,
    summary: {
      employees_count: rawItems.length,
      insured_count: insuredCount,
      uninsured_count: uninsuredCount,
      employees_gross: employeesGross,
      employees_net: employeesNet,
      total_deductions: totalDeductions,
      bank_transfer: totalBank,
      cash: totalCash,
      cheque: totalCheque,
      insured_net: insuredNet,
      uninsured_net: uninsuredNet,
      employer_1875: employer1875,
      emp_11: emp11,
      social_insurance_total: socialInsuranceTotal,
      stamp_duty: stampDuty,
      taxes,
      syndicate,
      fellowship,
      authorities_total: authoritiesTotal,
      grand_total: grandTotal,
      total_paid: totalPaid,
      total_remaining: totalRemaining,
    },
  };
}

function buildPaymentDuesReport({ scope = 'monthly', month = '', year = '' } = {}) {
  const targetMonth = /^\d{4}-\d{2}$/.test(String(month || ''))
    ? String(month)
    : new Date().toISOString().slice(0, 7);
  const targetYear = /^\d{4}$/.test(String(year || ''))
    ? String(year)
    : targetMonth.slice(0, 4);

  if (scope !== 'yearly') {
    return computeMonthPaymentDues(targetMonth);
  }

  const monthsData = [];
  for (let m = 1; m <= 12; m++) {
    const mm = String(m).padStart(2, '0');
    monthsData.push(computeMonthPaymentDues(`${targetYear}-${mm}`));
  }

  const annualSummary = {
    months_with_data: 0,
    employees_count: 0,
    employees_gross: 0,
    employees_net: 0,
    total_deductions: 0,
    bank_transfer: 0,
    cash: 0,
    cheque: 0,
    insured_net: 0,
    uninsured_net: 0,
    employer_1875: 0,
    emp_11: 0,
    social_insurance_total: 0,
    stamp_duty: 0,
    taxes: 0,
    syndicate: 0,
    fellowship: 0,
    authorities_total: 0,
    grand_total: 0,
    total_paid: 0,
    total_remaining: 0,
  };

  const distinctEmployees = new Set();
  for (const md of monthsData) {
    if (md.hasData) annualSummary.months_with_data += 1;
    for (const er of md.employeeRows) distinctEmployees.add(er.employee_id);
    const s = md.summary;
    annualSummary.employees_gross += s.employees_gross;
    annualSummary.employees_net += s.employees_net;
    annualSummary.total_deductions += s.total_deductions;
    annualSummary.bank_transfer += s.bank_transfer;
    annualSummary.cash += s.cash;
    annualSummary.cheque += s.cheque || 0;
    annualSummary.insured_net += s.insured_net;
    annualSummary.uninsured_net += s.uninsured_net;
    annualSummary.employer_1875 += s.employer_1875;
    annualSummary.emp_11 += s.emp_11;
    annualSummary.social_insurance_total += s.social_insurance_total;
    annualSummary.stamp_duty += s.stamp_duty;
    annualSummary.taxes += s.taxes;
    annualSummary.syndicate += s.syndicate;
    annualSummary.fellowship += s.fellowship;
    annualSummary.authorities_total += s.authorities_total;
    annualSummary.grand_total += s.grand_total;
    annualSummary.total_paid += s.total_paid;
    annualSummary.total_remaining += s.total_remaining;
  }

  annualSummary.employees_count = distinctEmployees.size;
  for (const k of Object.keys(annualSummary)) {
    if (k === 'months_with_data' || k === 'employees_count') continue;
    annualSummary[k] = round2(annualSummary[k]);
  }

  const entities = PAYMENT_DUES_ENTITIES.map((meta) => {
    let amount = 0;
    let paidAmount = 0;
    let remainingAmount = 0;
    let activeMonths = 0;
    let paidMonths = 0;

    for (const md of monthsData) {
      const e = md.entities.find((x) => x.key === meta.key);
      if (!e) continue;
      amount += e.amount;
      paidAmount += e.paid_amount;
      remainingAmount += e.remaining_amount;
      if (e.amount > 0) {
        activeMonths += 1;
        if (e.is_paid) paidMonths += 1;
      }
    }

    amount = round2(amount);
    paidAmount = round2(paidAmount);
    remainingAmount = round2(remainingAmount);

    let details = {};
    if (meta.key === 'employees_salaries') {
      details = {
        bank_transfer: annualSummary.bank_transfer,
        cash: annualSummary.cash,
        cheque: annualSummary.cheque,
        insured_net: annualSummary.insured_net,
        uninsured_net: annualSummary.uninsured_net,
        employees_count: annualSummary.employees_count,
        gross_salary: annualSummary.employees_gross,
      };
    } else if (meta.key === 'social_insurance') {
      details = {
        employer_1875: annualSummary.employer_1875,
        emp_11: annualSummary.emp_11,
      };
    }

    return {
      ...meta,
      amount,
      paid_amount: paidAmount,
      remaining_amount: remainingAmount,
      share_pct: annualSummary.grand_total > 0 ? round2((amount / annualSummary.grand_total) * 100) : 0,
      active_months_count: activeMonths,
      paid_months_count: paidMonths,
      is_paid: activeMonths > 0 && paidMonths === activeMonths ? 1 : 0,
      editable_amount: false,
      details,
    };
  });

  const monthlyBreakdown = monthsData.map((md) => {
    const activeEnts = md.entities.filter((e) => e.amount > 0);
    const paidEnts = activeEnts.filter((e) => e.is_paid);
    return {
      month: md.month,
      month_num: md.month.slice(5, 7),
      has_data: md.hasData,
      employees_count: md.summary.employees_count,
      employees_net: md.summary.employees_net,
      bank_transfer: md.summary.bank_transfer,
      cash: md.summary.cash,
      cheque: md.summary.cheque || 0,
      employer_1875: md.summary.employer_1875,
      emp_11: md.summary.emp_11,
      social_insurance_total: md.summary.social_insurance_total,
      stamp_duty: md.summary.stamp_duty,
      taxes: md.summary.taxes,
      syndicate: md.summary.syndicate,
      fellowship: md.summary.fellowship,
      authorities_total: md.summary.authorities_total,
      grand_total: md.summary.grand_total,
      total_paid: md.summary.total_paid,
      total_remaining: md.summary.total_remaining,
      active_entities_count: activeEnts.length,
      paid_entities_count: paidEnts.length,
    };
  });

  return {
    scope: 'yearly',
    year: targetYear,
    entities,
    monthlyBreakdown,
    summary: annualSummary,
  };
}

app.get('/api/payment-dues', authenticate, requirePermission('payroll.view'), (req, res) => {
  res.json(buildPaymentDuesReport(req.query));
});

app.put('/api/payment-dues/record', authenticate, requirePermission('payroll.calculate'), (req, res) => {
  const { month, entity_key, override_amount, is_paid, paid_date, payment_reference, notes } = req.body || {};
  if (!month || !/^\d{4}-\d{2}$/.test(String(month))) {
    return res.status(400).json({ error: 'يرجى تحديد الشهر بصيغة YYYY-MM' });
  }
  const validKeys = new Set(PAYMENT_DUES_ENTITIES.map((e) => e.key));
  if (!validKeys.has(entity_key)) {
    return res.status(400).json({ error: 'جهة الدفع غير صالحة' });
  }

  const parsedOverride =
    override_amount === '' || override_amount === null || override_amount === undefined
      ? null
      : round2(Math.max(0, Number(override_amount || 0)));

  const paidFlag = is_paid ? 1 : 0;
  const effectivePaidDate = paidFlag ? (String(paid_date || '').trim() || new Date().toISOString().slice(0, 10)) : '';

  db.prepare(`
    INSERT INTO payment_dues_records (
      month, entity_key, override_amount, is_paid, paid_date, payment_reference, notes, updated_by, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
    ON CONFLICT(month, entity_key) DO UPDATE SET
      override_amount = excluded.override_amount,
      is_paid = excluded.is_paid,
      paid_date = excluded.paid_date,
      payment_reference = excluded.payment_reference,
      notes = excluded.notes,
      updated_by = excluded.updated_by,
      updated_at = datetime('now')
  `).run(
    month,
    entity_key,
    parsedOverride,
    paidFlag,
    effectivePaidDate,
    String(payment_reference || '').trim(),
    String(notes || '').trim(),
    req.user.id
  );

  res.json({ ok: true, data: computeMonthPaymentDues(month) });
});

app.get('/api/payment-dues/export', authenticate, requirePermission('payroll.view'), (req, res) => {
  const data = buildPaymentDuesReport(req.query);
  const wb = XLSX.utils.book_new();

  const entityRows = data.entities.map((e, idx) => ({
    'م': idx + 1,
    'الجهة المستحقة': e.title_ar,
    'المستفيد / الجهة': e.authority_ar,
    'التصنيف': e.category === 'employees' ? 'مستحقات الموظفين' : 'الجهات الأخرى',
    'المبلغ المستحق': e.amount,
    'النسبة %': `${e.share_pct}%`,
    'المبلغ المسدد': e.paid_amount,
    'المبلغ المتبقي': e.remaining_amount,
    'الحالة': data.scope === 'yearly'
      ? `${e.paid_months_count || 0} / ${e.active_months_count || 0} شهر`
      : (e.is_paid ? 'تم السداد' : 'مستحق الدفع'),
    ...(data.scope === 'monthly'
      ? { 'تاريخ السداد': e.paid_date || '', 'رقم المرجع / الإيصال': e.payment_reference || '', 'ملاحظات': e.notes || '' }
      : {}),
  }));

  entityRows.push({
    'م': '',
    'الجهة المستحقة': 'الإجمالي الكلي المستحق دفعه',
    'المستفيد / الجهة': '',
    'التصنيف': '',
    'المبلغ المستحق': data.summary.grand_total,
    'النسبة %': '100%',
    'المبلغ المسدد': data.summary.total_paid,
    'المبلغ المتبقي': data.summary.total_remaining,
    'الحالة': '',
    ...(data.scope === 'monthly' ? { 'تاريخ السداد': '', 'رقم المرجع / الإيصال': '', 'ملاحظات': '' } : {}),
  });

  const wsSummary = XLSX.utils.json_to_sheet(entityRows);
  wsSummary['!views'] = [{ rightToLeft: true }];
  XLSX.utils.book_append_sheet(
    wb,
    wsSummary,
    data.scope === 'yearly' ? `مستحقات_${data.year}` : `مستحقات_${data.month}`
  );

  if (data.scope === 'monthly' && Array.isArray(data.employeeRows) && data.employeeRows.length > 0) {
    const empSheetRows = data.employeeRows.map((r, idx) => ({
      'م': idx + 1,
      'كود الموظف': r.emp_code,
      'اسم الموظف': r.full_name,
      'القسم': r.department_name_ar || '',
      'التأمين': r.is_insured === 1 ? 'مؤمن عليه' : 'غير مؤمن',
      'صافي الراتب للموظف': r.net_salary,
      'تأمينات عمل 18.75%': r.employer_insurance_1875,
      'تأمينات موظف 11%': r.emp_insurance_11,
      'إجمالي التأمينات 29.75%': r.social_insurance_total,
      'الدمغة': r.stamp_duty,
      'النقابة': r.syndicate,
      'صندوق الزمالة 7%': r.fellowship_7,
      'إجمالي المستحق عن الموظف': r.total_dues,
      'طريقة الصرف': formatPaymentMethodAr(r.payment_method),
    }));
    const wsEmp = XLSX.utils.json_to_sheet(empSheetRows);
    wsEmp['!views'] = [{ rightToLeft: true }];
    XLSX.utils.book_append_sheet(wb, wsEmp, 'تفاصيل_الموظفين');
  }

  if (data.scope === 'yearly' && Array.isArray(data.monthlyBreakdown)) {
    const mRows = data.monthlyBreakdown.map((m) => ({
      'الشهر': m.month,
      'عدد الموظفين': m.employees_count,
      'صافي الرواتب (الموظفين)': m.employees_net,
      'تحويل بنكي (فيزا)': m.bank_transfer,
      'نقدي (كاش)': m.cash,
      'شيك': m.cheque || 0,
      'تأمينات عمل 18.75%': m.employer_1875,
      'تأمينات موظف 11%': m.emp_11,
      'إجمالي التأمينات 29.75%': m.social_insurance_total,
      'الدمغة': m.stamp_duty,
      'الضرائب': m.taxes,
      'النقابة': m.syndicate,
      'صندوق الزمالة 7%': m.fellowship,
      'إجمالي الجهات الأخرى': m.authorities_total,
      'الإجمالي الكلي المستحق': m.grand_total,
      'المسدد': m.total_paid,
      'المتبقي': m.total_remaining,
    }));
    mRows.push({
      'الشهر': `إجمالي عام ${data.year}`,
      'عدد الموظفين': data.summary.employees_count,
      'صافي الرواتب (الموظفين)': data.summary.employees_net,
      'تحويل بنكي (فيزا)': data.summary.bank_transfer,
      'نقدي (كاش)': data.summary.cash,
      'شيك': data.summary.cheque || 0,
      'تأمينات عمل 18.75%': data.summary.employer_1875,
      'تأمينات موظف 11%': data.summary.emp_11,
      'إجمالي التأمينات 29.75%': data.summary.social_insurance_total,
      'الدمغة': data.summary.stamp_duty,
      'الضرائب': data.summary.taxes,
      'النقابة': data.summary.syndicate,
      'صندوق الزمالة 7%': data.summary.fellowship,
      'إجمالي الجهات الأخرى': data.summary.authorities_total,
      'الإجمالي الكلي المستحق': data.summary.grand_total,
      'المسدد': data.summary.total_paid,
      'المتبقي': data.summary.total_remaining,
    });
    const wsMonths = XLSX.utils.json_to_sheet(mRows);
    wsMonths['!views'] = [{ rightToLeft: true }];
    XLSX.utils.book_append_sheet(wb, wsMonths, `التفصيل_الشهري_${data.year}`);
  }

  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx', compression: true });
  const fileName = data.scope === 'yearly' ? `payment_dues_${data.year}.xlsx` : `payment_dues_${data.month}.xlsx`;
  res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.send(buf);
});

// ======================== BANK SHEET (شيت البنك) ========================
const DEFAULT_BANK_SHEET_CONFIG = {
  corporateID: '05934030000083',
  defaultCreditorBank: 'BDC',
  defaultCreditorBankBranch: '',
  defaultRemittanceInformation: 'SALARY',
  defaultCategoryPurpose: 'CASH',
  defaultSettlementDate: '',
  bankCodeMode: 'uniform', // 'uniform' | 'auto_map'
  employeeIdMode: 'serial', // 'serial' | 'emp_code' | 'id'
  syncAccountToEmployee: true,
};

function getBankSheetConfig() {
  const saved = getSetting('bank_sheet', {});
  return { ...DEFAULT_BANK_SHEET_CONFIG, ...(saved || {}) };
}

function formatSettlementDateYYYYMMDD(rawDate, month) {
  const cleaned = String(rawDate || '').replace(/[^0-9]/g, '');
  if (/^\d{8}$/.test(cleaned)) return cleaned;
  const targetMonth = /^\d{4}-\d{2}$/.test(String(month || ''))
    ? String(month)
    : new Date().toISOString().slice(0, 7);
  return `${targetMonth.replace('-', '')}25`;
}

function mapBankNameToCode(bankName, fallbackCode = 'BDC') {
  const raw = String(bankName || '').trim();
  if (!raw) return fallbackCode;
  if (/^[A-Za-z]{2,6}$/.test(raw)) return raw.toUpperCase();
  const lower = raw.toLowerCase();
  if (lower.includes('قاهرة') || lower.includes('cairo') || lower.includes('bdc')) return 'BDC';
  if (lower.includes('مصر') || lower.includes('misr') || lower.includes('bmi')) return 'BMI';
  if (lower.includes('أهلي') || lower.includes('اهلي') || lower.includes('nbe')) return 'NBE';
  if (lower.includes('cib') || lower.includes('تجاري')) return 'CIB';
  if (lower.includes('qnb')) return 'QNB';
  if (lower.includes('hsbc')) return 'HSBC';
  if (lower.includes('اسكندرية') || lower.includes('إسكندرية') || lower.includes('alex')) return 'BOA';
  return fallbackCode;
}

function buildBankSheetData({ month, filter = 'all' } = {}) {
  const targetMonth = /^\d{4}-\d{2}$/.test(String(month || ''))
    ? String(month)
    : new Date().toISOString().slice(0, 7);
  const config = getBankSheetConfig();
  const run = db.prepare('SELECT id, status, working_days FROM payroll_runs WHERE month = ?').get(targetMonth);

  const payrollRows = db.prepare(`
    SELECT p.employee_id, p.net_salary, p.payment_method, p.bank_name as item_bank_name, p.iban_or_account as item_account,
           e.emp_code, e.full_name, e.job_title, e.is_insured, e.bank_name as emp_bank_name,
           e.iban_or_account as emp_account, e.payment_method as emp_payment_method,
           d.name_ar as department_name_ar
    FROM payroll_items p
    JOIN employees e ON e.id = p.employee_id
    LEFT JOIN departments d ON d.id = e.department_id
    WHERE p.month = ?
    ORDER BY e.id ASC
  `).all(targetMonth);

  const hasPayrollRun = Boolean(run) || payrollRows.length > 0;

  let baseSource = payrollRows;
  if (baseSource.length === 0) {
    baseSource = db.prepare(`
      SELECT e.id as employee_id,
             (COALESCE(e.base_salary, 0) + COALESCE(e.housing_allowance, 0) + COALESCE(e.transport_allowance, 0) + COALESCE(e.other_allowances, 0)) as net_salary,
             e.payment_method, e.bank_name as emp_bank_name, e.iban_or_account as emp_account,
             e.emp_code, e.full_name, e.job_title, e.is_insured,
             d.name_ar as department_name_ar
      FROM employees e
      LEFT JOIN departments d ON d.id = e.department_id
      WHERE e.status = 'active'
      ORDER BY e.id ASC
    `).all();
  }

  const overrides = db.prepare('SELECT * FROM bank_sheet_entries WHERE month = ?').all(targetMonth);
  const overrideMap = new Map(overrides.map((o) => [o.employee_id, o]));

  const defaultSettlement = formatSettlementDateYYYYMMDD(config.defaultSettlementDate, targetMonth);

  const filteredSource = baseSource.filter((r) => {
    const pm = r.payment_method || r.emp_payment_method || 'cash';
    if (filter === 'bank_transfer') return pm === 'bank_transfer';
    if (filter === 'cash') return pm === 'cash';
    if (filter === 'insured') return Number(r.is_insured || 0) === 1;
    if (filter === 'uninsured') return Number(r.is_insured || 0) === 0;
    return true;
  });

  let serialCounter = 0;
  const rows = filteredSource.map((r) => {
    const ov = overrideMap.get(r.employee_id);
    const included = ov ? Number(ov.included ?? 1) : 1;
    if (included === 1) serialCounter += 1;

    const autoBank = config.bankCodeMode === 'auto_map'
      ? mapBankNameToCode(r.item_bank_name || r.emp_bank_name, config.defaultCreditorBank)
      : config.defaultCreditorBank;
    const creditorBank = (ov && ov.creditor_bank) ? ov.creditor_bank : autoBank;
    const creditorBankBranch = (ov && ov.creditor_bank_branch !== undefined && ov.creditor_bank_branch !== '')
      ? ov.creditor_bank_branch
      : (config.defaultCreditorBankBranch || '');

    const rawAmount = ov && ov.transaction_amount !== null && ov.transaction_amount !== undefined
      ? Number(ov.transaction_amount)
      : Number(r.net_salary || 0);
    const transactionAmount = round2(rawAmount);

    const creditorAccountNumber = String(
      (ov && ov.creditor_account_number) ? ov.creditor_account_number : (r.item_account || r.emp_account || '')
    ).trim();

    let empIdVal = String(serialCounter || 1);
    if (config.employeeIdMode === 'emp_code') empIdVal = String(r.emp_code || r.employee_id);
    else if (config.employeeIdMode === 'id') empIdVal = String(r.employee_id);
    else if (included === 0) empIdVal = '-';

    const remittanceInformation = (ov && ov.remittance_information)
      ? ov.remittance_information
      : (config.defaultRemittanceInformation || 'SALARY');
    const categoryPurpose = (ov && ov.category_purpose)
      ? ov.category_purpose
      : (config.defaultCategoryPurpose || 'CASH');
    const settlementDate = (ov && ov.settlement_date)
      ? formatSettlementDateYYYYMMDD(ov.settlement_date, targetMonth)
      : defaultSettlement;

    return {
      employee_id: r.employee_id,
      emp_code: r.emp_code,
      job_title: r.job_title || '',
      department_name_ar: r.department_name_ar || '',
      is_insured: Number(r.is_insured || 0),
      payment_method: r.payment_method || r.emp_payment_method || 'cash',
      payroll_net_salary: round2(Number(r.net_salary || 0)),
      included,
      has_override: Boolean(ov),
      corporateID: String(config.corporateID || ''),
      CreditorBank: creditorBank,
      CreditorBankBranch: creditorBankBranch,
      TransactionAmount: transactionAmount,
      CreditorAccountNumber: creditorAccountNumber,
      EmployeeID: empIdVal,
      CreditorName: r.full_name,
      RemittanceInformation: remittanceInformation,
      CategoryPurpose: categoryPurpose,
      SettlementDate: settlementDate,
    };
  });

  const includedRows = rows.filter((r) => r.included === 1);
  const totalAmount = round2(includedRows.reduce((acc, r) => acc + Number(r.TransactionAmount || 0), 0));
  const missingAccountsCount = includedRows.filter((r) => !r.CreditorAccountNumber).length;

  return {
    month: targetMonth,
    filter,
    hasPayrollRun,
    runStatus: run?.status || '',
    config: {
      ...config,
      resolvedSettlementDate: defaultSettlement,
    },
    rows,
    summary: {
      total_employees: rows.length,
      included_count: includedRows.length,
      excluded_count: rows.length - includedRows.length,
      total_amount: totalAmount,
      missing_accounts_count: missingAccountsCount,
    },
  };
}

app.get('/api/bank-sheet', authenticate, requirePermission('payroll.view'), (req, res) => {
  res.json(buildBankSheetData({ month: req.query.month, filter: req.query.filter || 'all' }));
});

app.put('/api/bank-sheet/config', authenticate, requirePermission('payroll.calculate'), (req, res) => {
  const current = getBankSheetConfig();
  const b = req.body || {};
  const next = {
    corporateID: b.corporateID !== undefined ? String(b.corporateID).trim() : current.corporateID,
    defaultCreditorBank: b.defaultCreditorBank !== undefined ? String(b.defaultCreditorBank).trim() : current.defaultCreditorBank,
    defaultCreditorBankBranch: b.defaultCreditorBankBranch !== undefined ? String(b.defaultCreditorBankBranch).trim() : current.defaultCreditorBankBranch,
    defaultRemittanceInformation: b.defaultRemittanceInformation !== undefined ? String(b.defaultRemittanceInformation).trim() : current.defaultRemittanceInformation,
    defaultCategoryPurpose: b.defaultCategoryPurpose !== undefined ? String(b.defaultCategoryPurpose).trim() : current.defaultCategoryPurpose,
    defaultSettlementDate: b.defaultSettlementDate !== undefined ? String(b.defaultSettlementDate).trim() : current.defaultSettlementDate,
    bankCodeMode: b.bankCodeMode !== undefined ? String(b.bankCodeMode) : current.bankCodeMode,
    employeeIdMode: b.employeeIdMode !== undefined ? String(b.employeeIdMode) : current.employeeIdMode,
    syncAccountToEmployee: b.syncAccountToEmployee !== undefined ? Boolean(b.syncAccountToEmployee) : current.syncAccountToEmployee,
  };
  setSetting('bank_sheet', next);
  res.json({ ok: true, config: next });
});

app.put('/api/bank-sheet/entry', authenticate, requirePermission('payroll.calculate'), (req, res) => {
  const b = req.body || {};
  const month = String(b.month || '');
  const employeeId = Number(b.employee_id);
  if (!/^\d{4}-\d{2}$/.test(month) || !employeeId) {
    return res.status(400).json({ error: 'بيانات الشهر أو الموظف غير صالحة' });
  }

  const existing = db.prepare('SELECT * FROM bank_sheet_entries WHERE month = ? AND employee_id = ?').get(month, employeeId);
  const included = b.included !== undefined ? (b.included ? 1 : 0) : (existing ? existing.included : 1);
  const creditorBank = b.creditor_bank !== undefined ? String(b.creditor_bank).trim() : (existing?.creditor_bank || '');
  const creditorBranch = b.creditor_bank_branch !== undefined ? String(b.creditor_bank_branch).trim() : (existing?.creditor_bank_branch || '');
  const creditorAccount = b.creditor_account_number !== undefined ? String(b.creditor_account_number).trim() : (existing?.creditor_account_number || '');
  const txAmount = b.transaction_amount === '' || b.transaction_amount === null
    ? null
    : (b.transaction_amount !== undefined ? round2(Number(b.transaction_amount || 0)) : (existing?.transaction_amount ?? null));
  const remittance = b.remittance_information !== undefined ? String(b.remittance_information).trim() : (existing?.remittance_information || '');
  const categoryPurpose = b.category_purpose !== undefined ? String(b.category_purpose).trim() : (existing?.category_purpose || '');
  const settlementDate = b.settlement_date !== undefined ? String(b.settlement_date).trim() : (existing?.settlement_date || '');

  db.prepare(`
    INSERT INTO bank_sheet_entries (
      month, employee_id, included, creditor_bank, creditor_bank_branch,
      creditor_account_number, transaction_amount, remittance_information,
      category_purpose, settlement_date, updated_by, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
    ON CONFLICT(month, employee_id) DO UPDATE SET
      included = excluded.included,
      creditor_bank = excluded.creditor_bank,
      creditor_bank_branch = excluded.creditor_bank_branch,
      creditor_account_number = excluded.creditor_account_number,
      transaction_amount = excluded.transaction_amount,
      remittance_information = excluded.remittance_information,
      category_purpose = excluded.category_purpose,
      settlement_date = excluded.settlement_date,
      updated_by = excluded.updated_by,
      updated_at = datetime('now')
  `).run(
    month, employeeId, included, creditorBank, creditorBranch,
    creditorAccount, txAmount, remittance, categoryPurpose, settlementDate, req.user.id
  );

  const config = getBankSheetConfig();
  if (config.syncAccountToEmployee && b.creditor_account_number !== undefined) {
    db.prepare('UPDATE employees SET iban_or_account = ? WHERE id = ?').run(creditorAccount, employeeId);
    db.prepare('UPDATE payroll_items SET iban_or_account = ? WHERE month = ? AND employee_id = ?').run(creditorAccount, month, employeeId);
  }

  res.json(buildBankSheetData({ month, filter: b.filter || 'all' }));
});

app.post('/api/bank-sheet/bulk-toggle', authenticate, requirePermission('payroll.calculate'), (req, res) => {
  const b = req.body || {};
  const month = String(b.month || '');
  const employeeIds = Array.isArray(b.employee_ids) ? b.employee_ids.map(Number).filter(Boolean) : [];
  const included = b.included ? 1 : 0;
  if (!/^\d{4}-\d{2}$/.test(month)) {
    return res.status(400).json({ error: 'الشهر غير صالح' });
  }

  const upsert = db.prepare(`
    INSERT INTO bank_sheet_entries (month, employee_id, included, updated_by, updated_at)
    VALUES (?, ?, ?, ?, datetime('now'))
    ON CONFLICT(month, employee_id) DO UPDATE SET
      included = excluded.included,
      updated_by = excluded.updated_by,
      updated_at = datetime('now')
  `);
  for (const empId of employeeIds) {
    upsert.run(month, empId, included, req.user.id);
  }

  res.json(buildBankSheetData({ month, filter: b.filter || 'all' }));
});

app.get('/api/bank-sheet/export', authenticate, requirePermission('payroll.view'), (req, res) => {
  const data = buildBankSheetData({ month: req.query.month, filter: req.query.filter || 'all' });
  const exportRows = data.rows.filter((r) => r.included === 1);

  const headers = [
    'corporateID',
    'CreditorBank',
    'CreditorBankBranch',
    'TransactionAmount',
    'CreditorAccountNumber',
    'EmployeeID',
    'CreditorName',
    'RemittanceInformation',
    'CategoryPurpose',
    'SettlementDate',
  ];

  const aoa = [headers];
  exportRows.forEach((r, idx) => {
    const empIdCell = data.config.employeeIdMode === 'serial' ? (idx + 1) : r.EmployeeID;
    aoa.push([
      String(r.corporateID || ''),
      String(r.CreditorBank || ''),
      String(r.CreditorBankBranch || ''),
      Number(r.TransactionAmount || 0),
      String(r.CreditorAccountNumber || ''),
      empIdCell,
      String(r.CreditorName || ''),
      String(r.RemittanceInformation || 'SALARY'),
      String(r.CategoryPurpose || 'CASH'),
      String(r.SettlementDate || ''),
    ]);
  });

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  for (let rowIdx = 1; rowIdx < aoa.length; rowIdx++) {
    const rNum = rowIdx + 1;
    if (ws[`A${rNum}`]) ws[`A${rNum}`].t = 's'; // corporateID preserve leading 0
    if (ws[`D${rNum}`]) {
      ws[`D${rNum}`].t = 'n';
      ws[`D${rNum}`].z = '0.00'; // TransactionAmount 2 decimals (e.g. 6000.00)
    }
    if (ws[`E${rNum}`]) ws[`E${rNum}`].t = 's'; // CreditorAccountNumber preserve leading 0
    if (ws[`J${rNum}`]) ws[`J${rNum}`].t = 's'; // SettlementDate YYYYMMDD
  }

  ws['!autofilter'] = { ref: `A1:J${Math.max(1, aoa.length)}` };
  ws['!cols'] = [
    { wch: 17 }, // corporateID
    { wch: 14 }, // CreditorBank
    { wch: 19 }, // CreditorBankBranch
    { wch: 18 }, // TransactionAmount
    { wch: 23 }, // CreditorAccountNumber
    { wch: 12 }, // EmployeeID
    { wch: 34 }, // CreditorName
    { wch: 22 }, // RemittanceInformation
    { wch: 16 }, // CategoryPurpose
    { wch: 15 }, // SettlementDate
  ];
  ws['!views'] = [{ rightToLeft: false }];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'BankSheet');
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });

  res.setHeader('Content-Disposition', `attachment; filename="bank_sheet_${data.month}.xlsx"`);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.send(buf);
});

// ======================== LOANS (السلف) & PENALTIES (الجزاءات) ========================
function addMonthsToYm(ym, offset) {
  const [y, m] = String(ym).split('-').map(Number);
  const d = new Date(y, (m - 1) + offset, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function recalcLoanBalance(loanId) {
  const loan = db.prepare('SELECT * FROM employee_loans WHERE id = ?').get(loanId);
  if (!loan) return null;
  const insts = db.prepare('SELECT * FROM loan_installments WHERE loan_id = ?').all(loanId);
  const settled = round2(
    insts
      .filter((i) => i.status === 'deducted' || i.status === 'paid_cash' || i.status === 'waived')
      .reduce((s, i) => s + Number(i.amount || 0), 0)
  );
  const remaining = round2(Math.max(0, Number(loan.total_amount || 0) - settled));
  let nextStatus = loan.status;
  if (loan.status !== 'cancelled') {
    if (remaining <= 0 && insts.length > 0) nextStatus = 'completed';
    else if (loan.status === 'completed' && remaining > 0) nextStatus = 'active';
  }
  db.prepare("UPDATE employee_loans SET paid_amount = ?, remaining_amount = ?, status = ?, updated_at = datetime('now') WHERE id = ?")
    .run(settled, remaining, nextStatus, loanId);
  return db.prepare('SELECT * FROM employee_loans WHERE id = ?').get(loanId);
}

const PENALTY_TYPE_LABELS = {
  absence_penalty: { ar: 'جزاء غياب بدون إذن', en: 'Absence Penalty' },
  late_penalty: { ar: 'جزاء تأخير متكرر', en: 'Late Arrival Penalty' },
  behavior_penalty: { ar: 'جزاء سلوكي / إداري', en: 'Behavioral Penalty' },
  damage_penalty: { ar: 'جزاء إتلاف عهدة', en: 'Property Damage Penalty' },
  administrative_penalty: { ar: 'خصم جزائي إداري', en: 'Administrative Deduction' },
  other: { ar: 'جزاء أخرى', en: 'Other Penalty' },
};

function getEmployeeDailyRate(emp, month) {
  if (!emp) return 0;
  const days = getDaysForMonth(month || new Date().toISOString().slice(0, 7));
  if (emp.is_insured) {
    const profile = getEmployeeInsuranceProfile(emp.id) || {};
    const b = calculateInsuredSalaryBreakdown(emp, profile, days, 0);
    return days > 0 ? round2(b.orig_total / days) : 0;
  }
  const gross = Number(emp.base_salary || 0) + Number(emp.housing_allowance || 0) + Number(emp.transport_allowance || 0) + Number(emp.other_allowances || 0);
  return days > 0 ? round2(gross / days) : 0;
}

app.get('/api/loans', authenticate, requirePermission('payroll.view'), (req, res) => {
  const { employee_id = '', status = '', search = '', month = '' } = req.query;
  let sql = `
    SELECT l.*, e.emp_code, e.full_name, e.job_title, d.name_ar as department_name_ar, d.name_en as department_name_en
    FROM employee_loans l
    JOIN employees e ON e.id = l.employee_id
    LEFT JOIN departments d ON d.id = e.department_id
    WHERE 1=1
  `;
  const params = [];
  if (employee_id) { sql += ' AND l.employee_id = ?'; params.push(Number(employee_id)); }
  if (status) { sql += ' AND l.status = ?'; params.push(String(status)); }
  if (search && String(search).trim()) {
    const q = `%${String(search).trim()}%`;
    sql += ' AND (e.full_name LIKE ? OR e.emp_code LIKE ? OR l.loan_code LIKE ? OR l.reason LIKE ?)';
    params.push(q, q, q, q);
  }
  if (month) {
    sql += ' AND EXISTS (SELECT 1 FROM loan_installments li WHERE li.loan_id = l.id AND li.month = ?)';
    params.push(String(month));
  }
  sql += ' ORDER BY l.id DESC';

  const loans = db.prepare(sql).all(...params);
  const instStmt = db.prepare('SELECT * FROM loan_installments WHERE loan_id = ? ORDER BY installment_no ASC');
  const enriched = loans.map((l) => ({ ...l, installments: instStmt.all(l.id) }));

  const summary = {
    total_count: enriched.length,
    active_count: enriched.filter((l) => l.status === 'active').length,
    completed_count: enriched.filter((l) => l.status === 'completed').length,
    total_amount: round2(enriched.filter((l) => l.status !== 'cancelled').reduce((s, l) => s + Number(l.total_amount || 0), 0)),
    total_paid: round2(enriched.filter((l) => l.status !== 'cancelled').reduce((s, l) => s + Number(l.paid_amount || 0), 0)),
    total_remaining: round2(enriched.filter((l) => l.status !== 'cancelled').reduce((s, l) => s + Number(l.remaining_amount || 0), 0)),
  };

  res.json({ loans: enriched, summary });
});

app.post('/api/loans', authenticate, requirePermission('payroll.calculate'), (req, res) => {
  const b = req.body || {};
  const employeeId = Number(b.employee_id);
  const totalAmount = round2(Number(b.total_amount || 0));
  const installmentsCount = Math.max(1, Math.min(60, parseInt(b.installments_count || 1, 10)));
  const startMonth = String(b.start_month || new Date().toISOString().slice(0, 7)).trim();

  if (!employeeId || totalAmount <= 0 || !/^\d{4}-\d{2}$/.test(startMonth)) {
    return res.status(400).json({ error: 'يرجى تحديد الموظف ومبلغ السلفة وشهر بداية الخصم بشكل صحيح' });
  }
  const emp = db.prepare('SELECT id FROM employees WHERE id = ?').get(employeeId);
  if (!emp) return res.status(404).json({ error: 'الموظف غير موجود' });

  const baseInst = round2(totalAmount / installmentsCount);
  const maxId = db.prepare('SELECT COALESCE(MAX(id), 0) as m FROM employee_loans').get().m;
  const loanCode = `LN-${1001 + maxId}`;

  db.exec('BEGIN');
  try {
    const r = db.prepare(`
      INSERT INTO employee_loans (
        loan_code, employee_id, total_amount, installments_count, monthly_installment,
        start_month, paid_amount, remaining_amount, reason, status, approved_by, notes
      ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, 'active', ?, ?)
    `).run(
      loanCode,
      employeeId,
      totalAmount,
      installmentsCount,
      baseInst,
      startMonth,
      totalAmount,
      String(b.reason || '').trim(),
      req.user.id,
      String(b.notes || '').trim()
    );
    const loanId = Number(r.lastInsertRowid);

    const insInst = db.prepare(`
      INSERT INTO loan_installments (loan_id, employee_id, month, installment_no, amount, status)
      VALUES (?, ?, ?, ?, ?, 'pending')
    `);
    let allocated = 0;
    for (let i = 1; i <= installmentsCount; i++) {
      const amt = i === installmentsCount ? round2(totalAmount - allocated) : baseInst;
      allocated = round2(allocated + amt);
      insInst.run(loanId, employeeId, addMonthsToYm(startMonth, i - 1), i, amt);
    }

    db.exec('COMMIT');
    const created = db.prepare('SELECT * FROM employee_loans WHERE id = ?').get(loanId);
    res.status(201).json({
      ...created,
      installments: db.prepare('SELECT * FROM loan_installments WHERE loan_id = ? ORDER BY installment_no ASC').all(loanId),
    });
  } catch (err) {
    db.exec('ROLLBACK');
    res.status(400).json({ error: err.message });
  }
});

app.patch('/api/loans/:id', authenticate, requirePermission('payroll.calculate'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM employee_loans WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'السلفة غير موجودة' });

  const b = req.body || {};
  const nextStatus = b.status && ['active', 'paused', 'cancelled', 'completed'].includes(b.status) ? b.status : existing.status;
  db.prepare("UPDATE employee_loans SET status = ?, reason = ?, notes = ?, updated_at = datetime('now') WHERE id = ?").run(
    nextStatus,
    b.reason !== undefined ? String(b.reason).trim() : existing.reason,
    b.notes !== undefined ? String(b.notes).trim() : existing.notes,
    id
  );
  if (nextStatus === 'cancelled') {
    db.prepare("UPDATE loan_installments SET status = 'waived' WHERE loan_id = ? AND status = 'pending'").run(id);
  }
  res.json(recalcLoanBalance(id));
});

app.patch('/api/loans/installments/:id', authenticate, requirePermission('payroll.calculate'), (req, res) => {
  const id = Number(req.params.id);
  const inst = db.prepare('SELECT * FROM loan_installments WHERE id = ?').get(id);
  if (!inst) return res.status(404).json({ error: 'القسط غير موجود' });

  const { status, paid_date, notes } = req.body || {};
  if (status && !['pending', 'deducted', 'paid_cash', 'waived'].includes(status)) {
    return res.status(400).json({ error: 'حالة القسط غير صالحة' });
  }
  const nextStatus = status || inst.status;
  const effectivePaidDate =
    nextStatus === 'pending'
      ? ''
      : (String(paid_date || '').trim() || inst.paid_date || new Date().toISOString().slice(0, 10));

  db.prepare('UPDATE loan_installments SET status = ?, paid_date = ?, notes = ? WHERE id = ?').run(
    nextStatus,
    effectivePaidDate,
    notes !== undefined ? String(notes).trim() : inst.notes,
    id
  );
  const updatedLoan = recalcLoanBalance(inst.loan_id);
  res.json({ ok: true, loan: updatedLoan });
});

app.delete('/api/loans/:id', authenticate, requirePermission('payroll.calculate'), (req, res) => {
  const id = Number(req.params.id);
  const deductedCount = db.prepare("SELECT COUNT(*) as c FROM loan_installments WHERE loan_id = ? AND status = 'deducted'").get(id).c;
  if (deductedCount > 0) {
    return res.status(400).json({ error: 'لا يمكن حذف سلفة تم خصم أقساط منها في الرواتب؛ يمكنك إيقافها أو إلغاؤها' });
  }
  db.prepare('DELETE FROM employee_loans WHERE id = ?').run(id);
  res.json({ ok: true });
});

function buildLoansReport({ scope = 'monthly', month = '', year = '', department_id = '', status = '', search = '' } = {}) {
  const targetMonth = /^\d{4}-\d{2}$/.test(String(month || '')) ? String(month) : new Date().toISOString().slice(0, 7);
  const targetYear = /^\d{4}$/.test(String(year || '')) ? String(year) : targetMonth.slice(0, 4);

  let sql = `
    SELECT li.*, l.loan_code, l.total_amount as loan_total_amount, l.installments_count, l.start_month,
           l.paid_amount as loan_paid_amount, l.remaining_amount as loan_remaining_amount,
           l.reason as loan_reason, l.status as loan_status,
           e.emp_code, e.full_name, e.job_title, d.name_ar as department_name_ar, d.name_en as department_name_en
    FROM loan_installments li
    JOIN employee_loans l ON l.id = li.loan_id
    JOIN employees e ON e.id = li.employee_id
    LEFT JOIN departments d ON d.id = e.department_id
    WHERE l.status != 'cancelled'
  `;
  const params = [];
  if (scope === 'yearly') {
    sql += ' AND li.month LIKE ?';
    params.push(`${targetYear}-%`);
  } else {
    sql += ' AND li.month = ?';
    params.push(targetMonth);
  }
  if (department_id) { sql += ' AND e.department_id = ?'; params.push(Number(department_id)); }
  if (status) { sql += ' AND li.status = ?'; params.push(String(status)); }
  if (search && String(search).trim()) {
    const q = `%${String(search).trim()}%`;
    sql += ' AND (e.full_name LIKE ? OR e.emp_code LIKE ? OR l.loan_code LIKE ? OR l.reason LIKE ?)';
    params.push(q, q, q, q);
  }
  sql += ' ORDER BY li.month ASC, e.emp_code ASC, li.installment_no ASC';

  const rows = db.prepare(sql).all(...params);
  const summary = {
    installments_count: rows.length,
    employees_count: new Set(rows.map((r) => r.employee_id)).size,
    loans_count: new Set(rows.map((r) => r.loan_id)).size,
    total_due: round2(rows.reduce((s, r) => s + Number(r.amount || 0), 0)),
    total_deducted: round2(rows.filter((r) => r.status === 'deducted' || r.status === 'paid_cash').reduce((s, r) => s + Number(r.amount || 0), 0)),
    total_pending: round2(rows.filter((r) => r.status === 'pending').reduce((s, r) => s + Number(r.amount || 0), 0)),
    total_waived: round2(rows.filter((r) => r.status === 'waived').reduce((s, r) => s + Number(r.amount || 0), 0)),
  };

  return { scope, month: targetMonth, year: targetYear, rows, summary };
}

app.get('/api/loans/reports', authenticate, requirePermission('payroll.view'), (req, res) => {
  res.json(buildLoansReport(req.query));
});

app.get('/api/loans/reports/export', authenticate, requirePermission('payroll.view'), (req, res) => {
  const data = buildLoansReport(req.query);
  const statusAr = { pending: 'مستحق للخصم', deducted: 'تم الخصم بالراتب', paid_cash: 'مسدد نقداً', waived: 'معفى' };
  const sheetRows = data.rows.map((r, idx) => ({
    'م': idx + 1,
    'رقم السلفة': r.loan_code,
    'كود الموظف': r.emp_code,
    'اسم الموظف': r.full_name,
    'القسم': r.department_name_ar || '',
    'شهر القسط': r.month,
    'رقم القسط': `${r.installment_no} / ${r.installments_count}`,
    'قيمة القسط': r.amount,
    'إجمالي السلفة': r.loan_total_amount,
    'المتبقي من السلفة': r.loan_remaining_amount,
    'الحالة': statusAr[r.status] || r.status,
    'السبب': r.loan_reason || '',
  }));
  if (sheetRows.length > 0) {
    sheetRows.push({
      'م': '',
      'رقم السلفة': 'الإجمالي',
      'كود الموظف': '',
      'اسم الموظف': `${data.summary.employees_count} موظف`,
      'القسم': '',
      'شهر القسط': data.scope === 'yearly' ? data.year : data.month,
      'رقم القسط': '',
      'قيمة القسط': data.summary.total_due,
      'إجمالي السلفة': '',
      'المتبقي من السلفة': '',
      'الحالة': `مسدد: ${data.summary.total_deducted} | معلق: ${data.summary.total_pending}`,
      'السبب': '',
    });
  }
  const ws = XLSX.utils.json_to_sheet(sheetRows.length ? sheetRows : [{ 'تنبيه': 'لا توجد بيانات سلف لهذه الفترة' }]);
  ws['!views'] = [{ rightToLeft: true }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'تقرير_السلف');
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx', compression: true });
  const fileName = data.scope === 'yearly' ? `loans_report_${data.year}.xlsx` : `loans_report_${data.month}.xlsx`;
  res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.send(buf);
});

app.get('/api/penalties', authenticate, requirePermission('payroll.view'), (req, res) => {
  const { scope = 'monthly', month = '', year = '', employee_id = '', department_id = '', penalty_type = '', status = '', search = '' } = req.query;
  const targetMonth = /^\d{4}-\d{2}$/.test(String(month || '')) ? String(month) : '';
  const targetYear = /^\d{4}$/.test(String(year || '')) ? String(year) : '';

  let sql = `
    SELECT p.*, e.emp_code, e.full_name, e.job_title, e.is_insured,
           d.name_ar as department_name_ar, d.name_en as department_name_en
    FROM employee_penalties p
    JOIN employees e ON e.id = p.employee_id
    LEFT JOIN departments d ON d.id = e.department_id
    WHERE 1=1
  `;
  const params = [];
  if (scope === 'yearly' && targetYear) {
    sql += ' AND p.month LIKE ?';
    params.push(`${targetYear}-%`);
  } else if (targetMonth) {
    sql += ' AND p.month = ?';
    params.push(targetMonth);
  }
  if (employee_id) { sql += ' AND p.employee_id = ?'; params.push(Number(employee_id)); }
  if (department_id) { sql += ' AND e.department_id = ?'; params.push(Number(department_id)); }
  if (penalty_type) { sql += ' AND p.penalty_type = ?'; params.push(String(penalty_type)); }
  if (status) { sql += ' AND p.status = ?'; params.push(String(status)); }
  if (search && String(search).trim()) {
    const q = `%${String(search).trim()}%`;
    sql += ' AND (e.full_name LIKE ? OR e.emp_code LIKE ? OR p.penalty_code LIKE ? OR p.reason LIKE ?)';
    params.push(q, q, q, q);
  }
  sql += ' ORDER BY p.penalty_date DESC, p.id DESC';

  const rows = db.prepare(sql).all(...params).map((r) => ({
    ...r,
    penalty_type_ar: PENALTY_TYPE_LABELS[r.penalty_type]?.ar || r.penalty_type,
    penalty_type_en: PENALTY_TYPE_LABELS[r.penalty_type]?.en || r.penalty_type,
  }));

  const activeRows = rows.filter((r) => r.status !== 'cancelled');
  const summary = {
    total_count: rows.length,
    approved_count: rows.filter((r) => r.status === 'approved' || r.status === 'deducted').length,
    pending_count: rows.filter((r) => r.status === 'pending').length,
    employees_count: new Set(activeRows.map((r) => r.employee_id)).size,
    total_days: round2(activeRows.reduce((s, r) => s + Number(r.days_count || 0), 0)),
    total_amount: round2(activeRows.reduce((s, r) => s + Number(r.amount || 0), 0)),
    deducted_amount: round2(rows.filter((r) => r.status === 'deducted').reduce((s, r) => s + Number(r.amount || 0), 0)),
    approved_amount: round2(rows.filter((r) => r.status === 'approved').reduce((s, r) => s + Number(r.amount || 0), 0)),
  };

  res.json({ rows, summary });
});

app.post('/api/penalties', authenticate, requirePermission('payroll.calculate'), (req, res) => {
  const b = req.body || {};
  const employeeId = Number(b.employee_id);
  const penaltyDate = String(b.penalty_date || new Date().toISOString().slice(0, 10)).trim();
  const month = /^\d{4}-\d{2}$/.test(String(b.month || '')) ? String(b.month) : penaltyDate.slice(0, 7);
  if (!employeeId || !/^\d{4}-\d{2}$/.test(month)) {
    return res.status(400).json({ error: 'يرجى تحديد الموظف وتاريخ الجزاء بشكل صحيح' });
  }
  const emp = db.prepare('SELECT * FROM employees WHERE id = ?').get(employeeId);
  if (!emp) return res.status(404).json({ error: 'الموظف غير موجود' });

  const deductionMode = b.deduction_mode === 'fixed' ? 'fixed' : 'days';
  const daysCount = deductionMode === 'days' ? round2(Math.max(0, Number(b.days_count || 0))) : 0;
  let amount = round2(Math.max(0, Number(b.amount || 0)));
  if (deductionMode === 'days' && daysCount > 0 && (!b.amount || Number(b.amount) <= 0)) {
    amount = round2(daysCount * getEmployeeDailyRate(emp, month));
  }
  if (amount <= 0 && daysCount <= 0) {
    return res.status(400).json({ error: 'يرجى تحديد عدد أيام الجزاء أو قيمة الخصم' });
  }

  const penaltyType = PENALTY_TYPE_LABELS[b.penalty_type] ? b.penalty_type : 'administrative_penalty';
  const status = ['approved', 'pending'].includes(b.status) ? b.status : 'approved';
  const maxId = db.prepare('SELECT COALESCE(MAX(id), 0) as m FROM employee_penalties').get().m;
  const penaltyCode = `PN-${1001 + maxId}`;

  const r = db.prepare(`
    INSERT INTO employee_penalties (
      penalty_code, employee_id, month, penalty_date, penalty_type,
      deduction_mode, days_count, amount, reason, status, approved_by, notes
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    penaltyCode,
    employeeId,
    month,
    penaltyDate,
    penaltyType,
    deductionMode,
    daysCount,
    amount,
    String(b.reason || '').trim(),
    status,
    status === 'approved' ? req.user.id : null,
    String(b.notes || '').trim()
  );
  res.status(201).json(db.prepare('SELECT * FROM employee_penalties WHERE id = ?').get(Number(r.lastInsertRowid)));
});

app.patch('/api/penalties/:id', authenticate, requirePermission('payroll.calculate'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM employee_penalties WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'الجزاء غير موجود' });
  if (existing.status === 'deducted') {
    return res.status(400).json({ error: 'لا يمكن تعديل جزاء تم خصمه وإقفاله في مسير رواتب' });
  }

  const b = req.body || {};
  const nextStatus = b.status && ['pending', 'approved', 'cancelled'].includes(b.status) ? b.status : existing.status;
  db.prepare(`
    UPDATE employee_penalties SET
      status = ?,
      amount = ?,
      days_count = ?,
      reason = ?,
      notes = ?,
      approved_by = CASE WHEN ? = 'approved' THEN COALESCE(approved_by, ?) ELSE approved_by END,
      updated_at = datetime('now')
    WHERE id = ?
  `).run(
    nextStatus,
    b.amount !== undefined ? round2(Math.max(0, Number(b.amount))) : existing.amount,
    b.days_count !== undefined ? round2(Math.max(0, Number(b.days_count))) : existing.days_count,
    b.reason !== undefined ? String(b.reason).trim() : existing.reason,
    b.notes !== undefined ? String(b.notes).trim() : existing.notes,
    nextStatus,
    req.user.id,
    id
  );
  res.json(db.prepare('SELECT * FROM employee_penalties WHERE id = ?').get(id));
});

app.delete('/api/penalties/:id', authenticate, requirePermission('payroll.calculate'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM employee_penalties WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'الجزاء غير موجود' });
  if (existing.status === 'deducted') {
    return res.status(400).json({ error: 'لا يمكن حذف جزاء تم خصمه بالرواتب' });
  }
  db.prepare('DELETE FROM employee_penalties WHERE id = ?').run(id);
  res.json({ ok: true });
});

app.get('/api/penalties/reports/export', authenticate, requirePermission('payroll.view'), (req, res) => {
  const { scope = 'monthly', month = '', year = '', department_id = '', penalty_type = '', status = '', search = '' } = req.query;
  const targetMonth = /^\d{4}-\d{2}$/.test(String(month || '')) ? String(month) : new Date().toISOString().slice(0, 7);
  const targetYear = /^\d{4}$/.test(String(year || '')) ? String(year) : targetMonth.slice(0, 4);

  let sql = `
    SELECT p.*, e.emp_code, e.full_name, d.name_ar as department_name_ar
    FROM employee_penalties p
    JOIN employees e ON e.id = p.employee_id
    LEFT JOIN departments d ON d.id = e.department_id
    WHERE 1=1
  `;
  const params = [];
  if (scope === 'yearly') { sql += ' AND p.month LIKE ?'; params.push(`${targetYear}-%`); }
  else { sql += ' AND p.month = ?'; params.push(targetMonth); }
  if (department_id) { sql += ' AND e.department_id = ?'; params.push(Number(department_id)); }
  if (penalty_type) { sql += ' AND p.penalty_type = ?'; params.push(String(penalty_type)); }
  if (status) { sql += ' AND p.status = ?'; params.push(String(status)); }
  if (search && String(search).trim()) {
    const q = `%${String(search).trim()}%`;
    sql += ' AND (e.full_name LIKE ? OR e.emp_code LIKE ? OR p.penalty_code LIKE ? OR p.reason LIKE ?)';
    params.push(q, q, q, q);
  }
  sql += ' ORDER BY p.penalty_date DESC, p.id DESC';
  const rows = db.prepare(sql).all(...params);

  const statusAr = { pending: 'قيد المراجعة', approved: 'معتمد للخصم', deducted: 'تم الخصم بالراتب', cancelled: 'ملغى' };
  const sheetRows = rows.map((r, idx) => ({
    'م': idx + 1,
    'رقم الجزاء': r.penalty_code,
    'كود الموظف': r.emp_code,
    'اسم الموظف': r.full_name,
    'القسم': r.department_name_ar || '',
    'التاريخ': r.penalty_date,
    'الشهر': r.month,
    'نوع الجزاء': PENALTY_TYPE_LABELS[r.penalty_type]?.ar || r.penalty_type,
    'أيام الجزاء': r.days_count || 0,
    'قيمة الخصم': r.amount,
    'الحالة': statusAr[r.status] || r.status,
    'السبب': r.reason || '',
  }));
  const activeRows = rows.filter((r) => r.status !== 'cancelled');
  if (sheetRows.length > 0) {
    sheetRows.push({
      'م': '',
      'رقم الجزاء': 'الإجمالي',
      'كود الموظف': '',
      'اسم الموظف': '',
      'القسم': '',
      'التاريخ': '',
      'الشهر': scope === 'yearly' ? targetYear : targetMonth,
      'نوع الجزاء': '',
      'أيام الجزاء': round2(activeRows.reduce((s, r) => s + Number(r.days_count || 0), 0)),
      'قيمة الخصم': round2(activeRows.reduce((s, r) => s + Number(r.amount || 0), 0)),
      'الحالة': '',
      'السبب': '',
    });
  }
  const ws = XLSX.utils.json_to_sheet(sheetRows.length ? sheetRows : [{ 'تنبيه': 'لا توجد جزاءات لهذه الفترة' }]);
  ws['!views'] = [{ rightToLeft: true }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'تقرير_الجزاءات');
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx', compression: true });
  const fileName = scope === 'yearly' ? `penalties_report_${targetYear}.xlsx` : `penalties_report_${targetMonth}.xlsx`;
  res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.send(buf);
});

// ======================== USERS & RBAC ========================
app.get('/api/users/roles-presets', authenticate, (_req, res) => {
  res.json({ allPermissions: ALL_PERMISSIONS, rolePresets: ROLE_PRESETS });
});

app.get('/api/users', authenticate, requirePermission('users.manage'), (_req, res) => {
  const rows = db.prepare('SELECT id, username, full_name, email, role, permissions, is_active, last_login, created_at FROM users ORDER BY id ASC').all();
  res.json(
    rows.map((u) => {
      let perms = [];
      try { perms = JSON.parse(u.permissions || '[]'); } catch {}
      return { ...u, permissions: perms };
    })
  );
});

app.post('/api/users', authenticate, requirePermission('users.manage'), (req, res) => {
  const { username, full_name, email, password, role, permissions, is_active } = req.body || {};
  if (!username || !full_name || !password) {
    return res.status(400).json({ error: 'اسم المستخدم والاسم الكامل وكلمة المرور حقول مطلوبة' });
  }
  const finalRole = role || 'viewer';
  const finalPerms = Array.isArray(permissions) ? permissions : (ROLE_PRESETS[finalRole] || ROLE_PRESETS.viewer);
  const hash = bcrypt.hashSync(password, 10);
  try {
    const r = db.prepare(
      'INSERT INTO users (username, full_name, email, password_hash, role, permissions, is_active) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(username.trim(), full_name.trim(), email || '', hash, finalRole, JSON.stringify(finalPerms), is_active === false ? 0 : 1);
    res.status(201).json({ id: Number(r.lastInsertRowid), username, full_name, email, role: finalRole, permissions: finalPerms });
  } catch (err) {
    res.status(400).json({ error: err.message.includes('UNIQUE') ? 'اسم المستخدم مسجل مسبقاً' : err.message });
  }
});

app.put('/api/users/:id', authenticate, requirePermission('users.manage'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'User not found' });

  const { full_name, email, password, role, permissions, is_active } = req.body || {};
  const newHash = password ? bcrypt.hashSync(password, 10) : existing.password_hash;
  const newRole = role ?? existing.role;
  const newPerms = Array.isArray(permissions) ? JSON.stringify(permissions) : existing.permissions;

  db.prepare(
    'UPDATE users SET full_name = ?, email = ?, password_hash = ?, role = ?, permissions = ?, is_active = ? WHERE id = ?'
  ).run(
    full_name ?? existing.full_name,
    email ?? existing.email,
    newHash,
    newRole,
    newPerms,
    is_active !== undefined ? (is_active ? 1 : 0) : existing.is_active,
    id
  );
  res.json({ ok: true });
});

app.delete('/api/users/:id', authenticate, requirePermission('users.manage'), (req, res) => {
  const id = Number(req.params.id);
  if (id === req.user.id) return res.status(400).json({ error: 'لا يمكن حذف المستخدم المسجل دخول حالياً' });
  db.prepare('DELETE FROM users WHERE id = ?').run(id);
  res.json({ ok: true });
});

// ======================== SETTINGS ========================
app.get('/api/settings', authenticate, requirePermission('settings.manage'), (_req, res) => {
  res.json({
    company: getSetting('company', {}),
    smtp: getSetting('smtp', {}),
    whatsapp: getSetting('whatsapp', {}),
  });
});

app.put('/api/settings/:key', authenticate, requirePermission('settings.manage'), (req, res) => {
  const { key } = req.params;
  if (!['company', 'smtp', 'whatsapp'].includes(key)) {
    return res.status(400).json({ error: 'Invalid settings key' });
  }
  setSetting(key, req.body || {});
  res.json({ ok: true, data: getSetting(key, {}) });
});

app.post('/api/settings/smtp/test', authenticate, requirePermission('settings.manage'), async (req, res) => {
  const { to_email, smtp } = req.body || {};
  if (smtp && typeof smtp === 'object') {
    setSetting('smtp', smtp);
  }
  const activeSmtp = smtp || getSetting('smtp', {});
  const result = await sendEmailToEmployee({
    toEmail: to_email || activeSmtp.user || req.user.email || 'test@example.com',
    subject: 'اختبار ربط البريد الإلكتروني - نظام الموارد البشرية',
    message: 'تم اختبار اتصال SMTP بنجاح من نظام إدارة الموارد البشرية.',
    sentBy: req.user.id,
    smtpOverride: activeSmtp,
  });
  res.json(result);
});

// ======================== WHATSAPP WEB QR LINK ========================
app.get('/api/whatsapp-web/status', authenticate, (_req, res) => {
  res.json(getWhatsAppStatus());
});

app.post('/api/whatsapp-web/connect', authenticate, async (_req, res) => {
  const status = await connectWhatsAppWeb();
  res.json(status);
});

app.post('/api/whatsapp-web/logout', authenticate, async (_req, res) => {
  const status = await disconnectWhatsAppWeb();
  res.json(status);
});

app.get('/api/payroll/settlements', authenticate, requirePermission('payroll.view'), (req, res) => {
  res.json(buildReportData({ ...req.query, type: 'settlements', scope: req.query.scope || 'all' }));
});

// ======================== GLOBAL SEARCH ========================
app.get('/api/search', authenticate, (req, res) => {
  const q = String(req.query.q || '').trim();
  if (!q) {
    return res.json({ employees: [], attendance: [], permissions: [], payroll: [], settlements: [], communications: [] });
  }
  const like = `%${q}%`;

  const employees = db.prepare(`
    SELECT e.*, d.name_ar as department_name_ar, d.name_en as department_name_en
    FROM employees e
    LEFT JOIN departments d ON d.id = e.department_id
    WHERE e.full_name LIKE ? OR e.full_name_en LIKE ? OR e.emp_code LIKE ? OR e.biometric_id LIKE ?
       OR e.national_id LIKE ? OR e.phone LIKE ? OR e.email LIKE ? OR e.job_title LIKE ?
       OR e.qualification_name LIKE ? OR e.qualification_institution LIKE ?
       OR e.work_experience LIKE ? OR e.training_courses LIKE ?
    ORDER BY e.id DESC LIMIT 30
  `).all(like, like, like, like, like, like, like, like, like, like, like, like)
    .map(({ portal_password_hash: _hidden, ...safeEmp }) => safeEmp);

  const attendance = db.prepare(`
    SELECT a.id, a.date, a.check_in, a.check_out, a.status, a.late_minutes, a.source,
           e.emp_code, e.full_name, e.biometric_id
    FROM attendance_logs a
    JOIN employees e ON e.id = a.employee_id
    WHERE e.full_name LIKE ? OR e.emp_code LIKE ? OR e.biometric_id LIKE ? OR a.date LIKE ? OR a.status LIKE ?
    ORDER BY a.date DESC LIMIT 25
  `).all(like, like, like, like, like);

  const permissions = db.prepare(`
    SELECT p.id, p.type, p.date, p.hours, p.status, p.reason, e.emp_code, e.full_name
    FROM leave_permissions p
    JOIN employees e ON e.id = p.employee_id
    WHERE e.full_name LIKE ? OR e.emp_code LIKE ? OR p.type LIKE ? OR p.reason LIKE ? OR p.date LIKE ?
    ORDER BY p.date DESC LIMIT 25
  `).all(like, like, like, like, like);

  const payroll = db.prepare(`
    SELECT p.id, p.month, p.net_salary, p.payment_method, p.bank_name, p.status, p.has_settlement, p.settlement_days, p.settlement_deduction, e.emp_code, e.full_name
    FROM payroll_items p
    JOIN employees e ON e.id = p.employee_id
    WHERE e.full_name LIKE ? OR e.emp_code LIKE ? OR p.month LIKE ? OR p.bank_name LIKE ?
    ORDER BY p.month DESC LIMIT 25
  `).all(like, like, like, like);

  const settlements = db.prepare(`
    SELECT p.id, p.month, p.has_settlement, p.settlement_days, p.settlement_deduction, p.settlement_reason,
           p.gross_salary, p.net_salary, e.id as employee_id, e.emp_code, e.full_name, e.hire_date, e.is_insured,
           d.name_ar as department_name_ar, r.working_days as run_working_days
    FROM payroll_items p
    JOIN employees e ON e.id = p.employee_id
    LEFT JOIN departments d ON d.id = e.department_id
    LEFT JOIN payroll_runs r ON r.id = p.run_id
    WHERE p.has_settlement = 1
      AND (e.full_name LIKE ? OR e.emp_code LIKE ? OR e.hire_date LIKE ? OR p.month LIKE ? OR d.name_ar LIKE ? OR p.settlement_reason LIKE ?)
    ORDER BY p.month DESC, e.emp_code ASC LIMIT 50
  `).all(like, like, like, like, like, like).map((r) => ({
    ...r,
    working_days: r.run_working_days || getDaysForMonth(r.month),
  }));

  const communications = db.prepare(`
    SELECT id, channel, recipient_name, recipient_address, subject, message, status, created_at
    FROM communication_logs
    WHERE recipient_name LIKE ? OR recipient_address LIKE ? OR subject LIKE ? OR message LIKE ?
    ORDER BY id DESC LIMIT 25
  `).all(like, like, like, like);

  res.json({ employees, attendance, permissions, payroll, settlements, communications });
});

// ======================== REPORTS ========================
function buildReportData({ type = 'employees', month = '', year = '', scope = 'month', department_id = '', payment_method = '', status = '', is_insured = '', q = '' }) {
  if (type === 'employees') {
    let sql = `
      SELECT e.emp_code, e.biometric_id, e.full_name, e.national_id, e.phone, e.email,
             d.name_ar as department_name_ar, d.name_en as department_name_en,
             e.job_title, e.marital_status, e.qualification_name, e.graduation_year, e.qualification_institution,
             e.base_salary, (e.housing_allowance + e.transport_allowance + e.other_allowances) as allowances,
             e.payment_method, e.bank_name, e.status, e.hire_date
      FROM employees e
      LEFT JOIN departments d ON d.id = e.department_id
      WHERE 1=1
    `;
    const params = [];
    if (department_id) { sql += ' AND e.department_id = ?'; params.push(Number(department_id)); }
    if (payment_method) { sql += ' AND e.payment_method = ?'; params.push(payment_method); }
    if (status) { sql += ' AND e.status = ?'; params.push(status); }
    sql += ' ORDER BY e.emp_code ASC';
    const rows = db.prepare(sql).all(...params);
    return {
      rows,
      summary: {
        total: rows.length,
        active: rows.filter((r) => r.status === 'active').length,
        bank: rows.filter((r) => r.payment_method === 'bank_transfer').length,
        cash: rows.filter((r) => r.payment_method === 'cash').length,
        cheque: rows.filter((r) => r.payment_method === 'cheque').length,
      },
    };
  }

  if (type === 'attendance') {
    const targetMonth = month || new Date().toISOString().slice(0, 7);
    let sql = `
      SELECT e.emp_code, e.biometric_id, e.full_name, d.name_ar as department_name_ar,
             SUM(CASE WHEN a.status IN ('present', 'late') THEN 1 ELSE 0 END) as present_days,
             SUM(CASE WHEN a.status = 'absent' THEN 1 ELSE 0 END) as absent_days,
             SUM(CASE WHEN a.status = 'late' THEN 1 ELSE 0 END) as late_days,
             COALESCE(SUM(a.late_minutes), 0) as late_minutes,
             COALESCE(SUM(a.overtime_minutes), 0) as overtime_minutes
      FROM employees e
      LEFT JOIN departments d ON d.id = e.department_id
      LEFT JOIN attendance_logs a ON a.employee_id = e.id AND a.date LIKE ?
      WHERE 1=1
    `;
    const params = [`${targetMonth}-%`];
    if (department_id) { sql += ' AND e.department_id = ?'; params.push(Number(department_id)); }
    sql += ' GROUP BY e.id ORDER BY e.emp_code ASC';
    const rows = db.prepare(sql).all(...params);
    return {
      rows,
      summary: {
        employees: rows.length,
        present_days: rows.reduce((s, r) => s + Number(r.present_days || 0), 0),
        absent_days: rows.reduce((s, r) => s + Number(r.absent_days || 0), 0),
        late_minutes: rows.reduce((s, r) => s + Number(r.late_minutes || 0), 0),
      },
    };
  }

  if (type === 'permissions') {
    const targetMonth = month || new Date().toISOString().slice(0, 7);
    let sql = `
      SELECT p.id, e.emp_code, e.full_name, d.name_ar as department_name_ar,
             p.type, p.date, p.from_time, p.to_time, p.hours, p.is_paid, p.status, p.reason
      FROM leave_permissions p
      JOIN employees e ON e.id = p.employee_id
      LEFT JOIN departments d ON d.id = e.department_id
      WHERE p.date LIKE ?
    `;
    const params = [`${targetMonth}-%`];
    if (department_id) { sql += ' AND e.department_id = ?'; params.push(Number(department_id)); }
    if (status) { sql += ' AND p.status = ?'; params.push(status); }
    sql += ' ORDER BY p.date DESC, p.id DESC';
    const rows = db.prepare(sql).all(...params);
    return {
      rows,
      summary: {
        total: rows.length,
        approved: rows.filter((r) => r.status === 'approved').length,
        pending: rows.filter((r) => r.status === 'pending').length,
        rejected: rows.filter((r) => r.status === 'rejected').length,
      },
    };
  }

  if (type === 'payroll') {
    const targetMonth = month || new Date().toISOString().slice(0, 7);
    let sql = `
      SELECT e.emp_code, e.full_name, d.name_ar as department_name_ar,
             p.month, p.base_salary, p.allowances, p.overtime_amount, p.bonuses,
             p.present_days, p.absent_days, p.unpaid_leave_days, p.unpaid_leave_deduction,
             p.settlement_days, p.settlement_deduction, p.insurance_deduction,
             (p.absence_deduction + COALESCE(p.unpaid_leave_deduction, 0) + COALESCE(p.settlement_deduction, 0) + COALESCE(p.insurance_deduction, 0) + p.permission_deduction + p.late_deduction + p.other_deductions) as total_deductions,
             p.gross_salary, p.net_salary, p.payment_method, p.bank_name, p.status
      FROM payroll_items p
      JOIN employees e ON e.id = p.employee_id
      LEFT JOIN departments d ON d.id = e.department_id
      WHERE p.month = ?
    `;
    const params = [targetMonth];
    if (department_id) { sql += ' AND e.department_id = ?'; params.push(Number(department_id)); }
    if (payment_method) { sql += ' AND p.payment_method = ?'; params.push(payment_method); }
    sql += ' ORDER BY e.emp_code ASC';
    const rows = db.prepare(sql).all(...params);
    return {
      rows,
      summary: {
        count: rows.length,
        total_gross: Math.round(rows.reduce((s, r) => s + Number(r.gross_salary || 0), 0) * 100) / 100,
        total_deductions: Math.round(rows.reduce((s, r) => s + Number(r.total_deductions || 0), 0) * 100) / 100,
        total_net: Math.round(rows.reduce((s, r) => s + Number(r.net_salary || 0), 0) * 100) / 100,
      },
    };
  }

  if (type === 'settlements') {
    const targetMonth = month || new Date().toISOString().slice(0, 7);
    const targetYear = String(year || targetMonth.slice(0, 4));
    let sql = `
      SELECT p.id, p.month, p.employee_id, e.emp_code, e.full_name, d.name_ar as department_name_ar,
             e.is_insured, e.hire_date, r.working_days as run_working_days,
             p.settlement_days, p.settlement_deduction, p.gross_salary, p.net_salary, p.settlement_reason
      FROM payroll_items p
      JOIN employees e ON e.id = p.employee_id
      LEFT JOIN departments d ON d.id = e.department_id
      LEFT JOIN payroll_runs r ON r.id = p.run_id
      WHERE p.has_settlement = 1
    `;
    const params = [];
    if (scope === 'month' && targetMonth) {
      sql += ' AND p.month = ?';
      params.push(targetMonth);
    } else if (scope === 'year' && targetYear) {
      sql += ' AND p.month LIKE ?';
      params.push(`${targetYear}-%`);
    }
    if (department_id) { sql += ' AND e.department_id = ?'; params.push(Number(department_id)); }
    if (is_insured === '1' || is_insured === '0') { sql += ' AND e.is_insured = ?'; params.push(Number(is_insured)); }
    if (q && String(q).trim()) {
      const likeQ = `%${String(q).trim()}%`;
      sql += ' AND (e.full_name LIKE ? OR e.emp_code LIKE ? OR e.hire_date LIKE ? OR p.month LIKE ? OR d.name_ar LIKE ? OR p.settlement_reason LIKE ?)';
      params.push(likeQ, likeQ, likeQ, likeQ, likeQ, likeQ);
    }
    sql += ' ORDER BY p.month DESC, e.emp_code ASC';
    const rows = db.prepare(sql).all(...params).map((r) => ({
      ...r,
      working_days: r.run_working_days || getDaysForMonth(r.month),
    }));
    return {
      rows,
      summary: {
        count: rows.length,
        insured_count: rows.filter((r) => Number(r.is_insured) === 1).length,
        uninsured_count: rows.filter((r) => Number(r.is_insured) !== 1).length,
        total_settlement_days: round2(rows.reduce((s, r) => s + Number(r.settlement_days || 0), 0)),
        total_settlement_deduction: round2(rows.reduce((s, r) => s + Number(r.settlement_deduction || 0), 0)),
      },
    };
  }

  // communications
  const rows = db.prepare(`
    SELECT id, channel, recipient_name, recipient_address, subject, delivery_mode, status, error_message, created_at
    FROM communication_logs
    ORDER BY id DESC LIMIT 200
  `).all();
  return {
    rows,
    summary: {
      total: rows.length,
      sent: rows.filter((r) => r.status === 'sent' || r.status === 'opened_link').length,
      failed: rows.filter((r) => r.status === 'failed').length,
      whatsapp: rows.filter((r) => r.channel === 'whatsapp').length,
      email: rows.filter((r) => r.channel === 'email').length,
    },
  };
}

app.get('/api/reports', authenticate, (req, res) => {
  res.json(buildReportData(req.query));
});

app.get('/api/reports/export', authenticate, (req, res) => {
  const type = String(req.query.type || 'employees');
  const { rows } = buildReportData(req.query);
  const sheetData = type === 'settlements'
    ? rows.map((r, idx) => ({
        'م': idx + 1,
        'كود الموظف': r.emp_code,
        'اسم الموظف': r.full_name,
        'القسم': r.department_name_ar || '',
        'التأمين': Number(r.is_insured) === 1 ? 'مؤمن عليه' : 'غير مؤمن عليه',
        'تاريخ التعيين': r.hire_date || '',
        'شهر القبض': r.month,
        'أيام الشهر': r.working_days,
        'أيام التسوية': r.settlement_days,
        'قيمة التسوية': r.settlement_deduction,
        'إجمالي الراتب': r.gross_salary,
        'صافي الراتب': r.net_salary,
        'بيان التسوية': r.settlement_reason || '',
      }))
    : rows;
  const ws = XLSX.utils.json_to_sheet(sheetData.length ? sheetData : [{ message: 'No data' }]);
  ws['!views'] = [{ rightToLeft: true }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, `Report_${type}`);
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  res.setHeader('Content-Disposition', `attachment; filename="hr_report_${type}.xlsx"`);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.send(buf);
});

// ======================== OPERATIONS ARCHIVE & ERROR LOGS ========================
app.get('/api/system-logs/operations', authenticate, requirePermission('audit.view'), (req, res) => {
  const { module = '', op_type = '', search = '', limit = '250' } = req.query;
  let sql = 'SELECT * FROM operations_logs WHERE 1=1';
  const params = [];
  if (module) {
    sql += ' AND module = ?';
    params.push(String(module));
  }
  if (op_type === 'create') {
    sql += " AND (action LIKE 'create_%' OR action IN ('manual_attendance', 'upload_attendance_excel', 'submit_job_application', 'hire_applicant'))";
  } else if (op_type === 'update') {
    sql += " AND (action LIKE 'update_%' OR action IN ('review_application', 'reset_portal_password'))";
  } else if (op_type === 'delete') {
    sql += " AND action LIKE 'delete_%'";
  } else if (op_type === 'auth') {
    sql += " AND action = 'user_login'";
  } else if (op_type === 'other') {
    sql += " AND action NOT LIKE 'create_%' AND action NOT LIKE 'update_%' AND action NOT LIKE 'delete_%' AND action NOT IN ('manual_attendance', 'upload_attendance_excel', 'submit_job_application', 'hire_applicant', 'review_application', 'reset_portal_password', 'user_login')";
  }
  if (search) {
    const q = `%${String(search).trim()}%`;
    sql += ' AND (summary LIKE ? OR actor_name LIKE ? OR actor_username LIKE ? OR action LIKE ? OR entity_id LIKE ?)';
    params.push(q, q, q, q, q);
  }
  sql += ' ORDER BY id DESC LIMIT ?';
  params.push(Math.min(Math.max(Number(limit) || 250, 1), 1000));
  res.json(db.prepare(sql).all(...params));
});

app.get('/api/system-logs/errors', authenticate, requirePermission('audit.view'), (req, res) => {
  const { severity = '', source = '', search = '', limit = '250' } = req.query;
  let sql = 'SELECT * FROM error_logs WHERE 1=1';
  const params = [];
  if (severity) {
    sql += ' AND severity = ?';
    params.push(String(severity));
  }
  if (source) {
    sql += ' AND source = ?';
    params.push(String(source));
  }
  if (search) {
    const q = `%${String(search).trim()}%`;
    sql += ' AND (message LIKE ? OR path LIKE ? OR actor_name LIKE ? OR source LIKE ? OR context_json LIKE ?)';
    params.push(q, q, q, q, q);
  }
  sql += ' ORDER BY id DESC LIMIT ?';
  params.push(Math.min(Math.max(Number(limit) || 250, 1), 1000));
  res.json(db.prepare(sql).all(...params));
});

app.delete('/api/system-logs/errors', authenticate, requirePermission('audit.view'), (req, res) => {
  const id = req.query.id ? Number(req.query.id) : null;
  if (id) {
    db.prepare('DELETE FROM error_logs WHERE id = ?').run(id);
  } else {
    db.prepare('DELETE FROM error_logs').run();
  }
  res.json({ ok: true });
});

app.get('/api/system-logs/export', authenticate, requirePermission('audit.view'), (req, res) => {
  const kind = req.query.kind === 'errors' ? 'errors' : 'operations';
  const rows =
    kind === 'errors'
      ? db.prepare('SELECT id as "المعرف", created_at as "التوقيت", severity as "الخطورة", source as "المصدر", method as "الطريقة", path as "المسار", actor_name as "المستخدم", message as "رسالة الخطأ" FROM error_logs ORDER BY id DESC LIMIT 1000').all()
      : db.prepare('SELECT id as "المعرف", created_at as "التوقيت", actor_name as "المنفذ", actor_username as "اسم المستخدم", module as "القسم", action as "الإجراء", entity_id as "رقم السجل", summary as "ملخص العملية", ip_address as "IP" FROM operations_logs ORDER BY id DESC LIMIT 1000').all();
  const ws = XLSX.utils.json_to_sheet(rows.length ? rows : [{ message: 'No logs' }]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, kind === 'errors' ? 'Error_Logs' : 'Operations_Archive');
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx', compression: true });
  res.setHeader('Content-Disposition', `attachment; filename="system_${kind}_logs.xlsx"`);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.send(buf);
});

// ======================== RECRUITMENT & PUBLIC JOBS PORTAL ========================
app.get('/api/public/jobs', (_req, res) => {
  const company = getSetting('company', { name_ar: 'HR Pro Suite', name_en: 'HR Pro Suite' });
  const jobs = db.prepare(`
    SELECT j.id, j.code, j.title, j.department_id, j.employment_type, j.location, j.vacancies,
           j.salary_range, j.experience_required, j.qualification_required, j.description,
           j.requirements, j.deadline, j.status, j.created_at,
           d.name_ar as department_name_ar, d.name_en as department_name_en
    FROM job_postings j
    LEFT JOIN departments d ON d.id = j.department_id
    WHERE j.status = 'open'
    ORDER BY j.id DESC
  `).all();
  res.json({ company, jobs });
});

app.get('/api/public/jobs/track', (req, res) => {
  const code = String(req.query.code || '').trim().toUpperCase();
  const phone = String(req.query.phone || '').trim();
  if (!code || !phone) {
    return res.status(400).json({ error: 'يرجى إدخال كود الطلب ورقم الهاتف' });
  }
  const appRow = db.prepare(`
    SELECT a.id, a.applicant_code, a.full_name, a.status, a.interview_date, a.review_notes, a.created_at,
           j.title as job_title, j.code as job_code, d.name_ar as department_name_ar
    FROM job_applications a
    JOIN job_postings j ON j.id = a.job_id
    LEFT JOIN departments d ON d.id = j.department_id
    WHERE UPPER(a.applicant_code) = ? AND a.phone = ?
  `).get(code, phone);
  if (!appRow) {
    return res.status(404).json({ error: 'لم يتم العثور على طلب مطابق لهذا الكود ورقم الهاتف' });
  }
  res.json(appRow);
});

app.post('/api/public/jobs/:id/apply', cvUpload.single('cv'), (req, res) => {
  const jobId = Number(req.params.id);
  const job = db.prepare('SELECT * FROM job_postings WHERE id = ?').get(jobId);
  if (!job) return res.status(404).json({ error: 'الوظيفة غير موجودة' });
  if (job.status !== 'open') {
    return res.status(400).json({ error: 'عذراً، تم إغلاق التقديم على هذه الوظيفة' });
  }

  const b = req.body || {};
  const fullName = String(b.full_name || '').trim();
  const phone = String(b.phone || '').trim();
  if (!fullName || !phone) {
    return res.status(400).json({ error: 'الاسم الكامل ورقم الهاتف مطلوبان' });
  }
  if (!req.file || !req.file.buffer || req.file.buffer.length === 0) {
    return res.status(400).json({ error: 'يرجى إرفاق السيرة الذاتية (CV) لإتمام التقديم' });
  }

  const nationalId = String(b.national_id || '').trim();
  const parsedNid = parseEgyptianNationalId(nationalId);
  const maxId = db.prepare('SELECT COALESCE(MAX(id), 0) as m FROM job_applications').get().m;
  const applicantCode = `APP-${1001 + maxId}`;

  const r = db.prepare(`
    INSERT INTO job_applications (
      job_id, applicant_code, full_name, national_id, birth_date, gender,
      phone, whatsapp_number, email, address, qualification_name, qualification_institution,
      graduation_year, years_of_experience, experience_summary, training_courses,
      expected_salary, cover_letter, cv_filename, cv_mime, cv_data, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')
  `).run(
    jobId,
    applicantCode,
    fullName,
    nationalId,
    b.birth_date || parsedNid.birth_date || '',
    b.gender || parsedNid.gender || 'male',
    phone,
    String(b.whatsapp_number || phone).trim(),
    String(b.email || '').trim(),
    String(b.address || '').trim(),
    String(b.qualification_name || '').trim(),
    String(b.qualification_institution || '').trim(),
    String(b.graduation_year || '').trim(),
    Number(b.years_of_experience || 0),
    String(b.experience_summary || '').trim(),
    String(b.training_courses || '').trim(),
    String(b.expected_salary || '').trim(),
    String(b.cover_letter || '').trim(),
    req.file?.originalname || '',
    req.file?.mimetype || '',
    req.file?.buffer || null
  );

  const appId = Number(r.lastInsertRowid);
  createAndBroadcastNotification({
    type: 'job_application',
    title: `طلب توظيف جديد: ${job.title}`,
    message: `تقدّم ${fullName} (${phone}) على وظيفة "${job.title}" — كود الطلب: ${applicantCode}`,
    employee_id: null,
    reference_id: appId,
  });

  res.status(201).json({
    ok: true,
    id: appId,
    applicant_code: applicantCode,
    message: `تم إرسال طلبك بنجاح! كود متابعة الطلب: ${applicantCode}`,
  });
});

app.get('/api/jobs', authenticate, requirePermission('recruitment.view'), (_req, res) => {
  const rows = db.prepare(`
    SELECT j.*, d.name_ar as department_name_ar, d.name_en as department_name_en,
           COUNT(a.id) as total_applicants,
           SUM(CASE WHEN a.status IN ('pending', 'shortlisted') THEN 1 ELSE 0 END) as pending_count,
           SUM(CASE WHEN a.status = 'accepted' THEN 1 ELSE 0 END) as accepted_count,
           SUM(CASE WHEN a.status = 'rejected' THEN 1 ELSE 0 END) as rejected_count
    FROM job_postings j
    LEFT JOIN departments d ON d.id = j.department_id
    LEFT JOIN job_applications a ON a.job_id = j.id
    GROUP BY j.id
    ORDER BY j.id DESC
  `).all();
  res.json(rows);
});

app.post('/api/jobs', authenticate, requirePermission('recruitment.manage'), (req, res) => {
  const b = req.body || {};
  const title = String(b.title || '').trim();
  if (!title) return res.status(400).json({ error: 'المسمى الوظيفي للإعلان مطلوب' });
  const maxId = db.prepare('SELECT COALESCE(MAX(id), 0) as m FROM job_postings').get().m;
  const code = String(b.code || `JOB-${101 + maxId}`).trim();
  try {
    const r = db.prepare(`
      INSERT INTO job_postings (
        code, title, department_id, employment_type, location, vacancies, salary_range,
        experience_required, qualification_required, description, requirements, deadline, status, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      code,
      title,
      b.department_id ? Number(b.department_id) : null,
      b.employment_type || 'full_time',
      b.location || '',
      Math.max(1, Number(b.vacancies || 1)),
      b.salary_range || '',
      b.experience_required || '',
      b.qualification_required || '',
      b.description || '',
      b.requirements || '',
      b.deadline || '',
      ['open', 'closed', 'archived'].includes(b.status) ? b.status : 'open',
      req.user.id
    );
    res.status(201).json(db.prepare('SELECT * FROM job_postings WHERE id = ?').get(Number(r.lastInsertRowid)));
  } catch (err) {
    res.status(400).json({ error: err.message.includes('UNIQUE') ? 'كود الوظيفة مسجل مسبقاً' : err.message });
  }
});

app.put('/api/jobs/:id', authenticate, requirePermission('recruitment.manage'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM job_postings WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'إعلان الوظيفة غير موجود' });
  const b = req.body || {};
  const title = String(b.title ?? existing.title).trim();
  if (!title) return res.status(400).json({ error: 'المسمى الوظيفي مطلوب' });

  db.prepare(`
    UPDATE job_postings SET
      code = ?, title = ?, department_id = ?, employment_type = ?, location = ?, vacancies = ?,
      salary_range = ?, experience_required = ?, qualification_required = ?,
      description = ?, requirements = ?, deadline = ?, status = ?, updated_at = datetime('now')
    WHERE id = ?
  `).run(
    b.code ?? existing.code,
    title,
    b.department_id !== undefined ? (b.department_id ? Number(b.department_id) : null) : existing.department_id,
    b.employment_type ?? existing.employment_type,
    b.location ?? existing.location,
    Math.max(1, Number(b.vacancies ?? existing.vacancies)),
    b.salary_range ?? existing.salary_range,
    b.experience_required ?? existing.experience_required,
    b.qualification_required ?? existing.qualification_required,
    b.description ?? existing.description,
    b.requirements ?? existing.requirements,
    b.deadline ?? existing.deadline,
    ['open', 'closed', 'archived'].includes(b.status) ? b.status : existing.status,
    id
  );
  res.json(db.prepare('SELECT * FROM job_postings WHERE id = ?').get(id));
});

app.delete('/api/jobs/:id', authenticate, requirePermission('recruitment.manage'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM job_postings WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'إعلان الوظيفة غير موجود' });
  db.prepare('DELETE FROM job_postings WHERE id = ?').run(id);
  res.json({ ok: true });
});

app.get('/api/jobs/applications', authenticate, requirePermission('recruitment.view'), (req, res) => {
  const { job_id = '', status = '', search = '' } = req.query;
  let sql = `
    SELECT a.id, a.job_id, a.applicant_code, a.full_name, a.national_id, a.birth_date, a.gender,
           a.phone, a.whatsapp_number, a.email, a.address, a.qualification_name,
           a.qualification_institution, a.graduation_year, a.years_of_experience,
           a.experience_summary, a.training_courses, a.expected_salary, a.cover_letter,
           a.cv_filename, a.cv_mime, CASE WHEN a.cv_data IS NOT NULL THEN 1 ELSE 0 END as has_cv,
           a.status, a.review_notes, a.interview_date, a.reviewed_by, a.reviewed_at,
           a.hired_employee_id, a.created_at,
           j.title as job_title, j.code as job_code, j.department_id,
           d.name_ar as department_name_ar, d.name_en as department_name_en,
           u.full_name as reviewed_by_name
    FROM job_applications a
    JOIN job_postings j ON j.id = a.job_id
    LEFT JOIN departments d ON d.id = j.department_id
    LEFT JOIN users u ON u.id = a.reviewed_by
    WHERE 1=1
  `;
  const params = [];
  if (job_id) {
    sql += ' AND a.job_id = ?';
    params.push(Number(job_id));
  }
  if (status) {
    if (status === 'applicants') {
      sql += " AND a.status IN ('pending', 'shortlisted')";
    } else {
      sql += ' AND a.status = ?';
      params.push(String(status));
    }
  }
  if (search) {
    const q = `%${String(search).trim()}%`;
    sql += ' AND (a.full_name LIKE ? OR a.applicant_code LIKE ? OR a.phone LIKE ? OR a.national_id LIKE ? OR a.qualification_name LIKE ? OR j.title LIKE ?)';
    params.push(q, q, q, q, q, q);
  }
  sql += ' ORDER BY a.id DESC';
  res.json(db.prepare(sql).all(...params));
});

app.get('/api/jobs/applications/:id/cv', authenticate, requirePermission('recruitment.view'), (req, res) => {
  const appRow = db.prepare('SELECT cv_filename, cv_mime, cv_data FROM job_applications WHERE id = ?').get(Number(req.params.id));
  if (!appRow || !appRow.cv_data) {
    return res.status(404).json({ error: 'لا يوجد ملف سيرة ذاتية مرفق' });
  }
  res.setHeader('Content-Type', appRow.cv_mime || 'application/octet-stream');
  const safeFile = encodeURIComponent(appRow.cv_filename || 'cv.pdf');
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${safeFile}`);
  res.send(Buffer.from(appRow.cv_data));
});

app.patch('/api/jobs/applications/:id/status', authenticate, requirePermission('recruitment.manage'), async (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare(`
    SELECT a.*, j.title as job_title, j.location as job_location
    FROM job_applications a
    JOIN job_postings j ON j.id = a.job_id
    WHERE a.id = ?
  `).get(id);
  if (!existing) return res.status(404).json({ error: 'طلب التقديم غير موجود' });
  const { status, review_notes, interview_date } = req.body || {};
  if (!['pending', 'shortlisted', 'accepted', 'rejected'].includes(status)) {
    return res.status(400).json({ error: 'حالة الطلب غير صالحة' });
  }
  const nextNotes = review_notes !== undefined ? String(review_notes) : existing.review_notes;
  const nextInterviewDate = interview_date !== undefined ? String(interview_date) : existing.interview_date;

  db.prepare(`
    UPDATE job_applications SET
      status = ?, review_notes = ?, interview_date = ?, reviewed_by = ?, reviewed_at = datetime('now')
    WHERE id = ?
  `).run(
    status,
    nextNotes,
    nextInterviewDate,
    req.user.id,
    id
  );

  let autoWhatsApp = null;
  if (status === 'shortlisted') {
    const targetPhone = existing.whatsapp_number || existing.phone;
    if (targetPhone) {
      const company = getSetting('company', { name_ar: 'الشركة' });
      let formattedInterview = '';
      if (nextInterviewDate) {
        const m = nextInterviewDate.match(/^(\d{4})-(\d{2})-(\d{2})(?:\s+(\d{1,2}):(\d{2}))?/);
        if (m) {
          const weekdaysAr = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
          const dObj = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
          const dayPrefix = !Number.isNaN(dObj.getTime()) ? `يوم ${weekdaysAr[dObj.getDay()]}، ` : '';
          const datePart = `${m[1]}-${m[2]}-${m[3]}`;
          if (m[4] !== undefined) {
            const h24 = Number(m[4]);
            const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
            formattedInterview = `${dayPrefix}التاريخ ${datePart} الساعة ${h12}:${m[5]} ${h24 >= 12 ? 'مساءً' : 'صباحاً'}`;
          } else {
            formattedInterview = `${dayPrefix}التاريخ ${datePart}`;
          }
        } else {
          formattedInterview = nextInterviewDate;
        }
      }
      const dateLine = formattedInterview
        ? `موعد المقابلة: ${formattedInterview}`
        : 'سيتم التواصل معك قريباً لتأكيد موعد المقابلة';
      const locLine = existing.job_location ? `\nمقر المقابلة: ${existing.job_location}` : '';
      const notesLine = nextNotes ? `\nملاحظات إضافية: ${nextNotes}` : '';
      const msg = `مرحباً ${existing.full_name}،\nيسعدنا إبلاغك بترشيحك للمقابلة الشخصية لوظيفة "${existing.job_title}" في ${company.name_ar || 'الشركة'} (كود الطلب: ${existing.applicant_code}).\n${dateLine}${locLine}${notesLine}\nمع أطيب التمنيات بالتوفيق — إدارة الموارد البشرية.`;

      const waCfg = getSetting('whatsapp', { mode: 'wa_me', default_country_code: '20' });
      const waLinked = getWhatsAppStatus().status === 'connected';
      const hasAutomatedTransport = waLinked || waCfg.mode === 'cloud_api' || waCfg.mode === 'webhook';

      if (hasAutomatedTransport) {
        try {
          autoWhatsApp = await sendWhatsAppToEmployee({
            employee: { full_name: existing.full_name, whatsapp_number: existing.whatsapp_number, phone: existing.phone },
            phone: targetPhone,
            message: msg,
            modeOverride: waLinked ? 'whatsapp_web' : waCfg.mode,
            sentBy: req.user.id,
          });
          if (!autoWhatsApp.ok) {
            logSystemError({
              source: 'whatsapp',
              severity: 'error',
              req,
              message: autoWhatsApp.error || 'فشل إرسال رسالة واتساب موعد المقابلة',
              context: { application_id: id, phone: targetPhone },
            });
          }
        } catch (err) {
          autoWhatsApp = { ok: false, error: err.message };
          logSystemError({
            source: 'whatsapp',
            severity: 'error',
            req,
            message: err.message,
            context: { application_id: id, phone: targetPhone },
          });
        }
      } else {
        autoWhatsApp = await sendWhatsAppToEmployee({
          employee: { full_name: existing.full_name, whatsapp_number: existing.whatsapp_number, phone: existing.phone },
          phone: targetPhone,
          message: msg,
          modeOverride: 'wa_me',
          sentBy: req.user.id,
        });
      }
    }
  }

  res.json({ ok: true, autoWhatsApp });
});

app.post('/api/jobs/applications/:id/convert-to-employee', authenticate, requirePermission('employees.manage'), (req, res) => {
  const id = Number(req.params.id);
  const appRow = db.prepare(`
    SELECT a.*, j.title as job_title, j.department_id, j.employment_type
    FROM job_applications a
    JOIN job_postings j ON j.id = a.job_id
    WHERE a.id = ?
  `).get(id);
  if (!appRow) return res.status(404).json({ error: 'طلب التقديم غير موجود' });
  if (appRow.hired_employee_id) {
    return res.status(400).json({ error: 'تم تعيين هذا المتقدم كموظف بالنظام مسبقاً' });
  }

  const b = req.body || {};
  const maxEmpId = db.prepare('SELECT COALESCE(MAX(id), 0) as m FROM employees').get().m;
  const empCode = String(b.emp_code || `EMP-${1001 + maxEmpId}`).trim();
  const bioId = String(b.biometric_id || (101 + maxEmpId)).trim();
  const hireDate = String(b.hire_date || new Date().toISOString().slice(0, 10));
  const baseSalary = Number(b.base_salary || 8000);

  try {
    const r = db.prepare(`
      INSERT INTO employees (
        emp_code, biometric_id, full_name, full_name_en, national_id,
        birth_date, gender, address, nationality, religion,
        phone, whatsapp_number, email, department_id, job_title,
        hire_date, employment_type, status, base_salary,
        qualification_name, graduation_year, qualification_institution,
        work_experience, training_courses, notes
      ) VALUES (?, ?, ?, '', ?, ?, ?, ?, 'مصري', 'مسلم', ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?, ?, ?)
    `).run(
      empCode,
      bioId,
      appRow.full_name,
      appRow.national_id || '',
      appRow.birth_date || '',
      appRow.gender || 'male',
      appRow.address || '',
      appRow.phone,
      appRow.whatsapp_number || appRow.phone,
      appRow.email || '',
      appRow.department_id || null,
      appRow.job_title || '',
      hireDate,
      appRow.employment_type || 'full_time',
      baseSalary,
      appRow.qualification_name || '',
      appRow.graduation_year || '',
      appRow.qualification_institution || '',
      appRow.experience_summary || '',
      appRow.training_courses || '',
      `تم التعيين من بوابة الوظائف (${appRow.applicant_code})`
    );
    const newEmpId = Number(r.lastInsertRowid);
    db.prepare("UPDATE job_applications SET hired_employee_id = ?, status = 'accepted' WHERE id = ?").run(newEmpId, id);
    res.status(201).json({ ok: true, employee_id: newEmpId, emp_code: empCode, biometric_id: bioId });
  } catch (err) {
    res.status(400).json({ error: err.message.includes('UNIQUE') ? 'كود الموظف أو رقم البصمة مسجل مسبقاً' : err.message });
  }
});

app.delete('/api/jobs/applications/:id', authenticate, requirePermission('recruitment.manage'), (req, res) => {
  db.prepare('DELETE FROM job_applications WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

// Express global error handler -> writes to error_logs
app.use((err, req, res, _next) => {
  logSystemError({
    source: 'express',
    severity: 'critical',
    req,
    message: err?.message || 'Unhandled server error',
    stack: err?.stack || '',
    context: { code: err?.code || '' },
  });
  if (err?.code === 'LIMIT_FILE_SIZE') {
    return res.status(400).json({ error: 'حجم الملف المرفق يتجاوز الحد المسموح' });
  }
  return res.status(500).json({ error: err?.message || 'حدث خطأ غير متوقع في الخادم' });
});

// Serve built frontend if available
const distDir = path.resolve(__dirname, '../../client/dist');
// --- Performance Evaluations ---
app.get('/api/performance', authenticate, requirePermission('employees.view'), (req, res) => {
  const period = String(req.query.period || '').trim();
  const where = period ? 'WHERE p.period = ?' : '';
  const params = period ? [period] : [];
  const rows = db.prepare(`
    SELECT p.*, e.full_name, e.emp_code, d.name_ar as department_name
    FROM performance_evaluations p
    JOIN employees e ON e.id = p.employee_id
    LEFT JOIN departments d ON d.id = e.department_id
    ${where}
    ORDER BY p.period DESC, p.id DESC
  `).all(...params);
  res.json(rows);
});

app.post('/api/performance', authenticate, requirePermission('employees.view'), (req, res) => {
  const b = req.body || {};
  const empId = Number(b.employee_id);
  const period = String(b.period || '').trim();
  if (!empId || !period) return res.status(400).json({ error: 'Employee and period are required' });
  const c = Math.min(100, Math.max(0, Number(b.commitment_score || 0)));
  const q = Math.min(100, Math.max(0, Number(b.quality_score || 0)));
  const t = Math.min(100, Math.max(0, Number(b.teamwork_score || 0)));
  const p = Math.min(100, Math.max(0, Number(b.productivity_score || 0)));
  const total = Math.round(((c + q + t + p) / 4) * 100) / 100;
  const rating = total >= 90 ? 'ممتاز' : total >= 80 ? 'جيد جداً' : total >= 70 ? 'جيد' : total >= 60 ? 'مقبول' : 'ضعيف';
  const info = db.prepare(`
    INSERT INTO performance_evaluations
      (employee_id, period, commitment_score, quality_score, teamwork_score, productivity_score, total_score, rating, notes, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(empId, period, c, q, t, p, total, rating, String(b.notes || ''), req.user.id);
  const created = db.prepare(`
    SELECT p.*, e.full_name, e.emp_code, d.name_ar as department_name
    FROM performance_evaluations p
    JOIN employees e ON e.id = p.employee_id
    LEFT JOIN departments d ON d.id = e.department_id
    WHERE p.id = ?
  `).get(info.lastInsertRowid);
  res.status(201).json(created);
});

app.delete('/api/performance/:id', authenticate, requirePermission('employees.view'), (req, res) => {
  db.prepare('DELETE FROM performance_evaluations WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

// --- Database Backup ---
app.get('/api/backup/download', authenticate, requirePermission('settings.manage'), (req, res) => {
  try {
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    const tmpFile = path.join(os.tmpdir(), `hr-backup-${stamp}.db`).replace(/\\/g, '/');
    db.exec(`VACUUM INTO '${tmpFile.replace(/'/g, "''")}'`);
    res.download(tmpFile, `hr-backup-${stamp}.db`, () => {
      try { fs.unlinkSync(tmpFile); } catch {}
    });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Backup failed' });
  }
});

if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api')) return next();
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => {
  console.log(`HR Pro Server running on http://localhost:${PORT}`);
});
