import React, { useEffect, useState } from 'react';
import { apiFetch, downloadFile } from '../api';
import { Icons } from '../components/Icons';

const PENALTY_TYPES = [
  { value: 'absence_penalty', ar: 'جزاء غياب بدون إذن', en: 'Absence Penalty' },
  { value: 'late_penalty', ar: 'جزاء تأخير متكرر', en: 'Late Arrival Penalty' },
  { value: 'behavior_penalty', ar: 'جزاء سلوكي / إداري', en: 'Behavioral Penalty' },
  { value: 'damage_penalty', ar: 'جزاء إتلاف عهدة', en: 'Property Damage Penalty' },
  { value: 'administrative_penalty', ar: 'خصم جزائي إداري', en: 'Administrative Deduction' },
  { value: 'other', ar: 'جزاء أخرى', en: 'Other Penalty' },
];

const fmt = (v) =>
  Number(v || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function PenaltiesPage({ view = 'manage', month, lang, user, notify }) {
  const isAr = lang === 'ar';
  const canManage = user?.role === 'admin' || user?.permissions?.includes('payroll.calculate');

  const [scope, setScope] = useState('monthly');
  const [selectedMonth, setSelectedMonth] = useState(month || new Date().toISOString().slice(0, 7));
  const [selectedYear, setSelectedYear] = useState(() => (month || new Date().toISOString().slice(0, 7)).slice(0, 4));
  const [departmentId, setDepartmentId] = useState('');
  const [penaltyType, setPenaltyType] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');

  const [rows, setRows] = useState([]);
  const [summary, setSummary] = useState({});
  const [employees, setEmployees] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [loading, setLoading] = useState(false);

  const [addOpen, setAddOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    employee_id: '',
    penalty_date: new Date().toISOString().slice(0, 10),
    penalty_type: 'administrative_penalty',
    deduction_mode: 'days',
    days_count: 1,
    amount: '',
    reason: '',
    status: 'approved',
    notes: '',
  });

  useEffect(() => {
    if (month) {
      setSelectedMonth(month);
      setSelectedYear(month.slice(0, 4));
    }
  }, [month]);

  useEffect(() => {
    Promise.all([apiFetch('/api/employees'), apiFetch('/api/departments')])
      .then(([emps, depts]) => {
        setEmployees((emps || []).filter((e) => e.status !== 'terminated'));
        setDepartments(depts || []);
      })
      .catch(() => {});
  }, []);

  const buildQuery = () => {
    const qs = new URLSearchParams({ scope });
    if (scope === 'monthly') qs.set('month', selectedMonth);
    else qs.set('year', selectedYear);
    if (departmentId) qs.set('department_id', departmentId);
    if (penaltyType) qs.set('penalty_type', penaltyType);
    if (statusFilter) qs.set('status', statusFilter);
    if (search.trim()) qs.set('search', search.trim());
    return qs.toString();
  };

  const loadPenalties = async () => {
    setLoading(true);
    try {
      const d = await apiFetch(`/api/penalties?${buildQuery()}`);
      setRows(d.rows || []);
      setSummary(d.summary || {});
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPenalties();
  }, [view, scope, selectedMonth, selectedYear, departmentId, penaltyType, statusFilter, search]);

  const handleCreate = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiFetch('/api/penalties', {
        method: 'POST',
        body: {
          ...form,
          employee_id: Number(form.employee_id),
          days_count: form.deduction_mode === 'days' ? Number(form.days_count || 0) : 0,
          amount: form.amount !== '' ? Number(form.amount) : 0,
        },
      });
      notify(isAr ? 'تم تسجيل الجزاء بنجاح' : 'Penalty recorded');
      setAddOpen(false);
      setForm({
        employee_id: '',
        penalty_date: new Date().toISOString().slice(0, 10),
        penalty_type: 'administrative_penalty',
        deduction_mode: 'days',
        days_count: 1,
        amount: '',
        reason: '',
        status: 'approved',
        notes: '',
      });
      loadPenalties();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateStatus = async (row, nextStatus) => {
    try {
      await apiFetch(`/api/penalties/${row.id}`, { method: 'PATCH', body: { status: nextStatus } });
      notify(isAr ? 'تم تحديث حالة الجزاء' : 'Penalty status updated');
      loadPenalties();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const handleDelete = async (row) => {
    if (!window.confirm(isAr ? `هل تريد حذف الجزاء ${row.penalty_code}؟` : `Delete ${row.penalty_code}?`)) return;
    try {
      await apiFetch(`/api/penalties/${row.id}`, { method: 'DELETE' });
      notify(isAr ? 'تم حذف الجزاء' : 'Penalty deleted');
      loadPenalties();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const statusBadge = (st) => {
    if (st === 'deducted') return <span className="badge badge-emerald">{isAr ? 'تم الخصم بالراتب' : 'Deducted'}</span>;
    if (st === 'approved') return <span className="badge badge-rose">{isAr ? 'معتمد للخصم' : 'Approved'}</span>;
    if (st === 'cancelled') return <span className="badge badge-slate">{isAr ? 'ملغى' : 'Cancelled'}</span>;
    return <span className="badge badge-amber">{isAr ? 'قيد المراجعة' : 'Pending'}</span>;
  };

  const isReport = view === 'report';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="card no-print">
        <div className="card-header" style={{ flexWrap: 'wrap', gap: 10 }}>
          <div>
            <h3 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Icons.AlertTriangle size={19} style={{ color: 'var(--rose)' }} />
              <span>
                {isReport
                  ? (isAr ? 'تقرير الجزاءات والخصومات الإدارية' : 'Penalties & Sanctions Report')
                  : (isAr ? 'إدارة الجزاءات والخصومات' : 'Employee Penalties')}
              </span>
            </h3>
            <div className="text-xs text-muted" style={{ marginTop: 3 }}>
              {isAr
                ? 'تُخصم الجزاءات المعتمدة تلقائياً في مسير رواتب الشهر المحدد'
                : 'Approved penalties are deducted automatically when calculating monthly payroll'}
            </div>
          </div>

          <div className="flex gap-2" style={{ flexWrap: 'wrap' }}>
            <div className="tabs" style={{ margin: 0 }}>
              <button type="button" className={`tab-btn ${scope === 'monthly' ? 'active' : ''}`} onClick={() => setScope('monthly')}>
                {isAr ? 'شهري' : 'Monthly'}
              </button>
              <button type="button" className={`tab-btn ${scope === 'yearly' ? 'active' : ''}`} onClick={() => setScope('yearly')}>
                {isAr ? 'سنوي' : 'Annual'}
              </button>
            </div>
            {isReport && (
              <>
                <button type="button" className="btn btn-outline btn-sm" onClick={() => window.print()}>
                  <Icons.Printer size={15} /> {isAr ? 'طباعة' : 'Print'}
                </button>
                <button
                  type="button"
                  className="btn btn-emerald btn-sm"
                  onClick={() => downloadFile(`/api/penalties/reports/export?${buildQuery()}`, `penalties_report_${scope === 'yearly' ? selectedYear : selectedMonth}.xlsx`).catch((e) => notify(e.message, 'error'))}
                >
                  <Icons.Download size={15} /> {isAr ? 'تصدير Excel' : 'Export Excel'}
                </button>
              </>
            )}
            {!isReport && canManage && (
              <button type="button" className="btn btn-rose btn-sm" onClick={() => setAddOpen(true)}>
                <Icons.Plus size={15} /> {isAr ? 'تسجيل جزاء جديد' : 'New Penalty'}
              </button>
            )}
          </div>
        </div>

        <div className="card-body grid-4">
          {scope === 'monthly' ? (
            <div className="form-group">
              <label className="form-label">{isAr ? 'الشهر' : 'Month'}</label>
              <input type="month" className="form-control" value={selectedMonth} onChange={(e) => setSelectedMonth(e.target.value)} />
            </div>
          ) : (
            <div className="form-group">
              <label className="form-label">{isAr ? 'السنة' : 'Year'}</label>
              <input type="number" min="2020" max="2099" className="form-control" value={selectedYear} onChange={(e) => setSelectedYear(e.target.value)} />
            </div>
          )}
          <div className="form-group">
            <label className="form-label">{isAr ? 'القسم' : 'Department'}</label>
            <select className="form-control" value={departmentId} onChange={(e) => setDepartmentId(e.target.value)}>
              <option value="">{isAr ? 'كل الأقسام' : 'All Departments'}</option>
              {departments.map((d) => <option key={d.id} value={d.id}>{isAr ? d.name_ar : d.name_en}</option>)}
            </select>
          </div>
          <div className="form-group">
            <label className="form-label">{isAr ? 'نوع الجزاء' : 'Penalty Type'}</label>
            <select className="form-control" value={penaltyType} onChange={(e) => setPenaltyType(e.target.value)}>
              <option value="">{isAr ? 'جميع الأنواع' : 'All Types'}</option>
              {PENALTY_TYPES.map((p) => <option key={p.value} value={p.value}>{isAr ? p.ar : p.en}</option>)}
            </select>
          </div>
          <div className="form-group">
            <label className="form-label">{isAr ? 'الحالة / البحث' : 'Status / Search'}</label>
            <div className="flex gap-2">
              <select className="form-control" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                <option value="">{isAr ? 'الكل' : 'All'}</option>
                <option value="approved">{isAr ? 'معتمد للخصم' : 'Approved'}</option>
                <option value="deducted">{isAr ? 'تم الخصم' : 'Deducted'}</option>
                <option value="pending">{isAr ? 'قيد المراجعة' : 'Pending'}</option>
                <option value="cancelled">{isAr ? 'ملغى' : 'Cancelled'}</option>
              </select>
              <input className="form-control" placeholder={isAr ? 'بحث...' : 'Search...'} value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
          </div>
        </div>
      </div>

      <div className="grid-kpi">
        <div className="kpi-card">
          <div>
            <div className="kpi-label">{isAr ? 'عدد الجزاءات' : 'Penalties Count'}</div>
            <div className="kpi-value">{summary.total_count ?? 0}</div>
            <div className="kpi-sub">{summary.employees_count ?? 0} {isAr ? 'موظف' : 'employees'}</div>
          </div>
          <div className="kpi-icon" style={{ background: 'var(--rose-soft)', color: 'var(--rose)' }}><Icons.AlertTriangle size={20} /></div>
        </div>
        <div className="kpi-card">
          <div>
            <div className="kpi-label">{isAr ? 'إجمالي أيام الجزاء' : 'Total Penalty Days'}</div>
            <div className="kpi-value" style={{ color: '#b45309' }}>{summary.total_days ?? 0}</div>
          </div>
          <div className="kpi-icon" style={{ background: '#fef3c7', color: '#b45309' }}><Icons.Clock size={20} /></div>
        </div>
        <div className="kpi-card">
          <div>
            <div className="kpi-label">{isAr ? 'إجمالي قيمة الجزاءات' : 'Total Penalty Amount'}</div>
            <div className="kpi-value" style={{ color: 'var(--rose)' }}>{fmt(summary.total_amount)}</div>
          </div>
          <div className="kpi-icon" style={{ background: 'var(--rose-soft)', color: 'var(--rose)' }}><Icons.Minus size={20} /></div>
        </div>
        <div className="kpi-card">
          <div>
            <div className="kpi-label">{isAr ? 'تم خصمه بالرواتب' : 'Deducted in Payroll'}</div>
            <div className="kpi-value" style={{ color: 'var(--emerald)' }}>{fmt(summary.deducted_amount)}</div>
          </div>
          <div className="kpi-icon" style={{ background: 'var(--emerald-soft)', color: 'var(--emerald)' }}><Icons.Check size={20} /></div>
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <h3 className="card-title">
            {isReport ? (isAr ? `تقرير الجزاءات (${rows.length})` : `Penalties Report (${rows.length})`) : (isAr ? `سجل الجزاءات (${rows.length})` : `Penalties List (${rows.length})`)}
          </h3>
        </div>
        <div className="table-wrap">
          {loading ? (
            <div style={{ padding: 28, textAlign: 'center' }}>...</div>
          ) : rows.length === 0 ? (
            <div style={{ padding: 38, textAlign: 'center' }} className="text-muted">
              {isAr ? 'لا توجد جزاءات مسجلة لهذه الفترة' : 'No penalties found for this period'}
            </div>
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  <th>{isAr ? 'رقم الجزاء' : 'Code'}</th>
                  <th>{isAr ? 'الموظف' : 'Employee'}</th>
                  <th>{isAr ? 'التاريخ / الشهر' : 'Date / Month'}</th>
                  <th>{isAr ? 'نوع الجزاء' : 'Type'}</th>
                  <th>{isAr ? 'الأيام' : 'Days'}</th>
                  <th>{isAr ? 'قيمة الخصم' : 'Amount'}</th>
                  <th>{isAr ? 'السبب' : 'Reason'}</th>
                  <th>{isAr ? 'الحالة' : 'Status'}</th>
                  {!isReport && canManage && <th className="no-print">{isAr ? 'الإجراءات' : 'Actions'}</th>}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td><span className="badge badge-slate">{r.penalty_code}</span></td>
                    <td>
                      <div className="font-bold">{r.full_name}</div>
                      <div className="text-xs text-muted">{r.emp_code} • {r.department_name_ar || '—'}</div>
                    </td>
                    <td>
                      <div>{r.penalty_date}</div>
                      <div className="text-xs text-muted">{r.month}</div>
                    </td>
                    <td>{isAr ? r.penalty_type_ar : r.penalty_type_en}</td>
                    <td>{r.days_count ? `${r.days_count} ${isAr ? 'يوم' : 'd'}` : '—'}</td>
                    <td style={{ fontWeight: 800, color: 'var(--rose)' }}>{fmt(r.amount)}</td>
                    <td className="text-xs text-muted">{r.reason || '—'}</td>
                    <td>{statusBadge(r.status)}</td>
                    {!isReport && canManage && (
                      <td className="no-print">
                        <div className="flex gap-2">
                          {r.status === 'pending' && (
                            <button type="button" className="btn btn-emerald btn-sm" onClick={() => handleUpdateStatus(r, 'approved')}>
                              {isAr ? 'اعتماد' : 'Approve'}
                            </button>
                          )}
                          {r.status === 'approved' && (
                            <button type="button" className="btn btn-outline btn-sm" onClick={() => handleUpdateStatus(r, 'cancelled')}>
                              {isAr ? 'إلغاء' : 'Cancel'}
                            </button>
                          )}
                          {r.status !== 'deducted' && (
                            <button type="button" className="btn btn-ghost btn-sm" style={{ color: 'var(--rose)' }} onClick={() => handleDelete(r)}>
                              <Icons.Trash size={14} />
                            </button>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
                <tr style={{ fontWeight: 900, background: '#f8fafc', borderTop: '2px solid var(--border-strong)' }}>
                  <td colSpan={4} style={{ textAlign: 'center' }}>{isAr ? 'الإجمالي' : 'TOTAL'}</td>
                  <td style={{ color: '#b45309' }}>{summary.total_days ?? 0}</td>
                  <td style={{ color: 'var(--rose)', fontSize: 15 }}>{fmt(summary.total_amount)}</td>
                  <td colSpan={!isReport && canManage ? 3 : 2}></td>
                </tr>
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Add Penalty Modal */}
      {addOpen && (
        <div className="modal-backdrop" onClick={() => setAddOpen(false)}>
          <div className="modal-box" style={{ maxWidth: 540 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3 className="modal-title">{isAr ? 'تسجيل جزاء جديد على موظف' : 'Record Employee Penalty'}</h3>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAddOpen(false)}><Icons.X size={18} /></button>
            </div>
            <form onSubmit={handleCreate}>
              <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 13 }}>
                <div className="form-group">
                  <label className="form-label">{isAr ? 'الموظف' : 'Employee'}</label>
                  <select className="form-control" required value={form.employee_id} onChange={(e) => setForm({ ...form, employee_id: e.target.value })}>
                    <option value="">{isAr ? 'اختر الموظف...' : 'Select employee...'}</option>
                    {employees.map((e) => (
                      <option key={e.id} value={e.id}>{e.emp_code} — {e.full_name}</option>
                    ))}
                  </select>
                </div>
                <div className="grid-2">
                  <div className="form-group">
                    <label className="form-label">{isAr ? 'تاريخ الجزاء' : 'Date'}</label>
                    <input type="date" required className="form-control" value={form.penalty_date} onChange={(e) => setForm({ ...form, penalty_date: e.target.value })} />
                  </div>
                  <div className="form-group">
                    <label className="form-label">{isAr ? 'نوع الجزاء' : 'Penalty Type'}</label>
                    <select className="form-control" value={form.penalty_type} onChange={(e) => setForm({ ...form, penalty_type: e.target.value })}>
                      {PENALTY_TYPES.map((p) => <option key={p.value} value={p.value}>{isAr ? p.ar : p.en}</option>)}
                    </select>
                  </div>
                </div>
                <div className="grid-3">
                  <div className="form-group">
                    <label className="form-label">{isAr ? 'طريقة الاحتساب' : 'Mode'}</label>
                    <select className="form-control" value={form.deduction_mode} onChange={(e) => setForm({ ...form, deduction_mode: e.target.value })}>
                      <option value="days">{isAr ? 'خصم بالأيام' : 'By Days'}</option>
                      <option value="fixed">{isAr ? 'مبلغ مقطوع' : 'Fixed Amount'}</option>
                    </select>
                  </div>
                  {form.deduction_mode === 'days' && (
                    <div className="form-group">
                      <label className="form-label">{isAr ? 'عدد الأيام' : 'Days'}</label>
                      <input type="number" step="0.25" min="0.25" className="form-control" value={form.days_count} onChange={(e) => setForm({ ...form, days_count: e.target.value })} />
                    </div>
                  )}
                  <div className="form-group">
                    <label className="form-label">
                      {form.deduction_mode === 'days'
                        ? (isAr ? 'القيمة (تلقائي إذا تُرك فارغاً)' : 'Amount (auto if blank)')
                        : (isAr ? 'قيمة الخصم (ج.م)' : 'Amount')}
                    </label>
                    <input type="number" step="0.01" min="0" required={form.deduction_mode === 'fixed'} className="form-control" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} placeholder={form.deduction_mode === 'days' ? (isAr ? 'يحسب من أجر اليوم' : 'Auto') : '0.00'} />
                  </div>
                </div>
                <div className="grid-2">
                  <div className="form-group">
                    <label className="form-label">{isAr ? 'الحالة' : 'Status'}</label>
                    <select className="form-control" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                      <option value="approved">{isAr ? 'معتمد للخصم بالراتب' : 'Approved'}</option>
                      <option value="pending">{isAr ? 'قيد المراجعة' : 'Pending'}</option>
                    </select>
                  </div>
                  <div className="form-group">
                    <label className="form-label">{isAr ? 'السبب / المخالفة' : 'Reason'}</label>
                    <input className="form-control" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} placeholder={isAr ? 'مثال: تأخير متكرر / مخالفة...' : 'Reason...'} />
                  </div>
                </div>
                <div className="form-group">
                  <label className="form-label">{isAr ? 'ملاحظات' : 'Notes'}</label>
                  <textarea rows={2} className="form-control" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-outline" onClick={() => setAddOpen(false)}>{isAr ? 'إلغاء' : 'Cancel'}</button>
                <button type="submit" className="btn btn-rose" disabled={saving}>
                  <Icons.Check size={15} /> {saving ? '...' : (isAr ? 'تسجيل الجزاء' : 'Save Penalty')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
