import React, { useEffect, useState } from 'react';
import { apiFetch } from '../api';
import { Icons } from '../components/Icons';

const SECTION_META = {
  employees: {
    arTitle: 'بحث بيانات الموظفين والمؤهلات',
    enTitle: 'Search Employees & Qualifications',
    arPlaceholder: 'ابحث باسم الموظف، الكود، رقم البصمة، الرقم القومي، المؤهل، الخبرة، أو الهاتف...',
    enPlaceholder: 'Search by employee name, code, biometric ID, national ID, qualification, or phone...',
    targetPage: 'employees',
    arLink: 'فتح شؤون الموظفين',
    enLink: 'Open Employees',
  },
  attendance: {
    arTitle: 'بحث سجلات الحضور والبصمة',
    enTitle: 'Search Attendance & Biometric Logs',
    arPlaceholder: 'ابحث باسم الموظف، الكود، رقم البصمة، التاريخ (2026-11)، أو الحالة (present / absent / late)...',
    enPlaceholder: 'Search by employee, code, biometric ID, date, or status...',
    targetPage: 'biometric',
    arLink: 'فتح البصمة والحضور',
    enLink: 'Open Biometrics',
  },
  permissions: {
    arTitle: 'بحث الإجازات والأذونات',
    enTitle: 'Search Leaves & Permissions',
    arPlaceholder: 'ابحث باسم الموظف، الكود، نوع الإجازة/الإذن، السبب، أو التاريخ...',
    enPlaceholder: 'Search by employee, code, leave/permission type, reason, or date...',
    targetPage: 'permissions',
    arLink: 'فتح الأذونات والإجازات',
    enLink: 'Open Permissions',
  },
  payroll: {
    arTitle: 'بحث كشوف الرواتب',
    enTitle: 'Search Payroll Records',
    arPlaceholder: 'ابحث باسم الموظف، الكود، الشهر (2026-11)، أو اسم البنك...',
    enPlaceholder: 'Search by employee, code, month (YYYY-MM), or bank name...',
    targetPage: 'payroll',
    arLink: 'فتح مرتبات الموظفين',
    enLink: 'Open Payroll',
  },
  settlements: {
    arTitle: 'بحث تسويات التعيين بالشهر',
    enTitle: 'Search Hiring Settlements',
    arPlaceholder: 'ابحث باسم الموظف، الكود، تاريخ التعيين، القسم، أو شهر القبض...',
    enPlaceholder: 'Search by employee name, code, hire date, department, or month...',
    targetPage: 'report-settlements',
    arLink: 'فتح تقرير التسويات',
    enLink: 'Open Settlements Report',
  },
  communications: {
    arTitle: 'بحث سجل الإيميلات والواتساب',
    enTitle: 'Search Email & WhatsApp Logs',
    arPlaceholder: 'ابحث باسم المستلم، البريد، رقم الهاتف، العنوان، أو نص الرسالة...',
    enPlaceholder: 'Search by recipient name, email, phone, subject, or message text...',
    targetPage: 'communications',
    arLink: 'فتح الإيميل والواتساب',
    enLink: 'Open Messaging',
  },
};

