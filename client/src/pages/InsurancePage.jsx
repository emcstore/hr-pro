import React, { useEffect, useState } from 'react';
import { apiFetch, downloadFile } from '../api';
import { Icons } from '../components/Icons';

const MONTHS_AR = [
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

export default function InsurancePage({ view = 'monthly', month, lang, notify }) {
  const isAr = lang === 'ar';
  const [selectedMonth, setSelectedMonth] = useState(month || new Date().toISOString().slice(0, 7));
  const [selectedYear, setSelectedYear] = useState(() => (month || new Date().toISOString().slice(0, 7)).slice(0, 4));
  const [departmentId, setDepartmentId] = useState('');
  const [search, setSearch] = useState('');
  const [departments, setDepartments] = useState([]);

  // View 1: Monthly per employee
  const [monthlyData, setMonthlyData] = useState({ items: [], summary: {}, hasPayrollRun: false });

  // View 2: All months for one employee
  const [insuredEmployees, setInsuredEmployees] = useState([]);
  const [selectedEmployeeId, setSelectedEmployeeId] = useState('');
  const [empAnnualData, setEmpAnnualData] = useState(null);
  const [includeEstimatedEmp, setIncludeEstimatedEmp] = useState(false);

  // View 3: Insurance reports (monthly or yearly)
  const [reportScope, setReportScope] = useState('monthly'); // 'monthly' | 'yearly'
  const [reportEmployeeId, setReportEmployeeId] = useState('');
  const [includeEstimatedReport, setIncludeEstimatedReport] = useState(false);
  const [reportData, setReportData] = useState({ rows: [], summary: {} });

  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (month) {
      setSelectedMonth(month);
      setSelectedYear(month.slice(0, 4));
    }
  }, [month]);

  useEffect(() => {
    Promise.all([
      apiFetch('/api/departments'),
      apiFetch('/api/employees'),
    ])
      .then(([depts, emps]) => {
        setDepartments(depts || []);
        const insured = (emps || []).filter((e) => e.is_insured);
        setInsuredEmployees(insured);
        if (!selectedEmployeeId && insured.length > 0) {
          setSelectedEmployeeId(String(insured[0].id));
        }
      })
      .catch(() => {});
  }, []);

  const loadMonthly = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ month: selectedMonth });
      if (departmentId) qs.set('department_id', departmentId);
      if (search.trim()) qs.set('search', search.trim());
      const d = await apiFetch(`/api/insurance/monthly?${qs.toString()}`);
      setMonthlyData(d);
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  const loadEmployeeAnnual = async () => {
    if (!selectedEmployeeId) {
      setEmpAnnualData(null);
      return;
    }
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        year: selectedYear,
        include_estimated: includeEstimatedEmp ? '1' : '0',
      });
      const d = await apiFetch(`/api/insurance/employee/${selectedEmployeeId}?${qs.toString()}`);
      setEmpAnnualData(d);
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  const loadReport = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        scope: reportScope,
        month: selectedMonth,
        year: selectedYear,
        include_estimated: includeEstimatedReport ? '1' : '0',
      });
      if (departmentId) qs.set('department_id', departmentId);
      if (reportEmployeeId) qs.set('employee_id', reportEmployeeId);
      const d = await apiFetch(`/api/insurance/reports?${qs.toString()}`);
      setReportData(d);
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (view === 'monthly') loadMonthly();
  }, [view, selectedMonth, departmentId, search]);

  useEffect(() => {
    if (view === 'employee') loadEmployeeAnnual();
  }, [view, selectedEmployeeId, selectedYear, includeEstimatedEmp]);

  useEffect(() => {
    if (view === 'reports') loadReport();
  }, [view, reportScope, selectedMonth, selectedYear, departmentId, reportEmployeeId, includeEstimatedReport]);

  const fmt = (n) => Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const renderKpis = (summary, countLabel, countVal) => (
    <div className="grid-kpi no-print">
      <div className="kpi-card">
        <div>
          <div className="kpi-label">{countLabel}</div>
          <div className="kpi-value">{countVal}</div>
        </div>
        <div className="kpi-icon" style={{ background: 'var(--primary-soft)', color: 'var(--primary)' }}>
          <Icons.Users size={20} />
        </div>
      </div>
      <div className="kpi-card">
        <div>
          <div className="kpi-label">{isAr ? 'إجمالي الأجر التأميني (الجملة الأصلية)' : 'Insurable Total'}</div>
          <div className="kpi-value">{fmt(summary.orig_total)}</div>
        </div>
        <div className="kpi-icon" style={{ background: 'var(--sky-soft)', color: 'var(--sky)' }}>
          <Icons.Wallet size={20} />
        </div>
      </div>
      <div className="kpi-card">
        <div>
          <div className="kpi-label">{isAr ? 'حصة جهة العمل (18.75%)' : 'Employer Share (18.75%)'}</div>
          <div className="kpi-value" style={{ color: 'var(--primary)' }}>{fmt(summary.employer_1875)}</div>
        </div>
        <div className="kpi-icon" style={{ background: 'var(--primary-soft)', color: 'var(--primary)' }}>
          <Icons.Shield size={20} />
        </div>
      </div>
      <div className="kpi-card">
        <div>
          <div className="kpi-label">{isAr ? 'حصة الموظف (11%)' : 'Employee Share (11%)'}</div>
          <div className="kpi-value" style={{ color: 'var(--rose)' }}>{fmt(summary.employee_11)}</div>
        </div>
        <div className="kpi-icon" style={{ background: 'var(--rose-soft)', color: 'var(--rose)' }}>
          <Icons.Banknote size={20} />
        </div>
      </div>
      <div className="kpi-card">
        <div>
          <div className="kpi-label">{isAr ? 'إجمالي المستحق للتأمينات (29.75%)' : 'Total Insurance (29.75%)'}</div>
          <div className="kpi-value" style={{ color: 'var(--emerald)' }}>{fmt(summary.total_insurance)}</div>
        </div>
        <div className="kpi-icon" style={{ background: 'var(--emerald-soft)', color: 'var(--emerald)' }}>
          <Icons.Check size={20} />
        </div>
      </div>
    </div>
  );

  // ======================== VIEW 1: MONTHLY INSURANCE PER EMPLOYEE ========================
  if (view === 'monthly') {
    const items = monthlyData.items || [];
    const summary = monthlyData.summary || {};
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
        <div className="card card-body no-print">
          <div className="flex justify-between items-center" style={{ flexWrap: 'wrap', gap: 12, marginBottom: 14 }}>
            <div>
              <h3 className="card-title">{isAr ? `تأمين كل موظف عن شهر ${selectedMonth}` : `Monthly Insurance (${selectedMonth})`}</h3>
              <div className="text-xs text-muted" style={{ marginTop: 3 }}>
                {monthlyData.hasPayrollRun
                  ? (isAr ? 'البيانات مطابقة لمسير الرواتب المحسوب لهذا الشهر' : 'Loaded from calculated payroll run')
                  : (isAr ? 'لم يُحتسب مسير هذا الشهر بعد — تُعرض القيم من ملف التأمين لكل موظف مؤمن عليه' : 'Showing profile estimates (payroll run not calculated yet)')}
              </div>
            </div>
            <div className="flex gap-2" style={{ flexWrap: 'wrap' }}>
              <button
                className="btn btn-outline btn-sm"
                onClick={() => downloadFile(`/api/insurance/export?mode=monthly&month=${selectedMonth}&department_id=${departmentId}`, `insurance_monthly_${selectedMonth}.xlsx`).catch((e) => notify(e.message, 'error'))}
              >
                <Icons.Download size={15} /> {isAr ? 'تصدير Excel' : 'Export Excel'}
              </button>
              <button className="btn btn-primary btn-sm" onClick={() => window.print()}>
                <Icons.Printer size={15} /> {isAr ? 'طباعة' : 'Print'}
              </button>
            </div>
          </div>

          <div className="grid-3">
            <div className="form-group">
              <label className="form-label">{isAr ? 'الشهر' : 'Month'}</label>
              <input type="month" className="form-control" value={selectedMonth} onChange={(e) => setSelectedMonth(e.target.value)} />
            </div>
            <div className="form-group">
              <label className="form-label">{isAr ? 'تصفية بالقسم' : 'Department'}</label>
              <select className="form-control" value={departmentId} onChange={(e) => setDepartmentId(e.target.value)}>
                <option value="">{isAr ? 'كل الأقسام' : 'All Departments'}</option>
                {departments.map((d) => <option key={d.id} value={d.id}>{isAr ? d.name_ar : d.name_en}</option>)}
              </select>
            </div>
            <div className="form-group">
              <label className="form-label">{isAr ? 'بحث بالاسم أو الكود أو الرقم التأميني' : 'Search'}</label>
              <input className="form-control" placeholder={isAr ? 'ابحث هنا...' : 'Search...'} value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
          </div>
        </div>

        {renderKpis(summary, isAr ? 'عدد المؤمن عليهم' : 'Insured Employees', items.length)}

        <div className="card">
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>{isAr ? 'الكود' : 'Code'}</th>
                  <th>{isAr ? 'اسم الموظف' : 'Employee'}</th>
                  <th>{isAr ? 'القسم' : 'Department'}</th>
                  <th>{isAr ? 'الرقم التأميني' : 'Insurance No.'}</th>
                  <th>{isAr ? 'الماهية الأصلية' : 'Base Salary'}</th>
                  <th>{isAr ? 'الجملة الأصلية (الوعاء)' : 'Insurable Total'}</th>
                  <th>{isAr ? 'حصة جهة العمل (18.75%)' : 'Employer 18.75%'}</th>
                  <th>{isAr ? 'حصة الموظف (11%)' : 'Employee 11%'}</th>
                  <th>{isAr ? 'إجمالي التأمين (29.75%)' : 'Total 29.75%'}</th>
                  <th>{isAr ? 'زمالة 7% / دمغة / نقابة' : 'Extra Fees'}</th>
                  <th>{isAr ? 'المصدر' : 'Source'}</th>
                </tr>
              </thead>
              <tbody>
                {items.map((it, idx) => (
                  <tr key={it.employee_id}>
                    <td>{idx + 1}</td>
                    <td><span className="badge badge-slate">{it.emp_code}</span></td>
                    <td className="font-bold">{it.full_name}</td>
                    <td>{it.department_name_ar || '—'}</td>
                    <td><span className="badge badge-indigo">{it.insurance_number || '—'}</span></td>
                    <td>{fmt(it.basic_salary)}</td>
                    <td className="font-bold">{fmt(it.orig_total)}</td>
                    <td style={{ color: 'var(--primary)', fontWeight: 700 }}>{fmt(it.employer_1875)}</td>
                    <td style={{ color: 'var(--rose)', fontWeight: 700 }}>{fmt(it.employee_11)}</td>
                    <td style={{ color: 'var(--emerald)', fontWeight: 800 }}>{fmt(it.total_insurance)}</td>
                    <td className="text-xs">
                      7%: {fmt(it.fellowship_7)} • {isAr ? 'دمغة:' : 'St:'} {fmt(it.stamp_duty)} • {isAr ? 'نقابة:' : 'Syn:'} {fmt(it.syndicate)}
                    </td>
                    <td>
                      <span className={`badge ${it.calculated ? 'badge-emerald' : 'badge-amber'}`}>
                        {it.calculated ? (isAr ? 'مسير محسوب' : 'Calculated') : (isAr ? 'ملف التأمين' : 'Profile')}
                      </span>
                    </td>
                  </tr>
                ))}
                {items.length > 0 && (
                  <tr style={{ background: 'var(--surface-subtle)', fontWeight: 800 }}>
                    <td colSpan={5} style={{ textAlign: 'center' }}>{isAr ? 'الإجـمـالـي' : 'TOTAL'}</td>
                    <td>{fmt(summary.basic_salary)}</td>
                    <td>{fmt(summary.orig_total)}</td>
                    <td style={{ color: 'var(--primary)' }}>{fmt(summary.employer_1875)}</td>
                    <td style={{ color: 'var(--rose)' }}>{fmt(summary.employee_11)}</td>
                    <td style={{ color: 'var(--emerald)' }}>{fmt(summary.total_insurance)}</td>
                    <td className="text-xs">7%: {fmt(summary.fellowship_7)} • {fmt(summary.stamp_duty)} • {fmt(summary.syndicate)}</td>
                    <td></td>
                  </tr>
                )}
                {items.length === 0 && !loading && (
                  <tr>
                    <td colSpan={12} className="text-muted" style={{ textAlign: 'center', padding: 28 }}>
                      {isAr ? 'لا يوجد موظفون مؤمن عليهم مطابقون للبحث' : 'No insured employees found'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  // ======================== VIEW 2: ALL MONTHS INSURANCE FOR AN EMPLOYEE ========================
  if (view === 'employee') {
    const months = empAnnualData?.months || [];
    const summary = empAnnualData?.summary || {};
    const emp = empAnnualData?.employee;
    const mc = empAnnualData?.monthlyCalc;

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
        <div className="card card-body no-print">
          <div className="flex justify-between items-center" style={{ flexWrap: 'wrap', gap: 12, marginBottom: 14 }}>
            <div>
              <h3 className="card-title">{isAr ? 'سجل تأمينات الموظف عبر جميع الشهور' : 'Employee Annual Insurance History'}</h3>
              <div className="text-xs text-muted" style={{ marginTop: 3 }}>
                {isAr ? 'عرض تأمين الموظف خلال الـ 12 شهراً للعام المحدد (المحسوبة بالمسير أو التقديرية)' : 'View 12-month insurance breakdown for a specific employee'}
              </div>
            </div>
            {selectedEmployeeId && (
              <div className="flex gap-2" style={{ flexWrap: 'wrap' }}>
                <button
                  className="btn btn-outline btn-sm"
                  onClick={() => downloadFile(`/api/insurance/export?mode=employee&employee_id=${selectedEmployeeId}&year=${selectedYear}&include_estimated=${includeEstimatedEmp ? '1' : '0'}`, `insurance_emp_${selectedEmployeeId}_${selectedYear}.xlsx`).catch((e) => notify(e.message, 'error'))}
                >
                  <Icons.Download size={15} /> {isAr ? 'تصدير Excel' : 'Export Excel'}
                </button>
                <button className="btn btn-primary btn-sm" onClick={() => window.print()}>
                  <Icons.Printer size={15} /> {isAr ? 'طباعة' : 'Print'}
                </button>
              </div>
            )}
          </div>

          <div className="grid-3">
            <div className="form-group">
              <label className="form-label">{isAr ? 'اختر الموظف المؤمن عليه' : 'Insured Employee'}</label>
              <select className="form-control" value={selectedEmployeeId} onChange={(e) => setSelectedEmployeeId(e.target.value)}>
                {insuredEmployees.length === 0 && <option value="">{isAr ? 'لا يوجد موظفون مؤمن عليهم' : 'No insured employees'}</option>}
                {insuredEmployees.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.full_name} ({e.emp_code}){e.insurance_number ? ` — تأمين: ${e.insurance_number}` : ''}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-group">
              <label className="form-label">{isAr ? 'السنة' : 'Year'}</label>
              <select className="form-control" value={selectedYear} onChange={(e) => setSelectedYear(e.target.value)}>
                {['2024', '2025', '2026', '2027', '2028'].map((y) => (
                  <option key={y} value={y}>{y}</option>
                ))}
              </select>
            </div>
            <div className="form-group" style={{ justifyContent: 'flex-end' }}>
              <label className="flex items-center gap-2 text-sm font-bold" style={{ cursor: 'pointer', padding: '9px 12px', borderRadius: 9, border: '1px solid var(--border)', background: 'var(--surface-subtle)' }}>
                <input
                  type="checkbox"
                  checked={includeEstimatedEmp}
                  onChange={(e) => setIncludeEstimatedEmp(e.target.checked)}
                />
                <span>{isAr ? 'إظهار الشهور غير المحسوبة من ملف التأمين' : 'Include uncalculated months from profile'}</span>
              </label>
            </div>
          </div>
        </div>

        {emp && mc && (
          <div className="card card-body" style={{ background: 'linear-gradient(135deg, #eef2ff 0%, #ecfdf5 100%)', border: '1px solid #c7d2fe' }}>
            <div className="flex justify-between items-center" style={{ flexWrap: 'wrap', gap: 12 }}>
              <div>
                <div className="font-bold" style={{ fontSize: 16 }}>{emp.full_name} ({emp.emp_code})</div>
                <div className="text-xs text-muted" style={{ marginTop: 3 }}>
                  {emp.department_name_ar || '—'} • {isAr ? 'الرقم التأميني:' : 'Insurance No:'} <strong>{emp.insurance_number || '—'}</strong>
                </div>
              </div>
              <div className="flex gap-2" style={{ flexWrap: 'wrap' }}>
                <span className="badge badge-slate">{isAr ? `الوعاء الشهري: ${fmt(mc.orig_total)}` : `Monthly Base: ${fmt(mc.orig_total)}`}</span>
                <span className="badge badge-indigo">{isAr ? `18.75% شهري: ${fmt(mc.gov_insurance_earning)}` : `18.75%: ${fmt(mc.gov_insurance_earning)}`}</span>
                <span className="badge badge-rose">{isAr ? `11% شهري: ${fmt(mc.emp_insurance_ded)}` : `11%: ${fmt(mc.emp_insurance_ded)}`}</span>
                <span className="badge badge-emerald">{isAr ? `إجمالي شهري: ${fmt(mc.gov_insurance_earning + mc.emp_insurance_ded)}` : `Total: ${fmt(mc.gov_insurance_earning + mc.emp_insurance_ded)}`}</span>
              </div>
            </div>
          </div>
        )}

        {empAnnualData && renderKpis(summary, isAr ? `الأشهر المحتسبة في ${selectedYear}` : `Months Included (${selectedYear})`, `${summary.months_count || 0} / 12`)}

        <div className="card">
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>{isAr ? 'الشهر' : 'Month'}</th>
                  <th>{isAr ? 'الحالة' : 'Status'}</th>
                  <th>{isAr ? 'الماهية الأصلية' : 'Base Salary'}</th>
                  <th>{isAr ? 'الجملة الأصلية (الوعاء)' : 'Insurable Total'}</th>
                  <th>{isAr ? 'حصة جهة العمل (18.75%)' : 'Employer 18.75%'}</th>
                  <th>{isAr ? 'حصة الموظف (11%)' : 'Employee 11%'}</th>
                  <th>{isAr ? 'إجمالي التأمين (29.75%)' : 'Total 29.75%'}</th>
                  <th>{isAr ? 'ص. زمالة 7%' : 'Fellowship 7%'}</th>
                  <th>{isAr ? 'دمغة عادية' : 'Stamp Duty'}</th>
                  <th>{isAr ? 'نقابة' : 'Syndicate'}</th>
                </tr>
              </thead>
              <tbody>
                {months.map((mRow) => {
                  const mMeta = MONTHS_AR.find((x) => x.num === mRow.month_num);
                  return (
                    <tr key={mRow.month}>
                      <td className="font-bold">
                        {isAr ? `${mMeta?.ar || mRow.month_num} (${mRow.month})` : `${mMeta?.en || mRow.month_num} (${mRow.month})`}
                      </td>
                      <td>
                        <span className={`badge ${mRow.calculated ? 'badge-emerald' : mRow.included ? 'badge-amber' : 'badge-slate'}`}>
                          {mRow.calculated
                            ? (isAr ? 'محسوب بالمسير' : 'Payroll Run')
                            : mRow.included
                              ? (isAr ? 'تقديري من الملف' : 'Estimated')
                              : (isAr ? 'غير محسوب' : 'Not Run')}
                        </span>
                      </td>
                      <td>{mRow.included ? fmt(mRow.basic_salary) : '—'}</td>
                      <td className="font-bold">{mRow.included ? fmt(mRow.orig_total) : '—'}</td>
                      <td style={{ color: 'var(--primary)', fontWeight: 700 }}>{mRow.included ? fmt(mRow.employer_1875) : '—'}</td>
                      <td style={{ color: 'var(--rose)', fontWeight: 700 }}>{mRow.included ? fmt(mRow.employee_11) : '—'}</td>
                      <td style={{ color: 'var(--emerald)', fontWeight: 800 }}>{mRow.included ? fmt(mRow.total_insurance) : '—'}</td>
                      <td>{mRow.included ? fmt(mRow.fellowship_7) : '—'}</td>
                      <td>{mRow.included ? fmt(mRow.stamp_duty) : '—'}</td>
                      <td>{mRow.included ? fmt(mRow.syndicate) : '—'}</td>
                    </tr>
                  );
                })}
                {months.length > 0 && (
                  <tr style={{ background: 'var(--surface-subtle)', fontWeight: 800 }}>
                    <td colSpan={2} style={{ textAlign: 'center' }}>{isAr ? `الإجمالي السنوي (${selectedYear})` : `Annual Total (${selectedYear})`}</td>
                    <td>{fmt(summary.basic_salary)}</td>
                    <td>{fmt(summary.orig_total)}</td>
                    <td style={{ color: 'var(--primary)' }}>{fmt(summary.employer_1875)}</td>
                    <td style={{ color: 'var(--rose)' }}>{fmt(summary.employee_11)}</td>
                    <td style={{ color: 'var(--emerald)' }}>{fmt(summary.total_insurance)}</td>
                    <td>{fmt(summary.fellowship_7)}</td>
                    <td>{fmt(summary.stamp_duty)}</td>
                    <td>{fmt(summary.syndicate)}</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  // ======================== VIEW 3: INSURANCE REPORTS (MONTHLY OR FULL YEAR) ========================
  const rows = reportData.rows || [];
  const repSummary = reportData.summary || {};

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="card card-body no-print">
        <div className="flex justify-between items-center" style={{ flexWrap: 'wrap', gap: 12, marginBottom: 14 }}>
          <div>
            <h3 className="card-title">{isAr ? 'تقارير تأمينات الموظفين (شهري / سنوي)' : 'Employees Insurance Reports'}</h3>
            <div className="text-xs text-muted" style={{ marginTop: 3 }}>
              {isAr ? 'استخراج تقارير التأمينات الاجتماعية عن شهر محدد أو عام كامل مع التصدير والطباعة' : 'Generate monthly or full-year social insurance reports'}
            </div>
          </div>

          <div className="flex gap-2" style={{ flexWrap: 'wrap' }}>
            <div className="tabs">
              <button className={`tab-btn ${reportScope === 'monthly' ? 'active' : ''}`} onClick={() => setReportScope('monthly')}>
                {isAr ? 'تقرير شهر معين' : 'Specific Month'}
              </button>
              <button className={`tab-btn ${reportScope === 'yearly' ? 'active' : ''}`} onClick={() => setReportScope('yearly')}>
                {isAr ? 'تقرير عام كامل' : 'Full Year'}
              </button>
            </div>
            <button
              className="btn btn-outline btn-sm"
              onClick={() => downloadFile(`/api/insurance/export?mode=report&scope=${reportScope}&month=${selectedMonth}&year=${selectedYear}&department_id=${departmentId}&employee_id=${reportEmployeeId}&include_estimated=${includeEstimatedReport ? '1' : '0'}`, `insurance_report_${reportScope}_${reportScope === 'monthly' ? selectedMonth : selectedYear}.xlsx`).catch((e) => notify(e.message, 'error'))}
            >
              <Icons.Download size={15} /> {isAr ? 'تصدير Excel' : 'Export Excel'}
            </button>
            <button className="btn btn-primary btn-sm" onClick={() => window.print()}>
              <Icons.Printer size={15} /> {isAr ? 'طباعة التقرير' : 'Print Report'}
            </button>
          </div>
        </div>

        <div className="grid-4">
          {reportScope === 'monthly' ? (
            <div className="form-group">
              <label className="form-label">{isAr ? 'اختر الشهر' : 'Month'}</label>
              <input type="month" className="form-control" value={selectedMonth} onChange={(e) => setSelectedMonth(e.target.value)} />
            </div>
          ) : (
            <div className="form-group">
              <label className="form-label">{isAr ? 'اختر السنة' : 'Year'}</label>
              <select className="form-control" value={selectedYear} onChange={(e) => setSelectedYear(e.target.value)}>
                {['2024', '2025', '2026', '2027', '2028'].map((y) => (
                  <option key={y} value={y}>{y}</option>
                ))}
              </select>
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
            <label className="form-label">{isAr ? 'موظف محدد (اختياري)' : 'Employee (Optional)'}</label>
            <select className="form-control" value={reportEmployeeId} onChange={(e) => setReportEmployeeId(e.target.value)}>
              <option value="">{isAr ? 'جميع المؤمن عليهم' : 'All Insured Employees'}</option>
              {insuredEmployees.map((e) => (
                <option key={e.id} value={e.id}>{e.full_name} ({e.emp_code})</option>
              ))}
            </select>
          </div>

          <div className="form-group" style={{ justifyContent: 'flex-end' }}>
            <label className="flex items-center gap-2 text-xs font-bold" style={{ cursor: 'pointer', padding: '9px 10px', borderRadius: 9, border: '1px solid var(--border)', background: 'var(--surface-subtle)' }}>
              <input
                type="checkbox"
                checked={includeEstimatedReport}
                onChange={(e) => setIncludeEstimatedReport(e.target.checked)}
              />
              <span>
                {reportScope === 'yearly'
                  ? (isAr ? 'تقدير الـ 12 شهراً كاملة من الملف التأميني' : 'Estimate full 12 months')
                  : (isAr ? 'شمول غير المحسوب من الملف التأميني' : 'Include uncalculated from profile')}
              </span>
            </label>
          </div>
        </div>
      </div>

      {renderKpis(repSummary, isAr ? 'عدد السجلات بالتقرير' : 'Report Records', rows.length)}

      <div className="card">
        <div className="card-header">
          <h3 className="card-title">
            {reportScope === 'monthly'
              ? (isAr ? `تقرير تأمينات الموظفين عن شهر ${selectedMonth}` : `Monthly Insurance Report (${selectedMonth})`)
              : (isAr ? `تقرير تأمينات الموظفين السنوي لعام ${selectedYear}` : `Annual Insurance Report (${selectedYear})`)}
          </h3>
          <span className="text-xs text-muted">{new Date().toLocaleDateString(isAr ? 'ar-EG' : 'en-US')}</span>
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>#</th>
                <th>{isAr ? 'الكود' : 'Code'}</th>
                <th>{isAr ? 'اسم الموظف' : 'Employee'}</th>
                <th>{isAr ? 'القسم' : 'Department'}</th>
                <th>{isAr ? 'الرقم التأميني' : 'Insurance No.'}</th>
                {reportScope === 'yearly' && <th>{isAr ? 'عدد الشهور' : 'Months'}</th>}
                <th>{isAr ? 'الوعاء التأميني (الجملة الأصلية)' : 'Insurable Total'}</th>
                <th>{isAr ? 'حصة جهة العمل (18.75%)' : 'Employer 18.75%'}</th>
                <th>{isAr ? 'حصة الموظف (11%)' : 'Employee 11%'}</th>
                <th>{isAr ? 'إجمالي التأمين (29.75%)' : 'Total 29.75%'}</th>
                <th>{isAr ? 'زمالة 7%' : '7%'}</th>
                <th>{isAr ? 'دمغة' : 'Stamp'}</th>
                <th>{isAr ? 'نقابة' : 'Syn.'}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, idx) => (
                <tr key={r.employee_id}>
                  <td>{idx + 1}</td>
                  <td><span className="badge badge-slate">{r.emp_code}</span></td>
                  <td className="font-bold">{r.full_name}</td>
                  <td>{r.department_name_ar || '—'}</td>
                  <td><span className="badge badge-indigo">{r.insurance_number || '—'}</span></td>
                  {reportScope === 'yearly' && <td><span className="badge badge-sky">{r.months_count}</span></td>}
                  <td className="font-bold">{fmt(r.orig_total)}</td>
                  <td style={{ color: 'var(--primary)', fontWeight: 700 }}>{fmt(r.employer_1875)}</td>
                  <td style={{ color: 'var(--rose)', fontWeight: 700 }}>{fmt(r.employee_11)}</td>
                  <td style={{ color: 'var(--emerald)', fontWeight: 800 }}>{fmt(r.total_insurance)}</td>
                  <td>{fmt(r.fellowship_7)}</td>
                  <td>{fmt(r.stamp_duty)}</td>
                  <td>{fmt(r.syndicate)}</td>
                </tr>
              ))}
              {rows.length > 0 && (
                <tr style={{ background: 'var(--surface-subtle)', fontWeight: 800 }}>
                  <td colSpan={reportScope === 'yearly' ? 6 : 5} style={{ textAlign: 'center' }}>{isAr ? 'الإجـمـالـي' : 'TOTAL'}</td>
                  <td>{fmt(repSummary.orig_total)}</td>
                  <td style={{ color: 'var(--primary)' }}>{fmt(repSummary.employer_1875)}</td>
                  <td style={{ color: 'var(--rose)' }}>{fmt(repSummary.employee_11)}</td>
                  <td style={{ color: 'var(--emerald)' }}>{fmt(repSummary.total_insurance)}</td>
                  <td>{fmt(repSummary.fellowship_7)}</td>
                  <td>{fmt(repSummary.stamp_duty)}</td>
                  <td>{fmt(repSummary.syndicate)}</td>
                </tr>
              )}
              {rows.length === 0 && !loading && (
                <tr>
                  <td colSpan={reportScope === 'yearly' ? 13 : 12} className="text-muted" style={{ textAlign: 'center', padding: 28 }}>
                    {isAr
                      ? 'لا توجد بيانات تأمينية محسوبة لهذه الفترة (يمكنك تفعيل خيار الاحتساب من الملف التأميني أو احتساب مسير الشهر أولاً)'
                      : 'No insurance records found for this period'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
