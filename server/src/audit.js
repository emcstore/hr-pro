import { db } from './db.js';

export function getReqActor(req) {
  if (req?.user) {
    return {
      actor_type: 'user',
      actor_id: req.user.id || null,
      actor_username: req.user.username || '',
      actor_name: req.user.full_name || req.user.username || '',
      ip_address: req.ip || req.socket?.remoteAddress || '',
    };
  }
  if (req?.employee) {
    return {
      actor_type: 'employee',
      actor_id: req.employee.id || null,
      actor_username: req.employee.emp_code || '',
      actor_name: req.employee.full_name || '',
      ip_address: req.ip || req.socket?.remoteAddress || '',
    };
  }
  return {
    actor_type: 'public',
    actor_id: null,
    actor_username: '',
    actor_name: 'زائر / النظام العام',
    ip_address: req?.ip || req?.socket?.remoteAddress || '',
  };
}

export function sanitizePayload(value, depth = 0) {
  if (value === null || value === undefined) return value;
  if (depth > 4) return '[Truncated]';
  if (typeof value === 'string') {
    return value.length > 500 ? `${value.slice(0, 500)}…` : value;
  }
  if (typeof value !== 'object') return value;
  if (Buffer.isBuffer(value)) return `[Buffer ${value.length} bytes]`;
  if (Array.isArray(value)) {
    return value.slice(0, 25).map((item) => sanitizePayload(item, depth + 1));
  }
  const clean = {};
  for (const [k, v] of Object.entries(value)) {
    if (/password|secret|token|pass|hash|cv_data|private_key/i.test(k)) {
      clean[k] = '***';
    } else {
      clean[k] = sanitizePayload(v, depth + 1);
    }
  }
  return clean;
}

