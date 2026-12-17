import React, { useEffect, useState } from 'react';
import { apiFetch, downloadFile } from '../api';
import { Icons } from '../components/Icons';

const MODULE_LABELS = {
  auth: { ar: 'تسجيل الدخول', en: 'Authentication' },
  employees: { ar: 'شؤون الموظفين', en: 'Employees' },
  departments: { ar: 'الأقسام', en: 'Departments' },
  biometric: { ar: 'أجهزة البصمة', en: 'Biometric Devices' },
  attendance: { ar: 'الحضور والانصراف', en: 'Attendance' },
  permissions: { ar: 'الأذونات والإجازات', en: 'Leaves & Permissions' },
  missions: { ar: 'مأموريات العمل', en: 'Work Missions' },
  payroll: { ar: 'الرواتب', en: 'Payroll' },
  communications: { ar: 'الإيميل والواتساب', en: 'Communications' },
  recruitment: { ar: 'الوظائف والتقديمات', en: 'Recruitment' },
  employee_portal: { ar: 'بوابة الموظف', en: 'Employee Portal' },
  users: { ar: 'المستخدمون والصلاحيات', en: 'Users & Roles' },
  settings: { ar: 'الإعدادات', en: 'Settings' },
  audit: { ar: 'السجل والأرشيف', en: 'Audit Logs' },
};

const ERROR_SOURCE_LABELS = {
  auth: { ar: 'أخطاء الدخول والصلاحيات', en: 'Login & Auth Errors' },
  biometric: { ar: 'أخطاء أجهزة البصمة', en: 'Biometric Errors' },
  communications: { ar: 'الإيميل والواتساب', en: 'Messaging Errors' },
  whatsapp: { ar: 'إرسال الواتساب', en: 'WhatsApp Errors' },
  email: { ar: 'إرسال البريد الإلكتروني', en: 'Email Errors' },
  recruitment: { ar: 'بوابة الوظائف', en: 'Recruitment Errors' },
  api: { ar: 'أخطاء الطلبات (API)', en: 'API Errors' },
  express: { ar: 'أخطاء الخادم', en: 'Server Exceptions' },
};

function getOpTypeBadge(action = '') {
  if (action.startsWith('create_') || ['manual_attendance', 'upload_attendance_excel', 'submit_job_application', 'hire_applicant'].includes(action)) {
    return { ar: 'إضافة', en: 'Add', cls: 'badge-emerald' };
  }
  if (action.startsWith('update_') || ['review_application', 'reset_portal_password'].includes(action)) {
    return { ar: 'تعديل', en: 'Edit', cls: 'badge-amber' };
  }
  if (action.startsWith('delete_')) {
    return { ar: 'حذف', en: 'Delete', cls: 'badge-rose' };
  }
  if (action === 'user_login') {
    return { ar: 'دخول', en: 'Login', cls: 'badge-indigo' };
  }
  return { ar: 'عملية نظام', en: 'System', cls: 'badge-slate' };
}

function splitDateTime(isoStr) {
  if (!isoStr) return { date: '—', time: '' };
  const s = String(isoStr).replace('T', ' ').trim();
  const [d, t] = s.split(' ');
  return { date: d || s, time: t ? t.slice(0, 8) : '' };
}

function formatJsonPretty(raw) {
  if (!raw) return '{}';
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return JSON.stringify(parsed, null, 2);
  } catch {
    return String(raw);
  }
}