export default function SearchPage({ section = 'employees', lang, onNavigate }) {
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState([]);
  const [selectedEmp, setSelectedEmp] = useState(null);
  const [loadingEmp, setLoadingEmp] = useState(false);

  const isAr = lang === 'ar';
  const meta = SECTION_META[section] || SECTION_META.employees;

  useEffect(() => {
    setQuery('');
    setResults([]);
    setSelectedEmp(null);
  }, [section]);

  const openEmployeeDetails = async (emp) => {
    setSelectedEmp(emp);
    setLoadingEmp(true);
    try {
      const full = await apiFetch(`/api/employees/${emp.id}`);
      if (full?.id) setSelectedEmp(full);
    } catch {
      // Fall back cleanly to the full search row data already loaded
    } finally {
      setLoadingEmp(false);
    }
  };

  useEffect(() => {
    const q = query.trim();
    if (!q) {
      if (section === 'settlements') {
        setLoading(true);
        apiFetch('/api/payroll/settlements')
          .then((data) => setResults(data?.rows || []))
          .catch(() => setResults([]))
          .finally(() => setLoading(false));
      } else {
        setResults([]);
      }
      return;
    }
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const data = await apiFetch(`/api/search?q=${encodeURIComponent(q)}`);
        setResults(data[section] || []);
      } catch {
      } finally {
        setLoading(false);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [query, section]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="card">
        <div className="card-header">
          <div>
            <h3 className="card-title">{isAr ? meta.arTitle : meta.enTitle}</h3>
            <div className="text-xs text-muted" style={{ marginTop: 3 }}>
              {isAr ? `نتائج البحث: ${results.length}` : `Results: ${results.length}`}
            </div>
          </div>
          <button className="btn btn-outline btn-sm" onClick={() => onNavigate(meta.targetPage)}>
            {isAr ? meta.arLink : meta.enLink}
          </button>
        </div>
        <div className="card-body">
          <div className="flex items-center gap-3">
            <input
              className="form-control"
              style={{ padding: '12px 16px', fontSize: 15 }}
              placeholder={isAr ? meta.arPlaceholder : meta.enPlaceholder}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              autoFocus
            />
            {query && (
              <button className="btn btn-outline" onClick={() => setQuery('')}>
                <Icons.X size={16} /> {isAr ? 'مسح' : 'Clear'}
              </button>
            )}
          </div>
        </div>
      </div>

      {!query.trim() && section !== 'settlements' ? (
        <div className="card card-body" style={{ textAlign: 'center', padding: 48 }}>
          <Icons.Search size={38} className="text-muted" />
          <h3 style={{ marginBottom: 6 }}>{isAr ? meta.arTitle : meta.enTitle}</h3>
          <p className="text-sm text-muted">
            {isAr ? 'ابدأ بكتابة كلمة البحث في الخانة أعلاه لعرض النتائج فوراً.' : 'Start typing in the search box above to display matching results.'}
          </p>
        </div>
      ) : loading ? (
        <div className="card card-body">{isAr ? 'جاري البحث...' : 'Searching...'}</div>
      ) : results.length === 0 ? (
        <div className="card card-body text-muted" style={{ textAlign: 'center', padding: 36 }}>
          {isAr ? 'لا توجد نتائج مطابقة لكلمة البحث' : 'No matching records found'}
        </div>
      ) : (
        <div className="card">
          <div className="table-wrap">
            {section === 'employees' && (
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{isAr ? 'الكود / البصمة' : 'Code / Bio'}</th>
                    <th>{isAr ? 'الاسم' : 'Name'}</th>
                    <th>{isAr ? 'القسم والوظيفة' : 'Department'}</th>
                    <th>{isAr ? 'المؤهل' : 'Qualification'}</th>
                    <th>{isAr ? 'الهاتف / القومي' : 'Phone / NID'}</th>
                    <th>{isAr ? 'الصرف' : 'Payout'}</th>
                  </tr>
                </thead>
                <tbody>
                  {results.map((e) => (
                    <tr key={e.id}>
                      <td><span className="badge badge-slate">{e.emp_code}</span> <span className="badge badge-indigo">#{e.biometric_id}</span></td>
                      <td>
                        <button
                          type="button"
                          onClick={() => openEmployeeDetails(e)}
                          style={{
                            background: 'none',
                            border: 'none',
                            padding: 0,
                            cursor: 'pointer',
                            color: 'var(--primary)',
                            fontWeight: 700,
                            fontSize: 'inherit',
                            fontFamily: 'inherit',
                            textAlign: 'start',
                            textDecoration: 'underline',
                            textUnderlineOffset: 3,
                          }}
                          title={isAr ? 'اضغط لعرض جميع بيانات الموظف' : 'Click to view full employee profile'}
                        >
                          {e.full_name}
                        </button>
                        {e.full_name_en && <div className="text-xs text-muted">{e.full_name_en}</div>}
                      </td>
                      <td>{(isAr ? e.department_name_ar : e.department_name_en) || '—'} • {e.job_title || '—'}</td>
                      <td>{e.qualification_name || '—'}</td>
                      <td className="text-xs">{e.phone || '—'} • {e.national_id || '—'}</td>
                      <td><span className={`badge ${e.payment_method === 'bank_transfer' ? 'badge-indigo' : e.payment_method === 'cheque' ? 'badge-sky' : 'badge-amber'}`}>{e.payment_method === 'bank_transfer' ? (isAr ? 'فيزا' : 'Bank') : e.payment_method === 'cheque' ? (isAr ? 'شيك' : 'Cheque') : (isAr ? 'كاش' : 'Cash')}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {section === 'attendance' && (
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{isAr ? 'الموظف' : 'Employee'}</th>
                    <th>{isAr ? 'التاريخ' : 'Date'}</th>
                    <th>{isAr ? 'حضور' : 'In'}</th>
                    <th>{isAr ? 'انصراف' : 'Out'}</th>
                    <th>{isAr ? 'الحالة' : 'Status'}</th>
                    <th>{isAr ? 'المصدر' : 'Source'}</th>
                  </tr>
                </thead>
                <tbody>
                  {results.map((a) => (
                    <tr key={a.id}>
                      <td className="font-bold">{a.full_name} ({a.emp_code})</td>
                      <td>{a.date}</td>
                      <td>{a.check_in || '—'}</td>
                      <td>{a.check_out || '—'}</td>
                      <td><span className={`badge ${a.status === 'present' ? 'badge-emerald' : a.status === 'late' ? 'badge-amber' : 'badge-rose'}`}>{a.status}</span></td>
                      <td><span className="badge badge-slate">{a.source}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {section === 'permissions' && (
              <>
                <div className="flex gap-3" style={{ marginBottom: 12, flexWrap: 'wrap' }}>
                  <span className="badge badge-info" style={{ fontSize: 13, padding: '6px 12px' }}>
                    {isAr ? 'أيام العارضة المأخوذة:' : 'Casual Days Taken:'}{' '}
                    {results
                      .filter((p) => p.type === 'casual_leave' && p.status === 'approved')
                      .reduce((s, p) => s + Number(p.days_count || 1), 0)}
                  </span>
                  <span className="badge badge-emerald" style={{ fontSize: 13, padding: '6px 12px' }}>
                    {isAr ? 'أيام الاعتيادي المأخوذة:' : 'Annual Days Taken:'}{' '}
                    {results
                      .filter((p) => p.type === 'annual_leave' && p.status === 'approved')
                      .reduce((s, p) => s + Number(p.days_count || 1), 0)}
                  </span>
                </div>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>{isAr ? 'الموظف' : 'Employee'}</th>
                      <th>{isAr ? 'النوع' : 'Type'}</th>
                      <th>{isAr ? 'التاريخ' : 'Date'}</th>
                      <th>{isAr ? 'الأيام' : 'Days'}</th>
                      <th>{isAr ? 'الساعات' : 'Hours'}</th>
                      <th>{isAr ? 'السبب' : 'Reason'}</th>
                      <th>{isAr ? 'الحالة' : 'Status'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {results.map((p) => (
                      <tr key={p.id}>
                        <td className="font-bold">{p.full_name} ({p.emp_code})</td>
                        <td>{p.type === 'casual_leave' ? (isAr ? 'إجازة عارضة' : 'Casual') : p.type === 'annual_leave' ? (isAr ? 'إجازة اعتيادي' : 'Annual') : p.type}</td>
                        <td>{p.date}</td>
                        <td>{p.days_count || '—'}</td>
                        <td>{p.hours || '—'}</td>
                        <td>{p.reason || '—'}</td>
                        <td><span className={`badge ${p.status === 'approved' ? 'badge-emerald' : p.status === 'rejected' ? 'badge-rose' : 'badge-amber'}`}>{p.status}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}

            {section === 'payroll' && (
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{isAr ? 'الموظف' : 'Employee'}</th>
                    <th>{isAr ? 'الشهر' : 'Month'}</th>
                    <th>{isAr ? 'تسوية تعيين' : 'Settlement'}</th>
                    <th>{isAr ? 'صافي الراتب' : 'Net Salary'}</th>
                    <th>{isAr ? 'طريقة الصرف' : 'Method'}</th>
                    <th>{isAr ? 'الحالة' : 'Status'}</th>
                  </tr>
                </thead>
                <tbody>
                  {results.map((p) => (
                    <tr key={p.id}>
                      <td className="font-bold">{p.full_name} ({p.emp_code})</td>
                      <td>{p.month}</td>
                      <td>
                        {Number(p.has_settlement) === 1 ? (
                          <span className="badge badge-amber">
                            {p.settlement_days} {isAr ? 'يوم' : 'd'} (-{Number(p.settlement_deduction || 0).toLocaleString()})
                          </span>
                        ) : '—'}
                      </td>
                      <td className="font-bold" style={{ color: 'var(--emerald)' }}>{Number(p.net_salary).toLocaleString()}</td>
                      <td>{p.payment_method === 'bank_transfer' ? `${isAr ? 'تحويل بنكي' : 'Bank'} (${p.bank_name})` : p.payment_method === 'cheque' ? `${isAr ? 'شيك' : 'Cheque'}${p.bank_name ? ` (${p.bank_name})` : ''}` : (isAr ? 'كاش' : 'Cash')}</td>
                      <td><span className="badge badge-slate">{p.status}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {section === 'settlements' && (
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{isAr ? 'الكود' : 'Code'}</th>
                    <th>{isAr ? 'اسم الموظف' : 'Employee'}</th>
                    <th>{isAr ? 'القسم' : 'Department'}</th>
                    <th>{isAr ? 'التأمين' : 'Insurance'}</th>
                    <th>{isAr ? 'تاريخ التعيين' : 'Hire Date'}</th>
                    <th>{isAr ? 'شهر القبض' : 'Month'}</th>
                    <th>{isAr ? 'أيام التسوية' : 'Settl. Days'}</th>
                    <th>{isAr ? 'قيمة التسوية' : 'Settl. Ded'}</th>
                    <th>{isAr ? 'صافي الراتب' : 'Net Salary'}</th>
                    <th>{isAr ? 'البيان' : 'Reason'}</th>
                  </tr>
                </thead>
                <tbody>
                  {results.map((s) => (
                    <tr key={s.id}>
                      <td><span className="badge badge-slate">{s.emp_code}</span></td>
                      <td className="font-bold">{s.full_name}</td>
                      <td>{s.department_name_ar || '—'}</td>
                      <td>
                        <span className={`badge ${Number(s.is_insured) === 1 ? 'badge-emerald' : 'badge-indigo'}`}>
                          {Number(s.is_insured) === 1 ? (isAr ? 'مؤمن عليه' : 'Insured') : (isAr ? 'غير مؤمن' : 'Uninsured')}
                        </span>
                      </td>
                      <td>{s.hire_date || '—'}</td>
                      <td><span className="badge badge-slate">{s.month}</span></td>
                      <td><span className="badge badge-amber">{s.settlement_days} {isAr ? 'يوم' : 'd'}</span></td>
                      <td style={{ color: '#b45309', fontWeight: 800 }}>-{Number(s.settlement_deduction || 0).toLocaleString()}</td>
                      <td style={{ color: 'var(--emerald)', fontWeight: 800 }}>{Number(s.net_salary || 0).toLocaleString()}</td>
                      <td className="text-xs text-muted">{s.settlement_reason || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {section === 'communications' && (
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{isAr ? 'القناة' : 'Channel'}</th>
                    <th>{isAr ? 'المستلم' : 'Recipient'}</th>
                    <th>{isAr ? 'الموضوع' : 'Subject'}</th>
                    <th>{isAr ? 'الرسالة' : 'Message'}</th>
                    <th>{isAr ? 'الحالة' : 'Status'}</th>
                  </tr>
                </thead>
                <tbody>
                  {results.map((c) => (
                    <tr key={c.id}>
                      <td><span className={`badge ${c.channel === 'whatsapp' ? 'badge-emerald' : 'badge-indigo'}`}>{c.channel}</span></td>
                      <td className="font-bold">{c.recipient_name} ({c.recipient_address})</td>
                      <td className="text-xs">{c.subject || '—'}</td>
                      <td className="text-xs">{c.message}</td>
                      <td><span className={`badge ${c.status === 'failed' ? 'badge-rose' : 'badge-emerald'}`}>{c.status}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {selectedEmp && (
        <div className="modal-backdrop" onClick={() => setSelectedEmp(null)}>
          <div className="modal-box" style={{ maxWidth: 'min(880px, calc(100vw - 24px))' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3 className="modal-title" style={{ marginBottom: 4 }}>
                  {selectedEmp.full_name}
                  {selectedEmp.full_name_en ? ` — ${selectedEmp.full_name_en}` : ''}
                </h3>
                <div className="flex gap-2" style={{ flexWrap: 'wrap' }}>
                  <span className="badge badge-slate">{selectedEmp.emp_code}</span>
                  <span className="badge badge-indigo">#{selectedEmp.biometric_id}</span>
                  <span className={`badge ${selectedEmp.status === 'active' ? 'badge-emerald' : 'badge-rose'}`}>
                    {selectedEmp.status === 'active' ? (isAr ? 'نشط' : 'Active') : selectedEmp.status === 'terminated' ? (isAr ? 'منتهي الخدمة' : 'Terminated') : (isAr ? 'في إجازة' : 'On Leave')}
                  </span>
                  {loadingEmp && <span className="text-xs text-muted">{isAr ? 'جاري تحديث البيانات...' : 'Refreshing...'}</span>}
                </div>
              </div>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => setSelectedEmp(null)}>
                <Icons.X size={16} />
              </button>
            </div>

            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              {/* Personal Data */}
              <div style={{ padding: 14, borderRadius: 12, background: 'var(--surface-subtle)', border: '1px solid var(--border)' }}>
                <div className="font-bold text-sm" style={{ marginBottom: 10, color: 'var(--primary)' }}>
                  {isAr ? 'البيانات الشخصية والهوية' : 'Personal & Identity Data'}
                </div>
                <div className="grid-3" style={{ gap: 12 }}>
                  <div><div className="text-xs text-muted">{isAr ? 'الرقم القومي' : 'National ID'}</div><div className="font-bold">{selectedEmp.national_id || '—'}</div></div>
                  <div><div className="text-xs text-muted">{isAr ? 'تاريخ الميلاد' : 'Birth Date'}</div><div className="font-bold">{selectedEmp.birth_date || '—'}</div></div>
                  <div><div className="text-xs text-muted">{isAr ? 'النوع' : 'Gender'}</div><div className="font-bold">{selectedEmp.gender === 'female' ? (isAr ? 'أنثى' : 'Female') : (isAr ? 'ذكر' : 'Male')}</div></div>
                  <div><div className="text-xs text-muted">{isAr ? 'الحالة الاجتماعية' : 'Marital Status'}</div><div className="font-bold">{selectedEmp.marital_status === 'married' ? (isAr ? 'متزوج/ة' : 'Married') : selectedEmp.marital_status === 'divorced' ? (isAr ? 'مطلق/ة' : 'Divorced') : selectedEmp.marital_status === 'widowed' ? (isAr ? 'أرمل/ة' : 'Widowed') : (isAr ? 'أعزب/عزباء' : 'Single')}</div></div>
                  <div><div className="text-xs text-muted">{isAr ? 'الجنسية' : 'Nationality'}</div><div className="font-bold">{selectedEmp.nationality || '—'}</div></div>
                  <div><div className="text-xs text-muted">{isAr ? 'الديانة' : 'Religion'}</div><div className="font-bold">{selectedEmp.religion || '—'}</div></div>
                  <div><div className="text-xs text-muted">{isAr ? 'العنوان' : 'Address'}</div><div className="font-bold">{selectedEmp.address || '—'}</div></div>
                  <div><div className="text-xs text-muted">{isAr ? 'التأمينات الاجتماعية' : 'Insurance'}</div><div className="font-bold">{selectedEmp.is_insured ? `${isAr ? 'مؤمن عليه' : 'Insured'}${selectedEmp.insurance_number ? ` (${selectedEmp.insurance_number})` : ''}` : (isAr ? 'غير مؤمن عليه' : 'Not Insured')}</div></div>
                  <div><div className="text-xs text-muted">{isAr ? 'بوابة الموظف' : 'Portal Access'}</div><div className="font-bold">{selectedEmp.portal_password_set ? (isAr ? 'مفعّلة' : 'Active') : (isAr ? 'بانتظار التفعيل' : 'Not Set')}</div></div>
                </div>
              </div>

              {/* Contact & Job Data */}
              <div style={{ padding: 14, borderRadius: 12, background: 'var(--surface-subtle)', border: '1px solid var(--border)' }}>
                <div className="font-bold text-sm" style={{ marginBottom: 10, color: 'var(--primary)' }}>
                  {isAr ? 'بيانات التواصل والعمل والدوام' : 'Contact, Job & Shift Data'}
                </div>
                <div className="grid-3" style={{ gap: 12 }}>
                  <div><div className="text-xs text-muted">{isAr ? 'رقم الهاتف' : 'Phone'}</div><div className="font-bold">{selectedEmp.phone || '—'}</div></div>
                  <div><div className="text-xs text-muted">{isAr ? 'رقم الواتساب' : 'WhatsApp'}</div><div className="font-bold">{selectedEmp.whatsapp_number || '—'}</div></div>
                  <div><div className="text-xs text-muted">{isAr ? 'البريد الإلكتروني' : 'Email'}</div><div className="font-bold">{selectedEmp.email || '—'}</div></div>
                  <div><div className="text-xs text-muted">{isAr ? 'القسم' : 'Department'}</div><div className="font-bold">{(isAr ? selectedEmp.department_name_ar : selectedEmp.department_name_en) || '—'}</div></div>
                  <div><div className="text-xs text-muted">{isAr ? 'المسمى الوظيفي' : 'Job Title'}</div><div className="font-bold">{selectedEmp.job_title || '—'}</div></div>
                  <div><div className="text-xs text-muted">{isAr ? 'تاريخ التعيين' : 'Hire Date'}</div><div className="font-bold">{selectedEmp.hire_date || '—'}</div></div>
                  <div><div className="text-xs text-muted">{isAr ? 'نوع التوظيف' : 'Employment Type'}</div><div className="font-bold">{selectedEmp.employment_type === 'part_time' ? (isAr ? 'دوام جزئي' : 'Part-time') : selectedEmp.employment_type === 'contract' ? (isAr ? 'عقد مؤقت' : 'Contract') : (isAr ? 'دوام كامل' : 'Full-time')}</div></div>
                  <div><div className="text-xs text-muted">{isAr ? 'مواعيد الوردية' : 'Shift Hours'}</div><div className="font-bold">{selectedEmp.shift_start || '09:00'} — {selectedEmp.shift_end || '17:00'} ({selectedEmp.work_hours_per_day ?? 8} {isAr ? 'ساعات' : 'hrs'})</div></div>
                  <div><div className="text-xs text-muted">{isAr ? 'فترة السماح' : 'Grace Period'}</div><div className="font-bold">{selectedEmp.grace_minutes ?? 15} {isAr ? 'دقيقة' : 'mins'}</div></div>
                </div>
              </div>

              {/* Qualifications & Experience */}
              <div style={{ padding: 14, borderRadius: 12, background: 'var(--surface-subtle)', border: '1px solid var(--border)' }}>
                <div className="font-bold text-sm" style={{ marginBottom: 10, color: 'var(--primary)' }}>
                  {isAr ? 'المؤهلات والخبرات والدورات التدريبية' : 'Qualifications, Experience & Courses'}
                </div>
                <div className="grid-3" style={{ gap: 12 }}>
                  <div><div className="text-xs text-muted">{isAr ? 'المؤهل الدراسي' : 'Qualification'}</div><div className="font-bold">{selectedEmp.qualification_name || '—'}</div></div>
                  <div><div className="text-xs text-muted">{isAr ? 'جهة التخرج' : 'Institution'}</div><div className="font-bold">{selectedEmp.qualification_institution || '—'}</div></div>
                  <div><div className="text-xs text-muted">{isAr ? 'سنة التخرج' : 'Graduation Year'}</div><div className="font-bold">{selectedEmp.graduation_year || '—'}</div></div>
                </div>
                <div className="grid-3 mt-3" style={{ gap: 12 }}>
                  <div><div className="text-xs text-muted">{isAr ? 'مؤهلات أخرى' : 'Other Qualifications'}</div><div className="text-sm">{selectedEmp.other_qualifications || '—'}</div></div>
                  <div><div className="text-xs text-muted">{isAr ? 'الخبرات العملية' : 'Work Experience'}</div><div className="text-sm">{selectedEmp.work_experience || '—'}</div></div>
                  <div><div className="text-xs text-muted">{isAr ? 'الدورات التدريبية' : 'Training Courses'}</div><div className="text-sm">{selectedEmp.training_courses || '—'}</div></div>
                </div>
              </div>

              {/* Financial & Leaves */}
              <div className="grid-2" style={{ gap: 14 }}>
                <div style={{ padding: 14, borderRadius: 12, background: 'var(--surface-subtle)', border: '1px solid var(--border)' }}>
                  <div className="font-bold text-sm" style={{ marginBottom: 10, color: 'var(--primary)' }}>
                    {isAr ? 'البيانات المالية وطريقة الصرف' : 'Salary & Payout'}
                  </div>
                  <div className="grid-2" style={{ gap: 10 }}>
                    <div><div className="text-xs text-muted">{isAr ? 'الراتب الأساسي' : 'Base Salary'}</div><div className="font-bold">{Number(selectedEmp.base_salary || 0).toLocaleString()}</div></div>
                    <div><div className="text-xs text-muted">{isAr ? 'إجمالي البدلات' : 'Total Allowances'}</div><div className="font-bold">{(Number(selectedEmp.housing_allowance || 0) + Number(selectedEmp.transport_allowance || 0) + Number(selectedEmp.other_allowances || 0)).toLocaleString()}</div></div>
                    <div><div className="text-xs text-muted">{isAr ? 'إجمالي الأجر الشامل' : 'Gross Total'}</div><div className="font-bold" style={{ color: 'var(--emerald)' }}>{(Number(selectedEmp.base_salary || 0) + Number(selectedEmp.housing_allowance || 0) + Number(selectedEmp.transport_allowance || 0) + Number(selectedEmp.other_allowances || 0)).toLocaleString()}</div></div>
                    <div><div className="text-xs text-muted">{isAr ? 'طريقة الصرف' : 'Method'}</div><div className="font-bold">{selectedEmp.payment_method === 'bank_transfer' || (!selectedEmp.payment_method && selectedEmp.has_visa) ? (isAr ? 'تحويل بنكي (فيزا)' : 'Bank Transfer') : selectedEmp.payment_method === 'cheque' ? (isAr ? 'شيك' : 'Cheque') : (isAr ? 'نقدي (كاش)' : 'Cash')}</div></div>
                    {(selectedEmp.has_visa || selectedEmp.payment_method === 'bank_transfer') && (
                      <>
                        <div><div className="text-xs text-muted">{isAr ? 'البنك' : 'Bank'}</div><div className="font-bold">{selectedEmp.bank_name || '—'}</div></div>
                        <div><div className="text-xs text-muted">{isAr ? 'الحساب / آخر 4 أرقام' : 'Account / Last 4'}</div><div className="font-bold">{selectedEmp.iban_or_account || (selectedEmp.visa_card_last4 ? `•••• ${selectedEmp.visa_card_last4}` : '—')}</div></div>
                      </>
                    )}
                  </div>
                </div>

                <div style={{ padding: 14, borderRadius: 12, background: 'var(--surface-subtle)', border: '1px solid var(--border)' }}>
                  <div className="font-bold text-sm" style={{ marginBottom: 10, color: 'var(--primary)' }}>
                    {isAr ? 'أرصدة الإجازات والأذونات' : 'Leave & Permission Quotas'}
                  </div>
                  <div className="grid-3" style={{ gap: 10 }}>
                    <div>
                      <div className="text-xs text-muted">{isAr ? 'عارضة (سنوي)' : 'Casual'}</div>
                      <div className="font-bold">{selectedEmp.balances ? `${selectedEmp.balances.casual_leave.remaining} / ${selectedEmp.balances.casual_leave.quota}` : (selectedEmp.casual_leave_quota ?? 7)}</div>
                    </div>
                    <div>
                      <div className="text-xs text-muted">{isAr ? 'اعتيادي (سنوي)' : 'Annual'}</div>
                      <div className="font-bold">{selectedEmp.balances ? `${selectedEmp.balances.annual_leave.remaining} / ${selectedEmp.balances.annual_leave.quota}` : (selectedEmp.annual_leave_quota ?? 21)}</div>
                    </div>
                    <div>
                      <div className="text-xs text-muted">{isAr ? 'أذونات (شهري)' : 'Permissions/mo'}</div>
                      <div className="font-bold">{selectedEmp.balances ? `${selectedEmp.balances.permissions.remaining} / ${selectedEmp.balances.permissions.quota}` : (selectedEmp.monthly_permissions_quota ?? 3)}</div>
                    </div>
                  </div>
                  {selectedEmp.notes && (
                    <div className="mt-3">
                      <div className="text-xs text-muted">{isAr ? 'ملاحظات' : 'Notes'}</div>
                      <div className="text-sm">{selectedEmp.notes}</div>
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="modal-footer">
              <button type="button" className="btn btn-outline" onClick={() => onNavigate('employees')}>
                {isAr ? 'فتح صفحة شؤون الموظفين' : 'Open Employees Page'}
              </button>
              <button type="button" className="btn btn-primary" onClick={() => setSelectedEmp(null)}>
                {isAr ? 'إغلاق' : 'Close'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
