import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import fs from 'node:fs';
import bcrypt from 'bcryptjs';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.resolve(__dirname, '../data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath = path.join(dataDir, 'hr_pro.sqlite');
export const db = new DatabaseSync(dbPath);

db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

export const ALL_PERMISSIONS = [
  'dashboard.view',
  'employees.view',
  'employees.manage',
  'attendance.view',
  'attendance.sync',
  'attendance.upload',
  'permissions.view',
  'permissions.manage',
  'payroll.view',
  'payroll.calculate',
  'payroll.approve',
  'communications.send',
  'recruitment.view',
  'recruitment.manage',
  'audit.view',
  'users.manage',
  'settings.manage',
];

export const ROLE_PRESETS = {
  admin: ALL_PERMISSIONS,
  hr_manager: [
    'dashboard.view',
    'employees.view',
    'employees.manage',
    'attendance.view',
    'attendance.sync',
    'attendance.upload',
    'permissions.view',
    'permissions.manage',
    'payroll.view',
    'payroll.calculate',
    'communications.send',
    'recruitment.view',
    'recruitment.manage',
    'audit.view',
  ],
  payroll_officer: [
    'dashboard.view',
    'employees.view',
    'attendance.view',
    'permissions.view',
    'payroll.view',
    'payroll.calculate',
    'payroll.approve',
    'communications.send',
  ],
  attendance_supervisor: [
    'dashboard.view',
    'employees.view',
    'attendance.view',
    'attendance.sync',
    'attendance.upload',
    'permissions.view',
    'permissions.manage',
  ],
  viewer: [
    'dashboard.view',
    'employees.view',
    'attendance.view',
    'permissions.view',
    'payroll.view',
  ],
};

export function initDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      full_name TEXT NOT NULL,
      email TEXT,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'viewer',
      permissions TEXT NOT NULL DEFAULT '[]',
      is_active INTEGER NOT NULL DEFAULT 1,
      last_login TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS departments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name_ar TEXT NOT NULL,
      name_en TEXT NOT NULL,
      manager_name TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS employees (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      emp_code TEXT UNIQUE NOT NULL,
      biometric_id TEXT UNIQUE NOT NULL,
      full_name TEXT NOT NULL,
      full_name_en TEXT DEFAULT '',
      national_id TEXT DEFAULT '',
      phone TEXT DEFAULT '',
      whatsapp_number TEXT DEFAULT '',
      email TEXT DEFAULT '',
      department_id INTEGER REFERENCES departments(id) ON DELETE SET NULL,
      job_title TEXT DEFAULT '',
      hire_date TEXT DEFAULT '',
      employment_type TEXT DEFAULT 'full_time',
      status TEXT NOT NULL DEFAULT 'active',
      base_salary REAL NOT NULL DEFAULT 0,
      housing_allowance REAL NOT NULL DEFAULT 0,
      transport_allowance REAL NOT NULL DEFAULT 0,
      other_allowances REAL NOT NULL DEFAULT 0,
      work_hours_per_day REAL NOT NULL DEFAULT 6,
      shift_start TEXT NOT NULL DEFAULT '07:30',
      shift_end TEXT NOT NULL DEFAULT '13:30',
      grace_minutes INTEGER NOT NULL DEFAULT 15,
      has_visa INTEGER NOT NULL DEFAULT 0,
      payment_method TEXT NOT NULL DEFAULT 'cash',
      bank_name TEXT DEFAULT '',
      visa_card_last4 TEXT DEFAULT '',
      iban_or_account TEXT DEFAULT '',
      marital_status TEXT DEFAULT 'single',
      birth_date TEXT DEFAULT '',
      gender TEXT DEFAULT 'male',
      address TEXT DEFAULT '',
      nationality TEXT DEFAULT 'مصري',
      religion TEXT DEFAULT 'مسلم',
      is_insured INTEGER NOT NULL DEFAULT 0,
      insurance_number TEXT DEFAULT '',
      qualification_name TEXT DEFAULT '',
      graduation_year TEXT DEFAULT '',
      qualification_institution TEXT DEFAULT '',
      other_qualifications TEXT DEFAULT '',
      work_experience TEXT DEFAULT '',
      training_courses TEXT DEFAULT '',
      portal_password_hash TEXT DEFAULT '',
      portal_password_set INTEGER NOT NULL DEFAULT 0,
      casual_leave_quota INTEGER NOT NULL DEFAULT 6,
      annual_leave_quota INTEGER NOT NULL DEFAULT 0,
      monthly_permissions_quota INTEGER NOT NULL DEFAULT 2,
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS biometric_devices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      protocol TEXT NOT NULL DEFAULT 'zkteco_tcp',
      connection_scope TEXT NOT NULL DEFAULT 'local',
      ip_address TEXT NOT NULL,
      port INTEGER NOT NULL DEFAULT 4370,
      use_https INTEGER NOT NULL DEFAULT 0,
      api_endpoint TEXT DEFAULT '/api/attendance/logs',
      api_token TEXT DEFAULT '',
      device_username TEXT DEFAULT '',
      device_password TEXT DEFAULT '',
      timeout_ms INTEGER NOT NULL DEFAULT 5000,
      status TEXT NOT NULL DEFAULT 'offline',
      last_sync_at TEXT,
      last_sync_message TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS attendance_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
      date TEXT NOT NULL,
      check_in TEXT DEFAULT '',
      check_out TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'present',
      late_minutes INTEGER NOT NULL DEFAULT 0,
      early_leave_minutes INTEGER NOT NULL DEFAULT 0,
      overtime_minutes INTEGER NOT NULL DEFAULT 0,
      source TEXT NOT NULL DEFAULT 'manual',
      device_id INTEGER REFERENCES biometric_devices(id) ON DELETE SET NULL,
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(employee_id, date)
    );

    CREATE TABLE IF NOT EXISTS leave_permissions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
      type TEXT NOT NULL,
      date TEXT NOT NULL,
      end_date TEXT DEFAULT '',
      days_count INTEGER NOT NULL DEFAULT 1,
      from_time TEXT DEFAULT '',
      to_time TEXT DEFAULT '',
      hours REAL NOT NULL DEFAULT 0,
      is_paid INTEGER NOT NULL DEFAULT 1,
      reason TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending',
      approved_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS work_missions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
      date TEXT NOT NULL,
      from_time TEXT NOT NULL,
      to_time TEXT NOT NULL,
      hours REAL NOT NULL DEFAULT 0,
      destination TEXT NOT NULL DEFAULT '',
      reason TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'approved',
      approved_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS payroll_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      month TEXT UNIQUE NOT NULL,
      working_days INTEGER NOT NULL DEFAULT 22,
      total_gross REAL NOT NULL DEFAULT 0,
      total_deductions REAL NOT NULL DEFAULT 0,
      total_net REAL NOT NULL DEFAULT 0,
      total_bank_transfer REAL NOT NULL DEFAULT 0,
      total_cash REAL NOT NULL DEFAULT 0,
      total_cheque REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'draft',
      generated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS payroll_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      run_id INTEGER NOT NULL REFERENCES payroll_runs(id) ON DELETE CASCADE,
      employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
      month TEXT NOT NULL,
      base_salary REAL NOT NULL DEFAULT 0,
      allowances REAL NOT NULL DEFAULT 0,
      overtime_amount REAL NOT NULL DEFAULT 0,
      present_days INTEGER NOT NULL DEFAULT 0,
      absent_days INTEGER NOT NULL DEFAULT 0,
      paid_leave_days INTEGER NOT NULL DEFAULT 0,
      unpaid_leave_days INTEGER NOT NULL DEFAULT 0,
      permission_hours_paid REAL NOT NULL DEFAULT 0,
      permission_hours_unpaid REAL NOT NULL DEFAULT 0,
      late_minutes_total INTEGER NOT NULL DEFAULT 0,
      absence_deduction REAL NOT NULL DEFAULT 0,
      unpaid_leave_deduction REAL NOT NULL DEFAULT 0,
      insurance_deduction REAL NOT NULL DEFAULT 0,
      has_settlement INTEGER NOT NULL DEFAULT 0,
      settlement_days REAL NOT NULL DEFAULT 0,
      settlement_deduction REAL NOT NULL DEFAULT 0,
      settlement_reason TEXT DEFAULT '',
      permission_deduction REAL NOT NULL DEFAULT 0,
      late_deduction REAL NOT NULL DEFAULT 0,
      other_deductions REAL NOT NULL DEFAULT 0,
      bonuses REAL NOT NULL DEFAULT 0,
      gross_salary REAL NOT NULL DEFAULT 0,
      net_salary REAL NOT NULL DEFAULT 0,
      has_visa INTEGER NOT NULL DEFAULT 0,
      payment_method TEXT NOT NULL DEFAULT 'cash',
      bank_name TEXT DEFAULT '',
      iban_or_account TEXT DEFAULT '',
      visa_card_last4 TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending',
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(run_id, employee_id)
    );

    CREATE TABLE IF NOT EXISTS system_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS communication_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      channel TEXT NOT NULL,
      recipient_employee_id INTEGER REFERENCES employees(id) ON DELETE SET NULL,
      recipient_name TEXT DEFAULT '',
      recipient_address TEXT NOT NULL,
      subject TEXT DEFAULT '',
      message TEXT NOT NULL,
      delivery_mode TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'sent',
      error_message TEXT DEFAULT '',
      sent_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      target_role TEXT NOT NULL DEFAULT 'admin',
      type TEXT NOT NULL DEFAULT 'leave_request',
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      employee_id INTEGER REFERENCES employees(id) ON DELETE CASCADE,
      reference_id INTEGER,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS operations_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_type TEXT NOT NULL DEFAULT 'user',
      actor_id INTEGER,
      actor_username TEXT DEFAULT '',
      actor_name TEXT DEFAULT '',
      module TEXT NOT NULL,
      action TEXT NOT NULL,
      entity_type TEXT DEFAULT '',
      entity_id TEXT DEFAULT '',
      summary TEXT NOT NULL,
      details_json TEXT DEFAULT '{}',
      ip_address TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS error_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      source TEXT NOT NULL DEFAULT 'server',
      severity TEXT NOT NULL DEFAULT 'error',
      method TEXT DEFAULT '',
      path TEXT DEFAULT '',
      actor_name TEXT DEFAULT '',
      message TEXT NOT NULL,
      stack TEXT DEFAULT '',
      context_json TEXT DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS job_postings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT UNIQUE NOT NULL,
      title TEXT NOT NULL,
      department_id INTEGER REFERENCES departments(id) ON DELETE SET NULL,
      employment_type TEXT NOT NULL DEFAULT 'full_time',
      location TEXT DEFAULT '',
      vacancies INTEGER NOT NULL DEFAULT 1,
      salary_range TEXT DEFAULT '',
      experience_required TEXT DEFAULT '',
      qualification_required TEXT DEFAULT '',
      description TEXT DEFAULT '',
      requirements TEXT DEFAULT '',
      deadline TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'open',
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS job_applications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      job_id INTEGER NOT NULL REFERENCES job_postings(id) ON DELETE CASCADE,
      applicant_code TEXT UNIQUE NOT NULL,
      full_name TEXT NOT NULL,
      national_id TEXT DEFAULT '',
      birth_date TEXT DEFAULT '',
      gender TEXT DEFAULT 'male',
      phone TEXT NOT NULL,
      whatsapp_number TEXT DEFAULT '',
      email TEXT DEFAULT '',
      address TEXT DEFAULT '',
      qualification_name TEXT DEFAULT '',
      qualification_institution TEXT DEFAULT '',
      graduation_year TEXT DEFAULT '',
      years_of_experience REAL NOT NULL DEFAULT 0,
      experience_summary TEXT DEFAULT '',
      training_courses TEXT DEFAULT '',
      expected_salary TEXT DEFAULT '',
      cover_letter TEXT DEFAULT '',
      cv_filename TEXT DEFAULT '',
      cv_mime TEXT DEFAULT '',
      cv_data BLOB,
      status TEXT NOT NULL DEFAULT 'pending',
      review_notes TEXT DEFAULT '',
      interview_date TEXT DEFAULT '',
      reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      reviewed_at TEXT,
      hired_employee_id INTEGER REFERENCES employees(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS employee_insurance_profiles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_id INTEGER UNIQUE NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
      basic_salary REAL NOT NULL DEFAULT 2438.50,
      grant_amount REAL NOT NULL DEFAULT 10.00,
      social_allowance REAL NOT NULL DEFAULT 2.00,
      additional_allowance REAL NOT NULL DEFAULT 4.00,
      activity_allowance REAL NOT NULL DEFAULT 8.00,
      special_2007 REAL NOT NULL DEFAULT 0.00,
      special_2008 REAL NOT NULL DEFAULT 0.00,
      special_2009 REAL NOT NULL DEFAULT 0.00,
      special_2010 REAL NOT NULL DEFAULT 0.00,
      cadre_allowance REAL NOT NULL DEFAULT 0.00,
      teacher_cadre_accreditation REAL NOT NULL DEFAULT 385.00,
      allowance_2023 REAL NOT NULL DEFAULT 245.00,
      allowance_2017 REAL NOT NULL DEFAULT 165.00,
      min_wage_diff REAL NOT NULL DEFAULT 0.00,
      social_allowance_2020 REAL NOT NULL DEFAULT 245.00,
      orig_total REAL NOT NULL DEFAULT 0.00,
      syndicate_deduction REAL NOT NULL DEFAULT 4.50,
      has_fellowship INTEGER NOT NULL DEFAULT 1,
      has_incentive_15 INTEGER NOT NULL DEFAULT 1,
      stamp_duty REAL NOT NULL DEFAULT 16.72,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  try { db.exec('ALTER TABLE employee_insurance_profiles ADD COLUMN has_incentive_15 INTEGER NOT NULL DEFAULT 1;'); } catch {}
  db.exec(`
    CREATE TABLE IF NOT EXISTS performance_evaluations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
      period TEXT NOT NULL,
      commitment_score REAL NOT NULL DEFAULT 0,
      quality_score REAL NOT NULL DEFAULT 0,
      teamwork_score REAL NOT NULL DEFAULT 0,
      productivity_score REAL NOT NULL DEFAULT 0,
      total_score REAL NOT NULL DEFAULT 0,
      rating TEXT NOT NULL DEFAULT '',
      notes TEXT DEFAULT '',
      created_by INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  db.exec(`

    CREATE TABLE IF NOT EXISTS employee_attachments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
      doc_type TEXT NOT NULL,
      doc_title TEXT DEFAULT '',
      file_name TEXT NOT NULL,
      file_mime TEXT DEFAULT 'application/octet-stream',
      file_size INTEGER NOT NULL DEFAULT 0,
      file_data BLOB NOT NULL,
      notes TEXT DEFAULT '',
      uploaded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_emp_attachments_emp ON employee_attachments(employee_id, doc_type);

    CREATE TABLE IF NOT EXISTS payment_dues_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      month TEXT NOT NULL,
      entity_key TEXT NOT NULL,
      override_amount REAL,
      is_paid INTEGER NOT NULL DEFAULT 0,
      paid_date TEXT DEFAULT '',
      payment_reference TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(month, entity_key)
    );

    CREATE TABLE IF NOT EXISTS bank_sheet_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      month TEXT NOT NULL,
      employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
      included INTEGER NOT NULL DEFAULT 1,
      creditor_bank TEXT DEFAULT '',
      creditor_bank_branch TEXT DEFAULT '',
      creditor_account_number TEXT DEFAULT '',
      transaction_amount REAL,
      remittance_information TEXT DEFAULT '',
      category_purpose TEXT DEFAULT '',
      settlement_date TEXT DEFAULT '',
      updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(month, employee_id)
    );

    CREATE TABLE IF NOT EXISTS employee_loans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      loan_code TEXT UNIQUE NOT NULL,
      employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
      total_amount REAL NOT NULL DEFAULT 0,
      installments_count INTEGER NOT NULL DEFAULT 1,
      monthly_installment REAL NOT NULL DEFAULT 0,
      start_month TEXT NOT NULL,
      paid_amount REAL NOT NULL DEFAULT 0,
      remaining_amount REAL NOT NULL DEFAULT 0,
      reason TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active',
      approved_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS loan_installments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      loan_id INTEGER NOT NULL REFERENCES employee_loans(id) ON DELETE CASCADE,
      employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
      month TEXT NOT NULL,
      installment_no INTEGER NOT NULL DEFAULT 1,
      amount REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'pending',
      payroll_item_id INTEGER,
      paid_date TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(loan_id, installment_no)
    );

    CREATE TABLE IF NOT EXISTS employee_penalties (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      penalty_code TEXT UNIQUE NOT NULL,
      employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
      month TEXT NOT NULL,
      penalty_date TEXT NOT NULL,
      penalty_type TEXT NOT NULL DEFAULT 'administrative_penalty',
      deduction_mode TEXT NOT NULL DEFAULT 'days',
      days_count REAL NOT NULL DEFAULT 0,
      amount REAL NOT NULL DEFAULT 0,
      reason TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'approved',
      payroll_item_id INTEGER,
      approved_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_loans_emp_status ON employee_loans(employee_id, status);
    CREATE INDEX IF NOT EXISTS idx_loan_inst_month ON loan_installments(employee_id, month, status);
    CREATE INDEX IF NOT EXISTS idx_penalties_emp_month ON employee_penalties(employee_id, month, status);
  `);

  migrateEmployeeColumns();
  seedInitialData();
}

function migrateEmployeeColumns() {
  const existingCols = new Set(db.prepare('PRAGMA table_info(employees)').all().map((c) => c.name));
  const extraCols = [
    ['marital_status', "TEXT DEFAULT 'single'"],
    ['qualification_name', "TEXT DEFAULT ''"],
    ['graduation_year', "TEXT DEFAULT ''"],
    ['qualification_institution', "TEXT DEFAULT ''"],
    ['other_qualifications', "TEXT DEFAULT ''"],
    ['work_experience', "TEXT DEFAULT ''"],
    ['training_courses', "TEXT DEFAULT ''"],
    ['portal_password_hash', "TEXT DEFAULT ''"],
    ['portal_password_set', 'INTEGER NOT NULL DEFAULT 0'],
    ['casual_leave_quota', 'INTEGER NOT NULL DEFAULT 6'],
    ['annual_leave_quota', 'INTEGER NOT NULL DEFAULT 0'],
    ['monthly_permissions_quota', 'INTEGER NOT NULL DEFAULT 2'],
    ['birth_date', "TEXT DEFAULT ''"],
    ['gender', "TEXT DEFAULT 'male'"],
    ['address', "TEXT DEFAULT ''"],
    ['nationality', "TEXT DEFAULT 'مصري'"],
    ['religion', "TEXT DEFAULT 'مسلم'"],
    ['is_insured', 'INTEGER NOT NULL DEFAULT 0'],
    ['insurance_number', "TEXT DEFAULT ''"],
  ];
  for (const [col, def] of extraCols) {
    if (!existingCols.has(col)) {
      db.exec(`ALTER TABLE employees ADD COLUMN ${col} ${def};`);
    }
  }

  // Backfill birth_date from Egyptian 14-digit National ID when missing
  const rows = db.prepare("SELECT id, emp_code, national_id, birth_date, gender FROM employees").all();
  for (const r of rows) {
    const nid = String(r.national_id || '').trim();
    if (/^[23]\d{13}$/.test(nid)) {
      const century = nid[0] === '2' ? 1900 : 2000;
      const year = century + Number(nid.slice(1, 3));
      const month = nid.slice(3, 5);
      const day = nid.slice(5, 7);
      const bdate = `${year}-${month}-${day}`;
      if (!r.birth_date) {
        db.prepare('UPDATE employees SET birth_date = ? WHERE id = ?').run(bdate, r.id);
      }
    }
    if (r.emp_code === 'EMP-1002' || r.emp_code === 'EMP-1004') {
      db.prepare("UPDATE employees SET gender = 'female' WHERE id = ?").run(r.id);
    }
  }

  const leaveCols = new Set(db.prepare('PRAGMA table_info(leave_permissions)').all().map((c) => c.name));
  if (!leaveCols.has('end_date')) {
    db.exec("ALTER TABLE leave_permissions ADD COLUMN end_date TEXT DEFAULT '';");
  }
  if (!leaveCols.has('days_count')) {
    db.exec('ALTER TABLE leave_permissions ADD COLUMN days_count INTEGER NOT NULL DEFAULT 1;');
  }

  const notifCols = new Set(db.prepare('PRAGMA table_info(notifications)').all().map((c) => c.name));
  if (!notifCols.has('target_role')) {
    db.exec("ALTER TABLE notifications ADD COLUMN target_role TEXT NOT NULL DEFAULT 'admin';");
  }

  const payrollCols = new Set(db.prepare('PRAGMA table_info(payroll_items)').all().map((c) => c.name));
  if (!payrollCols.has('unpaid_leave_deduction')) {
    db.exec('ALTER TABLE payroll_items ADD COLUMN unpaid_leave_deduction REAL NOT NULL DEFAULT 0;');
  }
  if (!payrollCols.has('insurance_deduction')) {
    db.exec('ALTER TABLE payroll_items ADD COLUMN insurance_deduction REAL NOT NULL DEFAULT 0;');
  }
  if (!payrollCols.has('insurance_breakdown')) {
    db.exec("ALTER TABLE payroll_items ADD COLUMN insurance_breakdown TEXT DEFAULT '';");
  }
  if (!payrollCols.has('has_settlement')) {
    db.exec('ALTER TABLE payroll_items ADD COLUMN has_settlement INTEGER NOT NULL DEFAULT 0;');
  }
  if (!payrollCols.has('settlement_days')) {
    db.exec('ALTER TABLE payroll_items ADD COLUMN settlement_days REAL NOT NULL DEFAULT 0;');
  }
  if (!payrollCols.has('settlement_deduction')) {
    db.exec('ALTER TABLE payroll_items ADD COLUMN settlement_deduction REAL NOT NULL DEFAULT 0;');
  }
  if (!payrollCols.has('settlement_reason')) {
    db.exec("ALTER TABLE payroll_items ADD COLUMN settlement_reason TEXT DEFAULT '';");
  }
  if (!payrollCols.has('loan_deduction')) {
    db.exec('ALTER TABLE payroll_items ADD COLUMN loan_deduction REAL NOT NULL DEFAULT 0;');
  }
  if (!payrollCols.has('penalty_deduction')) {
    db.exec('ALTER TABLE payroll_items ADD COLUMN penalty_deduction REAL NOT NULL DEFAULT 0;');
  }

  const runCols = new Set(db.prepare('PRAGMA table_info(payroll_runs)').all().map((c) => c.name));
  if (!runCols.has('total_cheque')) {
    db.exec('ALTER TABLE payroll_runs ADD COLUMN total_cheque REAL NOT NULL DEFAULT 0;');
  }
}

export function round2(n) {
  return Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100;
}

export function round4(n) {
  return Math.round((Number(n || 0) + Number.EPSILON) * 10000) / 10000;
}

export function getEmployeeInsuranceProfile(employeeId) {
  const profile = db.prepare('SELECT * FROM employee_insurance_profiles WHERE employee_id = ?').get(Number(employeeId));
  if (profile) return profile;
  const emp = db.prepare('SELECT * FROM employees WHERE id = ?').get(Number(employeeId));
  if (!emp) return null;
  return {
    employee_id: emp.id,
    basic_salary: Number(emp.base_salary || 2438.50),
    grant_amount: 10.00,
    social_allowance: 2.00,
    additional_allowance: 4.00,
    activity_allowance: 8.00,
    special_2007: 0.00,
    special_2008: 0.00,
    special_2009: 0.00,
    special_2010: 0.00,
    cadre_allowance: 0.00,
    teacher_cadre_accreditation: 385.00,
    allowance_2023: 245.00,
    allowance_2017: 165.00,
    min_wage_diff: 0.00,
    social_allowance_2020: 245.00,
    orig_total: 0.00,
    syndicate_deduction: 4.50,
    has_fellowship: 1,
    has_incentive_15: 1,
    stamp_duty: 16.72,
  };
}

export function upsertEmployeeInsuranceProfile(employeeId, data = {}) {
  const empId = Number(employeeId);
  const existing = db.prepare('SELECT id FROM employee_insurance_profiles WHERE employee_id = ?').get(empId);
  if (existing) {
    db.prepare(`
      UPDATE employee_insurance_profiles SET
        basic_salary = ?,
        grant_amount = ?,
        social_allowance = ?,
        additional_allowance = ?,
        activity_allowance = ?,
        special_2007 = ?,
        special_2008 = ?,
        special_2009 = ?,
        special_2010 = ?,
        cadre_allowance = ?,
        teacher_cadre_accreditation = ?,
        allowance_2023 = ?,
        allowance_2017 = ?,
        min_wage_diff = ?,
        social_allowance_2020 = ?,
        orig_total = ?,
        syndicate_deduction = ?,
        has_fellowship = ?,
        has_incentive_15 = ?,
        stamp_duty = ?,
        updated_at = datetime('now')
      WHERE employee_id = ?
    `).run(
      Number(data.basic_salary ?? 2438.50),
      Number(data.grant_amount ?? 10.00),
      Number(data.social_allowance ?? 2.00),
      Number(data.additional_allowance ?? 4.00),
      Number(data.activity_allowance ?? 8.00),
      Number(data.special_2007 ?? 0.00),
      Number(data.special_2008 ?? 0.00),
      Number(data.special_2009 ?? 0.00),
      Number(data.special_2010 ?? 0.00),
      Number(data.cadre_allowance ?? 0.00),
      Number(data.teacher_cadre_accreditation ?? 385.00),
      Number(data.allowance_2023 ?? 245.00),
      Number(data.allowance_2017 ?? 165.00),
      Number(data.min_wage_diff ?? 0.00),
      Number(data.social_allowance_2020 ?? 245.00),
      Number(data.orig_total ?? 0.00),
      Number(data.syndicate_deduction ?? 4.50),
      data.has_fellowship ? 1 : 0,
      Boolean(data.has_incentive_15 ?? 1) ? 1 : 0,
      Number(data.stamp_duty ?? 16.72),
      empId
    );
  } else {
    db.prepare(`
      INSERT INTO employee_insurance_profiles (
        employee_id, basic_salary, grant_amount, social_allowance, additional_allowance,
        activity_allowance, special_2007, special_2008, special_2009, special_2010,
        cadre_allowance, teacher_cadre_accreditation, allowance_2023, allowance_2017,
        min_wage_diff, social_allowance_2020, orig_total, syndicate_deduction, has_fellowship, has_incentive_15, stamp_duty
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      empId,
      Number(data.basic_salary ?? 2438.50),
      Number(data.grant_amount ?? 10.00),
      Number(data.social_allowance ?? 2.00),
      Number(data.additional_allowance ?? 4.00),
      Number(data.activity_allowance ?? 8.00),
      Number(data.special_2007 ?? 0.00),
      Number(data.special_2008 ?? 0.00),
      Number(data.special_2009 ?? 0.00),
      Number(data.special_2010 ?? 0.00),
      Number(data.cadre_allowance ?? 0.00),
      Number(data.teacher_cadre_accreditation ?? 385.00),
      Number(data.allowance_2023 ?? 245.00),
      Number(data.allowance_2017 ?? 165.00),
      Number(data.min_wage_diff ?? 0.00),
      Number(data.social_allowance_2020 ?? 245.00),
      Number(data.orig_total ?? 0.00),
      Number(data.syndicate_deduction ?? 4.50),
      data.has_fellowship ? 1 : 0,
      Boolean(data.has_incentive_15 ?? 1) ? 1 : 0,
      Number(data.stamp_duty ?? 16.72)
    );
  }
  return getEmployeeInsuranceProfile(empId);
}

