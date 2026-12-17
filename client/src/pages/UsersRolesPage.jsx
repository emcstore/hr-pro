import React, { useEffect, useState } from 'react';
import { apiFetch } from '../api';
import { Icons } from '../components/Icons';

const PERM_LABELS = {
  'dashboard.view': { ar: 'عرض لوحة التحكم', en: 'View Dashboard' },
  'employees.view': { ar: 'عرض الموظفين', en: 'View Employees' },
  'employees.manage': { ar: 'إضافة وتعديل وحذف الموظفين', en: 'Manage Employees' },
  'attendance.view': { ar: 'عرض سجل الحضور', en: 'View Attendance' },
  'attendance.sync': { ar: 'ربط ومزامنة أجهزة البصمة', en: 'Sync Biometric Devices' },
  'attendance.upload': { ar: 'رفع ملف البصمة Excel والتعديل اليدوي', en: 'Upload Excel & Manual Attendance' },
  'permissions.view': { ar: 'عرض الأذونات والإجازات', en: 'View Permissions' },
  'permissions.manage': { ar: 'إضافة واعتماد/رفض الأذونات', en: 'Approve/Manage Permissions' },
  'payroll.view': { ar: 'عرض مرتبات الموظفين', en: 'View Payroll' },
  'payroll.calculate': { ar: 'احتساب وتعديل الرواتب', en: 'Calculate Payroll' },
  'payroll.approve': { ar: 'اعتماد وإقفال الرواتب', en: 'Approve & Lock Payroll' },
  'communications.send': { ar: 'إرسال الإيميلات ورسائل الواتساب', en: 'Send Email & WhatsApp' },
  'recruitment.view': { ar: 'عرض الوظائف والمتقدمين', en: 'View Jobs & Applicants' },
  'recruitment.manage': { ar: 'إدارة إعلانات الوظائف وقبول/رفض المتقدمين', en: 'Manage Jobs & Applications' },
  'audit.view': { ar: 'عرض أرشيف العمليات وسجل الأخطاء', en: 'View Operations & Error Logs' },
  'users.manage': { ar: 'إدارة المستخدمين والصلاحيات', en: 'Manage Users & Roles' },
  'settings.manage': { ar: 'تعديل إعدادات النظام والربط', en: 'Manage System Settings' },
};

