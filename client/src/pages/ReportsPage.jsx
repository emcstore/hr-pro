import React, { useEffect, useState } from 'react';
import { apiFetch, downloadFile } from '../api';
import { Icons } from '../components/Icons';

const REPORT_META = {
  employees: { ar: 'تقرير الموظفين والمؤهلات', en: 'Employees & Qualifications Report' },
  attendance: { ar: 'تقرير الحضور والغياب الشهري', en: 'Monthly Attendance Report' },
  permissions: { ar: 'تقرير الأذونات والإجازات', en: 'Leaves & Permissions Report' },
  payroll: { ar: 'تقرير الرواتب وطرق الصرف', en: 'Payroll & Payouts Report' },
  settlements: { ar: 'تقرير تسويات التعيين والخصومات', en: 'Hiring Settlements Report' },
  communications: { ar: 'تقرير الإيميلات والواتساب', en: 'Email & WhatsApp Logs Report' },
};

const SUMMARY_LABELS_AR = {
  count: 'عدد التسويات',
  insured_count: 'موظفون مؤمن عليهم',
  uninsured_count: 'موظفون غير مؤمن عليهم',
  total_settlement_days: 'إجمالي أيام التسوية',
  total_settlement_deduction: 'إجمالي قيمة التسويات (ج.م)',
};