export function calculateInsuredSalaryBreakdown(emp, profile = {}, workingDays = 26, absentDays = 0) {
  const basicSalary = Number(profile.basic_salary ?? emp.base_salary ?? 2438.50);
  const grantAmount = Number(profile.grant_amount ?? 10.00);
  const socialAllowance = Number(profile.social_allowance ?? 2.00);
  const additionalAllowance = Number(profile.additional_allowance ?? 4.00);
  const hasIncentive15 = Boolean(profile.has_incentive_15 ?? 1);
  const incentive15 = hasIncentive15 ? round2(basicSalary * 0.15) : 0;
  const activityAllowance = Number(profile.activity_allowance ?? 8.00);
  const special2007 = Number(profile.special_2007 ?? 0.00);
  const special2008 = Number(profile.special_2008 ?? 0.00);
  const special2009 = Number(profile.special_2009 ?? 0.00);
  const special2010 = Number(profile.special_2010 ?? 0.00);
  const cadreAllowance = Number(profile.cadre_allowance ?? 0.00);
  const teacherCadreAccreditation = Number(profile.teacher_cadre_accreditation ?? 385.00);
  const allowance2023 = Number(profile.allowance_2023 ?? 245.00);
  const allowance2017 = Number(profile.allowance_2017 ?? 165.00);
  const socialAllowance2020 = Number(profile.social_allowance_2020 ?? 245.00);
  const minWageDiff = Number(profile.min_wage_diff ?? 0.00);

  let origTotal = Number(profile.orig_total || 0);
  if (!origTotal) {
    origTotal = round4(
      basicSalary +
      socialAllowance +
      additionalAllowance +
      incentive15 +
      activityAllowance +
      special2007 +
      special2008 +
      special2009 +
      special2010 +
      cadreAllowance +
      teacherCadreAccreditation +
      allowance2023 +
      allowance2017 +
      minWageDiff +
      socialAllowance2020
    );
  }

  const employerInsuranceRate = 0.1875;
  const govInsuranceEarning = round4(origTotal * employerInsuranceRate);
  const empAllowances = round2(
    Number(emp?.housing_allowance || 0) +
    Number(emp?.transport_allowance || 0) +
    Number(emp?.other_allowances || 0)
  );
  const grossSalary = round4(origTotal + govInsuranceEarning + grantAmount + empAllowances);

  const govInsuranceDed = govInsuranceEarning;
  const employeeInsuranceRate = 0.11;
  const empInsuranceDed = round2(origTotal * employeeInsuranceRate);

  const syndicateDed = Number(profile.syndicate_deduction ?? 4.50);
  const hasFellowship = Boolean(profile.has_fellowship ?? 1);
  const fellowshipDed = hasFellowship ? (round2(basicSalary * 0.07) || 0) : 0;
  const stampDuty = Number(profile.stamp_duty ?? 16.72);
  const absenceDeduction = absentDays > 0 && workingDays > 0
    ? round2(absentDays * (origTotal / workingDays))
    : Number(profile.absence_deduction ?? 0);

  const totalDeductions = round2(
    govInsuranceDed + empInsuranceDed + syndicateDed + fellowshipDed + stampDuty + absenceDeduction
  );
  const netPayable = round4(grossSalary - totalDeductions);

  return {
    basic_salary: basicSalary,
    grant_amount: grantAmount,
    social_allowance: socialAllowance,
    additional_allowance: additionalAllowance,
    incentive_15: incentive15,
    activity_allowance: activityAllowance,
    special_2007: special2007,
    special_2008: special2008,
    special_2009: special2009,
    special_2010: special2010,
    cadre_allowance: cadreAllowance,
    teacher_cadre_accreditation: teacherCadreAccreditation,
    allowance_2023: allowance2023,
    allowance_2017: allowance2017,
    min_wage_diff: minWageDiff,
    social_allowance_2020: socialAllowance2020,
    gov_insurance_earning: govInsuranceEarning,
    orig_total: origTotal,
    emp_allowances: empAllowances,
    gross_salary: grossSalary,
    gov_insurance_ded: govInsuranceDed,
    emp_insurance_ded: empInsuranceDed,
    syndicate_ded: syndicateDed,
    has_fellowship: hasFellowship ? 1 : 0,
    has_incentive_15: hasIncentive15 ? 1 : 0,
    fellowship_ded: fellowshipDed,
    stamp_duty: stampDuty,
    absence_deduction: absenceDeduction,
    total_deductions: totalDeductions,
    net_payable: netPayable,
  };
}