export default function UsersRolesPage({ lang, notify }) {
  const [users, setUsers] = useState([]);
  const [presets, setPresets] = useState({ allPermissions: [], rolePresets: {} });
  const [modal, setModal] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState({ username: '', full_name: '', email: '', password: '', role: 'hr_manager', permissions: [], is_active: true });

  const isAr = lang === 'ar';

  const load = async () => {
    try {
      const [uList, pData] = await Promise.all([
        apiFetch('/api/users'),
        apiFetch('/api/users/roles-presets'),
      ]);
      setUsers(uList);
      setPresets(pData);
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  useEffect(() => {
    load();
  }, []);

  const openAdd = () => {
    setEditingId(null);
    setForm({
      username: '',
      full_name: '',
      email: '',
      password: '',
      role: 'hr_manager',
      permissions: presets.rolePresets.hr_manager || [],
      is_active: true,
    });
    setModal(true);
  };

  const openEdit = (u) => {
    setEditingId(u.id);
    setForm({ ...u, password: '', is_active: Boolean(u.is_active) });
    setModal(true);
  };

  const handleRoleChange = (role) => {
    setForm((prev) => ({
      ...prev,
      role,
      permissions: presets.rolePresets[role] || prev.permissions,
    }));
  };

  const togglePerm = (perm) => {
    setForm((prev) => ({
      ...prev,
      permissions: prev.permissions.includes(perm)
        ? prev.permissions.filter((p) => p !== perm)
        : [...prev.permissions, perm],
    }));
  };

  const handleSave = async (e) => {
    e.preventDefault();
    try {
      if (editingId) {
        await apiFetch(`/api/users/${editingId}`, { method: 'PUT', body: form });
        notify(isAr ? 'تم تحديث المستخدم وصلاحياته' : 'User updated');
      } else {
        await apiFetch('/api/users', { method: 'POST', body: form });
        notify(isAr ? 'تم إنشاء المستخدم بنجاح' : 'User created');
      }
      setModal(false);
      load();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  return (
    <div className="card">
      <div className="card-header">
        <div>
          <h3 className="card-title">{isAr ? 'إدارة المستخدمين والصلاحيات (RBAC)' : 'Users & Granular Permissions'}</h3>
          <div className="text-xs text-muted" style={{ marginTop: 3 }}>
            {isAr ? 'تحكم كامل في صلاحيات كل مستخدم على مستوى الشاشات والإجراءات' : 'Assign role presets or fine-grained per-action permissions'}
          </div>
        </div>
        <button className="btn btn-primary" onClick={openAdd}>
          <Icons.Plus size={16} /> {isAr ? 'إضافة مستخدم جديد' : 'Add User'}
        </button>
      </div>

      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>{isAr ? 'اسم المستخدم' : 'Username'}</th>
              <th>{isAr ? 'الاسم الكامل' : 'Full Name'}</th>
              <th>{isAr ? 'الدور الوظيفي' : 'Role'}</th>
              <th>{isAr ? 'عدد الصلاحيات' : 'Permissions'}</th>
              <th>{isAr ? 'الحالة' : 'Status'}</th>
              <th>{isAr ? 'الإجراءات' : 'Actions'}</th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <td><span className="badge badge-slate">{u.username}</span></td>
                <td>
                  <div className="font-bold">{u.full_name}</div>
                  <div className="text-xs text-muted">{u.email}</div>
                </td>
                <td><span className="badge badge-indigo">{u.role}</span></td>
                <td>{u.role === 'admin' ? (isAr ? 'كامل الصلاحيات' : 'All') : `${u.permissions?.length || 0}`}</td>
                <td>
                  <span className={`badge ${u.is_active ? 'badge-emerald' : 'badge-rose'}`}>
                    {u.is_active ? (isAr ? 'نشط' : 'Active') : (isAr ? 'معطل' : 'Disabled')}
                  </span>
                </td>
                <td>
                  <button className="btn btn-outline btn-sm" onClick={() => openEdit(u)}>
                    <Icons.Edit size={14} /> {isAr ? 'تعديل الصلاحيات' : 'Edit'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {modal && (
        <div className="modal-backdrop">
          <div className="modal-box" style={{ maxWidth: 760 }}>
            <div className="modal-header">
              <h3 className="card-title">{editingId ? (isAr ? 'تعديل صلاحيات المستخدم' : 'Edit User') : (isAr ? 'مستخدم جديد' : 'New User')}</h3>
              <button className="btn btn-ghost btn-sm" onClick={() => setModal(false)}><Icons.X size={18} /></button>
            </div>
            <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
              <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div className="grid-2">
                  <div className="form-group">
                    <label className="form-label">{isAr ? 'اسم المستخدم' : 'Username'}</label>
                    <input className="form-control" required disabled={Boolean(editingId)} value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} />
                  </div>
                  <div className="form-group">
                    <label className="form-label">{isAr ? 'الاسم الكامل' : 'Full Name'}</label>
                    <input className="form-control" required value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} />
                  </div>
                </div>
                <div className="grid-3">
                  <div className="form-group">
                    <label className="form-label">{isAr ? 'البريد الإلكتروني' : 'Email'}</label>
                    <input type="email" className="form-control" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
                  </div>
                  <div className="form-group">
                    <label className="form-label">{editingId ? (isAr ? 'كلمة مرور جديدة (اختياري)' : 'New Password (optional)') : (isAr ? 'كلمة المرور *' : 'Password *')}</label>
                    <input type="password" className="form-control" required={!editingId} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
                  </div>
                  <div className="form-group">
                    <label className="form-label">{isAr ? 'القالب / الدور' : 'Role Preset'}</label>
                    <select className="form-control" value={form.role} onChange={(e) => handleRoleChange(e.target.value)}>
                      <option value="admin">Admin</option>
                      <option value="hr_manager">HR Manager</option>
                      <option value="payroll_officer">Payroll Officer</option>
                      <option value="attendance_supervisor">Attendance Supervisor</option>
                      <option value="viewer">Viewer</option>
                    </select>
                  </div>
                </div>

                <div>
                  <div className="form-label" style={{ marginBottom: 8 }}>{isAr ? 'الصلاحيات التفصيلية:' : 'Granular Permissions:'}</div>
                  <div className="grid-2" style={{ gap: 8, background: 'var(--surface-subtle)', padding: 12, borderRadius: 10 }}>
                    {presets.allPermissions.map((perm) => (
                      <label key={perm} className="flex items-center gap-2 text-sm" style={{ cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={form.role === 'admin' || form.permissions.includes(perm)}
                          disabled={form.role === 'admin'}
                          onChange={() => togglePerm(perm)}
                        />
                        <span>{PERM_LABELS[perm] ? (isAr ? PERM_LABELS[perm].ar : PERM_LABELS[perm].en) : perm}</span>
                      </label>
                    ))}
                  </div>
                </div>

                <label className="flex items-center gap-2 text-sm font-bold">
                  <input type="checkbox" checked={form.is_active} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} />
                  <span>{isAr ? 'حساب نشط ومسموح له بالدخول' : 'Account Active'}</span>
                </label>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-outline" onClick={() => setModal(false)}>{isAr ? 'إلغاء' : 'Cancel'}</button>
                <button type="submit" className="btn btn-primary">{isAr ? 'حفظ' : 'Save'}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
