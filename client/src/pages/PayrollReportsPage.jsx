import React, { useEffect, useState } from 'react';
import { apiFetch, downloadFile } from '../api';
import { Icons } from '../components/Icons';

const MONTHS_LABELS = [
  { num: '01', ar: 'يناير', en: 'January' },
  { num: '02', ar: 'فبراير', en: 'February' },
  { num: '03', ar: 'مارس', en: 'March' },
  { num: '04', ar: 'أبريل', en: 'April' },
  { num: '05', ar: 'مايو', en: 'May' },
  { num: '06', ar: 'يونيو', en: 'June' },
  { num: '07', ar: 'يوليو', en: 'July' },
  { num: '08', ar: 'أغسطس', en: 'August' },
  { num: '09', ar: 'سبتمبر', en: 'September' },
  { num: '10', ar: 'أكتوبر', en: 'October' },
  { num: '11', ar: 'نوفمبر', en: 'November' },
  { num: '12', ar: 'ديسمبر', en: 'December' },
];

const fmt = (v) =>
  Number(v || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function PayrollReportsPage({ month, lang, notify }) {
  const isAr = lang === 'ar';
  const [scope, setScope] = useState('monthly'); // 'monthly' | 'yearly'
  const [selectedMonth, setSelectedMonth] = useState(month || new Date().toISOString().slice(0, 7));
  const [selectedYear, setSelectedYear] = useState(() => (month || new Date().toISOString().slice(0, 7)).slice(0, 4));
  const [departmentId, setDepartmentId] = useState('');
  const [isInsured, setIsInsured] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('');
  const [search, setSearch] = useState('');
  const [departments, setDepartments] = useState([]);
  const [data, setData] = useState({ rows: [], monthlyBreakdown: [], summary: {} });
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (month) {
      setSelectedMonth(month);
      setSelectedYear(month.slice(0, 4));
    }
  }, [month]);

  useEffect(() => {
    apiFetch('/api/departments').then(setDepartments).catch(() => {});
  }, []);

  const buildQuery = () => {
    const qs = new URLSearchParams({ scope });
    if (scope === 'monthly') qs.set('month', selectedMonth);
    else qs.set('year', selectedYear);
    if (departmentId) qs.set('department_id', departmentId);
    if (isInsured !== '') qs.set('is_insured', isInsured);
    if (paymentMethod) qs.set('payment_method', paymentMethod);
    if (search.trim()) qs.set('search', search.trim());
    return qs.toString();
  };

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      try {
        const res = await apiFetch(`/api/payroll/reports?${buildQuery()}`);
        if (active) setData(res);
      } catch (err) {
        notify(err.message, 'error');
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => { active = false; };
  }, [scope, selectedMonth, selectedYear, departmentId, isInsured, paymentMethod, search]);

  const handleExport = () => {
    const file = scope === 'yearly' ? `payroll_report_${selectedYear}.xlsx` : `payroll_report_${selectedMonth}.xlsx`;
    downloadFile(`/api/payroll/reports/export?${buildQuery()}`, file).catch((err) => notify(err.message, 'error'));
  };

  const s = data.summary || {};

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* Header & Mode Tabs */}
      <div className="card no-print">
        <div className="card-header" style={{ flexWrap: 'wrap', gap: 10 }}>
          <div>
            <h3 className="card-title">
              {isAr ? '📊 تقارير المرتبات (شهر معين أو عام كامل)' : 'Payroll Reports (Monthly / Full Year)'}
            </h3>
            <div className="text-xs text-muted" style={{ marginTop: 3 }}>
              {scope === 'monthly'
                ? (isAr ? `عرض مرتبات وإجماليات شهر ${selectedMonth}` : `Monthly payroll & totals (${selectedMonth})`)
                : (isAr ? `عرض إجمالي المرتبات لعام ${selectedYear} بالكامل` : `Full-year payroll & totals (${selectedYear})`)}
            </div>
          </div>

          <div className="flex gap-2" style={{ flexWrap: 'wrap' }}>
            <div className="tabs" style={{ margin: 0 }}>
              <button
                type="button"
                className={`tab-btn ${scope === 'monthly' ? 'active' : ''}`}
                onClick={() => setScope('monthly')}
              >
                {isAr ? 'تقرير شهر معين والإجمالي' : 'Monthly Report'}
              </button>
              <button
                type="button"
                className={`tab-btn ${scope === 'yearly' ? 'active' : ''}`}
                onClick={() => setScope('yearly')}
              >
                {isAr ? 'تقرير عام كامل والإجمالي' : 'Full Year Report'}
              </button>
            </div>

            <button type="button" className="btn btn-outline btn-sm" onClick={() => window.print()}>
              <Icons.Printer size={15} /> {isAr ? 'طباعة' : 'Print'}
            </button>
            <button type="button" className="btn btn-emerald btn-sm" onClick={handleExport}>
              <Icons.Download size={15} /> {isAr ? 'تصدير Excel' : 'Export Excel'}
            </button>
          </div>
        </div>

        {/* Filters */}
        <div className="card-body grid-3" style={{ gap: 12 }}>
          {scope === 'monthly' ? (
            <div className="form-group">
              <label className="form-label">{isAr ? 'الشهر' : 'Month'}</label>
              <input
                type="month"
                className="form-control"
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
              />
            </div>
          ) : (
            <div className="form-group">
              <label className="form-label">{isAr ? 'السنة' : 'Year'}</label>
              <input
                type="number"
                min="2020"
                max="2099"
                className="form-control"
                value={selectedYear}
                onChange={(e) => setSelectedYear(e.target.value)}
              />
            </div>
          )}

          <div className="form-group">
            <label className="form-label">{isAr ? 'القسم' : 'Department'}</label>
            <select className="form-control" value={departmentId} onChange={(e) => setDepartmentId(e.target.value)}>
              <option value="">{isAr ? 'كل الأقسام' : 'All Departments'}</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {isAr ? d.name_ar : d.name_en}
                </option>
              ))}
            </select>
          </div>

          <div className="form-group">
            <label className="form-label">{isAr ? 'فئة الموظف' : 'Insurance Status'}</label>
            <select className="form-control" value={isInsured} onChange={(e) => setIsInsured(e.target.value)}>
              <option value="">{isAr ? 'الكل (مؤمن + غير مؤمن)' : 'All'}</option>
              <option value="1">{isAr ? 'مؤمن عليه' : 'Insured'}</option>
              <option value="0">{isAr ? 'غير مؤمن عليه' : 'Uninsured'}</option>
            </select>
          </div>

          <div className="form-group">
            <label className="form-label">{isAr ? 'طريقة الصرف' : 'Payment Method'}</label>
            <select className="form-control" value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)}>
              <option value="">{isAr ? 'الكل (فيزا + كاش + شيك)' : 'All Methods'}</option>
              <option value="bank_transfer">{isAr ? 'تحويل بنكي (فيزا)' : 'Bank Transfer'}</option>
              <option value="cash">{isAr ? 'نقدي (كاش)' : 'Cash'}</option>
              <option value="cheque">{isAr ? 'شيك' : 'Cheque'}</option>
            </select>
          </div>

          <div className="form-group" style={{ gridColumn: 'span 2' }}>
            <label className="form-label">{isAr ? 'بحث' : 'Search'}</label>
            <input
              className="form-control"
              placeholder={isAr ? 'ابحث باسم الموظف أو الكود أو الوظيفة أو القسم...' : 'Search by name, code, job, department...'}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>
      </div>

      {/* KPI Totals Cards */}
      <div className="grid-kpi">
        <div className="kpi-card">
          <div>
            <div className="kpi-label">{isAr ? 'عدد الموظفين' : 'Employees'}</div>
            <div className="kpi-value">{s.employees_count ?? 0}</div>
          </div>
          <div className="kpi-icon" style={{ background: 'var(--primary-soft)', color: 'var(--primary)' }}>
            <Icons.Users size={18} />
          </div>
        </div>

        <div className="kpi-card">
          <div>
            <div className="kpi-label">{isAr ? 'إجمالي المرتبات' : 'Total Gross'}</div>
            <div className="kpi-value">{fmt(s.total_gross)}</div>
          </div>
          <div className="kpi-icon" style={{ background: '#f1f5f9', color: '#0f172a' }}>
            <Icons.Wallet size={18} />
          </div>
        </div>

        <div className="kpi-card">
          <div>
            <div className="kpi-label">{isAr ? 'إجمالي خصومات الغياب' : 'Absence Deductions'}</div>
            <div className="kpi-value" style={{ color: 'var(--rose)' }}>{fmt(s.total_absence_deduction)}</div>
          </div>
          <div className="kpi-icon" style={{ background: 'var(--rose-soft)', color: 'var(--rose)' }}>
            <Icons.Clock size={18} />
          </div>
        </div>

        <div className="kpi-card">
          <div>
            <div className="kpi-label">{isAr ? 'إجمالي قيمة التسويات' : 'Settlements'}</div>
            <div className="kpi-value" style={{ color: '#b45309' }}>
              {fmt(s.total_settlement_deduction)}
            </div>
            <div className="text-xs text-muted">{s.total_settlement_days ?? 0} {isAr ? 'يوم' : 'd'}</div>
          </div>
          <div className="kpi-icon" style={{ background: '#fef3c7', color: '#b45309' }}>
            <Icons.Minus size={18} />
          </div>
        </div>

        <div className="kpi-card">
          <div>
            <div className="kpi-label">{isAr ? 'إجمالي تأمينات الموظف (11%)' : 'Employee Insurance 11%'}</div>
            <div className="kpi-value" style={{ color: 'var(--rose)' }}>{fmt(s.total_emp_11)}</div>
          </div>
          <div className="kpi-icon" style={{ background: 'var(--rose-soft)', color: 'var(--rose)' }}>
            <Icons.Shield size={18} />
          </div>
        </div>

        <div className="kpi-card">
          <div>
            <div className="kpi-label">{isAr ? 'إجمالي الاستقطاعات' : 'Total Deductions'}</div>
            <div className="kpi-value" style={{ color: '#be123c' }}>{fmt(s.total_deductions)}</div>
          </div>
          <div className="kpi-icon" style={{ background: '#ffe4e6', color: '#be123c' }}>
            <Icons.Minus size={18} />
          </div>
        </div>

        <div className="kpi-card">
          <div>
            <div className="kpi-label">{isAr ? 'إجمالي الصافي المستحق' : 'Total Net'}</div>
            <div className="kpi-value" style={{ color: 'var(--emerald)' }}>{fmt(s.total_net)}</div>
          </div>
          <div className="kpi-icon" style={{ background: 'var(--emerald-soft)', color: 'var(--emerald)' }}>
            <Icons.CreditCard size={18} />
          </div>
        </div>

        <div className="kpi-card">
          <div>
            <div className="kpi-label">{isAr ? 'إجمالي تحويل بنكي (فيزا)' : 'Total Bank (Visa)'}</div>
            <div className="kpi-value" style={{ color: 'var(--primary)' }}>{fmt(s.total_bank)}</div>
          </div>
          <div className="kpi-icon" style={{ background: '#dbeafe', color: '#1e40af' }}>
            <Icons.CreditCard size={18} />
          </div>
        </div>

        <div className="kpi-card">
          <div>
            <div className="kpi-label">{isAr ? 'إجمالي كاش' : 'Total Cash'}</div>
            <div className="kpi-value" style={{ color: '#b45309' }}>{fmt(s.total_cash)}</div>
          </div>
          <div className="kpi-icon" style={{ background: '#fef3c7', color: '#b45309' }}>
            <Icons.Banknote size={18} />
          </div>
        </div>

        <div className="kpi-card">
          <div>
            <div className="kpi-label">{isAr ? 'إجمالي شيكات' : 'Total Cheques'}</div>
            <div className="kpi-value" style={{ color: 'var(--sky)' }}>{fmt(s.total_cheque)}</div>
          </div>
          <div className="kpi-icon" style={{ background: 'var(--sky-soft)', color: 'var(--sky)' }}>
            <Icons.FileText size={18} />
          </div>
        </div>
      </div>

      {/* Main Payroll Table (Per Employee) */}
      <div className="card">
        <div className="card-header">
          <h3 className="card-title">
            {scope === 'monthly'
              ? (isAr ? `تفاصيل مرتبات شهر ${selectedMonth} (${data.rows.length})` : `Monthly Payroll (${data.rows.length})`)
              : (isAr ? `إجمالي مرتبات عام ${selectedYear} لكل موظف (${data.rows.length})` : `Annual Payroll by Employee (${data.rows.length})`)}
          </h3>
          <span className="text-xs text-muted">
            {scope === 'monthly' ? selectedMonth : selectedYear}
          </span>
        </div>

        <div className="table-wrap">
          {loading ? (
            <div style={{ padding: 28, textAlign: 'center' }}>...</div>
          ) : data.rows.length === 0 ? (
            <div style={{ padding: 36, textAlign: 'center' }} className="text-muted">
              {isAr
                ? 'لا توجد مرتبات محسوبة لهذه الفترة'
                : 'No calculated payroll data for this period'}
            </div>
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  <th>{isAr ? 'م' : '#'}</th>
                  <th>{isAr ? 'الكود' : 'Code'}</th>
                  <th>{isAr ? 'اسم الموظف' : 'Employee'}</th>
                  <th>{isAr ? 'القسم' : 'Department'}</th>
                  <th>{isAr ? 'التأمين' : 'Insurance'}</th>
                  <th>{scope === 'yearly' ? (isAr ? 'عدد الشهور' : 'Months') : (isAr ? 'الشهر' : 'Month')}</th>
                  <th>{isAr ? 'إجمالي المرتب' : 'Gross'}</th>
                  <th>{isAr ? 'أيام الغياب' : 'Absent Days'}</th>
                  <th>{isAr ? 'خصم الغياب' : 'Absence Ded.'}</th>
                  <th>{isAr ? 'أيام التسوية' : 'Settl. Days'}</th>
                  <th>{isAr ? 'قيمة التسوية' : 'Settl. Ded.'}</th>
                  <th>{isAr ? 'تأمين 11%' : 'Ins. 11%'}</th>
                  <th>{isAr ? 'زمالة 7%' : 'Fellow 7%'}</th>
                  <th>{isAr ? 'الدمغة' : 'Stamp'}</th>
                  <th>{isAr ? 'النقابة' : 'Syndicate'}</th>
                  <th>{isAr ? 'إجمالي الاستقطاعات' : 'Total Ded.'}</th>
                  <th>{isAr ? 'صافي الراتب' : 'Net Salary'}</th>
                  <th>{isAr ? 'طريقة الصرف' : 'Payout Method'}</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r, idx) => (
                  <tr key={r.id || r.employee_id || idx}>
                    <td>{idx + 1}</td>
                    <td><span className="badge badge-slate">{r.emp_code}</span></td>
                    <td>
                      <div className="font-bold">{r.full_name}</div>
                      <div className="text-xs text-muted">{r.job_title || '—'}</div>
                    </td>
                    <td>{r.department_name_ar || '—'}</td>
                    <td>
                      <span className={`badge ${r.is_insured === 1 ? 'badge-emerald' : 'badge-indigo'}`}>
                        {r.is_insured === 1 ? (isAr ? 'مؤمن عليه' : 'Insured') : (isAr ? 'غير مؤمن' : 'Uninsured')}
                      </span>
                    </td>
                    <td>
                      {scope === 'yearly'
                        ? <span className="badge badge-indigo">{r.months_count}</span>
                        : <span className="badge badge-slate">{r.month}</span>}
                    </td>
                    <td style={{ fontWeight: 700 }}>{fmt(r.gross_salary)}</td>
                    <td style={{ color: r.absent_days > 0 ? 'var(--rose)' : undefined }}>{r.absent_days || 0}</td>
                    <td style={{ color: r.absence_deduction > 0 ? 'var(--rose)' : undefined }}>{fmt(r.absence_deduction)}</td>
                    <td style={{ color: r.settlement_days > 0 ? '#b45309' : undefined }}>{r.settlement_days || 0}</td>
                    <td style={{ color: r.settlement_deduction > 0 ? '#b45309' : undefined }}>{fmt(r.settlement_deduction)}</td>
                    <td>{fmt(r.emp_insurance_11)}</td>
                    <td>{fmt(r.fellowship_7)}</td>
                    <td>{fmt(r.stamp_duty)}</td>
                    <td>{fmt(r.syndicate)}</td>
                    <td style={{ color: '#be123c', fontWeight: 700 }}>{fmt(r.total_deductions)}</td>
                    <td style={{ color: 'var(--emerald)', fontWeight: 800 }}>{fmt(r.net_salary)}</td>
                    <td>
                      {r.payment_method === 'bank_transfer' ? (
                        <span className="badge badge-indigo">
                          {isAr ? 'تحويل بنكي (فيزا)' : 'Bank (Visa)'}
                        </span>
                      ) : r.payment_method === 'cheque' ? (
                        <span className="badge badge-sky">
                          {isAr ? 'شيك' : 'Cheque'}
                        </span>
                      ) : (
                        <span className="badge badge-amber">
                          {isAr ? 'كاش' : 'Cash'}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}

                {/* Totals Footer Row */}
                <tr className="total-row" style={{ fontWeight: 900, background: '#f8fafc' }}>
                  <td colSpan={6} style={{ textAlign: 'center', fontSize: 14 }}>
                    {isAr ? 'الإجـمــالـــــي' : 'TOTAL'}
                  </td>
                  <td>{fmt(s.total_gross)}</td>
                  <td style={{ color: 'var(--rose)' }}>{s.total_absent_days ?? 0}</td>
                  <td style={{ color: 'var(--rose)' }}>{fmt(s.total_absence_deduction)}</td>
                  <td style={{ color: '#b45309' }}>{s.total_settlement_days ?? 0}</td>
                  <td style={{ color: '#b45309' }}>{fmt(s.total_settlement_deduction)}</td>
                  <td>{fmt(s.total_emp_11)}</td>
                  <td>{fmt(s.total_fellowship_7)}</td>
                  <td>{fmt(s.total_stamp_duty)}</td>
                  <td>{fmt(s.total_syndicate)}</td>
                  <td style={{ color: '#be123c' }}>{fmt(s.total_deductions)}</td>
                  <td style={{ color: '#047857', fontSize: 15 }}>{fmt(s.total_net)}</td>
                  <td></td>
                </tr>
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Yearly Monthly Breakdown Table */}
      {scope === 'yearly' && Array.isArray(data.monthlyBreakdown) && (
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">
              {isAr ? `📅 ملخص إجماليات الشهور لعام ${selectedYear} (يناير ← ديسمبر)` : `Monthly Summary for ${selectedYear}`}
            </h3>
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>{isAr ? 'الشهر' : 'Month'}</th>
                  <th>{isAr ? 'عدد الموظفين' : 'Employees'}</th>
                  <th>{isAr ? 'إجمالي المرتبات' : 'Total Gross'}</th>
                  <th>{isAr ? 'أيام الغياب' : 'Absent Days'}</th>
                  <th>{isAr ? 'خصم الغياب' : 'Absence Ded.'}</th>
                  <th>{isAr ? 'أيام التسوية' : 'Settl. Days'}</th>
                  <th>{isAr ? 'قيمة التسوية' : 'Settl. Ded.'}</th>
                  <th>{isAr ? 'تأمينات 11%' : 'Ins. 11%'}</th>
                  <th>{isAr ? 'إجمالي الاستقطاعات' : 'Total Ded.'}</th>
                  <th>{isAr ? 'صافي الرواتب' : 'Net Total'}</th>
                  <th>{isAr ? 'فيزا / بنكي' : 'Bank'}</th>
                  <th>{isAr ? 'نقدي (كاش)' : 'Cash'}</th>
                  <th>{isAr ? 'شيك' : 'Cheque'}</th>
                </tr>
              </thead>
              <tbody>
                {data.monthlyBreakdown.map((m) => {
                  const mLabel = MONTHS_LABELS.find((x) => x.num === m.month_num);
                  return (
                    <tr key={m.month} style={{ opacity: m.has_data ? 1 : 0.55 }}>
                      <td className="font-bold">
                        {isAr ? `${mLabel?.ar || m.month_num} (${m.month})` : `${mLabel?.en || m.month_num} (${m.month})`}
                      </td>
                      <td>{m.employees_count}</td>
                      <td>{fmt(m.total_gross)}</td>
                      <td>{m.total_absent_days ?? 0}</td>
                      <td>{fmt(m.total_absence_deduction)}</td>
                      <td>{m.total_settlement_days}</td>
                      <td>{fmt(m.total_settlement_deduction)}</td>
                      <td>{fmt(m.total_emp_11)}</td>
                      <td style={{ color: '#be123c' }}>{fmt(m.total_deductions)}</td>
                      <td style={{ color: 'var(--emerald)', fontWeight: 800 }}>{fmt(m.total_net)}</td>
                      <td>{fmt(m.total_bank)}</td>
                      <td>{fmt(m.total_cash)}</td>
                      <td>{fmt(m.total_cheque)}</td>
                    </tr>
                  );
                })}
                <tr className="total-row" style={{ fontWeight: 900, background: '#f8fafc' }}>
                  <td style={{ textAlign: 'center' }}>{isAr ? `إجمالي عام ${selectedYear}` : `Year ${selectedYear} Total`}</td>
                  <td>{s.employees_count ?? 0}</td>
                  <td>{fmt(s.total_gross)}</td>
                  <td style={{ color: 'var(--rose)' }}>{s.total_absent_days ?? 0}</td>
                  <td style={{ color: 'var(--rose)' }}>{fmt(s.total_absence_deduction)}</td>
                  <td style={{ color: '#b45309' }}>{s.total_settlement_days ?? 0}</td>
                  <td style={{ color: '#b45309' }}>{fmt(s.total_settlement_deduction)}</td>
                  <td>{fmt(s.total_emp_11)}</td>
                  <td style={{ color: '#be123c' }}>{fmt(s.total_deductions)}</td>
                  <td style={{ color: '#047857', fontSize: 15 }}>{fmt(s.total_net)}</td>
                  <td>{fmt(s.total_bank)}</td>
                  <td>{fmt(s.total_cash)}</td>
                  <td>{fmt(s.total_cheque)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