export function getSetting(key, fallback = {}) {
  const row = db.prepare('SELECT value FROM system_settings WHERE key = ?').get(key);
  if (!row) return fallback;
  try {
    return JSON.parse(row.value);
  } catch {
    return fallback;
  }
}

export function setSetting(key, value) {
  db.prepare(
    'INSERT INTO system_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  ).run(key, JSON.stringify(value));
}

function seedInitialData() {
  const userCount = db.prepare('SELECT COUNT(*) as c FROM users').get().c;
  if (userCount === 0) {
    const adminHash = bcrypt.hashSync('Admin@123', 10);
    const hrHash = bcrypt.hashSync('Hr@12345', 10);
    db.prepare(
      'INSERT INTO users (username, full_name, email, password_hash, role, permissions) VALUES (?, ?, ?, ?, ?, ?)'
    ).run('admin', 'مدير النظام العام', 'admin@company.com', adminHash, 'admin', JSON.stringify(ROLE_PRESETS.admin));
    db.prepare(
      'INSERT INTO users (username, full_name, email, password_hash, role, permissions) VALUES (?, ?, ?, ?, ?, ?)'
    ).run('hr_sara', 'سارة أحمد - مدير الموارد البشرية', 'sara.hr@company.com', hrHash, 'hr_manager', JSON.stringify(ROLE_PRESETS.hr_manager));
  }

  const settingsDefaults = {
    company: {
      name_ar: 'شركة النخبة للتقنية والأعمال',
      name_en: 'Elite Tech & Business Co.',
      currency: 'EGP',
      working_days_per_month: 30,
      use_calendar_month_days: true,
      weekend_days: [5],
      absence_deduction_multiplier: 1,
      late_deduction_per_hour_multiplier: 1,
      free_permission_hours_monthly: 4,
      overtime_multiplier: 1.5,
      academic_year_start: '2026-09-01',
      academic_year_end: '2027-08-31',
    },
    smtp: {
      enabled: false,
      host: 'smtp.gmail.com',
      port: 587,
      secure: false,
      user: '',
      pass: '',
      from_name: 'HR Management System',
      from_email: '',
    },
    whatsapp: {
      enabled: false,
      mode: 'wa_me',
      default_country_code: '20',
      phone_number_id: '',
      access_token: '',
      webhook_url: '',
      webhook_secret: '',
    },
  };

  for (const [key, val] of Object.entries(settingsDefaults)) {
    const exists = db.prepare('SELECT 1 FROM system_settings WHERE key = ?').get(key);
    if (!exists) {
      setSetting(key, val);
    }
  }

  // Only populate sample demo records when explicitly requested via SEED_DEMO=true
  if (process.env.SEED_DEMO !== 'true') {
    return;
  }

  const deptCount = db.prepare('SELECT COUNT(*) as c FROM departments').get().c;
  if (deptCount === 0) {
    const depts = [
      ['تطوير البرمجيات', 'Software Engineering', 'م. كريم محمود'],
      ['الموارد البشرية', 'Human Resources', 'أ. سارة أحمد'],
      ['المالية والمحاسبة', 'Finance & Accounting', 'أ. طارق حسن'],
      ['المبيعات والتسويق', 'Sales & Marketing', 'أ. منى إبراهيم'],
      ['العمليات والدعم', 'Operations & Support', 'أ. يوسف علي'],
    ];
    const insertDept = db.prepare('INSERT INTO departments (name_ar, name_en, manager_name) VALUES (?, ?, ?)');
    for (const d of depts) insertDept.run(...d);
  }

  const empCount = db.prepare('SELECT COUNT(*) as c FROM employees').get().c;
  if (empCount === 0) {
    const insertEmp = db.prepare(`
      INSERT INTO employees (
        emp_code, biometric_id, full_name, full_name_en, national_id, phone, whatsapp_number, email,
        department_id, job_title, hire_date, employment_type, status,
        base_salary, housing_allowance, transport_allowance, other_allowances,
        work_hours_per_day, shift_start, shift_end, grace_minutes,
        has_visa, payment_method, bank_name, visa_card_last4, iban_or_account
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const sampleEmployees = [
      ['EMP-1001', '101', 'أحمد محمد المنصور', 'Ahmed El-Mansour', '29305120102345', '01012345678', '201012345678', 'ahmed.mansour@company.com', 1, 'مهندس برمجيات أول', '2023-03-01', 'full_time', 'active', 18000, 3000, 1500, 500, 8, '09:00', '17:00', 15, 1, 'bank_transfer', 'البنك التجاري الدولي CIB', '4821', 'EG380010000100001234567890'],
      ['EMP-1002', '102', 'فاطمة الزهراء علي', 'Fatima El-Zahraa', '29508210104512', '01123456789', '201123456789', 'fatima.ali@company.com', 2, 'أخصائي موارد بشرية', '2023-06-15', 'full_time', 'active', 12000, 2000, 1000, 0, 8, '09:00', '17:00', 15, 1, 'bank_transfer', 'بنك مصر', '9104', 'EG120002000100009876543210'],
      ['EMP-1003', '103', 'محمود سعيد عبدالله', 'Mahmoud Saeed', '29111030106678', '01234567890', '201234567890', 'mahmoud.saeed@company.com', 3, 'محاسب مالي', '2022-11-01', 'full_time', 'active', 14000, 2000, 1000, 500, 8, '09:00', '17:00', 15, 0, 'cash', '', '', ''],
      ['EMP-1004', '104', 'نورهان خالد حسني', 'Nourhan Khaled', '29704150108934', '01555667788', '201555667788', 'nourhan.khaled@company.com', 4, 'أخصائي تسويق رقمي', '2024-01-10', 'full_time', 'active', 11000, 1500, 1000, 1000, 8, '09:30', '17:30', 15, 1, 'bank_transfer', 'بنك QNB الأهلي', '3376', 'EG450037000100005544332211'],
      ['EMP-1005', '105', 'عمر فاروق الشناوي', 'Omar Farouk', '29409280103321', '01098765432', '201098765432', 'omar.farouk@company.com', 5, 'فني دعم وتشغيل', '2024-04-01', 'full_time', 'active', 8500, 1000, 800, 200, 8, '09:00', '17:00', 15, 0, 'cash', '', '', ''],
    ];

    for (const e of sampleEmployees) insertEmp.run(...e);
  }

  const deviceCount = db.prepare('SELECT COUNT(*) as c FROM biometric_devices').get().c;
  if (deviceCount === 0) {
    const insertDevice = db.prepare(`
      INSERT INTO biometric_devices (name, protocol, connection_scope, ip_address, port, use_https, api_endpoint, status, last_sync_message)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertDevice.run('جهاز البصمة الرئيسي - الفرع الرئيسي (LAN)', 'zkteco_tcp', 'local', '192.168.1.201', 4370, 0, '', 'offline', 'جاهز للاتصال عبر الشبكة المحلية');
    insertDevice.run('بوابة البصمة السحابية - فرع الإسكندرية (Internet)', 'http_rest', 'internet', 'biometric.example-ddns.net', 8443, 1, '/api/v1/attendance/logs', 'offline', 'جاهز للاتصال عبر الإنترنت (REST API)');
    insertDevice.run('محاكي جهاز البصمة الافتراضي (للتجربة الفورية)', 'simulator', 'local', '127.0.0.1', 4370, 0, '/simulator', 'online', 'جهاز محاكاة متصل لتوليد بيانات بصمة واقعية');
  }

  // Seed current month realistic attendance + permissions if empty
  const attCount = db.prepare('SELECT COUNT(*) as c FROM attendance_logs').get().c;
  if (attCount === 0) {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const maxDay = Math.min(now.getDate(), 18);
    const employees = db.prepare('SELECT id, biometric_id FROM employees').all();
    const insertAtt = db.prepare(`
      INSERT OR IGNORE INTO attendance_logs (employee_id, date, check_in, check_out, status, late_minutes, early_leave_minutes, overtime_minutes, source, device_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'simulator', 3)
    `);

    for (let d = 1; d <= maxDay; d++) {
      const dateStr = `${year}-${month}-${String(d).padStart(2, '0')}`;
      const dow = new Date(year, now.getMonth(), d).getDay();
      if (dow === 5) continue; // Friday weekend

      employees.forEach((emp, idx) => {
        if ((d === 4 && idx === 2) || (d === 9 && idx === 4)) {
          insertAtt.run(emp.id, dateStr, '', '', 'absent', 0, 0, 0);
        } else if (d % 5 === 0 && idx === 0) {
          insertAtt.run(emp.id, dateStr, '09:35', '18:15', 'late', 20, 0, 75);
        } else if (d % 4 === 0 && idx === 3) {
          insertAtt.run(emp.id, dateStr, '09:25', '17:30', 'present', 0, 0, 0);
        } else {
          insertAtt.run(emp.id, dateStr, '08:55', '17:10', 'present', 0, 0, 10);
        }
      });
    }

    const permCount = db.prepare('SELECT COUNT(*) as c FROM leave_permissions').get().c;
    if (permCount === 0 && employees.length >= 4) {
      const insertPerm = db.prepare(`
        INSERT INTO leave_permissions (employee_id, type, date, from_time, to_time, hours, is_paid, reason, status, approved_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
      `);
      insertPerm.run(employees[0].id, 'late_arrival_permission', `${year}-${month}-05`, '09:00', '10:30', 1.5, 1, 'موعد حكومي صباحي', 'approved');
      insertPerm.run(employees[2].id, 'early_leave_permission', `${year}-${month}-08`, '15:00', '17:00', 2, 0, 'ظرف عائلي طارئ', 'approved');
      insertPerm.run(employees[1].id, 'personal_hours_permission', `${year}-${month}-11`, '13:00', '15:00', 2, 1, 'متابعة بنكية', 'pending');
    }
  }

  const jobCount = db.prepare('SELECT COUNT(*) as c FROM job_postings').get().c;
  if (jobCount === 0) {
    const insertJob = db.prepare(`
      INSERT INTO job_postings (
        code, title, department_id, employment_type, location, vacancies, salary_range,
        experience_required, qualification_required, description, requirements, deadline, status, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', 1)
    `);
    insertJob.run(
      'JOB-101',
      'مهندس برمجيات ويب متكامل (Full-Stack)',
      1,
      'full_time',
      'القاهرة / المقر الرئيسي',
      2,
      '15,000 - 22,000 ج.م',
      '2 - 4 سنوات',
      'بكالوريوس هندسة أو حاسبات ومعلومات',
      'تطوير وصيانة أنظمة الويب وقواعد البيانات والتكامل مع واجهات برمجة التطبيقات.',
      'خبرة عملية في JavaScript / React / Node.js وقواعد بيانات SQL.',
      '',
    );
    insertJob.run(
      'JOB-102',
      'محاسب مالي ومراجعات',
      3,
      'full_time',
      'القاهرة / المقر الرئيسي',
      1,
      '11,000 - 15,000 ج.م',
      '1 - 3 سنوات',
      'بكالوريوس تجارة (شعبة محاسبة)',
      'إعداد القيود المحاسبية اليومية ومراجعة كشوف الرواتب والتقارير المالية الشهرية.',
      'إجادة Excel وبرامج المحاسبة المالية والدقة في المراجعة.',
      '',
    );
  }
}
