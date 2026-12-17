import React, { useEffect, useState } from 'react';
import { apiFetch } from '../api';
import { Icons } from '../components/Icons';

const PERM_TYPES = [
  { value: 'casual_leave', ar: 'إجازة عارضة', en: 'Casual Leave' },
  { value: 'annual_leave', ar: 'إجازة اعتيادي', en: 'Annual Leave' },
  { value: 'sick_leave', ar: 'إجازة مرضية', en: 'Sick Leave' },
  { value: 'unpaid_leave', ar: 'إجازة بدون مرتب', en: 'Unpaid Leave' },
  { value: 'maternity_leave', ar: 'إجازة وضع (للسيدات)', en: 'Maternity Leave' },
  { value: 'childcare_leave', ar: 'إجازة رعاية طفل (للسيدات)', en: 'Childcare Leave' },
  { value: 'paid_leave', ar: 'إجازة مدفوعة الأجر', en: 'Paid Leave' },
  { value: 'late_arrival_permission', ar: 'إذن تأخير صباحي', en: 'Late Arrival Permission' },
  { value: 'early_leave_permission', ar: 'إذن انصراف مبكر', en: 'Early Leave Permission' },
  { value: 'personal_hours_permission', ar: 'إذن ساعات شخصية', en: 'Personal Hours Permission' },
];