export default function ReportsPage({ reportType = 'employees', titleOverride = '', month, lang, notify }) {
  const [departmentId, setDepartmentId] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [settlementScope, setSettlementScope] = useState('month');
  const [isInsuredFilter, setIsInsuredFilter] = useState('');
  const [searchQ, setSearchQ] = useState('');
  const [departments, setDepartments] = useState([]);
  const [report, setReport] = useState({ rows: [], summary: {} });
  const [leaveBalances, setLeaveBalances] = useState([]);
  const [loading, setLoading] = useState(false);

  const isAr = lang === 'ar';
  const meta = REPORT_META[reportType] || REPORT_META.employees;
  const pageTitle = titleOverride || (isAr ? meta.ar : meta.en);

  useEffect(() => {
    apiFetch('/api/departments').then(setDepartments).catch(() => {});
  }, []);

  useEffect(() => {
    setPaymentMethod('');
    setStatusFilter('');
    setIsInsuredFilter('');
    setSearchQ('');
  }, [reportType]);

  const buildQuery = () => {
    const qs = new URLSearchParams({ type: reportType, month });
    if (departmentId) qs.set('department_id', departmentId);
    if (paymentMethod) qs.set('payment_method', paymentMethod);
    if (statusFilter) qs.set('status', statusFilter);
    if (reportType === 'settlements') {
      qs.set('scope', settlementScope);
      qs.set('year', String(month || '').slice(0, 4));
      if (isInsuredFilter !== '') qs.set('is_insured', isInsuredFilter);
      if (searchQ.trim()) qs.set('q', searchQ.trim());
    }
    return qs.toString();
  };

  useEffect(() => {
    let active = true;
    const loadReport = async () => {
      setLoading(true);
      try {
        const data = await apiFetch(`/api/reports?${buildQuery()}`);
        if (active) setReport(data);
      } catch (err) {
        notify(err.message, 'error');
      } finally {
        if (active) setLoading(false);
      }
    };
    loadReport();
    return () => { active = false; };
  }, [reportType, month, departmentId, paymentMethod, statusFilter, settlementScope, isInsuredFilter, searchQ]);

  const handleExport = () => {
    downloadFile(`/api/reports/export?${buildQuery()}`, `hr_report_${reportType}_${month}.xlsx`).catch((err) =>
      notify(err.message, 'error')
    );
  };

  const summaryEntries = Object.entries(report.summary || {});

  useEffect(() => {
    if (reportType !== 'permissions') return;
    Promise.all([apiFetch('/api/employees'), apiFetch('/api/permissions')])
      .then(([emps, perms]) => {
        const empList = Array.isArray(emps) ? emps : [];
        const permList = Array.isArray(perms) ? perms : [];
        const rows = empList.map((emp) => {
          const casualQuota = Number(emp.casual_leave_quota ?? 6);
          const annualQuota = Number(emp.annual_leave_quota ?? (emp.is_insured ? 24 : 0));
          const casualTaken = permList
            .filter((p) => p.employee_id === emp.id && p.type === 'casual_leave' && p.status === 'approved')
            .reduce((s, p) => s + Number(p.days_count || 1), 0);
          const annualTaken = permList
            .filter((p) => p.employee_id === emp.id && p.type === 'annual_leave' && p.status === 'approved')
            .reduce((s, p) => s + Number(p.days_count || 1), 0);
          return {
            id: emp.id,
            emp_code: emp.emp_code,
            full_name: emp.full_name,
            is_insured: Boolean(emp.is_insured),
            casualQuota,
            casualTaken,
            casualRemaining: Math.max(0, casualQuota - casualTaken),
            annualQuota,
            annualTaken,
            annualRemaining: Math.max(0, annualQuota - annualTaken),
          };
        });
        setLeaveBalances(rows);
      })
      .catch(() => {});
  }, [reportType]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* Header & Filters */}
      <div className="card no-print">
        <div className="card-header">
          <div>
            <h3 className="card-title">{pageTitle}</h3>
            <div className="text-xs text-muted" style={{ marginTop: 3 }}>
              {isAr ? `الفترة: ${month} • إجمالي السجلات: ${report.rows.length}` : `Period: ${month} • Rows: ${report.rows.length}`}
            </div>
          </div>
          <div className="flex gap-2">
            <button className="btn btn-outline btn-sm" onClick={() => window.print()}>
              <Icons.Printer size={15} /> {isAr ? 'طباعة التقرير' : 'Print'}
            </button>
            <button className="btn btn-emerald btn-sm" onClick={handleExport}>
              <Icons.Download size={15} /> {isAr ? 'تصدير Excel' : 'Export Excel'}
            </button>
          </div>
        </div>

        {reportType !== 'communications' && (
          <div className="card-body grid-3">
            <div className="form-group">
              <label className="form-label">{isAr ? 'تصفية بالقسم' : 'Department'}</label>
              <select className="form-control" value={departmentId} onChange={(e) => setDepartmentId(e.target.value)}>
                <option value="">{isAr ? 'كل الأقسام' : 'All Departments'}</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>{isAr ? d.name_ar : d.name_en}</option>
                ))}
              </select>
            </div>

            {(reportType === 'employees' || reportType === 'payroll') && (
              <div className="form-group">
                <label className="form-label">{isAr ? 'طريقة الصرف' : 'Payment Method'}</label>
                <select className="form-control" value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)}>
                  <option value="">{isAr ? 'الكل (فيزا + كاش + شيك)' : 'All Methods'}</option>
                  <option value="bank_transfer">{isAr ? 'تحويل بنكي (فيزا)' : 'Bank / Visa'}</option>
                  <option value="cash">{isAr ? 'نقدي (كاش)' : 'Cash'}</option>
                  <option value="cheque">{isAr ? 'شيك' : 'Cheque'}</option>
                </select>
              </div>
            )}

            {(reportType === 'employees' || reportType === 'permissions') && (
              <div className="form-group">
                <label className="form-label">{isAr ? 'الحالة' : 'Status'}</label>
                <select className="form-control" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                  <option value="">{isAr ? 'كل الحالات' : 'All'}</option>
                  {reportType === 'employees' ? (
                    <>
                      <option value="active">{isAr ? 'نشط' : 'Active'}</option>
                      <option value="on_leave">{isAr ? 'في إجازة' : 'On Leave'}</option>
                      <option value="terminated">{isAr ? 'منتهي الخدمة' : 'Terminated'}</option>
                    </>
                  ) : (
                    <>
                      <option value="approved">{isAr ? 'معتمد' : 'Approved'}</option>
                      <option value="pending">{isAr ? 'قيد المراجعة' : 'Pending'}</option>
                      <option value="rejected">{isAr ? 'مرفوض' : 'Rejected'}</option>
                    </>
                  )}
                </select>
              </div>
            )}

            {reportType === 'settlements' && (
              <>
                <div className="form-group">
                  <label className="form-label">{isAr ? 'نطاق التقرير' : 'Scope'}</label>
                  <select className="form-control" value={settlementScope} onChange={(e) => setSettlementScope(e.target.value)}>
                    <option value="month">{isAr ? `شهر ${month} فقط` : `Month (${month})`}</option>
                    <option value="year">{isAr ? `سنة ${String(month || '').slice(0, 4)} كاملة` : `Year ${String(month || '').slice(0, 4)}`}</option>
                    <option value="all">{isAr ? 'كل التسويات المسجلة' : 'All Settlements'}</option>
                  </select>
                </div>

                <div className="form-group">
                  <label className="form-label">{isAr ? 'فئة الموظف' : 'Insurance Status'}</label>
                  <select className="form-control" value={isInsuredFilter} onChange={(e) => setIsInsuredFilter(e.target.value)}>
                    <option value="">{isAr ? 'الكل (مؤمن + غير مؤمن)' : 'All'}</option>
                    <option value="1">{isAr ? 'مؤمن عليه' : 'Insured'}</option>
                    <option value="0">{isAr ? 'غير مؤمن عليه' : 'Uninsured'}</option>
                  </select>
                </div>

                <div className="form-group" style={{ gridColumn: '1 / -1' }}>
                  <label className="form-label">{isAr ? 'بحث في التسويات' : 'Search Settlements'}</label>
                  <input
                    className="form-control"
                    placeholder={isAr ? 'ابحث باسم الموظف أو الكود أو تاريخ التعيين أو الشهر أو القسم...' : 'Search by employee name, code, hire date, department...'}
                    value={searchQ}
                    onChange={(e) => setSearchQ(e.target.value)}
                  />
                </div>
              </>
            )}
          </div>
        )}
      </div>

      {/* Summary KPIs */}
      {summaryEntries.length > 0 && (
        <div className="grid-kpi">
          {summaryEntries.map(([k, v]) => (
            <div className="kpi-card" key={k}>
              <div>
                <div className="kpi-label">{isAr && reportType === 'settlements' ? (SUMMARY_LABELS_AR[k] || k) : k}</div>
                <div className="kpi-value">{Number(v).toLocaleString()}</div>
              </div>
              <div className="kpi-icon" style={{ background: 'var(--primary-soft)', color: 'var(--primary)' }}>
                <Icons.FileText size={18} />
              </div>
            </div>
          ))}
        </div>
      )}

      {reportType === 'permissions' && leaveBalances.length > 0 && (
        <div className="card" style={{ marginBottom: 16 }}>
          <div className="card-header">
            <h3 className="card-title">{isAr ? 'أرصدة الإجازات والمتبقي للموظفين (عارضة / اعتيادي)' : 'Employee Leave Balances'}</h3>
            <span className="text-xs text-muted">{leaveBalances.length} {isAr ? 'موظف' : 'employees'}</span>
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>{isAr ? 'الكود' : 'Code'}</th>
                  <th>{isAr ? 'الموظف' : 'Employee'}</th>
                  <th>{isAr ? 'التأمين' : 'Insured'}</th>
                  <th>{isAr ? 'رصيد العارضة' : 'Casual Quota'}</th>
                  <th>{isAr ? 'المأخوذ عارضة' : 'Casual Taken'}</th>
                  <th>{isAr ? 'المتبقي عارضة' : 'Casual Left'}</th>
                  <th>{isAr ? 'رصيد الاعتيادي' : 'Annual Quota'}</th>
                  <th>{isAr ? 'المأخوذ اعتيادي' : 'Annual Taken'}</th>
                  <th>{isAr ? 'المتبقي اعتيادي' : 'Annual Left'}</th>
                </tr>
              </thead>
              <tbody>
                {leaveBalances.map((b) => (
                  <tr key={b.id}>
                    <td>{b.emp_code}</td>
                    <td className="font-bold">{b.full_name}</td>
                    <td>{b.is_insured ? (isAr ? 'مؤمن عليه' : 'Insured') : (isAr ? 'غير مؤمن' : 'Uninsured')}</td>
                    <td>{b.casualQuota}</td>
                    <td>{b.casualTaken}</td>
                    <td style={{ fontWeight: 800, color: b.casualRemaining > 0 ? 'var(--emerald)' : 'var(--rose)' }}>{b.casualRemaining}</td>
                    <td>{b.annualQuota}</td>
                    <td>{b.annualTaken}</td>
                    <td style={{ fontWeight: 800, color: b.annualRemaining > 0 ? 'var(--emerald)' : 'var(--rose)' }}>{b.annualRemaining}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Report Data Table */}
      <div className="card">
        <div className="card-header">
          <h3 className="card-title">{pageTitle} ({report.rows.length})</h3>
          <span className="text-xs text-muted">{month}</span>
        </div>

        <div className="table-wrap">
          {loading ? (
            <div style={{ padding: 28, textAlign: 'center' }}>...</div>
          ) : report.rows.length === 0 ? (
            <div style={{ padding: 32, textAlign: 'center' }} className="text-muted">
              {isAr ? 'لا توجد بيانات لهذا التقرير في الفترة المحددة' : 'No data available for this report'}
            </div>
          ) : reportType === 'settlements' ? (
            <table className="data-table">
              <thead>
                <tr>
                  <th>{isAr ? 'م' : '#'}</th>
                  <th>{isAr ? 'كود الموظف' : 'Code'}</th>
                  <th>{isAr ? 'اسم الموظف' : 'Employee'}</th>
                  <th>{isAr ? 'القسم' : 'Department'}</th>
                  <th>{isAr ? 'التأمين' : 'Insurance'}</th>
                  <th>{isAr ? 'تاريخ التعيين' : 'Hire Date'}</th>
                  <th>{isAr ? 'شهر القبض' : 'Month'}</th>
                  <th>{isAr ? 'أيام الشهر' : 'Work Days'}</th>
                  <th>{isAr ? 'أيام التسوية' : 'Settl. Days'}</th>
                  <th>{isAr ? 'قيمة التسوية' : 'Settl. Amount'}</th>
                  <th>{isAr ? 'إجمالي الراتب' : 'Gross'}</th>
                  <th>{isAr ? 'صافي الراتب' : 'Net'}</th>
                  <th>{isAr ? 'البيان' : 'Reason'}</th>
                </tr>
              </thead>
              <tbody>
                {report.rows.map((row, idx) => (
                  <tr key={row.id || idx}>
                    <td>{idx + 1}</td>
                    <td><span className="badge badge-slate">{row.emp_code}</span></td>
                    <td className="font-bold">{row.full_name}</td>
                    <td>{row.department_name_ar || '—'}</td>
                    <td>
                      <span className={`badge ${Number(row.is_insured) === 1 ? 'badge-emerald' : 'badge-indigo'}`}>
                        {Number(row.is_insured) === 1 ? (isAr ? 'مؤمن عليه' : 'Insured') : (isAr ? 'غير مؤمن' : 'Uninsured')}
                      </span>
                    </td>
                    <td>{row.hire_date || '—'}</td>
                    <td><span className="badge badge-slate">{row.month}</span></td>
                    <td>{row.working_days}</td>
                    <td><span className="badge badge-amber">{row.settlement_days} {isAr ? 'يوم' : 'd'}</span></td>
                    <td style={{ color: '#b45309', fontWeight: 800 }}>-{Number(row.settlement_deduction || 0).toLocaleString()}</td>
                    <td>{Number(row.gross_salary || 0).toLocaleString()}</td>
                    <td style={{ color: 'var(--emerald)', fontWeight: 800 }}>{Number(row.net_salary || 0).toLocaleString()}</td>
                    <td className="text-xs text-muted">{row.settlement_reason || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  {Object.keys(report.rows[0]).map((col) => (
                    <th key={col}>{col}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {report.rows.map((row, idx) => (
                  <tr key={idx}>
                    {Object.entries(row).map(([col, val]) => (
                      <td key={col}>{val !== null && val !== '' ? String(val) : '—'}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
