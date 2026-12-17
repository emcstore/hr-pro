import React, { useEffect, useRef, useState } from 'react';
import { apiFetch } from '../api';
import { Icons } from '../components/Icons';
import { extractFromNationalId, transliterateArabicName } from '../utils/arabicHelpers';

function isoToDmy(iso) {
  const s = String(iso || '').trim();
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  return s;
}

function dmyToIso(dmy) {
  const s = String(dmy || '').trim();
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const m = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (!m) return null;
  const day = Number(m[1]);
  const month = Number(m[2]);
  const year = Number(m[3]);
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const d = new Date(year, month - 1, day);
  if (d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day) return null;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function formatDmyInput(raw) {
  const digits = String(raw || '').replace(/\D/g, '').slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
}

function getNextEmployeeCodes(list = []) {
  let maxEmpNum = 1000;
  let maxBioNum = 100;
  for (const e of list) {
    const m = String(e.emp_code || '').match(/(\d+)$/);
    if (m) maxEmpNum = Math.max(maxEmpNum, Number(m[1]));
    if (/^\d+$/.test(String(e.biometric_id || '').trim())) {
      maxBioNum = Math.max(maxBioNum, Number(e.biometric_id));
    }
  }
  return {
    emp_code: `EMP-${maxEmpNum + 1}`,
    biometric_id: String(maxBioNum + 1),
  };
}

const defaultInsuranceProfile = {
  basic_salary: 2438.50,
  grant_amount: 10,
  social_allowance: 2,
  additional_allowance: 4,
  activity_allowance: 8,
  special_2007: 0,
  special_2008: 0,
  special_2009: 0,
  special_2010: 0,
  cadre_allowance: 0,
  teacher_cadre_accreditation: 385,
  allowance_2023: 245,
  allowance_2017: 165,
  min_wage_diff: 0,
  social_allowance_2020: 245,
  orig_total: 0,
  syndicate_deduction: 4.5,
  has_fellowship: true,
  has_incentive_15: true,
  stamp_duty: 16.72,
};

const emptyEmp = {
  emp_code: '',
  biometric_id: '',
  full_name: '',
  full_name_en: '',
  national_id: '',
  birth_date: '',
  gender: 'male',
  address: '',
  nationality: 'مصري',
  religion: 'مسلم',
  is_insured: false,
  insurance_number: '',
  insurance_profile: { ...defaultInsuranceProfile },
  phone: '',
  whatsapp_number: '',
  email: '',
  department_id: '',
  job_title: '',
  hire_date: isoToDmy(new Date().toISOString().slice(0, 10)),
  employment_type: 'full_time',
  status: 'active',
  base_salary: 8000,
  housing_allowance: 0,
  transport_allowance: 0,
  other_allowances: 0,
  work_hours_per_day: 6,
  shift_start: '07:30',
  shift_end: '13:30',
  grace_minutes: 15,
  has_visa: false,
  payment_method: 'cash',
  bank_name: '',
  visa_card_last4: '',
  iban_or_account: '',
  marital_status: 'single',
  qualification_name: '',
  graduation_year: '',
  qualification_institution: '',
  other_qualifications: '',
  work_experience: '',
  training_courses: '',
  casual_leave_quota: 6,
  annual_leave_quota: 0,
  monthly_permissions_quota: 2,
  notes: '',
};

const emptyDept = {
  name_ar: '',
  name_en: '',
  manager_name: '',
};

export default function EmployeesPage({ lang, t, user, notify, onQuickMessage }) {
  const [employees, setEmployees] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [search, setSearch] = useState('');
  const [deptFilter, setDeptFilter] = useState('');
  const [payFilter, setPayFilter] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState(emptyEmp);
  const [editingId, setEditingId] = useState(null);
  const [enManuallyEdited, setEnManuallyEdited] = useState(false);
  const [saving, setSaving] = useState(false);
  const [modalSuccessMsg, setModalSuccessMsg] = useState('');
  const modalBodyRef = useRef(null);
  const [deptModalOpen, setDeptModalOpen] = useState(false);
  const [deptForm, setDeptForm] = useState(emptyDept);
  const [editingDeptId, setEditingDeptId] = useState(null);
  const [savingDept, setSavingDept] = useState(false);

  const isAr = lang === 'ar';
  const canManage = user.role === 'admin' || user.permissions?.includes('employees.manage');

  const loadData = async () => {
    try {
      const qs = new URLSearchParams();
      if (search) qs.set('search', search);
      if (deptFilter) qs.set('department_id', deptFilter);
      if (payFilter) qs.set('payment_method', payFilter);
      const [emps, depts] = await Promise.all([
        apiFetch(`/api/employees?${qs.toString()}`),
        apiFetch('/api/departments'),
      ]);
      setEmployees(emps);
      setDepartments(depts);
      return emps;
    } catch (err) {
      notify(err.message, 'error');
      return [];
    }
  };

  useEffect(() => {
    loadData();
  }, [search, deptFilter, payFilter]);

  const openAdd = () => {
    setEditingId(null);
    setEnManuallyEdited(false);
    setModalSuccessMsg('');
    const nextCodes = getNextEmployeeCodes(employees);
    setForm({
      ...emptyEmp,
      emp_code: nextCodes.emp_code,
      biometric_id: nextCodes.biometric_id,
      hire_date: isoToDmy(new Date().toISOString().slice(0, 10)),
      department_id: departments[0]?.id || '',
    });
    setModalOpen(true);
  };

  const openEdit = (emp) => {
    setEditingId(emp.id);
    setModalSuccessMsg('');
    setEnManuallyEdited(Boolean(emp.full_name_en));
    const parsedNid = extractFromNationalId(emp.national_id);
    setForm({
      ...emptyEmp,
      ...emp,
      has_visa: Boolean(emp.has_visa),
      payment_method: emp.payment_method || (emp.has_visa ? 'bank_transfer' : 'cash'),
      is_insured: Boolean(emp.is_insured),
      insurance_profile: {
        ...defaultInsuranceProfile,
        basic_salary: Number(emp.base_salary || 2438.50),
      },
      birth_date: isoToDmy(emp.birth_date || parsedNid?.birth_date || ''),
      hire_date: isoToDmy(emp.hire_date || ''),
      gender: emp.gender || parsedNid?.gender || 'male',
      address: emp.address || '',
      nationality: emp.nationality || 'مصري',
      religion: emp.religion || 'مسلم',
      insurance_number: emp.insurance_number || '',
      department_id: emp.department_id || '',
      marital_status: emp.marital_status || 'single',
      qualification_name: emp.qualification_name || '',
      graduation_year: emp.graduation_year || '',
      qualification_institution: emp.qualification_institution || '',
      other_qualifications: emp.other_qualifications || '',
      work_experience: emp.work_experience || '',
      training_courses: emp.training_courses || '',
    });
    if (emp.is_insured) {
      apiFetch(`/api/employees/${emp.id}/insurance-profile`)
        .then((prof) => {
          if (prof) {
            setForm((prev) => ({
              ...prev,
              insurance_profile: {
                ...defaultInsuranceProfile,
                ...prof,
                has_fellowship: Boolean(prof.has_fellowship),
                has_incentive_15: Boolean(prof.has_incentive_15 ?? 1),
              },
            }));
          }
        })
        .catch(() => {});
    }
    setModalOpen(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    const nid = String(form.national_id || '').trim();
    const phone = String(form.phone || '').trim();

    if ((!editingId || nid) && !/^\d{14}$/.test(nid)) {
      return notify(
        isAr ? 'الرقم القومي / الهوية يجب أن يتكون من 14 رقماً بالضبط' : 'National ID must be exactly 14 digits',
        'error'
      );
    }
    if ((!editingId || phone) && !/^\d{11}$/.test(phone)) {
      return notify(
        isAr ? 'رقم الهاتف يجب أن يتكون من 11 رقماً بالضبط' : 'Phone number must be exactly 11 digits',
        'error'
      );
    }

    const birthIso = dmyToIso(form.birth_date);
    if (String(form.birth_date || '').trim() && birthIso === null) {
      return notify(
        isAr ? 'تاريخ الميلاد غير صحيح — يجب أن يكون بصيغة يوم/شهر/سنة (مثال: 15/06/1995)' : 'Invalid Birth Date (use DD/MM/YYYY)',
        'error'
      );
    }
    const hireIso = dmyToIso(form.hire_date);
    if (String(form.hire_date || '').trim() && hireIso === null) {
      return notify(
        isAr ? 'تاريخ التعيين غير صحيح — يجب أن يكون بصيغة يوم/شهر/سنة (مثال: 01/09/2025)' : 'Invalid Hire Date (use DD/MM/YYYY)',
        'error'
      );
    }

    const payload = {
      ...form,
      national_id: nid,
      phone,
      birth_date: birthIso || '',
      hire_date: hireIso || '',
    };

    setSaving(true);
    try {
      if (editingId) {
        await apiFetch(`/api/employees/${editingId}`, { method: 'PUT', body: payload });
        notify(isAr ? 'تم تحديث بيانات الموظف بنجاح' : 'Employee updated successfully');
        setModalOpen(false);
        await loadData();
      } else {
        const createdName = String(form.full_name || '').trim();
        await apiFetch('/api/employees', { method: 'POST', body: payload });
        const successText = isAr ? `تم إضافة ${createdName} بنجاح` : `${createdName} added successfully`;
        notify(successText);
        setModalSuccessMsg(successText);
        const latestEmps = await loadData();
        const nextCodes = getNextEmployeeCodes(latestEmps);
        setEnManuallyEdited(false);
        setForm({
          ...emptyEmp,
          emp_code: nextCodes.emp_code,
          biometric_id: nextCodes.biometric_id,
          hire_date: isoToDmy(new Date().toISOString().slice(0, 10)),
          department_id: form.department_id || departments[0]?.id || '',
        });
        modalBodyRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      }
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (emp) => {
    if (!window.confirm(isAr ? `هل أنت متأكد من حذف الموظف ${emp.full_name}؟` : `Delete ${emp.full_name}?`)) return;
    try {
      await apiFetch(`/api/employees/${emp.id}`, { method: 'DELETE' });
      notify(isAr ? 'تم حذف الموظف' : 'Employee deleted');
      loadData();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const handleResetPortalPassword = async (emp) => {
    if (!window.confirm(isAr ? `هل تريد إعادة تعيين كلمة مرور البوابة للموظف (${emp.full_name})؟ سيتمكن من تعيين كلمة مرور جديدة عند الدخول التالي.` : `Reset portal password for ${emp.full_name}?`)) return;
    try {
      const res = await apiFetch(`/api/employees/${emp.id}/reset-portal-password`, { method: 'POST' });
      notify(res.message || (isAr ? 'تمت إعادة تعيين كلمة المرور بنجاح' : 'Portal password reset'));
      loadData();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const handleSaveDept = async (e) => {
    e.preventDefault();
    if (!deptForm.name_ar.trim()) {
      return notify(isAr ? 'يرجى إدخال اسم القسم بالعربية' : 'Arabic department name is required', 'error');
    }
    setSavingDept(true);
    try {
      if (editingDeptId) {
        await apiFetch(`/api/departments/${editingDeptId}`, { method: 'PUT', body: deptForm });
        notify(isAr ? 'تم تعديل القسم بنجاح' : 'Department updated');
      } else {
        const created = await apiFetch('/api/departments', { method: 'POST', body: deptForm });
        notify(isAr ? 'تم إضافة القسم بنجاح' : 'Department added');
        if (modalOpen && created?.id) {
          setForm((prev) => ({ ...prev, department_id: created.id }));
        }
      }
      setEditingDeptId(null);
      setDeptForm(emptyDept);
      await loadData();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setSavingDept(false);
    }
  };

  const handleDeleteDept = async (dept) => {
    const count = Number(dept.employee_count || 0);
    const msg = isAr
      ? count > 0
        ? `هل تريد حذف قسم "${dept.name_ar}"؟ يوجد ${count} موظف مسجل به وسيصبحون بدون قسم.`
        : `هل تريد حذف قسم "${dept.name_ar}"؟`
      : count > 0
        ? `Delete department "${dept.name_en || dept.name_ar}"? ${count} active employee(s) will become unassigned.`
        : `Delete department "${dept.name_en || dept.name_ar}"?`;
    if (!window.confirm(msg)) return;
    try {
      await apiFetch(`/api/departments/${dept.id}`, { method: 'DELETE' });
      notify(isAr ? 'تم حذف القسم بنجاح' : 'Department deleted');
      if (String(deptFilter) === String(dept.id)) setDeptFilter('');
      if (String(form.department_id) === String(dept.id)) {
        setForm((prev) => ({ ...prev, department_id: '' }));
      }
      if (editingDeptId === dept.id) {
        setEditingDeptId(null);
        setDeptForm(emptyDept);
      }
      await loadData();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const employeePortalUrl = `${window.location.origin}/employee`;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* Employee Portal Banner */}
      <div
        className="card card-body"
        style={{
          background: 'linear-gradient(135deg, #eef2ff 0%, #f0f9ff 100%)',
          border: '1px solid #c7d2fe',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 14,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ minWidth: 0 }}>
          <div className="font-bold" style={{ color: 'var(--primary)' }}>
            {isAr ? 'بوابة الموظف (تسجيل دخول الموظفين بالرقم القومي وكلمة المرور)' : 'Employee Self-Service Portal'}
          </div>
          <div className="text-xs text-muted" style={{ marginTop: 4, overflowWrap: 'anywhere' }}>
            {isAr ? 'رابط البوابة المباشر:' : 'Direct Portal URL:'} <strong dir="ltr">{employeePortalUrl}</strong>
          </div>
        </div>
        <div className="flex gap-2" style={{ flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => {
              navigator.clipboard?.writeText(employeePortalUrl);
              notify(isAr ? 'تم نسخ رابط بوابة الموظف' : 'Employee portal URL copied');
            }}
          >
            <Icons.Globe size={14} /> {isAr ? 'نسخ رابط البوابة' : 'Copy Link'}
          </button>
          <a className="btn btn-primary btn-sm" href="/employee" target="_blank" rel="noreferrer" style={{ textDecoration: 'none' }}>
            <Icons.Globe size={14} /> {isAr ? 'فتح بوابة الموظف' : 'Open Employee Portal'}
          </a>
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <div>
            <h3 className="card-title">{t.employees} ({employees.length})</h3>
            <div className="text-xs text-muted" style={{ marginTop: 3 }}>
              {isAr ? 'تسجيل البيانات الوظيفية، رقم البصمة، والربط البنكي (فيزا / كاش)' : 'Manage profiles, biometric IDs, and Visa vs Cash payment methods'}
            </div>
          </div>
          {canManage && (
            <div className="flex gap-2" style={{ flexWrap: 'wrap' }}>
              <button className="btn btn-outline" onClick={() => { setEditingDeptId(null); setDeptForm(emptyDept); setDeptModalOpen(true); }}>
                <Icons.Briefcase size={16} /> {isAr ? 'إدارة الأقسام' : 'Manage Departments'}
              </button>
              <button className="btn btn-primary" onClick={openAdd}>
                <Icons.Plus size={16} /> {t.addEmployee}
              </button>
            </div>
          )}
        </div>

        <div className="card-body" style={{ paddingBottom: 12 }}>
          <div className="grid-3">
            <div className="form-group">
              <input
                className="form-control"
                placeholder={t.searchPlaceholder}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <div className="form-group">
              <select className="form-control" value={deptFilter} onChange={(e) => setDeptFilter(e.target.value)}>
                <option value="">{isAr ? 'كل الأقسام' : 'All Departments'}</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>{isAr ? d.name_ar : d.name_en}</option>
                ))}
              </select>
            </div>
            <div className="form-group">
              <select className="form-control" value={payFilter} onChange={(e) => setPayFilter(e.target.value)}>
                <option value="">{isAr ? 'كل طرق الصرف (فيزا / كاش / شيك)' : 'All Payment Methods'}</option>
                <option value="bank_transfer">{t.bankTransfer}</option>
                <option value="cash">{t.cash}</option>
                <option value="cheque">{t.cheque}</option>
              </select>
            </div>
          </div>
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>{t.empCode}</th>
                <th>{t.bioId}</th>
                <th>{t.fullName}</th>
                <th>{t.department}</th>
                <th>{t.baseSalary} + {t.allowances}</th>
                <th>{t.paymentMethod}</th>
                <th>{t.status}</th>
                <th>{t.actions}</th>
              </tr>
            </thead>
            <tbody>
              {employees.map((emp) => {
                const totalGross = Number(emp.base_salary) + Number(emp.housing_allowance) + Number(emp.transport_allowance) + Number(emp.other_allowances);
                return (
                  <tr key={emp.id}>
                    <td><span className="badge badge-slate">{emp.emp_code}</span></td>
                    <td><span className="badge badge-indigo">#{emp.biometric_id}</span></td>
                    <td>
                      <div className="font-bold">{emp.full_name}</div>
                      <div className="text-xs text-muted">
                        {emp.job_title} • {emp.phone}
                        {emp.qualification_name ? ` • ${emp.qualification_name}` : ''}
                      </div>
                    </td>
                    <td>{(isAr ? emp.department_name_ar : emp.department_name_en) || '—'}</td>
                    <td className="font-bold">{totalGross.toLocaleString()}</td>
                    <td>
                      {emp.payment_method === 'bank_transfer' || (!emp.payment_method && emp.has_visa) ? (
                        <div>
                          <span className="badge badge-indigo"><Icons.CreditCard size={13} /> {t.bankTransfer}</span>
                          <div className="text-xs text-muted" style={{ marginTop: 3 }}>
                            {emp.bank_name} {emp.visa_card_last4 ? `•••• ${emp.visa_card_last4}` : ''}
                          </div>
                        </div>
                      ) : emp.payment_method === 'cheque' ? (
                        <div>
                          <span className="badge badge-sky"><Icons.FileText size={13} /> {t.cheque}</span>
                          {emp.bank_name && (
                            <div className="text-xs text-muted" style={{ marginTop: 3 }}>{emp.bank_name}</div>
                          )}
                        </div>
                      ) : (
                        <span className="badge badge-amber"><Icons.Banknote size={13} /> {t.cash}</span>
                      )}
                    </td>
                    <td>
                      <span className={`badge ${emp.status === 'active' ? 'badge-emerald' : 'badge-slate'}`}>
                        {t[emp.status] || emp.status}
                      </span>
                      <div style={{ marginTop: 4, display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                        <span className={`badge ${emp.portal_password_set ? 'badge-sky' : 'badge-slate'}`} style={{ fontSize: 10.5 }}>
                          {emp.portal_password_set ? (isAr ? 'بوابة: مفعّلة' : 'Portal: Active') : (isAr ? 'بوابة: بانتظار التفعيل' : 'Portal: Unset')}
                        </span>
                        <span className={`badge ${emp.is_insured ? 'badge-emerald' : 'badge-slate'}`} style={{ fontSize: 10.5 }}>
                          {emp.is_insured ? (isAr ? 'مؤمن عليه' : 'Insured') : (isAr ? 'غير مؤمن' : 'Uninsured')}
                        </span>
                      </div>
                    </td>
                    <td>
                      <div className="flex gap-2">
                        <button className="btn btn-outline btn-sm" title="WhatsApp / Email" onClick={() => onQuickMessage(emp)}>
                          <Icons.Message size={14} />
                        </button>
                        {canManage && (
                          <>
                            <button
                              className="btn btn-outline btn-sm"
                              style={{ color: 'var(--amber)' }}
                              title={isAr ? 'إعادة تعيين كلمة مرور بوابة الموظف' : 'Reset Employee Portal Password'}
                              onClick={() => handleResetPortalPassword(emp)}
                            >
                              <Icons.Shield size={14} />
                            </button>
                            <button className="btn btn-outline btn-sm" onClick={() => openEdit(emp)}>
                              <Icons.Edit size={14} />
                            </button>
                            <button className="btn btn-outline btn-sm" style={{ color: 'var(--rose)' }} onClick={() => handleDelete(emp)}>
                              <Icons.Trash size={14} />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {employees.length === 0 && (
                <tr><td colSpan={8} style={{ textAlign: 'center', padding: 28 }} className="text-muted">{isAr ? 'لا توجد نتائج مطابقة' : 'No matching employees'}</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add/Edit Employee Modal */}
      {modalOpen && (
        <div className="modal-backdrop">
          <div className="modal-box" style={{ maxWidth: 820 }}>
            <div className="modal-header">
              <h3 className="card-title">{editingId ? t.editEmployee : t.addEmployee}</h3>
              <button className="btn btn-ghost btn-sm" onClick={() => setModalOpen(false)}><Icons.X size={18} /></button>
            </div>
            <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
              <div ref={modalBodyRef} className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
                {modalSuccessMsg && !editingId && (
                  <div
                    style={{
                      padding: '12px 16px',
                      borderRadius: 10,
                      background: 'var(--emerald-soft)',
                      border: '1px solid #6ee7b7',
                      color: '#065f46',
                      fontWeight: 700,
                      fontSize: 13.5,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                    }}
                  >
                    <div className="flex items-center gap-2">
                      <Icons.Check size={17} />
                      <span>{modalSuccessMsg} — {isAr ? 'يمكنك إدخال بيانات موظف جديد الآن.' : 'Ready to add another employee.'}</span>
                    </div>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setModalSuccessMsg('')}>
                      <Icons.X size={15} />
                    </button>
                  </div>
                )}
                <div className="grid-3">
                  <div className="form-group">
                    <label className="form-label">{t.empCode} *</label>
                    <input className="form-control" required value={form.emp_code} onChange={(e) => setForm({ ...form, emp_code: e.target.value })} />
                  </div>
                  <div className="form-group">
                    <label className="form-label">{t.bioId} *</label>
                    <input className="form-control" required value={form.biometric_id} onChange={(e) => setForm({ ...form, biometric_id: e.target.value })} />
                  </div>
                  <div className="form-group">
                    <label className="form-label">{t.status}</label>
                    <select className="form-control" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                      <option value="active">{t.active}</option>
                      <option value="on_leave">{t.on_leave}</option>
                      <option value="terminated">{t.terminated}</option>
                    </select>
                  </div>
                </div>

                <div className="grid-2">
                  <div className="form-group">
                    <label className="form-label">{t.fullName} *</label>
                    <input
                      className="form-control"
                      required
                      value={form.full_name}
                      onChange={(e) => {
                        const arVal = e.target.value;
                        setForm((prev) => ({
                          ...prev,
                          full_name: arVal,
                          full_name_en: enManuallyEdited ? prev.full_name_en : transliterateArabicName(arVal),
                        }));
                      }}
                    />
                  </div>
                  <div className="form-group">
                    <div className="flex justify-between items-center">
                      <label className="form-label">{t.fullNameEn}</label>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        style={{ padding: '1px 6px', fontSize: 11, color: 'var(--primary)' }}
                        onClick={() => {
                          setEnManuallyEdited(false);
                          setForm((prev) => ({ ...prev, full_name_en: transliterateArabicName(prev.full_name) }));
                        }}
                      >
                        {isAr ? 'تحويل تلقائي من العربي' : 'Auto from Arabic'}
                      </button>
                    </div>
                    <input
                      className="form-control"
                      value={form.full_name_en}
                      onChange={(e) => {
                        setEnManuallyEdited(true);
                        setForm({ ...form, full_name_en: e.target.value });
                      }}
                    />
                  </div>
                </div>

                <div className="grid-3">
                  <div className="form-group">
                    <div className="flex justify-between items-center" style={{ marginBottom: 4 }}>
                      <label className="form-label" style={{ marginBottom: 0 }}>{t.department}</label>
                      {canManage && (
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          style={{ padding: '2px 8px', fontSize: 11 }}
                          onClick={() => { setEditingDeptId(null); setDeptForm(emptyDept); setDeptModalOpen(true); }}
                        >
                          <Icons.Plus size={12} /> {isAr ? 'إدارة الأقسام' : 'Departments'}
                        </button>
                      )}
                    </div>
                    <select className="form-control" value={form.department_id} onChange={(e) => setForm({ ...form, department_id: e.target.value })}>
                      <option value="">{isAr ? '— بدون قسم —' : '— No Department —'}</option>
                      {departments.map((d) => <option key={d.id} value={d.id}>{isAr ? d.name_ar : d.name_en}</option>)}
                    </select>
                  </div>
                  <div className="form-group">
                    <label className="form-label">{t.jobTitle}</label>
                    <input className="form-control" value={form.job_title} onChange={(e) => setForm({ ...form, job_title: e.target.value })} />
                  </div>
                  <div className="form-group">
                    <div className="flex justify-between items-center">
                      <label className="form-label">{isAr ? 'الرقم القومي / الهوية (14 رقم)' : 'National ID (14 digits)'} {!editingId && '*'}</label>
                      <span className="text-xs" style={{ color: String(form.national_id || '').length === 14 ? 'var(--emerald)' : 'var(--text-muted)', fontWeight: 700 }}>
                        {String(form.national_id || '').length}/14
                      </span>
                    </div>
                    <input
                      className="form-control"
                      dir="ltr"
                      inputMode="numeric"
                      maxLength={14}
                      required={!editingId}
                      placeholder="14 رقم (مثال: 29907011222603)"
                      value={form.national_id}
                      onChange={(e) => {
                        const nid = e.target.value.replace(/\D/g, '').slice(0, 14);
                        const parsed = extractFromNationalId(nid);
                        setForm((prev) => ({
                          ...prev,
                          national_id: nid,
                          birth_date: parsed ? isoToDmy(parsed.birth_date) : prev.birth_date,
                          gender: parsed ? parsed.gender : prev.gender,
                        }));
                      }}
                    />
                  </div>
                </div>

                <div className="grid-4">
                  <div className="form-group">
                    <label className="form-label">{t.birthDate} <span className="text-xs text-muted">(يوم/شهر/سنة)</span></label>
                    <input
                      type="text"
                      dir="ltr"
                      inputMode="numeric"
                      maxLength={10}
                      placeholder="DD/MM/YYYY"
                      className="form-control"
                      value={form.birth_date || ''}
                      onChange={(e) => setForm({ ...form, birth_date: formatDmyInput(e.target.value) })}
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">{t.hireDate} <span className="text-xs text-muted">(يوم/شهر/سنة)</span></label>
                    <input
                      type="text"
                      dir="ltr"
                      inputMode="numeric"
                      maxLength={10}
                      placeholder="DD/MM/YYYY"
                      className="form-control"
                      value={form.hire_date || ''}
                      onChange={(e) => setForm({ ...form, hire_date: formatDmyInput(e.target.value) })}
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">{t.gender}</label>
                    <select className="form-control" value={form.gender || 'male'} onChange={(e) => setForm({ ...form, gender: e.target.value })}>
                      <option value="male">{t.male}</option>
                      <option value="female">{t.female}</option>
                    </select>
                  </div>
                  <div className="form-group">
                    <label className="form-label">{t.nationality}</label>
                    <input className="form-control" value={form.nationality || ''} onChange={(e) => setForm({ ...form, nationality: e.target.value })} />
                  </div>
                </div>

                <div className="grid-2">
                  <div className="form-group">
                    <label className="form-label">{t.religion}</label>
                    <select className="form-control" value={form.religion || 'مسلم'} onChange={(e) => setForm({ ...form, religion: e.target.value })}>
                      <option value="مسلم">{isAr ? 'مسلم' : 'Muslim'}</option>
                      <option value="مسيحي">{isAr ? 'مسيحي' : 'Christian'}</option>
                      <option value="أخرى">{isAr ? 'أخرى' : 'Other'}</option>
                    </select>
                  </div>
                  <div className="form-group">
                    <label className="form-label">{isAr ? 'نوع التوظيف' : 'Employment Type'}</label>
                    <select className="form-control" value={form.employment_type || 'full_time'} onChange={(e) => setForm({ ...form, employment_type: e.target.value })}>
                      <option value="full_time">{isAr ? 'دوام كامل' : 'Full-time'}</option>
                      <option value="part_time">{isAr ? 'دوام جزئي' : 'Part-time'}</option>
                      <option value="contract">{isAr ? 'عقد مؤقت' : 'Contract'}</option>
                    </select>
                  </div>
                </div>

                <div className="grid-2">
                  <div className="form-group">
                    <label className="form-label">{t.address}</label>
                    <input className="form-control" placeholder={isAr ? 'المحافظة / المدينة / الشارع...' : 'Full residential address...'} value={form.address || ''} onChange={(e) => setForm({ ...form, address: e.target.value })} />
                  </div>
                  <div className="form-group" style={{ justifyContent: 'flex-end' }}>
                    <div style={{ padding: '10px 14px', borderRadius: 10, border: '1px solid var(--border)', background: form.is_insured ? 'var(--emerald-soft)' : 'var(--surface-subtle)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                      <label className="flex items-center gap-2 text-sm font-bold" style={{ cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={Boolean(form.is_insured)}
                          onChange={(e) => setForm({ ...form, is_insured: e.target.checked })}
                          style={{ width: 17, height: 17 }}
                        />
                        <span>{t.isInsured}</span>
                      </label>
                      {form.is_insured && (
                        <input
                          className="form-control"
                          style={{ width: 155, padding: '5px 8px' }}
                          placeholder={t.insuranceNumber}
                          value={form.insurance_number || ''}
                          onChange={(e) => setForm({ ...form, insurance_number: e.target.value })}
                        />
                      )}
                    </div>
                  </div>
                </div>

                {form.is_insured && (
                  <div style={{ background: '#f0fdf4', border: '1px solid #86efac', borderRadius: 10, padding: 14 }}>
                    <div className="font-bold text-sm" style={{ color: '#166534', marginBottom: 8, display: 'flex', alignItems: 'center', gap: 6 }}>
                      <Icons.Shield size={16} />
                      <span>{isAr ? 'مفردات مرتب التأمينات الاجتماعية وكادر المعلمين (تُدرج تلقائياً في كشف المؤمن عليهم):' : 'Cadre Insurance Profile:'}</span>
                    </div>
                    <div className="grid-4" style={{ gap: 8 }}>
                      <div className="form-group">
                        <label className="form-label" style={{ fontSize: 11 }}>{isAr ? 'الماهية الأصلية' : 'Base'}</label>
                        <input
                          type="number"
                          step="0.01"
                          className="form-control"
                          value={form.insurance_profile?.basic_salary ?? form.base_salary}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            const autoStamp = Math.round((Math.max(0, (val - 50) * 0.007) + Number.EPSILON) * 100) / 100;
                            setForm((prev) => ({
                              ...prev,
                              base_salary: val,
                              insurance_profile: {
                                ...(prev.insurance_profile || defaultInsuranceProfile),
                                basic_salary: val,
                                stamp_duty: autoStamp,
                              },
                            }));
                          }}
                        />
                      </div>
                      <div className="form-group">
                        <label className="form-label" style={{ fontSize: 11 }}>{isAr ? 'منحة' : 'Grant'}</label>
                        <input
                          type="number"
                          step="0.01"
                          className="form-control"
                          value={form.insurance_profile?.grant_amount ?? 10}
                          onChange={(e) => setForm((prev) => ({
                            ...prev,
                            insurance_profile: { ...(prev.insurance_profile || defaultInsuranceProfile), grant_amount: Number(e.target.value) },
                          }))}
                        />
                      </div>
                      <div className="form-group">
                        <label className="form-label" style={{ fontSize: 11 }}>{isAr ? 'ع. اجتماعية' : 'Soc. Allow'}</label>
                        <input
                          type="number"
                          step="0.01"
                          className="form-control"
                          value={form.insurance_profile?.social_allowance ?? 2}
                          onChange={(e) => setForm((prev) => ({
                            ...prev,
                            insurance_profile: { ...(prev.insurance_profile || defaultInsuranceProfile), social_allowance: Number(e.target.value) },
                          }))}
                        />
                      </div>
                      <div className="form-group">
                        <label className="form-label" style={{ fontSize: 11 }}>{isAr ? 'ع. إضافية' : 'Add. Allow'}</label>
                        <input
                          type="number"
                          step="0.01"
                          className="form-control"
                          value={form.insurance_profile?.additional_allowance ?? 4}
                          onChange={(e) => setForm((prev) => ({
                            ...prev,
                            insurance_profile: { ...(prev.insurance_profile || defaultInsuranceProfile), additional_allowance: Number(e.target.value) },
                          }))}
                        />
                      </div>
                      <div className="form-group">
                        <label className="form-label" style={{ fontSize: 11, color: '#166534' }}>
                          {isAr ? 'حافز 15% (من الماهية)' : 'Incentive 15%'}
                        </label>
                        <input
                          type="number"
                          readOnly
                          className="form-control"
                          style={{ background: '#ecfdf5', color: '#047857', fontWeight: 800, borderColor: '#86efac' }}
                          value={
                            Math.round(
                              (Number(form.insurance_profile?.basic_salary ?? form.base_salary ?? 0) * 0.15 + Number.EPSILON) * 100
                            ) / 100
                          }
                        />
                      </div>
                      <div className="form-group">
                        <label className="form-label" style={{ fontSize: 11 }}>{isAr ? 'نشاط' : 'Activity'}</label>
                        <input
                          type="number"
                          step="0.01"
                          className="form-control"
                          value={form.insurance_profile?.activity_allowance ?? 8}
                          onChange={(e) => setForm((prev) => ({
                            ...prev,
                            insurance_profile: { ...(prev.insurance_profile || defaultInsuranceProfile), activity_allowance: Number(e.target.value) },
                          }))}
                        />
                      </div>
                      <div className="form-group">
                        <label className="form-label" style={{ fontSize: 11 }}>{isAr ? 'كادر معلم بدل اعتماد' : 'Teacher Cadre'}</label>
                        <input
                          type="number"
                          step="0.01"
                          className="form-control"
                          value={form.insurance_profile?.teacher_cadre_accreditation ?? 385}
                          onChange={(e) => setForm((prev) => ({
                            ...prev,
                            insurance_profile: { ...(prev.insurance_profile || defaultInsuranceProfile), teacher_cadre_accreditation: Number(e.target.value) },
                          }))}
                        />
                      </div>
                      <div className="form-group">
                        <label className="form-label" style={{ fontSize: 11 }}>{isAr ? 'علاوة 2023' : 'Allow 2023'}</label>
                        <input
                          type="number"
                          step="0.01"
                          className="form-control"
                          value={form.insurance_profile?.allowance_2023 ?? 245}
                          onChange={(e) => setForm((prev) => ({
                            ...prev,
                            insurance_profile: { ...(prev.insurance_profile || defaultInsuranceProfile), allowance_2023: Number(e.target.value) },
                          }))}
                        />
                      </div>
                      <div className="form-group">
                        <label className="form-label" style={{ fontSize: 11 }}>{isAr ? 'علاوة 2017' : 'Allow 2017'}</label>
                        <input
                          type="number"
                          step="0.01"
                          className="form-control"
                          value={form.insurance_profile?.allowance_2017 ?? 165}
                          onChange={(e) => setForm((prev) => ({
                            ...prev,
                            insurance_profile: { ...(prev.insurance_profile || defaultInsuranceProfile), allowance_2017: Number(e.target.value) },
                          }))}
                        />
                      </div>
                      <div className="form-group">
                        <label className="form-label" style={{ fontSize: 11 }}>{isAr ? 'فرق الحد الأدنى' : 'Min Diff'}</label>
                        <input
                          type="number"
                          step="0.01"
                          className="form-control"
                          value={form.insurance_profile?.min_wage_diff ?? 0}
                          onChange={(e) => setForm((prev) => ({
                            ...prev,
                            insurance_profile: { ...(prev.insurance_profile || defaultInsuranceProfile), min_wage_diff: Number(e.target.value) },
                          }))}
                        />
                      </div>
                      <div className="form-group">
                        <label className="form-label" style={{ fontSize: 11 }}>{isAr ? 'علاوة اجتماعية 2020' : 'Soc Allow 2020'}</label>
                        <input
                          type="number"
                          step="0.01"
                          className="form-control"
                          value={form.insurance_profile?.social_allowance_2020 ?? 245}
                          onChange={(e) => setForm((prev) => ({
                            ...prev,
                            insurance_profile: { ...(prev.insurance_profile || defaultInsuranceProfile), social_allowance_2020: Number(e.target.value) },
                          }))}
                        />
                      </div>
                      <div className="form-group">
                        <label className="form-label" style={{ fontSize: 11 }}>{isAr ? 'اشتراك نقابة' : 'Syndicate'}</label>
                        <input
                          type="number"
                          step="0.1"
                          className="form-control"
                          value={form.insurance_profile?.syndicate_deduction ?? 4.5}
                          onChange={(e) => setForm((prev) => ({
                            ...prev,
                            insurance_profile: { ...(prev.insurance_profile || defaultInsuranceProfile), syndicate_deduction: Number(e.target.value) },
                          }))}
                        />
                      </div>
                      <div className="form-group">
                        <label className="form-label" style={{ fontSize: 11 }}>{isAr ? 'دمغة عادية' : 'Stamp Duty'}</label>
                        <input
                          type="number"
                          step="0.01"
                          className="form-control"
                          value={form.insurance_profile?.stamp_duty ?? 16.72}
                          onChange={(e) => setForm((prev) => ({
                            ...prev,
                            insurance_profile: { ...(prev.insurance_profile || defaultInsuranceProfile), stamp_duty: Number(e.target.value) },
                          }))}
                        />
                      </div>
                      <div className="form-group" style={{ gridColumn: 'span 4' }}>
                        <label className="flex items-center gap-2 text-xs font-bold" style={{ cursor: 'pointer' }}>
                          <input
                            type="checkbox"
                            checked={Boolean(form.insurance_profile?.has_fellowship ?? true)}
                            onChange={(e) => setForm((prev) => ({
                              ...prev,
                              insurance_profile: { ...(prev.insurance_profile || defaultInsuranceProfile), has_fellowship: e.target.checked },
                            }))}
                            style={{ width: 16, height: 16 }}
                          />
                          <span>{isAr ? 'مشترك في صندوق الزمالة (يستقطع 7% من الماهية الأصلية)' : 'Fellowship Fund (7%)'}</span>
                        </label>
                      </div>
                      <div className="form-group" style={{ gridColumn: 'span 4' }}>
                        <label className="flex items-center gap-2 text-xs font-bold" style={{ cursor: 'pointer' }}>
                          <input
                            type="checkbox"
                            checked={Boolean(form.insurance_profile?.has_incentive_15 ?? true)}
                            onChange={(e) => setForm((prev) => ({
                              ...prev,
                              insurance_profile: { ...(prev.insurance_profile || defaultInsuranceProfile), has_incentive_15: e.target.checked },
                            }))}
                            style={{ width: 16, height: 16 }}
                          />
                          <span>{isAr ? 'إضافة حوافز 15% (من الماهية الأصلية)' : 'Add 15% Incentives'}</span>
                        </label>
                      </div>
                    </div>
                  </div>
                )}

                <div className="grid-3">
                  <div className="form-group">
                    <div className="flex justify-between items-center">
                      <label className="form-label">{t.phone} (11 رقم) {!editingId && '*'}</label>
                      <span className="text-xs" style={{ color: String(form.phone || '').length === 11 ? 'var(--emerald)' : 'var(--text-muted)', fontWeight: 700 }}>
                        {String(form.phone || '').length}/11
                      </span>
                    </div>
                    <input
                      className="form-control"
                      dir="ltr"
                      inputMode="numeric"
                      maxLength={11}
                      required={!editingId}
                      placeholder="01xxxxxxxxx"
                      value={form.phone}
                      onChange={(e) => {
                        const ph = e.target.value.replace(/\D/g, '').slice(0, 11);
                        setForm((prev) => ({
                          ...prev,
                          phone: ph,
                          whatsapp_number:
                            !prev.whatsapp_number || prev.whatsapp_number === `2${prev.phone}` || prev.whatsapp_number === prev.phone
                              ? (/^01\d{9}$/.test(ph) ? `2${ph}` : ph)
                              : prev.whatsapp_number,
                        }));
                      }}
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">{t.whatsapp}</label>
                    <input className="form-control" placeholder="2010xxxxxxxx" value={form.whatsapp_number} onChange={(e) => setForm({ ...form, whatsapp_number: e.target.value })} />
                  </div>
                  <div className="form-group">
                    <label className="form-label">{t.email}</label>
                    <input type="email" className="form-control" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
                  </div>
                </div>

                <div style={{ borderTop: '1px solid var(--border)', paddingTop: 14 }}>
                  <div className="font-bold text-sm" style={{ marginBottom: 10 }}>
                    {isAr ? 'الحالة الاجتماعية والمؤهلات والخبرات والدورات' : 'Marital Status, Education, Experience & Courses'}
                  </div>
                  <div className="grid-2" style={{ gap: 12 }}>
                    <div className="form-group">
                      <label className="form-label">{t.maritalStatus}</label>
                      <select className="form-control" value={form.marital_status} onChange={(e) => setForm({ ...form, marital_status: e.target.value })}>
                        <option value="single">{t.single}</option>
                        <option value="married">{t.married}</option>
                        <option value="divorced">{t.divorced}</option>
                        <option value="widowed">{t.widowed}</option>
                      </select>
                    </div>
                    <div className="form-group">
                      <label className="form-label">{t.qualificationName}</label>
                      <input
                        className="form-control"
                        placeholder={isAr ? 'مثال: بكالوريوس هندسة / تجارة' : 'e.g. B.Sc. Computer Science'}
                        value={form.qualification_name}
                        onChange={(e) => setForm({ ...form, qualification_name: e.target.value })}
                      />
                    </div>
                    <div className="form-group">
                      <label className="form-label">{t.graduationYear}</label>
                      <input
                        type="number"
                        min="1960"
                        max="2035"
                        className="form-control"
                        placeholder="2020"
                        value={form.graduation_year}
                        onChange={(e) => setForm({ ...form, graduation_year: e.target.value })}
                      />
                    </div>
                    <div className="form-group">
                      <label className="form-label">{t.qualificationInstitution}</label>
                      <input
                        className="form-control"
                        placeholder={isAr ? 'مثال: جامعة القاهرة / معهد...' : 'e.g. Cairo University'}
                        value={form.qualification_institution}
                        onChange={(e) => setForm({ ...form, qualification_institution: e.target.value })}
                      />
                    </div>
                  </div>
                  <div className="grid-3 mt-3" style={{ gap: 12 }}>
                    <div className="form-group">
                      <label className="form-label">{t.otherQualifications}</label>
                      <textarea
                        rows={2}
                        className="form-control"
                        placeholder={isAr ? 'دبلومات أو شهادات إضافية...' : 'Diplomas or additional degrees...'}
                        value={form.other_qualifications}
                        onChange={(e) => setForm({ ...form, other_qualifications: e.target.value })}
                      />
                    </div>
                    <div className="form-group">
                      <label className="form-label">{t.workExperience}</label>
                      <textarea
                        rows={2}
                        className="form-control"
                        placeholder={isAr ? 'سنوات الخبرة والأماكن السابقة...' : 'Previous roles & years of experience...'}
                        value={form.work_experience}
                        onChange={(e) => setForm({ ...form, work_experience: e.target.value })}
                      />
                    </div>
                    <div className="form-group">
                      <label className="form-label">{t.trainingCourses}</label>
                      <textarea
                        rows={2}
                        className="form-control"
                        placeholder={isAr ? 'الدورات التدريبية والشهادات المهنية...' : 'Certifications & courses...'}
                        value={form.training_courses}
                        onChange={(e) => setForm({ ...form, training_courses: e.target.value })}
                      />
                    </div>
                  </div>
                </div>

                <div style={{ borderTop: '1px solid var(--border)', paddingTop: 14 }}>
                  <div className="font-bold text-sm" style={{ marginBottom: 10 }}>{isAr ? 'الراتب ومواعيد العمل' : 'Salary & Shift Schedule'}</div>
                  <div className="grid-3">
                    <div className="form-group">
                      <label className="form-label">{t.baseSalary}</label>
                      <input type="number" className="form-control" value={form.base_salary} onChange={(e) => setForm({ ...form, base_salary: e.target.value })} />
                    </div>
                    <div className="form-group">
                      <label className="form-label">{isAr ? 'بدل سكن' : 'Housing Allowance'}</label>
                      <input type="number" className="form-control" value={form.housing_allowance} onChange={(e) => setForm({ ...form, housing_allowance: e.target.value })} />
                    </div>
                    <div className="form-group">
                      <label className="form-label">{isAr ? 'بدل انتقال' : 'Transport Allowance'}</label>
                      <input type="number" className="form-control" value={form.transport_allowance} onChange={(e) => setForm({ ...form, transport_allowance: e.target.value })} />
                    </div>
                    <div className="form-group">
                      <label className="form-label">{isAr ? 'بدلات أخرى' : 'Other Allowances'}</label>
                      <input type="number" className="form-control" value={form.other_allowances} onChange={(e) => setForm({ ...form, other_allowances: e.target.value })} />
                    </div>
                    <div className="form-group">
                      <label className="form-label">{isAr ? 'بداية الوردية' : 'Shift Start'}</label>
                      <input type="time" className="form-control" value={form.shift_start} onChange={(e) => setForm({ ...form, shift_start: e.target.value })} />
                    </div>
                    <div className="form-group">
                      <label className="form-label">{isAr ? 'نهاية الوردية' : 'Shift End'}</label>
                      <input type="time" className="form-control" value={form.shift_end} onChange={(e) => setForm({ ...form, shift_end: e.target.value })} />
                    </div>
                  </div>
                </div>

                <div style={{ borderTop: '1px solid var(--border)', paddingTop: 14 }}>
                  <div className="font-bold text-sm" style={{ marginBottom: 4 }}>
                    {isAr ? 'بيان أرصدة الإجازات (للعام الدراسي) والأذونات (الشهرية)' : 'Leave Quotas (Academic Year) & Monthly Permissions'}
                  </div>
                  <div className="text-xs text-muted" style={{ marginBottom: 10 }}>
                    {isAr
                      ? 'تُراجع بوابة الموظف هذه الأرصدة تلقائياً قبل قبول الطلب (الإجازة المرضية بدون رصيد محدد).'
                      : 'Employee portal enforces these quotas automatically (Sick leave has no limit).'}
                  </div>
                  <div className="grid-3">
                    <div className="form-group">
                      <label className="form-label">{isAr ? 'رصيد الإجازة العارضة (يوم / العام الدراسي)' : 'Casual Leave Quota (days/year)'}</label>
                      <input
                        type="number"
                        min="0"
                        className="form-control"
                        value={form.casual_leave_quota ?? 7}
                        onChange={(e) => setForm({ ...form, casual_leave_quota: Number(e.target.value) })}
                      />
                    </div>
                    <div className="form-group">
                      <label className="form-label">{isAr ? 'رصيد الإجازة الاعتيادية (يوم / العام الدراسي)' : 'Annual Leave Quota (days/year)'}</label>
                      <input
                        type="number"
                        min="0"
                        className="form-control"
                        value={form.annual_leave_quota ?? 14}
                        onChange={(e) => setForm({ ...form, annual_leave_quota: Number(e.target.value) })}
                      />
                    </div>
                    <div className="form-group">
                      <label className="form-label">{isAr ? 'عدد الأذونات المسموح شهرياً (إذن / شهر)' : 'Monthly Permissions Limit (count/month)'}</label>
                      <input
                        type="number"
                        min="0"
                        className="form-control"
                        value={form.monthly_permissions_quota ?? 4}
                        onChange={(e) => setForm({ ...form, monthly_permissions_quota: Number(e.target.value) })}
                      />
                    </div>
                  </div>
                </div>

                {/* Payment Method Selection: Bank Transfer / Cash / Cheque */}
                <div
                  style={{
                    padding: 16,
                    borderRadius: 12,
                    background:
                      form.payment_method === 'bank_transfer'
                        ? 'var(--primary-soft)'
                        : form.payment_method === 'cheque'
                        ? 'var(--sky-soft)'
                        : 'var(--amber-soft)',
                    border: '1px solid var(--border)',
                  }}
                >
                  <div className="flex items-center justify-between" style={{ flexWrap: 'wrap', gap: 10 }}>
                    <span className="font-bold text-sm">{t.paymentMethod}</span>
                    <div className="tabs" style={{ margin: 0 }}>
                      {[
                        { val: 'cash', label: t.cash, icon: Icons.Banknote },
                        { val: 'bank_transfer', label: t.bankTransfer, icon: Icons.CreditCard },
                        { val: 'cheque', label: t.cheque, icon: Icons.FileText },
                      ].map((opt) => {
                        const OptIcon = opt.icon;
                        const active = (form.payment_method || (form.has_visa ? 'bank_transfer' : 'cash')) === opt.val;
                        return (
                          <button
                            key={opt.val}
                            type="button"
                            className={`tab-btn ${active ? 'active' : ''}`}
                            onClick={() =>
                              setForm({
                                ...form,
                                payment_method: opt.val,
                                has_visa: opt.val === 'bank_transfer',
                              })
                            }
                          >
                            <OptIcon size={14} /> {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {form.payment_method === 'bank_transfer' && (
                    <div className="grid-3 mt-3">
                      <div className="form-group">
                        <label className="form-label">{t.bankName}</label>
                        <input className="form-control" value={form.bank_name} onChange={(e) => setForm({ ...form, bank_name: e.target.value })} />
                      </div>
                      <div className="form-group">
                        <label className="form-label">{t.visaLast4}</label>
                        <input maxLength={4} className="form-control" value={form.visa_card_last4} onChange={(e) => setForm({ ...form, visa_card_last4: e.target.value })} />
                      </div>
                      <div className="form-group">
                        <label className="form-label">{t.iban}</label>
                        <input className="form-control" value={form.iban_or_account} onChange={(e) => setForm({ ...form, iban_or_account: e.target.value })} />
                      </div>
                    </div>
                  )}

                  {form.payment_method === 'cheque' && (
                    <div className="form-group mt-3">
                      <label className="form-label">{isAr ? 'اسم البنك المسحوب عليه الشيك (اختياري)' : 'Cheque Bank Name (Optional)'}</label>
                      <input className="form-control" value={form.bank_name} onChange={(e) => setForm({ ...form, bank_name: e.target.value })} placeholder={isAr ? 'مثال: بنك القاهرة / البنك الأهلي...' : 'Bank name...'} />
                    </div>
                  )}
                </div>
              </div>

              <div className="modal-footer">
                <button type="button" className="btn btn-outline" onClick={() => setModalOpen(false)}>{t.cancel}</button>
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  {saving ? '...' : t.save}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {deptModalOpen && (
        <div className="modal-backdrop" onClick={() => setDeptModalOpen(false)}>
          <div className="modal-box" style={{ maxWidth: 'min(720px, calc(100vw - 24px))' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3 className="modal-title">{isAr ? 'إدارة الأقسام (إضافة / تعديل / حذف)' : 'Manage Departments'}</h3>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => setDeptModalOpen(false)}><Icons.X size={16} /></button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <form
                onSubmit={handleSaveDept}
                style={{ padding: 14, borderRadius: 12, background: 'var(--surface-subtle)', border: '1px solid var(--border)' }}
              >
                <div className="font-bold text-sm" style={{ marginBottom: 10 }}>
                  {editingDeptId ? (isAr ? 'تعديل بيانات القسم' : 'Edit Department') : (isAr ? 'إضافة قسم جديد' : 'Add New Department')}
                </div>
                <div className="grid-3">
                  <div className="form-group">
                    <label className="form-label">{isAr ? 'اسم القسم (عربي) *' : 'Department Name (AR) *'}</label>
                    <input
                      required
                      className="form-control"
                      placeholder={isAr ? 'مثال: الموارد البشرية' : 'e.g. Human Resources'}
                      value={deptForm.name_ar}
                      onChange={(e) => setDeptForm({ ...deptForm, name_ar: e.target.value })}
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">{isAr ? 'اسم القسم (إنجليزي)' : 'Department Name (EN)'}</label>
                    <input
                      className="form-control"
                      placeholder="Optional"
                      value={deptForm.name_en}
                      onChange={(e) => setDeptForm({ ...deptForm, name_en: e.target.value })}
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">{isAr ? 'مدير / رئيس القسم' : 'Department Manager'}</label>
                    <input
                      className="form-control"
                      placeholder={isAr ? 'اختياري' : 'Optional'}
                      value={deptForm.manager_name}
                      onChange={(e) => setDeptForm({ ...deptForm, manager_name: e.target.value })}
                    />
                  </div>
                </div>
                <div className="flex gap-2 mt-3">
                  <button type="submit" className="btn btn-primary btn-sm" disabled={savingDept}>
                    {savingDept ? '...' : editingDeptId ? (isAr ? 'حفظ التعديل' : 'Update') : (isAr ? 'إضافة القسم' : 'Add Department')}
                  </button>
                  {editingDeptId && (
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={() => { setEditingDeptId(null); setDeptForm(emptyDept); }}
                    >
                      {isAr ? 'إلغاء التعديل' : 'Cancel Edit'}
                    </button>
                  )}
                </div>
              </form>

              <div className="table-wrap" style={{ maxHeight: 320, overflowY: 'auto' }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>{isAr ? 'القسم (عربي)' : 'Name (AR)'}</th>
                      <th>{isAr ? 'القسم (إنجليزي)' : 'Name (EN)'}</th>
                      <th>{isAr ? 'رئيس القسم' : 'Manager'}</th>
                      <th>{isAr ? 'عدد الموظفين' : 'Employees'}</th>
                      <th>{t.actions}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {departments.map((d) => (
                      <tr key={d.id}>
                        <td className="font-bold">{d.name_ar}</td>
                        <td>{d.name_en || '—'}</td>
                        <td>{d.manager_name || '—'}</td>
                        <td><span className="badge badge-indigo">{d.employee_count ?? 0}</span></td>
                        <td>
                          <div className="flex gap-1">
                            <button
                              type="button"
                              className="btn btn-outline btn-sm"
                              title={t.edit}
                              onClick={() => {
                                setEditingDeptId(d.id);
                                setDeptForm({
                                  name_ar: d.name_ar || '',
                                  name_en: d.name_en || '',
                                  manager_name: d.manager_name || '',
                                });
                              }}
                            >
                              <Icons.Edit size={14} />
                            </button>
                            <button
                              type="button"
                              className="btn btn-outline btn-sm"
                              style={{ color: 'var(--rose)' }}
                              title={t.delete}
                              onClick={() => handleDeleteDept(d)}
                            >
                              <Icons.Trash size={14} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                    {departments.length === 0 && (
                      <tr>
                        <td colSpan={5} className="text-center text-muted">{isAr ? 'لا توجد أقسام مسجلة حالياً' : 'No departments found'}</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
            <div className="modal-footer">
              <button type="button" className="btn btn-outline" onClick={() => setDeptModalOpen(false)}>{isAr ? 'إغلاق' : 'Close'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
