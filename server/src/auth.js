import jwt from 'jsonwebtoken';
import { db } from './db.js';

const JWT_SECRET = process.env.JWT_SECRET || 'hr-pro-suite-secret-key-change-in-production-2026';

export function signToken(user) {
  return jwt.sign(
    { id: user.id, username: user.username, role: user.role },
    JWT_SECRET,
    { expiresIn: '24h' }
  );
}

export function signEmployeeToken(emp) {
  return jwt.sign(
    { employeeId: emp.id, nationalId: emp.national_id, kind: 'employee_portal' },
    JWT_SECRET,
    { expiresIn: '24h' }
  );
}

export function authenticateEmployee(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : (req.query?.token ? String(req.query.token) : null);
  if (!token) {
    return res.status(401).json({ error: 'Unauthorized: Missing employee token' });
  }
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    if (payload.kind !== 'employee_portal' || !payload.employeeId) {
      return res.status(401).json({ error: 'Invalid employee portal token' });
    }
    const emp = db.prepare(`
      SELECT e.id, e.emp_code, e.biometric_id, e.full_name, e.full_name_en, e.national_id,
             e.birth_date, e.gender, e.job_title, e.department_id, e.status, e.portal_password_set,
             d.name_ar as department_name_ar, d.name_en as department_name_en
      FROM employees e
      LEFT JOIN departments d ON d.id = e.department_id
      WHERE e.id = ?
    `).get(payload.employeeId);
    if (!emp || emp.status === 'terminated') {
      return res.status(401).json({ error: 'حساب الموظف غير متاح أو منتهي الخدمة' });
    }
    req.employee = emp;
    next();
  } catch {
    return res.status(401).json({ error: 'انتهت جلسة الدخول، يرجى تسجيل الدخول مجدداً' });
  }
}

export function authenticate(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : (req.query?.token ? String(req.query.token) : null);
  if (!token) {
    return res.status(401).json({ error: 'Unauthorized: Missing authentication token' });
  }
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    const user = db.prepare('SELECT id, username, full_name, email, role, permissions, is_active FROM users WHERE id = ?').get(payload.id);
    if (!user || !user.is_active) {
      return res.status(401).json({ error: 'Account is disabled or no longer exists' });
    }
    let parsedPerms = [];
    try {
      parsedPerms = JSON.parse(user.permissions || '[]');
    } catch {
      parsedPerms = [];
    }
    req.user = { ...user, permissions: parsedPerms };
    next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired session token' });
  }
}

export function requirePermission(permission) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
    if (req.user.role === 'admin' || req.user.permissions.includes(permission)) {
      return next();
    }
    return res.status(403).json({ error: `Forbidden: Missing permission (${permission})` });
  };
}
