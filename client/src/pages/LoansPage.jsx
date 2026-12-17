import React, { useEffect, useState } from 'react';
import { apiFetch, downloadFile } from '../api';
import { Icons } from '../components/Icons';

const fmt = (v) =>
  Number(v || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function LoansPage({ view = 'manage', month, lang, user, notify }) {
  const isAr = lang === 'ar';
  const canManage = user?.role === 'admin' || user?.permissions?.includes('payroll.calculate');

  // Manage state
  const [loans, setLoans] = useState([]);
  const [summary, setSummary] = useState({});
  const [employees, setEmployees] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);

  // Add loan modal
  const [addOpen, setAddOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    employee_id: '',
    total_amount: '',
    installments_count: 3,
    start_month: month || new Date().toISOString().slice(0, 7),
    reason: '',
    notes: '',
  });

  // Installments modal
  const [selectedLoan, setSelectedLoan] = useState(null);

  // Report state
  const [scope, setScope] = useState('monthly');
  const [selectedMonth, setSelectedMonth] = useState(month || new Date().toISOString().slice(0, 7));
  const [selectedYear, setSelectedYear] = useState(() => (month || new Date().toISOString().slice(0, 7)).slice(0, 4));
  const [departmentId, setDepartmentId] = useState('');
  const [instStatus, setInstStatus] = useState('');
  const [reportData, setReportData] = useState({ rows: [], summary: {} });

  useEffect(() => {
    if (month) {
      setSelectedMonth(month);
      setSelectedYear(month.slice(0, 4));
      setForm((f) => ({ ...f, start_month: month }));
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

  const loadLoans = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (statusFilter) qs.set('status', statusFilter);
      if (search.trim()) qs.set('search', search.trim());
      const d = await apiFetch(`/api/loans?${qs.toString()}`);
      setLoans(d.loans || []);
      setSummary(d.summary || {});
      if (selectedLoan) {
        const refreshed = (d.loans || []).find((x) => x.id === selectedLoan.id);
        if (refreshed) setSelectedLoan(refreshed);
      }
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  const buildReportQuery = () => {
    const qs = new URLSearchParams({ scope });
    if (scope === 'monthly') qs.set('month', selectedMonth);
    else qs.set('year', selectedYear);
    if (departmentId) qs.set('department_id', departmentId);
    if (instStatus) qs.set('status', instStatus);
    if (search.trim()) qs.set('search', search.trim());
    return qs.toString();
  };

  const loadReport = async () => {
    setLoading(true);
    try {
      const d = await apiFetch(`/api/loans/reports?${buildReportQuery()}`);
      setReportData(d);
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (view === 'manage') loadLoans();
    else loadReport();
  }, [view, statusFilter, search, scope, selectedMonth, selectedYear, departmentId, instStatus]);

  const handleCreateLoan = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiFetch('/api/loans', {
        method: 'POST',
        body: {
          ...form,
          employee_id: Number(form.employee_id),
          total_amount: Number(form.total_amount),
          installments_count: Number(form.installments_count),
        },
      });
      notify(isAr ? 'تم تسجيل السلفة وجدولة الأقساط بنجاح' : 'Loan & installments created');
      setAddOpen(false);
      setForm({
        employee_id: '',
        total_amount: '',
        installments_count: 3,
        start_month: month || new Date().toISOString().slice(0, 7),
        reason: '',
        notes: '',
      });
      loadLoans();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleLoanStatus = async (loan, nextStatus) => {
    try {
      await apiFetch(`/api/loans/${loan.id}`, { method: 'PATCH', body: { status: nextStatus } });
      notify(isAr ? 'تم تحديث حالة السلفة' : 'Loan status updated');
      loadLoans();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const handleDeleteLoan = async (loan) => {
    if (!window.confirm(isAr ? `هل تريد حذف السلفة ${loan.loan_code}؟` : `Delete loan ${loan.loan_code}?`)) return;
    try {
      await apiFetch(`/api/loans/${loan.id}`, { method: 'DELETE' });
      notify(isAr ? 'تم حذف السلفة' : 'Loan deleted');
      loadLoans();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const handleInstallmentStatus = async (inst, status) => {
    try {
      await apiFetch(`/api/loans/installments/${inst.id}`, { method: 'PATCH', body: { status } });
      notify(isAr ? 'تم تحديث حالة القسط' : 'Installment updated');
      loadLoans();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const loanStatusBadge = (st) => {
    if (st === 'completed') return <span className="badge badge-emerald">{isAr ? 'مسددة بالكامل' : 'Completed'}</span>;
    if (st === 'paused') return <span className="badge badge-amber">{isAr ? 'متوقفة مؤقتاً' : 'Paused'}</span>;
    if (st === 'cancelled') return <span className="badge badge-rose">{isAr ? 'ملغاة' : 'Cancelled'}</span>;
    return <span className="badge badge-indigo">{isAr ? 'سلفة نشطة' : 'Active'}</span>;
  };

  const instStatusBadge = (st) => {
    if (st === 'deducted') return <span className="badge badge-emerald">{isAr ? 'تم الخصم بالراتب' : 'Deducted'}</span>;
    if (st === 'paid_cash') return <span className="badge badge-sky">{isAr ? 'مسدد نقداً' : 'Paid Cash'}</span>;
    if (st === 'waived') return <span className="badge badge-slate">{isAr ? 'معفى / ملغى' : 'Waived'}</span>;
    return <span className="badge badge-amber">{isAr ? 'مستحق للخصم' : 'Pending'}</span>;
  };

  // ======================== REPORT VIEW (تقرير السلف) ========================
  if (view === 'report') {
    const rs = reportData.summary || {};
    const rRows = reportData.rows || [];
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
        <div className="card no-print">
          <div className="card-header" style={{ flexWrap: 'wrap', gap: 10 }}>
            <div>
              <h3 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Icons.FileText size={19} style={{ color: 'var(--primary)' }} />
                <span>{isAr ? 'تقرير السلف والأقساط الشهرية والسنوية' : 'Employee Loans & Installments Report'}</span>
              </h3>
              <div className="text-xs text-muted" style={{ marginTop: 3 }}>
                {scope === 'monthly'
                  ? (isAr ? `أقساط السلف المستحقة والمسددة لشهر ${selectedMonth}` : `Loan installments for ${selectedMonth}`)
                  : (isAr ? `أقساط السلف خلال عام ${selectedYear}` : `Loan installments for ${selectedYear}`)}
              </div>
            </div>

            <div className="flex gap-2" style={{ flexWrap: 'wrap' }}>
              <div className="tabs" style={{ margin: 0 }}>
                <button type="button" className={`tab-btn ${scope === 'monthly' ? 'active' : ''}`} onClick={() => setScope('monthly')}>
                  {isAr ? 'تقرير شهر معين' : 'Monthly'}
                </button>
                <button type="button" className={`tab-btn ${scope === 'yearly' ? 'active' : ''}`} onClick={() => setScope('yearly')}>
                  {isAr ? 'تقرير عام كامل' : 'Annual'}
                </button>
              </div>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => window.print()}>
                <Icons.Printer size={15} /> {isAr ? 'طباعة' : 'Print'}
              </button>
              <button
                type="button"
                className="btn btn-emerald btn-sm"
                onClick={() => downloadFile(`/api/loans/reports/export?${buildReportQuery()}`, `loans_report_${scope === 'yearly' ? selectedYear : selectedMonth}.xlsx`).catch((e) => notify(e.message, 'error'))}
              >
                <Icons.Download size={15} /> {isAr ? 'تصدير Excel' : 'Export Excel'}
              </button>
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
              <label className="form-label">{isAr ? 'حالة القسط' : 'Installment Status'}</label>
              <select className="form-control" value={instStatus} onChange={(e) => setInstStatus(e.target.value)}>
                <option value="">{isAr ? 'كل الحالات' : 'All'}</option>
                <option value="pending">{isAr ? 'مستحق للخصم' : 'Pending'}</option>
                <option value="deducted">{isAr ? 'تم الخصم بالراتب' : 'Deducted'}</option>
                <option value="paid_cash">{isAr ? 'مسدد نقداً' : 'Paid Cash'}</option>
                <option value="waived">{isAr ? 'معفى' : 'Waived'}</option>
              </select>
            </div>
            <div className="form-group">
              <label className="form-label">{isAr ? 'بحث' : 'Search'}</label>
              <input className="form-control" placeholder={isAr ? 'اسم الموظف / كود السلفة...' : 'Search...'} value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
          </div>
        </div>

        <div className="grid-kpi">
          <div className="kpi-card">
            <div>
              <div className="kpi-label">{isAr ? 'عدد الأقساط / الموظفين' : 'Installments / Staff'}</div>
              <div className="kpi-value">{rs.installments_count ?? 0}</div>
              <div className="kpi-sub">{rs.employees_count ?? 0} {isAr ? 'موظف' : 'employees'}</div>
            </div>
            <div className="kpi-icon" style={{ background: 'var(--primary-soft)', color: 'var(--primary)' }}><Icons.Users size={19} /></div>
          </div>
          <div className="kpi-card">
            <div>
              <div className="kpi-label">{isAr ? 'إجمالي الأقساط للفترة' : 'Total Due'}</div>
              <div className="kpi-value">{fmt(rs.total_due)}</div>
            </div>
            <div className="kpi-icon" style={{ background: '#f1f5f9', color: '#0f172a' }}><Icons.Coins size={19} /></div>
          </div>
          <div className="kpi-card">
            <div>
              <div className="kpi-label">{isAr ? 'إجمالي المخصوم / المسدد' : 'Collected / Deducted'}</div>
              <div className="kpi-value" style={{ color: 'var(--emerald)' }}>{fmt(rs.total_deducted)}</div>
            </div>
            <div className="kpi-icon" style={{ background: 'var(--emerald-soft)', color: 'var(--emerald)' }}><Icons.Check size={19} /></div>
          </div>
          <div className="kpi-card">
            <div>
              <div className="kpi-label">{isAr ? 'إجمالي الأقساط المعلقة' : 'Pending Deduction'}</div>
              <div className="kpi-value" style={{ color: 'var(--amber)' }}>{fmt(rs.total_pending)}</div>
            </div>
            <div className="kpi-icon" style={{ background: 'var(--amber-soft)', color: 'var(--amber)' }}><Icons.Clock size={19} /></div>
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <h3 className="card-title">{isAr ? `كشف تقرير السلف (${rRows.length})` : `Loans Report (${rRows.length})`}</h3>
          </div>
          <div className="table-wrap">
            {loading ? (
              <div style={{ padding: 28, textAlign: 'center' }}>...</div>
            ) : rRows.length === 0 ? (
              <div style={{ padding: 36, textAlign: 'center' }} className="text-muted">
                {isAr ? 'لا توجد أقساط سلف مسجلة لهذه الفترة' : 'No loan installments found for this period'}
              </div>
            ) : (
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{isAr ? 'م' : '#'}</th>
                    <th>{isAr ? 'رقم السلفة' : 'Loan #'}</th>
                    <th>{isAr ? 'الكود' : 'Code'}</th>
                    <th>{isAr ? 'الموظف' : 'Employee'}</th>
                    <th>{isAr ? 'القسم' : 'Department'}</th>
                    <th>{isAr ? 'شهر القسط' : 'Month'}</th>
                    <th>{isAr ? 'القسط' : 'Inst.'}</th>
                    <th>{isAr ? 'قيمة القسط' : 'Amount'}</th>
                    <th>{isAr ? 'إجمالي السلفة' : 'Total Loan'}</th>
                    <th>{isAr ? 'المتبقي' : 'Remaining'}</th>
                    <th>{isAr ? 'الحالة' : 'Status'}</th>
                    <th>{isAr ? 'السبب' : 'Reason'}</th>
                  </tr>
                </thead>
                <tbody>
                  {rRows.map((r, idx) => (
                    <tr key={r.id}>
                      <td>{idx + 1}</td>
                      <td><span className="badge badge-indigo">{r.loan_code}</span></td>
                      <td><span className="badge badge-slate">{r.emp_code}</span></td>
                      <td className="font-bold">{r.full_name}</td>
                      <td>{r.department_name_ar || '—'}</td>
                      <td><span className="badge badge-slate">{r.month}</span></td>
                      <td>{r.installment_no} / {r.installments_count}</td>
                      <td style={{ fontWeight: 800, color: 'var(--primary)' }}>{fmt(r.amount)}</td>
                      <td>{fmt(r.loan_total_amount)}</td>
                      <td style={{ color: r.loan_remaining_amount > 0 ? 'var(--rose)' : 'var(--emerald)', fontWeight: 700 }}>{fmt(r.loan_remaining_amount)}</td>
                      <td>{instStatusBadge(r.status)}</td>
                      <td className="text-xs text-muted">{r.loan_reason || '—'}</td>
                    </tr>
                  ))}
                  <tr style={{ fontWeight: 900, background: '#f8fafc', borderTop: '2px solid var(--border-strong)' }}>
                    <td colSpan={7} style={{ textAlign: 'center' }}>{isAr ? 'الإجمالي' : 'TOTAL'}</td>
                    <td style={{ color: 'var(--primary)', fontSize: 15 }}>{fmt(rs.total_due)}</td>
                    <td colSpan={4}>
                      <span className="text-xs text-muted">
                        {isAr ? `تم خصمه/سداده: ${fmt(rs.total_deducted)} | معلق: ${fmt(rs.total_pending)}` : `Collected: ${fmt(rs.total_deducted)} | Pending: ${fmt(rs.total_pending)}`}
                      </span>
                    </td>
                  </tr>
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>
    );
  }

  // ======================== MANAGE VIEW (السلف) ========================
  const previewMonthly =
    Number(form.total_amount || 0) > 0 && Number(form.installments_count || 1) > 0
      ? Math.round((Number(form.total_amount) / Number(form.installments_count)) * 100) / 100
      : 0;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="grid-kpi">
        <div className="kpi-card">
          <div>
            <div className="kpi-label">{isAr ? 'إجمالي السلف' : 'Total Loans'}</div>
            <div className="kpi-value">{summary.total_count ?? 0}</div>
            <div className="kpi-sub">{summary.active_count ?? 0} {isAr ? 'نشطة' : 'active'}</div>
          </div>
          <div className="kpi-icon" style={{ background: 'var(--primary-soft)', color: 'var(--primary)' }}><Icons.Coins size={20} /></div>
        </div>
        <div className="kpi-card">
          <div>
            <div className="kpi-label">{isAr ? 'إجمالي مبالغ السلف' : 'Total Loaned'}</div>
            <div className="kpi-value">{fmt(summary.total_amount)}</div>
          </div>
          <div className="kpi-icon" style={{ background: '#f1f5f9', color: '#0f172a' }}><Icons.Wallet size={20} /></div>
        </div>
        <div className="kpi-card">
          <div>
            <div className="kpi-label">{isAr ? 'إجمالي المسدد' : 'Total Paid'}</div>
            <div className="kpi-value" style={{ color: 'var(--emerald)' }}>{fmt(summary.total_paid)}</div>
          </div>
          <div className="kpi-icon" style={{ background: 'var(--emerald-soft)', color: 'var(--emerald)' }}><Icons.Check size={20} /></div>
        </div>
        <div className="kpi-card">
          <div>
            <div className="kpi-label">{isAr ? 'إجمالي المتبقي للتحصيل' : 'Total Remaining'}</div>
            <div className="kpi-value" style={{ color: 'var(--rose)' }}>{fmt(summary.total_remaining)}</div>
          </div>
          <div className="kpi-icon" style={{ background: 'var(--rose-soft)', color: 'var(--rose)' }}><Icons.Clock size={20} /></div>
        </div>
      </div>

      <div className="card">
        <div className="card-header" style={{ flexWrap: 'wrap', gap: 10 }}>
          <div>
            <h3 className="card-title">{isAr ? 'إدارة سلف الموظفين والجدولة الشهرية' : 'Employee Loans & Installments'}</h3>
            <div className="text-xs text-muted" style={{ marginTop: 3 }}>
              {isAr ? 'تُخصم الأقساط المستحقة تلقائياً عند احتساب مسير رواتب كل شهر' : 'Pending monthly installments are auto-deducted in payroll'}
            </div>
          </div>
          <div className="flex gap-2" style={{ flexWrap: 'wrap' }}>
            <select className="form-control" style={{ width: 155, padding: '6px 10px' }} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="">{isAr ? 'كل الحالات' : 'All Statuses'}</option>
              <option value="active">{isAr ? 'سلف نشطة' : 'Active'}</option>
              <option value="completed">{isAr ? 'مسددة بالكامل' : 'Completed'}</option>
              <option value="paused">{isAr ? 'متوقفة' : 'Paused'}</option>
              <option value="cancelled">{isAr ? 'ملغاة' : 'Cancelled'}</option>
            </select>
            <input className="form-control" style={{ width: 220, padding: '6px 10px' }} placeholder={isAr ? 'بحث بالاسم أو الكود...' : 'Search...'} value={search} onChange={(e) => setSearch(e.target.value)} />
            {canManage && (
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setAddOpen(true)}>
                <Icons.Plus size={15} /> {isAr ? 'تسجيل سلفة جديدة' : 'New Loan'}
              </button>
            )}
          </div>
        </div>

        <div className="table-wrap">
          {loading ? (
            <div style={{ padding: 28, textAlign: 'center' }}>...</div>
          ) : loans.length === 0 ? (
            <div style={{ padding: 38, textAlign: 'center' }} className="text-muted">
              {isAr ? 'لا توجد سلف مسجلة حالياً — اضغط "تسجيل سلفة جديدة" لإضافة سلفة.' : 'No loans recorded yet.'}
            </div>
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  <th>{isAr ? 'رقم السلفة' : 'Code'}</th>
                  <th>{isAr ? 'الموظف' : 'Employee'}</th>
                  <th>{isAr ? 'إجمالي السلفة' : 'Total'}</th>
                  <th>{isAr ? 'القسط الشهري' : 'Monthly'}</th>
                  <th>{isAr ? 'عدد الأقساط' : 'Months'}</th>
                  <th>{isAr ? 'بداية الخصم' : 'Start Month'}</th>
                  <th>{isAr ? 'المسدد / المتبقي' : 'Paid / Rem.'}</th>
                  <th>{isAr ? 'الحالة' : 'Status'}</th>
                  <th>{isAr ? 'الإجراءات' : 'Actions'}</th>
                </tr>
              </thead>
              <tbody>
                {loans.map((l) => {
                  const pct = l.total_amount > 0 ? Math.min(100, Math.round((l.paid_amount / l.total_amount) * 100)) : 0;
                  return (
                    <tr key={l.id}>
                      <td><span className="badge badge-indigo">{l.loan_code}</span></td>
                      <td>
                        <div className="font-bold">{l.full_name}</div>
                        <div className="text-xs text-muted">{l.emp_code} • {l.department_name_ar || '—'}</div>
                      </td>
                      <td style={{ fontWeight: 800 }}>{fmt(l.total_amount)}</td>
                      <td style={{ fontWeight: 700, color: 'var(--primary)' }}>{fmt(l.monthly_installment)}</td>
                      <td>{l.installments_count}</td>
                      <td><span className="badge badge-slate">{l.start_month}</span></td>
                      <td style={{ minWidth: 165 }}>
                        <div className="flex justify-between text-xs" style={{ marginBottom: 4 }}>
                          <span style={{ color: 'var(--emerald)', fontWeight: 700 }}>{fmt(l.paid_amount)}</span>
                          <span style={{ color: 'var(--rose)', fontWeight: 700 }}>{fmt(l.remaining_amount)}</span>
                        </div>
                        <div style={{ height: 6, borderRadius: 999, background: '#e2e8f0', overflow: 'hidden' }}>
                          <div style={{ width: `${pct}%`, height: '100%', background: 'var(--emerald)' }} />
                        </div>
                      </td>
                      <td>{loanStatusBadge(l.status)}</td>
                      <td>
                        <div className="flex gap-2">
                          <button type="button" className="btn btn-outline btn-sm" onClick={() => setSelectedLoan(l)}>
                            <Icons.Eye size={13} /> {isAr ? 'الأقساط' : 'Schedule'}
                          </button>
                          {canManage && l.status === 'active' && (
                            <button type="button" className="btn btn-ghost btn-sm" onClick={() => handleLoanStatus(l, 'paused')} title={isAr ? 'إيقاف مؤقت' : 'Pause'}>
                              {isAr ? 'إيقاف' : 'Pause'}
                            </button>
                          )}
                          {canManage && l.status === 'paused' && (
                            <button type="button" className="btn btn-emerald btn-sm" onClick={() => handleLoanStatus(l, 'active')}>
                              {isAr ? 'استئناف' : 'Resume'}
                            </button>
                          )}
                          {canManage && Number(l.paid_amount || 0) === 0 && (
                            <button type="button" className="btn btn-ghost btn-sm" style={{ color: 'var(--rose)' }} onClick={() => handleDeleteLoan(l)}>
                              <Icons.Trash size={14} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Add Loan Modal */}
      {addOpen && (
        <div className="modal-backdrop" onClick={() => setAddOpen(false)}>
          <div className="modal-box" style={{ maxWidth: 520 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3 className="modal-title">{isAr ? 'تسجيل سلفة جديدة للموظف' : 'New Employee Loan'}</h3>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAddOpen(false)}><Icons.X size={18} /></button>
            </div>
            <form onSubmit={handleCreateLoan}>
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
                <div className="grid-3">
                  <div className="form-group">
                    <label className="form-label">{isAr ? 'مبلغ السلفة (ج.م)' : 'Total Amount'}</label>
                    <input type="number" step="0.01" min="1" required className="form-control" value={form.total_amount} onChange={(e) => setForm({ ...form, total_amount: e.target.value })} />
                  </div>
                  <div className="form-group">
                    <label className="form-label">{isAr ? 'عدد الأقساط (شهور)' : 'Installments'}</label>
                    <input type="number" min="1" max="60" required className="form-control" value={form.installments_count} onChange={(e) => setForm({ ...form, installments_count: e.target.value })} />
                  </div>
                  <div className="form-group">
                    <label className="form-label">{isAr ? 'بداية الخصم' : 'Start Month'}</label>
                    <input type="month" required className="form-control" value={form.start_month} onChange={(e) => setForm({ ...form, start_month: e.target.value })} />
                  </div>
                </div>
                <div style={{ padding: '10px 14px', borderRadius: 10, background: 'var(--primary-soft)', color: 'var(--primary)', fontWeight: 700, fontSize: 13, display: 'flex', justifyContent: 'space-between' }}>
                  <span>{isAr ? 'القسط الشهري التقريبي:' : 'Monthly Installment:'}</span>
                  <span>{fmt(previewMonthly)} {isAr ? 'ج.م' : 'EGP'}</span>
                </div>
                <div className="form-group">
                  <label className="form-label">{isAr ? 'سبب السلفة' : 'Reason'}</label>
                  <input className="form-control" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} placeholder={isAr ? 'مثال: سلفة طارئة / ظرف عائلي...' : 'Loan reason...'} />
                </div>
                <div className="form-group">
                  <label className="form-label">{isAr ? 'ملاحظات' : 'Notes'}</label>
                  <textarea rows={2} className="form-control" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-outline" onClick={() => setAddOpen(false)}>{isAr ? 'إلغاء' : 'Cancel'}</button>
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  <Icons.Check size={15} /> {saving ? '...' : (isAr ? 'حفظ وجدولة الأقساط' : 'Save Loan')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Installments Schedule Modal */}
      {selectedLoan && (
        <div className="modal-backdrop" onClick={() => setSelectedLoan(null)}>
          <div className="modal-box" style={{ maxWidth: 640 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3 className="modal-title">{isAr ? `جدول أقساط السلفة ${selectedLoan.loan_code}` : `Loan ${selectedLoan.loan_code} Schedule`}</h3>
                <div className="text-xs text-muted">{selectedLoan.full_name} — {isAr ? 'الإجمالي:' : 'Total:'} {fmt(selectedLoan.total_amount)}</div>
              </div>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSelectedLoan(null)}><Icons.X size={18} /></button>
            </div>
            <div className="modal-body">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{isAr ? 'القسط' : '#'}</th>
                    <th>{isAr ? 'الشهر' : 'Month'}</th>
                    <th>{isAr ? 'المبلغ' : 'Amount'}</th>
                    <th>{isAr ? 'الحالة' : 'Status'}</th>
                    {canManage && <th>{isAr ? 'إجراء' : 'Action'}</th>}
                  </tr>
                </thead>
                <tbody>
                  {(selectedLoan.installments || []).map((inst) => (
                    <tr key={inst.id}>
                      <td>{inst.installment_no}</td>
                      <td><span className="badge badge-slate">{inst.month}</span></td>
                      <td className="font-bold">{fmt(inst.amount)}</td>
                      <td>{instStatusBadge(inst.status)}</td>
                      {canManage && (
                        <td>
                          <div className="flex gap-2">
                            {inst.status === 'pending' && (
                              <>
                                <button type="button" className="btn btn-emerald btn-sm" onClick={() => handleInstallmentStatus(inst, 'paid_cash')}>
                                  {isAr ? 'سداد نقدي' : 'Pay Cash'}
                                </button>
                                <button type="button" className="btn btn-outline btn-sm" onClick={() => handleInstallmentStatus(inst, 'waived')}>
                                  {isAr ? 'إعفاء' : 'Waive'}
                                </button>
                              </>
                            )}
                            {(inst.status === 'paid_cash' || inst.status === 'waived') && (
                              <button type="button" className="btn btn-ghost btn-sm" onClick={() => handleInstallmentStatus(inst, 'pending')}>
                                {isAr ? 'إعادة لمعلق' : 'Revert'}
                              </button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="modal-footer">
              <button type="button" className="btn btn-outline" onClick={() => setSelectedLoan(null)}>{isAr ? 'إغلاق' : 'Close'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
