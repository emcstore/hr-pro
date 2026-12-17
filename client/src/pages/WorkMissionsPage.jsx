import React, { useEffect, useState } from 'react';
import { apiFetch } from '../api';
import { Icons } from '../components/Icons';

export default function WorkMissionsPage({ month, lang, user, notify }) {
  const [missions, setMissions] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [modal, setModal] = useState(false);
  const [form, setForm] = useState({
    employee_id: '',
    date: new Date().toISOString().slice(0, 10),
    from_time: '09:00',
    to_time: '14:00',
    destination: '',
    reason: '',
    status: 'approved',
  });

  const isAr = lang === 'ar';
  const canManage = user.role === 'admin' || user.permissions?.includes('permissions.manage');

  const calcHours = (from, to) => {
    if (!from || !to) return 0;
    const [fh, fm] = from.split(':').map(Number);
    const [th, tm] = to.split(':').map(Number);
    if (Number.isNaN(fh) || Number.isNaN(th)) return 0;
    return Math.max(0, Math.round((((th * 60 + tm) - (fh * 60 + fm)) / 60) * 100) / 100);
  };

  const load = async () => {
    try {
      const qs = new URLSearchParams({ month });
      if (statusFilter) qs.set('status', statusFilter);
      const [rows, emps] = await Promise.all([
        apiFetch(`/api/work-missions?${qs.toString()}`),
        apiFetch('/api/employees'),
      ]);
      setMissions(rows);
      setEmployees(emps);
      if (!form.employee_id && emps.length > 0) {
        setForm((f) => ({ ...f, employee_id: emps[0].id }));
      }
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  useEffect(() => {
    load();
  }, [month, statusFilter]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      await apiFetch('/api/work-missions', { method: 'POST', body: form });
      notify(isAr ? 'تم تسجيل مأمورية العمل بنجاح' : 'Work mission recorded');
      setModal(false);
      setForm((f) => ({ ...f, destination: '', reason: '' }));
      load();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const updateStatus = async (id, status) => {
    try {
      const res = await apiFetch(`/api/work-missions/${id}/status`, { method: 'PATCH', body: { status } });
      if (res.autoWhatsApp?.ok) {
        notify(isAr ? 'تم تحديث حالة المأمورية وإرسال إشعار واتساب تلقائي للموظف' : 'Status updated & WhatsApp sent');
      } else {
        notify(isAr ? 'تم تحديث حالة المأمورية' : 'Status updated');
      }
      load();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm(isAr ? 'هل تريد حذف سجل المأمورية؟' : 'Delete work mission?')) return;
    try {
      await apiFetch(`/api/work-missions/${id}`, { method: 'DELETE' });
      notify(isAr ? 'تم حذف المأمورية' : 'Work mission deleted');
      load();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const approvedCount = missions.filter((m) => m.status === 'approved').length;
  const pendingCount = missions.filter((m) => m.status === 'pending').length;
  const totalHours = Math.round(missions.filter((m) => m.status === 'approved').reduce((s, m) => s + Number(m.hours || 0), 0) * 100) / 100;
  const formHours = calcHours(form.from_time, form.to_time);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* Summary KPIs */}
      <div className="grid-kpi">
        <div className="kpi-card">
          <div>
            <div className="kpi-label">{isAr ? 'إجمالي المأموريات' : 'Total Missions'}</div>
            <div className="kpi-value">{missions.length}</div>
          </div>
          <div className="kpi-icon" style={{ background: 'var(--primary-soft)', color: 'var(--primary)' }}><Icons.Briefcase size={20} /></div>
        </div>
        <div className="kpi-card">
          <div>
            <div className="kpi-label">{isAr ? 'مأموريات معتمدة' : 'Approved'}</div>
            <div className="kpi-value" style={{ color: 'var(--emerald)' }}>{approvedCount}</div>
          </div>
          <div className="kpi-icon" style={{ background: 'var(--emerald-soft)', color: 'var(--emerald)' }}><Icons.Check size={20} /></div>
        </div>
        <div className="kpi-card">
          <div>
            <div className="kpi-label">{isAr ? 'قيد المراجعة' : 'Pending'}</div>
            <div className="kpi-value" style={{ color: 'var(--amber)' }}>{pendingCount}</div>
          </div>
          <div className="kpi-icon" style={{ background: 'var(--amber-soft)', color: 'var(--amber)' }}><Icons.Clock size={20} /></div>
        </div>
        <div className="kpi-card">
          <div>
            <div className="kpi-label">{isAr ? 'ساعات المأموريات المعتمدة' : 'Approved Hours'}</div>
            <div className="kpi-value" style={{ color: 'var(--sky)' }}>{totalHours}</div>
          </div>
          <div className="kpi-icon" style={{ background: 'var(--sky-soft)', color: 'var(--sky)' }}><Icons.Clock size={20} /></div>
        </div>
      </div>

      {/* Main Card */}
      <div className="card">
        <div className="card-header">
          <div>
            <h3 className="card-title">{isAr ? 'إدارة مأموريات العمل' : 'Work Missions Management'}</h3>
            <div className="text-xs text-muted" style={{ marginTop: 3 }}>
              {isAr ? 'تُسجل المأموريات من ساعة محددة إلى ساعة محددة مع جهة وسبب المأمورية وتُحتسب كدوام كامل' : 'Track work missions by time range, destination, and reason'}
            </div>
          </div>

          <div className="flex items-center gap-2" style={{ flexWrap: 'wrap' }}>
            <div className="tabs">
              <button className={`tab-btn ${statusFilter === '' ? 'active' : ''}`} onClick={() => setStatusFilter('')}>
                {isAr ? 'الكل' : 'All'}
              </button>
              <button className={`tab-btn ${statusFilter === 'pending' ? 'active' : ''}`} onClick={() => setStatusFilter('pending')}>
                {isAr ? 'قيد المراجعة' : 'Pending'}
              </button>
              <button className={`tab-btn ${statusFilter === 'approved' ? 'active' : ''}`} onClick={() => setStatusFilter('approved')}>
                {isAr ? 'معتمد' : 'Approved'}
              </button>
              <button className={`tab-btn ${statusFilter === 'rejected' ? 'active' : ''}`} onClick={() => setStatusFilter('rejected')}>
                {isAr ? 'مرفوض' : 'Rejected'}
              </button>
            </div>

            {canManage && (
              <button className="btn btn-primary" onClick={() => setModal(true)}>
                <Icons.Plus size={16} /> {isAr ? 'تسجيل مأمورية عمل' : 'New Work Mission'}
              </button>
            )}
          </div>
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>{isAr ? 'الموظف' : 'Employee'}</th>
                <th>{isAr ? 'التاريخ' : 'Date'}</th>
                <th>{isAr ? 'من الساعة ← إلى الساعة' : 'Time Range'}</th>
                <th>{isAr ? 'جهة المأمورية' : 'Destination'}</th>
                <th>{isAr ? 'سبب المأمورية' : 'Reason'}</th>
                <th>{isAr ? 'الحالة' : 'Status'}</th>
                <th>{isAr ? 'الإجراءات' : 'Actions'}</th>
              </tr>
            </thead>
            <tbody>
              {missions.map((m) => (
                <tr key={m.id}>
                  <td>
                    <div className="font-bold">{m.full_name}</div>
                    <div className="text-xs text-muted">{m.emp_code} • {m.department_name_ar}</div>
                  </td>
                  <td>{m.date}</td>
                  <td>
                    <span className="badge badge-indigo">{m.from_time} ← {m.to_time}</span>
                    <div className="text-xs text-muted" style={{ marginTop: 3 }}>{m.hours} {isAr ? 'ساعة' : 'h'}</div>
                  </td>
                  <td className="font-bold">{m.destination}</td>
                  <td className="text-sm text-muted">{m.reason}</td>
                  <td>
                    <span className={`badge ${m.status === 'approved' ? 'badge-emerald' : m.status === 'rejected' ? 'badge-rose' : 'badge-amber'}`}>
                      {m.status === 'approved' ? (isAr ? 'معتمد' : 'Approved') : m.status === 'rejected' ? (isAr ? 'مرفوض' : 'Rejected') : (isAr ? 'قيد المراجعة' : 'Pending')}
                    </span>
                  </td>
                  <td>
                    {canManage && (
                      <div className="flex gap-2">
                        {m.status !== 'approved' && (
                          <button className="btn btn-emerald btn-sm" onClick={() => updateStatus(m.id, 'approved')} title={isAr ? 'اعتماد' : 'Approve'}>
                            <Icons.Check size={14} />
                          </button>
                        )}
                        {m.status !== 'rejected' && (
                          <button className="btn btn-rose btn-sm" onClick={() => updateStatus(m.id, 'rejected')} title={isAr ? 'رفض' : 'Reject'}>
                            <Icons.X size={14} />
                          </button>
                        )}
                        <button className="btn btn-outline btn-sm" style={{ color: 'var(--rose)' }} onClick={() => handleDelete(m.id)}>
                          <Icons.Trash size={14} />
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
              {missions.length === 0 && (
                <tr>
                  <td colSpan={7} style={{ textAlign: 'center', padding: 28 }} className="text-muted">
                    {isAr ? 'لا توجد مأموريات عمل مسجلة لهذا الشهر' : 'No work missions found for this month'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add Work Mission Modal */}
      {modal && (
        <div className="modal-backdrop">
          <div className="modal-box">
            <div className="modal-header">
              <h3 className="card-title">{isAr ? 'تسجيل مأمورية عمل جديدة' : 'Record Work Mission'}</h3>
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
                    <label className="form-label">{isAr ? 'تاريخ المأمورية' : 'Mission Date'}</label>
                    <input type="date" required className="form-control" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
                  </div>
                </div>

                <div className="grid-3">
                  <div className="form-group">
                    <label className="form-label">{isAr ? 'من الساعة *' : 'From Time *'}</label>
                    <input type="time" required className="form-control" value={form.from_time} onChange={(e) => setForm({ ...form, from_time: e.target.value })} />
                  </div>
                  <div className="form-group">
                    <label className="form-label">{isAr ? 'إلى الساعة *' : 'To Time *'}</label>
                    <input type="time" required className="form-control" value={form.to_time} onChange={(e) => setForm({ ...form, to_time: e.target.value })} />
                  </div>
                  <div className="form-group">
                    <label className="form-label">{isAr ? 'الحالة' : 'Status'}</label>
                    <select className="form-control" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                      <option value="approved">{isAr ? 'معتمد فوراً' : 'Approved'}</option>
                      <option value="pending">{isAr ? 'قيد المراجعة' : 'Pending'}</option>
                    </select>
                  </div>
                </div>

                <div className="badge badge-indigo" style={{ padding: '8px 12px', borderRadius: 9, justifyContent: 'flex-start' }}>
                  {isAr ? `مدة المأمورية المحسوبة: ${formHours} ساعة` : `Calculated Duration: ${formHours} hour(s)`}
                </div>

                <div className="form-group">
                  <label className="form-label">{isAr ? 'جهة المأمورية *' : 'Destination *'}</label>
                  <input
                    required
                    className="form-control"
                    placeholder={isAr ? 'مثال: البنك الأهلي / فرع الإسكندرية / مصلحة الضرائب...' : 'e.g. Client site / Bank / Tax Authority...'}
                    value={form.destination}
                    onChange={(e) => setForm({ ...form, destination: e.target.value })}
                  />
                </div>

                <div className="form-group">
                  <label className="form-label">{isAr ? 'سبب المأمورية *' : 'Reason *'}</label>
                  <textarea
                    rows={3}
                    required
                    className="form-control"
                    placeholder={isAr ? 'اكتب تفاصيل وسبب مأمورية العمل...' : 'Describe mission purpose...'}
                    value={form.reason}
                    onChange={(e) => setForm({ ...form, reason: e.target.value })}
                  />
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-outline" onClick={() => setModal(false)}>{isAr ? 'إلغاء' : 'Cancel'}</button>
                <button type="submit" className="btn btn-primary">{isAr ? 'حفظ المأمورية' : 'Save Mission'}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