export default function PermissionsPage({ month, lang, user, notify }) {
  const [rows, setRows] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [modal, setModal] = useState(false);
  const [form, setForm] = useState({
    employee_id: '',
    type: 'late_arrival_permission',
    date: new Date().toISOString().slice(0, 10),
    end_date: new Date().toISOString().slice(0, 10),
    from_time: '09:00',
    to_time: '11:00',
    hours: 2,
    is_paid: true,
    reason: '',
    status: 'approved',
  });

  const isDateRangeLeave = ['unpaid_leave', 'maternity_leave', 'childcare_leave', 'paid_leave', 'sick_leave', 'casual_leave', 'annual_leave'].includes(form.type);

  const isAr = lang === 'ar';
  const canManage = user.role === 'admin' || user.permissions?.includes('permissions.manage');

  const load = async () => {
    try {
      const [perms, emps] = await Promise.all([
        apiFetch(`/api/permissions?month=${month}`),
        apiFetch('/api/employees'),
      ]);
      setRows(perms);
      setEmployees(emps);
      if (!form.employee_id && emps.length > 0) setForm((f) => ({ ...f, employee_id: emps[0].id }));
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  useEffect(() => {
    load();
  }, [month]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      await apiFetch('/api/permissions', { method: 'POST', body: form });
      notify(isAr ? 'تم تسجيل الإذن بنجاح' : 'Permission recorded');
      setModal(false);
      load();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const updateStatus = async (id, status) => {
    try {
      const res = await apiFetch(`/api/permissions/${id}/status`, { method: 'PATCH', body: { status } });
      if (res.autoWhatsApp?.ok) {
        notify(isAr ? 'تم تحديث حالة الطلب وإرسال إشعار واتساب تلقائي للموظف!' : 'Status updated & WhatsApp notification sent!');
      } else {
        notify(isAr ? 'تم تحديث حالة الطلب' : 'Status updated');
      }
      load();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const getTypeLabel = (val) => {
    const found = PERM_TYPES.find((x) => x.value === val);
    return found ? (isAr ? found.ar : found.en) : val;
  };

  return (
    <div className="card">
      <div className="card-header">
        <div>
          <h3 className="card-title">{isAr ? 'إدارة الأذونات والإجازات' : 'Leaves & Permissions'}</h3>
          <div className="text-xs text-muted" style={{ marginTop: 3 }}>
            {isAr ? 'تُحتسب الأذونات المعتمدة تلقائياً عند حساب الرواتب الشهرية' : 'Approved permissions & leaves automatically factor into monthly payroll'}
          </div>
        </div>
        {canManage && (
          <button className="btn btn-primary" onClick={() => setModal(true)}>
            <Icons.Plus size={16} /> {isAr ? 'تسجيل إذن / إجازة' : 'New Permission / Leave'}
          </button>
        )}
      </div>

      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>{isAr ? 'الموظف' : 'Employee'}</th>
              <th>{isAr ? 'النوع' : 'Type'}</th>
              <th>{isAr ? 'التاريخ' : 'Date'}</th>
              <th>{isAr ? 'الساعات' : 'Hours'}</th>
              <th>{isAr ? 'الاحتساب المالي' : 'Pay Impact'}</th>
              <th>{isAr ? 'السبب' : 'Reason'}</th>
              <th>{isAr ? 'الحالة' : 'Status'}</th>
              <th>{isAr ? 'الإجراءات' : 'Actions'}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>
                  <div className="font-bold">{r.full_name}</div>
                  <div className="text-xs text-muted">{r.emp_code}</div>
                </td>
                <td>{getTypeLabel(r.type)}</td>
                <td>{r.end_date && r.end_date !== r.date ? `${r.date} ← ${r.end_date}` : r.date}</td>
                <td>
                  {r.hours > 0
                    ? `${r.hours} ${isAr ? 'س' : 'h'} (${r.from_time}-${r.to_time})`
                    : (r.days_count > 1 ? `${r.days_count} ${isAr ? 'يوم' : 'd'}` : (isAr ? 'يوم كامل' : 'Full Day'))}
                </td>
                <td>
                  <span className={`badge ${r.is_paid ? 'badge-indigo' : 'badge-amber'}`}>
                    {r.is_paid ? (isAr ? 'مدفوع / ضمن الرصيد' : 'Paid') : (isAr ? 'يُخصم من الراتب' : 'Deductible')}
                  </span>
                </td>
                <td className="text-sm text-muted">{r.reason || '—'}</td>
                <td>
                  <span className={`badge ${r.status === 'approved' ? 'badge-emerald' : r.status === 'rejected' ? 'badge-rose' : 'badge-amber'}`}>
                    {r.status === 'approved' ? (isAr ? 'معتمد' : 'Approved') : r.status === 'rejected' ? (isAr ? 'مرفوض' : 'Rejected') : (isAr ? 'قيد المراجعة' : 'Pending')}
                  </span>
                </td>
                <td>
                  {canManage && (
                    <div className="flex gap-2">
                      {r.status !== 'approved' && (
                        <button className="btn btn-emerald btn-sm" onClick={() => updateStatus(r.id, 'approved')} title={isAr ? 'اعتماد' : 'Approve'}>
                          <Icons.Check size={14} />
                        </button>
                      )}
                      {r.status !== 'rejected' && (
                        <button className="btn btn-rose btn-sm" onClick={() => updateStatus(r.id, 'rejected')} title={isAr ? 'رفض' : 'Reject'}>
                          <Icons.X size={14} />
                        </button>
                      )}
                    </div>
                  )}
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr><td colSpan={8} style={{ textAlign: 'center', padding: 28 }} className="text-muted">{isAr ? 'لا توجد أذونات مسجلة لهذا الشهر' : 'No permissions recorded for this month'}</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {modal && (
        <div className="modal-backdrop">
          <div className="modal-box">
            <div className="modal-header">
              <h3 className="card-title">{isAr ? 'تسجيل إذن أو إجازة' : 'Record Permission / Leave'}</h3>
              <button className="btn btn-ghost btn-sm" onClick={() => setModal(false)}><Icons.X size={18} /></button>
            </div>
            <form onSubmit={handleSubmit}>
              <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div className="grid-2">
                  <div className="form-group">
                    <label className="form-label">{isAr ? 'الموظف' : 'Employee'}</label>
                    <select className="form-control" value={form.employee_id} onChange={(e) => setForm({ ...form, employee_id: e.target.value })}>
                      {employees.map((e) => <option key={e.id} value={e.id}>{e.emp_code} — {e.full_name}</option>)}
                    </select>
                  </div>
                  <div className="form-group">
                    <label className="form-label">{isAr ? 'نوع الإذن / الإجازة' : 'Type'}</label>
                    <select className="form-control" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value, is_paid: e.target.value !== 'unpaid_leave' })}>
                      {PERM_TYPES.map((pt) => <option key={pt.value} value={pt.value}>{isAr ? pt.ar : pt.en}</option>)}
                    </select>
                  </div>
                </div>
                <div className="grid-3">
                  <div className="form-group">
                    <label className="form-label">{isDateRangeLeave ? (isAr ? 'من تاريخ' : 'From Date') : (isAr ? 'التاريخ' : 'Date')}</label>
                    <input
                      type="date"
                      className="form-control"
                      value={form.date}
                      onChange={(e) => {
                        const d = e.target.value;
                        setForm({ ...form, date: d, end_date: form.end_date < d ? d : form.end_date });
                      }}
                    />
                  </div>
                  {isDateRangeLeave ? (
                    <div className="form-group">
                      <label className="form-label">{isAr ? 'إلى تاريخ' : 'To Date'}</label>
                      <input type="date" min={form.date} className="form-control" value={form.end_date} onChange={(e) => setForm({ ...form, end_date: e.target.value })} />
                    </div>
                  ) : (
                    <div className="form-group">
                      <label className="form-label">{isAr ? 'عدد الساعات' : 'Hours'}</label>
                      <input type="number" step="0.5" className="form-control" value={form.hours} onChange={(e) => setForm({ ...form, hours: e.target.value })} />
                    </div>
                  )}
                  <div className="form-group">
                    <label className="form-label">{isAr ? 'الحالة' : 'Status'}</label>
                    <select className="form-control" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                      <option value="approved">{isAr ? 'معتمد فوراً' : 'Approved'}</option>
                      <option value="pending">{isAr ? 'قيد المراجعة' : 'Pending'}</option>
                    </select>
                  </div>
                </div>
                {!isDateRangeLeave && (
                  <div className="grid-2">
                    <div className="form-group">
                      <label className="form-label">{isAr ? 'من الساعة' : 'From'}</label>
                      <input type="time" className="form-control" value={form.from_time} onChange={(e) => setForm({ ...form, from_time: e.target.value })} />
                    </div>
                    <div className="form-group">
                      <label className="form-label">{isAr ? 'إلى الساعة' : 'To'}</label>
                      <input type="time" className="form-control" value={form.to_time} onChange={(e) => setForm({ ...form, to_time: e.target.value })} />
                    </div>
                  </div>
                )}
                <label className="flex items-center gap-2 text-sm font-bold">
                  <input type="checkbox" checked={form.is_paid} onChange={(e) => setForm({ ...form, is_paid: e.target.checked })} />
                  <span>{isAr ? 'إذن مدفوع (لا يخصم إلا إذا تجاوز الرصيد الشهري المجاني)' : 'Paid permission (deducted only if exceeding monthly free quota)'}</span>
                </label>
                <div className="form-group">
                  <label className="form-label">{isAr ? 'السبب / ملاحظات' : 'Reason'}</label>
                  <input className="form-control" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} />
                </div>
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