export default function AuditArchivePage({ mode = 'operations', lang, notify }) {
  const [operations, setOperations] = useState([]);
  const [errors, setErrors] = useState([]);
  const [moduleFilter, setModuleFilter] = useState('');
  const [opTypeFilter, setOpTypeFilter] = useState('');
  const [sourceFilter, setSourceFilter] = useState('');
  const [severityFilter, setSeverityFilter] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [selectedOp, setSelectedOp] = useState(null);
  const [selectedErr, setSelectedErr] = useState(null);

  const isAr = lang === 'ar';
  const isOps = mode === 'operations';

  const loadLogs = async () => {
    setLoading(true);
    try {
      if (isOps) {
        const qs = new URLSearchParams();
        if (moduleFilter) qs.set('module', moduleFilter);
        if (opTypeFilter) qs.set('op_type', opTypeFilter);
        if (search.trim()) qs.set('search', search.trim());
        const data = await apiFetch(`/api/system-logs/operations?${qs.toString()}`);
        setOperations(data);
      } else {
        const qs = new URLSearchParams();
        if (severityFilter) qs.set('severity', severityFilter);
        if (sourceFilter) qs.set('source', sourceFilter);
        if (search.trim()) qs.set('search', search.trim());
        const data = await apiFetch(`/api/system-logs/errors?${qs.toString()}`);
        setErrors(data);
      }
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setSelectedOp(null);
    setSelectedErr(null);
    loadLogs();
  }, [mode, moduleFilter, opTypeFilter, sourceFilter, severityFilter]);

  const handleClearErrors = async () => {
    if (!window.confirm(isAr ? 'هل تريد مسح سجل الأخطاء بالكامل؟' : 'Clear all error logs?')) return;
    try {
      await apiFetch('/api/system-logs/errors', { method: 'DELETE' });
      notify(isAr ? 'تم مسح سجل الأخطاء' : 'Error logs cleared');
      loadLogs();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="card">
        <div className="card-header">
          <div>
            <h3 className="card-title">
              {isOps
                ? (isAr ? `سجل العمليات الكامل (${operations.length})` : `Operations Archive (${operations.length})`)
                : (isAr ? `سجل أخطاء النظام والدخول (${errors.length})` : `System & Login Error Logs (${errors.length})`)}
            </h3>
            <div className="text-xs text-muted" style={{ marginTop: 3 }}>
              {isOps
                ? (isAr
                    ? 'متابعة جميع عمليات الإضافة والتعديل والحذف ومن قام بها والتاريخ والوقت واللوج التفصيلي'
                    : 'Track all add, edit, delete, and system actions with actor, date/time, and JSON log')
                : (isAr
                    ? 'متابعة أخطاء تسجيل الدخول على السيستم، أخطاء البصمة، المراسلات، وأخطاء الخادم'
                    : 'Track failed system logins, biometric errors, messaging failures, and server errors')}
            </div>
          </div>

          <div className="flex gap-2" style={{ flexWrap: 'wrap' }}>
            <button
              className="btn btn-outline btn-sm"
              onClick={() => downloadFile(`/api/system-logs/export?kind=${mode}`, `system_${mode}_logs.xlsx`).catch((e) => notify(e.message, 'error'))}
            >
              <Icons.Download size={15} /> {isAr ? 'تصدير Excel' : 'Export Excel'}
            </button>
            {!isOps && errors.length > 0 && (
              <button className="btn btn-outline btn-sm" style={{ color: 'var(--rose)' }} onClick={handleClearErrors}>
                <Icons.Trash size={15} /> {isAr ? 'مسح سجل الأخطاء' : 'Clear Errors'}
              </button>
            )}
            <button className="btn btn-primary btn-sm" onClick={loadLogs}>
              <Icons.Refresh size={15} /> {isAr ? 'تحديث' : 'Refresh'}
            </button>
          </div>
        </div>

        <div className="card-body" style={{ paddingBottom: 12 }}>
          <div className={isOps ? 'grid-4' : 'grid-4'}>
            <div className="form-group">
              <input
                className="form-control"
                placeholder={isOps
                  ? (isAr ? 'بحث باسم المنفذ أو ملخص العملية...' : 'Search actor or summary...')
                  : (isAr ? 'بحث في رسالة الخطأ، المستخدم، المسار...' : 'Search error, user, or path...')}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && loadLogs()}
              />
            </div>

            {isOps ? (
              <>
                <div className="form-group">
                  <select className="form-control" value={opTypeFilter} onChange={(e) => setOpTypeFilter(e.target.value)}>
                    <option value="">{isAr ? 'كل العمليات (إضافة / تعديل / حذف)' : 'All Action Types'}</option>
                    <option value="create">{isAr ? 'عمليات الإضافة فقط' : 'Add / Create Only'}</option>
                    <option value="update">{isAr ? 'عمليات التعديل فقط' : 'Edit / Update Only'}</option>
                    <option value="delete">{isAr ? 'عمليات الحذف فقط' : 'Delete Only'}</option>
                    <option value="auth">{isAr ? 'تسجيل الدخول' : 'Logins'}</option>
                    <option value="other">{isAr ? 'عمليات أخرى (سحب / احتساب / إرسال)' : 'Other Actions'}</option>
                  </select>
                </div>
                <div className="form-group">
                  <select className="form-control" value={moduleFilter} onChange={(e) => setModuleFilter(e.target.value)}>
                    <option value="">{isAr ? 'كل الأقسام والشاشات' : 'All Modules'}</option>
                    {Object.entries(MODULE_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>{isAr ? v.ar : v.en}</option>
                    ))}
                  </select>
                </div>
              </>
            ) : (
              <>
                <div className="form-group">
                  <select className="form-control" value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value)}>
                    <option value="">{isAr ? 'كل مصادر الأخطاء' : 'All Error Sources'}</option>
                    {Object.entries(ERROR_SOURCE_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>{isAr ? v.ar : v.en}</option>
                    ))}
                  </select>
                </div>
                <div className="form-group">
                  <select className="form-control" value={severityFilter} onChange={(e) => setSeverityFilter(e.target.value)}>
                    <option value="">{isAr ? 'كل المستويات' : 'All Severities'}</option>
                    <option value="critical">{isAr ? 'حرج (Critical)' : 'Critical'}</option>
                    <option value="error">{isAr ? 'خطأ (Error)' : 'Error'}</option>
                    <option value="warning">{isAr ? 'تحذير (Warning)' : 'Warning'}</option>
                  </select>
                </div>
              </>
            )}

            <div className="form-group">
              <button className="btn btn-outline" onClick={loadLogs} disabled={loading}>
                <Icons.Search size={15} /> {loading ? '...' : (isAr ? 'تصفية النتائج' : 'Filter')}
              </button>
            </div>
          </div>
        </div>

        <div className="table-wrap">
          {isOps ? (
            <table className="data-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>{isAr ? 'التاريخ والوقت' : 'Date & Time'}</th>
                  <th>{isAr ? 'نوع العملية' : 'Action Type'}</th>
                  <th>{isAr ? 'من قام بالعملية' : 'Performed By'}</th>
                  <th>{isAr ? 'الشاشة / القسم' : 'Module'}</th>
                  <th>{isAr ? 'تفاصيل العملية' : 'Summary'}</th>
                  <th>{isAr ? 'اللوج الكامل' : 'Full Log'}</th>
                </tr>
              </thead>
              <tbody>
                {operations.map((op) => {
                  const modMeta = MODULE_LABELS[op.module] || { ar: op.module, en: op.module };
                  const typeMeta = getOpTypeBadge(op.action);
                  const dt = splitDateTime(op.created_at);
                  return (
                    <tr key={op.id}>
                      <td><span className="badge badge-slate">#{op.id}</span></td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <div className="font-bold text-xs">{dt.date}</div>
                        <div className="text-xs text-muted">{dt.time}</div>
                      </td>
                      <td><span className={`badge ${typeMeta.cls}`}>{isAr ? typeMeta.ar : typeMeta.en}</span></td>
                      <td>
                        <div className="font-bold">{op.actor_name || '—'}</div>
                        <div className="text-xs text-muted">
                          {op.actor_username ? `${op.actor_username} • ` : ''}{op.actor_type}
                        </div>
                      </td>
                      <td><span className="badge badge-indigo">{isAr ? modMeta.ar : modMeta.en}</span></td>
                      <td style={{ maxWidth: 420, overflowWrap: 'anywhere' }}>
                        <div className="font-bold text-sm">{op.summary}</div>
                        <div className="text-xs text-muted">{op.action}{op.entity_id ? ` • #${op.entity_id}` : ''}</div>
                      </td>
                      <td>
                        <button className="btn btn-outline btn-sm" onClick={() => setSelectedOp(op)}>
                          <Icons.FileText size={14} /> {isAr ? 'عرض اللوج' : 'View Log'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {operations.length === 0 && (
                  <tr>
                    <td colSpan={7} className="text-muted" style={{ textAlign: 'center', padding: 28 }}>
                      {isAr ? 'لا توجد عمليات مسجلة مطابقة للبحث' : 'No operation logs found'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>{isAr ? 'التاريخ والوقت' : 'Date & Time'}</th>
                  <th>{isAr ? 'الخطورة' : 'Severity'}</th>
                  <th>{isAr ? 'التصنيف / المسار' : 'Source / Path'}</th>
                  <th>{isAr ? 'المستخدم / المحاولة' : 'User / Attempt'}</th>
                  <th>{isAr ? 'رسالة الخطأ' : 'Error Message'}</th>
                  <th>{isAr ? 'التفاصيل' : 'Details'}</th>
                </tr>
              </thead>
              <tbody>
                {errors.map((er) => {
                  const srcMeta = ERROR_SOURCE_LABELS[er.source] || { ar: er.source, en: er.source };
                  const dt = splitDateTime(er.created_at);
                  return (
                    <tr key={er.id}>
                      <td><span className="badge badge-slate">#{er.id}</span></td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <div className="font-bold text-xs">{dt.date}</div>
                        <div className="text-xs text-muted">{dt.time}</div>
                      </td>
                      <td>
                        <span className={`badge ${er.severity === 'warning' ? 'badge-amber' : 'badge-rose'}`}>
                          {er.severity}
                        </span>
                      </td>
                      <td>
                        <span className={`badge ${er.source === 'auth' ? 'badge-rose' : 'badge-slate'}`}>
                          {isAr ? srcMeta.ar : srcMeta.en}
                        </span>
                        <div className="text-xs text-muted" style={{ maxWidth: 220, overflowWrap: 'anywhere', marginTop: 4 }}>
                          {er.method} {er.path}
                        </div>
                      </td>
                      <td className="text-xs" style={{ maxWidth: 180, overflowWrap: 'anywhere' }}>
                        <div className="font-bold">{er.actor_name || '—'}</div>
                      </td>
                      <td style={{ maxWidth: 360, overflowWrap: 'anywhere' }}>
                        <div className="font-bold text-sm" style={{ color: 'var(--rose)' }}>{er.message}</div>
                      </td>
                      <td>
                        <button className="btn btn-outline btn-sm" onClick={() => setSelectedErr(er)}>
                          <Icons.FileText size={14} /> {isAr ? 'التفاصيل' : 'Inspect'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {errors.length === 0 && (
                  <tr>
                    <td colSpan={7} className="text-muted" style={{ textAlign: 'center', padding: 28 }}>
                      {isAr ? 'لا توجد أخطاء مسجلة حالياً' : 'No error logs recorded'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {selectedOp && (
        <div className="modal-backdrop" onClick={() => setSelectedOp(null)}>
          <div className="modal-box" style={{ maxWidth: 'min(780px, calc(100vw - 24px))' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3 className="modal-title">{isAr ? `تفاصيل العملية #${selectedOp.id}` : `Operation #${selectedOp.id}`}</h3>
              <button className="btn btn-outline btn-sm" onClick={() => setSelectedOp(null)}><Icons.X size={16} /></button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="grid-2" style={{ gap: 12, padding: 12, borderRadius: 12, background: 'var(--surface-subtle)', border: '1px solid var(--border)' }}>
                <div><div className="text-xs text-muted">{isAr ? 'ملخص العملية' : 'Summary'}</div><div className="font-bold">{selectedOp.summary}</div></div>
                <div><div className="text-xs text-muted">{isAr ? 'من قام بالعملية' : 'Performed By'}</div><div className="font-bold">{selectedOp.actor_name} ({selectedOp.actor_username || selectedOp.actor_type})</div></div>
                <div><div className="text-xs text-muted">{isAr ? 'القسم / الإجراء' : 'Module / Action'}</div><div className="font-bold">{selectedOp.module} / {selectedOp.action}</div></div>
                <div><div className="text-xs text-muted">{isAr ? 'التاريخ والوقت / IP' : 'Date/Time / IP'}</div><div className="font-bold">{selectedOp.created_at} • {selectedOp.ip_address || '—'}</div></div>
              </div>
              <div>
                <div className="form-label" style={{ marginBottom: 6 }}>{isAr ? 'بيانات اللوج الكاملة (JSON Log):' : 'Full JSON Log:'}</div>
                <pre
                  dir="ltr"
                  style={{
                    margin: 0,
                    padding: 14,
                    borderRadius: 10,
                    background: '#0f172a',
                    color: '#e2e8f0',
                    fontSize: 12,
                    maxHeight: 340,
                    overflowY: 'auto',
                    whiteSpace: 'pre-wrap',
                    wordBreak: 'break-word',
                  }}
                >
                  {formatJsonPretty(selectedOp.details_json)}
                </pre>
              </div>
            </div>
            <div className="modal-footer">
              <button className="btn btn-primary" onClick={() => setSelectedOp(null)}>{isAr ? 'إغلاق' : 'Close'}</button>
            </div>
          </div>
        </div>
      )}

      {selectedErr && (
        <div className="modal-backdrop" onClick={() => setSelectedErr(null)}>
          <div className="modal-box" style={{ maxWidth: 'min(780px, calc(100vw - 24px))' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3 className="modal-title">{isAr ? `تفاصيل الخطأ #${selectedErr.id}` : `Error #${selectedErr.id}`}</h3>
              <button className="btn btn-outline btn-sm" onClick={() => setSelectedErr(null)}><Icons.X size={16} /></button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="grid-2" style={{ gap: 12, padding: 12, borderRadius: 12, background: 'var(--rose-soft)', border: '1px solid var(--border)' }}>
                <div><div className="text-xs text-muted">{isAr ? 'الرسالة' : 'Message'}</div><div className="font-bold" style={{ color: 'var(--rose)' }}>{selectedErr.message}</div></div>
                <div><div className="text-xs text-muted">{isAr ? 'المصدر / الخطورة' : 'Source / Severity'}</div><div className="font-bold">{(ERROR_SOURCE_LABELS[selectedErr.source]?.ar) || selectedErr.source} • {selectedErr.severity}</div></div>
                <div><div className="text-xs text-muted">{isAr ? 'المسار' : 'Endpoint'}</div><div className="font-bold">{selectedErr.method} {selectedErr.path || '—'}</div></div>
                <div><div className="text-xs text-muted">{isAr ? 'التاريخ والوقت / المستخدم' : 'Date/Time / User'}</div><div className="font-bold">{selectedErr.created_at} • {selectedErr.actor_name || '—'}</div></div>
              </div>
              {selectedErr.stack && (
                <div>
                  <div className="form-label" style={{ marginBottom: 6 }}>Stack Trace:</div>
                  <pre dir="ltr" style={{ margin: 0, padding: 12, borderRadius: 10, background: '#0f172a', color: '#fda4af', fontSize: 12, maxHeight: 220, overflowY: 'auto', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                    {selectedErr.stack}
                  </pre>
                </div>
              )}
              <div>
                <div className="form-label" style={{ marginBottom: 6 }}>{isAr ? 'سياق الخطأ (Context):' : 'Context:'}</div>
                <pre dir="ltr" style={{ margin: 0, padding: 12, borderRadius: 10, background: '#0f172a', color: '#e2e8f0', fontSize: 12, maxHeight: 240, overflowY: 'auto', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                  {formatJsonPretty(selectedErr.context_json)}
                </pre>
              </div>
            </div>
            <div className="modal-footer">
              <button className="btn btn-primary" onClick={() => setSelectedErr(null)}>{isAr ? 'إغلاق' : 'Close'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