export function logOperation({
  req = null,
  actor_type,
  actor_id,
  actor_username,
  actor_name,
  module,
  action,
  entity_type = '',
  entity_id = '',
  summary,
  details = {},
}) {
  try {
    const actor = req ? getReqActor(req) : {};
    db.prepare(`
      INSERT INTO operations_logs (
        actor_type, actor_id, actor_username, actor_name,
        module, action, entity_type, entity_id, summary, details_json, ip_address
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      actor_type || actor.actor_type || 'system',
      actor_id ?? actor.actor_id ?? null,
      actor_username ?? actor.actor_username ?? '',
      actor_name ?? actor.actor_name ?? 'System',
      String(module || 'system'),
      String(action || 'unknown'),
      String(entity_type || ''),
      entity_id !== undefined && entity_id !== null ? String(entity_id) : '',
      String(summary || action || ''),
      typeof details === 'string' ? details : JSON.stringify(sanitizePayload(details || {})),
      actor.ip_address || ''
    );
  } catch (err) {
    console.error('Failed to write operation log:', err.message);
  }
}

export function logSystemError({
  source = 'server',
  severity = 'error',
  req = null,
  method = '',
  path = '',
  actor_name = '',
  message = 'Unknown error',
  stack = '',
  context = {},
}) {
  try {
    const actor = req ? getReqActor(req) : {};
    db.prepare(`
      INSERT INTO error_logs (
        source, severity, method, path, actor_name, message, stack, context_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      String(source || 'server'),
      String(severity || 'error'),
      String(method || req?.method || ''),
      String(path || req?.originalUrl || req?.path || ''),
      String(actor_name || actor.actor_name || ''),
      String(message || 'Unknown error'),
      String(stack || ''),
      typeof context === 'string' ? context : JSON.stringify(sanitizePayload(context || {}))
    );
  } catch (err) {
    console.error('Failed to write error log:', err.message);
  }
}

function classifyOperation(method, reqPath, body = {}, resBody = null) {
  const segments = reqPath.replace(/^\/api\//, '').split('/').filter(Boolean);
  const root = segments[0] || 'system';
  const idMatch = segments.find((s) => /^\d+$/.test(s)) || '';

  if (reqPath === '/api/auth/login') {
    return {
      module: 'auth',
      action: 'user_login',
      entity_type: 'user',
      entity_id: resBody?.user?.id || '',
      summary: `تسجيل دخول المستخدم: ${resBody?.user?.full_name || body?.username || ''}`,
    };
  }
  if (root === 'employees') {
    if (reqPath.endsWith('/reset-portal-password')) {
      return { module: 'employees', action: 'reset_portal_password', entity_type: 'employee', entity_id: idMatch, summary: `إعادة تعيين كلمة مرور بوابة الموظف #${idMatch}` };
    }
    if (method === 'POST') return { module: 'employees', action: 'create_employee', entity_type: 'employee', entity_id: resBody?.id || '', summary: `إضافة موظف جديد: ${body?.full_name || resBody?.full_name || ''} (${body?.emp_code || ''})` };
    if (method === 'PUT') return { module: 'employees', action: 'update_employee', entity_type: 'employee', entity_id: idMatch, summary: `تعديل بيانات الموظف #${idMatch}${body?.full_name ? ` (${body.full_name})` : ''}` };
    if (method === 'DELETE') return { module: 'employees', action: 'delete_employee', entity_type: 'employee', entity_id: idMatch, summary: `حذف الموظف #${idMatch}` };
  }
  if (root === 'departments') {
    if (method === 'POST') return { module: 'departments', action: 'create_department', entity_type: 'department', entity_id: resBody?.id || '', summary: `إضافة قسم جديد: ${body?.name_ar || ''}` };
    if (method === 'PUT') return { module: 'departments', action: 'update_department', entity_type: 'department', entity_id: idMatch, summary: `تعديل القسم #${idMatch}${body?.name_ar ? ` (${body.name_ar})` : ''}` };
    if (method === 'DELETE') return { module: 'departments', action: 'delete_department', entity_type: 'department', entity_id: idMatch, summary: `حذف القسم #${idMatch}` };
  }
  if (root === 'devices') {
    if (reqPath.endsWith('/test')) return { module: 'biometric', action: 'test_device', entity_type: 'biometric_device', entity_id: idMatch, summary: `اختبار اتصال جهاز البصمة #${idMatch}` };
    if (reqPath.endsWith('/sync')) return { module: 'biometric', action: 'sync_device', entity_type: 'biometric_device', entity_id: idMatch, summary: `سحب ومزامنة البصمات من الجهاز #${idMatch}` };
    if (reqPath.endsWith('/export')) return { module: 'biometric', action: 'export_device_excel', entity_type: 'biometric_device', entity_id: idMatch, summary: `تصدير بصمات الجهاز #${idMatch} إلى ملف Excel` };
    if (method === 'POST') return { module: 'biometric', action: 'create_device', entity_type: 'biometric_device', entity_id: resBody?.id || '', summary: `إضافة جهاز بصمة: ${body?.name || ''}` };
    if (method === 'PUT') return { module: 'biometric', action: 'update_device', entity_type: 'biometric_device', entity_id: idMatch, summary: `تعديل جهاز البصمة #${idMatch}` };
    if (method === 'DELETE') return { module: 'biometric', action: 'delete_device', entity_type: 'biometric_device', entity_id: idMatch, summary: `حذف جهاز البصمة #${idMatch}` };
  }
  if (root === 'attendance') {
    if (reqPath.endsWith('/upload')) return { module: 'attendance', action: 'upload_attendance_excel', entity_type: 'attendance', entity_id: '', summary: `رفع ملف إكسل لحضور البصمة (${resBody?.stats?.processed ?? ''} سجل)` };
    if (method === 'POST') return { module: 'attendance', action: 'manual_attendance', entity_type: 'attendance', entity_id: body?.employee_id || '', summary: `تسجيل حضور/انصراف يدوي بتاريخ ${body?.date || ''}` };
  }
  if (root === 'permissions') {
    if (method === 'POST') return { module: 'permissions', action: 'create_leave_permission', entity_type: 'leave_permission', entity_id: resBody?.id || '', summary: `تسجيل طلب إجازة/إذن (${body?.type || ''})` };
    if (method === 'PATCH') return { module: 'permissions', action: 'update_permission_status', entity_type: 'leave_permission', entity_id: idMatch, summary: `تحديث حالة الإجازة/الإذن #${idMatch} إلى ${body?.status || ''}` };
    if (method === 'DELETE') return { module: 'permissions', action: 'delete_permission', entity_type: 'leave_permission', entity_id: idMatch, summary: `حذف طلب إجازة/إذن #${idMatch}` };
  }
  if (root === 'missions') {
    if (method === 'POST') return { module: 'missions', action: 'create_work_mission', entity_type: 'work_mission', entity_id: resBody?.id || '', summary: `تسجيل مأمورية عمل (${body?.destination || ''})` };
    if (method === 'PATCH') return { module: 'missions', action: 'update_mission_status', entity_type: 'work_mission', entity_id: idMatch, summary: `تحديث حالة مأمورية #${idMatch} إلى ${body?.status || ''}` };
    if (method === 'DELETE') return { module: 'missions', action: 'delete_mission', entity_type: 'work_mission', entity_id: idMatch, summary: `حذف مأمورية عمل #${idMatch}` };
  }
  if (root === 'payroll') {
    if (reqPath.endsWith('/calculate')) return { module: 'payroll', action: 'calculate_payroll', entity_type: 'payroll_run', entity_id: body?.month || '', summary: `احتساب مسير الرواتب لشهر ${body?.month || ''}` };
    if (reqPath.includes('/status')) return { module: 'payroll', action: 'update_payroll_status', entity_type: 'payroll_run', entity_id: segments[2] || '', summary: `تغيير حالة مسير الرواتب لشهر ${segments[2] || ''} إلى ${body?.status || ''}` };
    if (method === 'PATCH' || method === 'PUT') return { module: 'payroll', action: 'update_payroll_item', entity_type: 'payroll_item', entity_id: idMatch, summary: `تعديل مفردات راتب #${idMatch}` };
  }
  if (root === 'communications') {
    if (reqPath.includes('/email')) return { module: 'communications', action: 'send_email', entity_type: 'communication', entity_id: '', summary: `إرسال بريد إلكتروني: ${body?.subject || ''}` };
    if (reqPath.includes('/whatsapp/web/connect')) return { module: 'communications', action: 'connect_whatsapp_web', entity_type: 'whatsapp', entity_id: '', summary: 'بدء ربط جلسة WhatsApp Web' };
    if (reqPath.includes('/whatsapp/web/disconnect')) return { module: 'communications', action: 'disconnect_whatsapp_web', entity_type: 'whatsapp', entity_id: '', summary: 'فصل جلسة WhatsApp Web' };
    if (reqPath.includes('/whatsapp')) return { module: 'communications', action: 'send_whatsapp', entity_type: 'communication', entity_id: '', summary: 'إرسال رسالة واتساب' };
  }
  if (root === 'users') {
    if (method === 'POST') return { module: 'users', action: 'create_user', entity_type: 'user', entity_id: resBody?.id || '', summary: `إنشاء مستخدم جديد: ${body?.username || ''}` };
    if (method === 'PUT') return { module: 'users', action: 'update_user', entity_type: 'user', entity_id: idMatch, summary: `تحديث بيانات وصلاحيات المستخدم #${idMatch}` };
  }
  if (root === 'settings') {
    return { module: 'settings', action: 'update_settings', entity_type: 'system_settings', entity_id: segments[1] || '', summary: `تحديث إعدادات النظام (${segments[1] || 'عام'})` };
  }
  if (root === 'public' && segments[1] === 'jobs') {
    return { module: 'recruitment', action: 'submit_job_application', entity_type: 'job_application', entity_id: resBody?.id || '', summary: `تقديم طلب توظيف جديد من البوابة: ${body?.full_name || ''} (وظيفة #${idMatch})` };
  }
  if (root === 'jobs') {
    if (reqPath.includes('/convert-to-employee')) return { module: 'recruitment', action: 'hire_applicant', entity_type: 'job_application', entity_id: idMatch, summary: `تعيين المتقدم المقبول #${idMatch} كموظف بالنظام` };
    if (reqPath.includes('/applications/') && method === 'PATCH') return { module: 'recruitment', action: 'review_application', entity_type: 'job_application', entity_id: idMatch, summary: `تحديث حالة طلب التوظيف #${idMatch} إلى ${body?.status || ''}` };
    if (reqPath.includes('/applications/') && method === 'DELETE') return { module: 'recruitment', action: 'delete_application', entity_type: 'job_application', entity_id: idMatch, summary: `حذف طلب التوظيف #${idMatch}` };
    if (method === 'POST') return { module: 'recruitment', action: 'create_job', entity_type: 'job_posting', entity_id: resBody?.id || '', summary: `إضافة إعلان وظيفة: ${body?.title || ''}` };
    if (method === 'PUT') return { module: 'recruitment', action: 'update_job', entity_type: 'job_posting', entity_id: idMatch, summary: `تعديل إعلان الوظيفة #${idMatch}${body?.status ? ` (${body.status})` : ''}` };
    if (method === 'DELETE') return { module: 'recruitment', action: 'delete_job', entity_type: 'job_posting', entity_id: idMatch, summary: `حذف إعلان الوظيفة #${idMatch}` };
  }
  if (root === 'employee-portal') {
    return { module: 'employee_portal', action: `portal_${segments[1] || 'action'}`, entity_type: 'employee_portal', entity_id: idMatch, summary: `نشاط من بوابة الموظف: ${segments.slice(1).join('/')}` };
  }
  if (root === 'system-logs') {
    return { module: 'audit', action: `${method.toLowerCase()}_logs`, entity_type: 'system_logs', entity_id: '', summary: 'إدارة سجل العمليات والأخطاء' };
  }

  return {
    module: root,
    action: `${method.toLowerCase()}_${root}`,
    entity_type: root,
    entity_id: idMatch,
    summary: `${method} ${reqPath}`,
  };
}

export function auditMiddleware(req, res, next) {
  if (!req.path.startsWith('/api')) return next();
  const isExportAction = req.method === 'GET' && /^\/api\/devices\/\d+\/export$/.test(req.path);
  const isMutation = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) || isExportAction;
  const startedAt = Date.now();

  const origJson = res.json.bind(res);
  res.json = (payload) => {
    res.locals.__responseBody = payload;
    return origJson(payload);
  };

  res.on('finish', () => {
    const durationMs = Date.now() - startedAt;
    const status = res.statusCode;
    const resBody = res.locals.__responseBody;

    // Skip noisy notification mark-read calls unless failed
    const isNotifAck = req.path.startsWith('/api/notifications/') && status < 400;

    if (status >= 400) {
      const isAuthFailure =
        req.path === '/api/auth/login' ||
        (req.path.startsWith('/api/employee-portal/') &&
          (req.path.includes('login') || req.path.includes('check-national-id') || req.path.includes('setup-password'))) ||
        status === 401 ||
        status === 403;

      const errSource = isAuthFailure
        ? 'auth'
        : req.path.startsWith('/api/devices')
          ? 'biometric'
          : req.path.startsWith('/api/communications')
            ? 'communications'
            : req.path.startsWith('/api/jobs') || req.path.startsWith('/api/public/jobs')
              ? 'recruitment'
              : 'api';

      const errMsg =
        (typeof resBody === 'object' && (resBody?.error || resBody?.message)) ||
        `HTTP ${status} on ${req.method} ${req.originalUrl}`;

      const attemptedActor =
        req.user?.full_name ||
        req.employee?.full_name ||
        (isAuthFailure && (req.body?.username || req.body?.national_id)
          ? `محاولة دخول: ${req.body.username || req.body.national_id}`
          : '');

      logSystemError({
        source: errSource,
        severity: status >= 500 || status === 401 || status === 403 ? 'error' : 'warning',
        req,
        actor_name: attemptedActor,
        message: String(errMsg),
        context: {
          statusCode: status,
          durationMs,
          ip: req.ip || req.socket?.remoteAddress || '',
          query: req.query,
          body: req.body,
        },
      });
      return;
    }

    if (isMutation && !isNotifAck) {
      const meta = classifyOperation(req.method, req.path, req.body || {}, resBody);
      const loginUser = req.path === '/api/auth/login' ? resBody?.user : null;
      const loginEmp = req.path.startsWith('/api/employee-portal/') ? resBody?.employee : null;
      logOperation({
        req,
        ...(loginUser
          ? { actor_type: 'user', actor_id: loginUser.id, actor_username: loginUser.username, actor_name: loginUser.full_name }
          : loginEmp
            ? { actor_type: 'employee', actor_id: loginEmp.id, actor_username: loginEmp.emp_code, actor_name: loginEmp.full_name }
            : {}),
        ...meta,
        details: {
          method: req.method,
          path: req.originalUrl,
          statusCode: status,
          durationMs,
          body: req.body,
          file: req.file ? { originalname: req.file.originalname, mimetype: req.file.mimetype, size: req.file.size } : undefined,
          result: typeof resBody === 'object' ? resBody : undefined,
        },
      });
    }
  });

  next();
}
