import React, { useEffect, useState } from 'react';
import { apiFetch } from '../api';

const STORAGE_KEY = 'hr_pro_id_print_logs';

export default function IdCardPage({ lang, notify, reportMode = false }) {
  const isAr = lang === 'ar';
  const [employees, setEmployees] = useState([]);
  const [selectedId, setSelectedId] = useState('');
  const [academicYear, setAcademicYear] = useState('2026 / 2027');
  const [empPhoto, setEmpPhoto] = useState('');
  const [companyName, setCompanyName] = useState('المؤسسة التعليمية');
  const [companyLogo, setCompanyLogo] = useState('');
  const [logs, setLogs] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    } catch {
      return [];
    }
  });

  useEffect(() => {
    apiFetch('/api/employees')
      .then((emps) => setEmployees(Array.isArray(emps) ? emps : []))
      .catch((err) => notify(err.message || 'Failed to load employees', 'error'));

    apiFetch('/api/settings')
      .then((s) => {
        if (s?.company_name) setCompanyName(s.company_name);
        if (s?.logo_url) setCompanyLogo(s.logo_url);
      })
      .catch(() => {});
  }, []);

  const selectedEmp = employees.find((e) => String(e.id) === String(selectedId));

  useEffect(() => {
    if (selectedEmp) {
      setEmpPhoto(selectedEmp.photo_url || '');
    }
  }, [selectedId]);

  const handlePhotoUpload = (e, setter) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setter(String(reader.result || ''));
    reader.readAsDataURL(file);
  };

  const handlePrintCard = () => {
    if (!selectedEmp) {
      notify(isAr ? 'اختر الموظف أولاً' : 'Select an employee first', 'error');
      return;
    }
    const entry = {
      id: Date.now(),
      emp_code: selectedEmp.emp_code,
      full_name: selectedEmp.full_name,
      department_name: selectedEmp.department_name || '-',
      job_title: selectedEmp.job_title || '-',
      printed_at: new Date().toLocaleString('ar-EG'),
    };
    const next = [entry, ...logs];
    setLogs(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {}
    window.print();
  };

  if (reportMode) {
    return (
      <div className="card" style={{ padding: 20 }}>
        <div className="flex justify-between items-center" style={{ marginBottom: 14 }}>
          <h3 style={{ margin: 0 }}>
            {isAr ? 'تقارير طباعة الهوية' : 'ID Card Printing Reports'} ({logs.length})
          </h3>
          <button className="btn btn-outline btn-sm" onClick={() => window.print()}>
            {isAr ? 'طباعة التقرير' : 'Print Report'}
          </button>
        </div>
        {logs.length === 0 ? (
          <p className="text-muted">{isAr ? 'لا توجد عمليات طباعة مسجلة بعد.' : 'No print logs yet.'}</p>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table className="table">
              <thead>
                <tr>
                  <th>{isAr ? 'الكود' : 'Code'}</th>
                  <th>{isAr ? 'الموظف' : 'Employee'}</th>
                  <th>{isAr ? 'القسم' : 'Department'}</th>
                  <th>{isAr ? 'المسمى الوظيفي' : 'Job Title'}</th>
                  <th>{isAr ? 'تاريخ الطباعة' : 'Printed At'}</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((l) => (
                  <tr key={l.id}>
                    <td>{l.emp_code}</td>
                    <td style={{ fontWeight: 700 }}>{l.full_name}</td>
                    <td>{l.department_name}</td>
                    <td>{l.job_title}</td>
                    <td>{l.printed_at}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="card" style={{ padding: 20 }}>
        <h3 style={{ marginTop: 0, marginBottom: 12 }}>
          {isAr ? 'طباعة بطاقة هوية الموظف' : 'Print Employee ID Card'}
        </h3>
        <div className="grid-3" style={{ gap: 12, marginBottom: 12 }}>
          <div className="form-group">
            <label className="form-label">{isAr ? 'اختر الموظف' : 'Select Employee'}</label>
            <select
              className="form-control"
              value={selectedId}
              onChange={(e) => setSelectedId(e.target.value)}
            >
              <option value="">{isAr ? '-- اختر الموظف --' : '-- Select Employee --'}</option>
              {employees.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.emp_code} - {emp.full_name}
                </option>
              ))}
            </select>
          </div>
          <div className="form-group">
            <label className="form-label">{isAr ? 'العام الدراسي' : 'Academic Year'}</label>
            <input
              type="text"
              className="form-control"
              value={academicYear}
              onChange={(e) => setAcademicYear(e.target.value)}
            />
          </div>
          <div className="form-group">
            <label className="form-label">{isAr ? 'اسم المؤسسة (ظهر البطاقة)' : 'Institution Name'}</label>
            <input
              type="text"
              className="form-control"
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
            />
          </div>
        </div>

        <div className="flex items-end gap-3" style={{ flexWrap: 'wrap' }}>
          <div className="form-group" style={{ minWidth: 220 }}>
            <label className="form-label">{isAr ? 'صورة الموظف (على الشمال)' : 'Employee Photo'}</label>
            <input
              type="file"
              accept="image/*"
              className="form-control"
              onChange={(e) => handlePhotoUpload(e, setEmpPhoto)}
            />
          </div>
          <div className="form-group" style={{ minWidth: 220 }}>
            <label className="form-label">{isAr ? 'لوجو المؤسسة (ظهر البطاقة)' : 'Institution Logo'}</label>
            <input
              type="file"
              accept="image/*"
              className="form-control"
              onChange={(e) => handlePhotoUpload(e, setCompanyLogo)}
            />
          </div>
          <button className="btn btn-primary" onClick={handlePrintCard} disabled={!selectedEmp}>
            {isAr ? 'طباعة الهوية' : 'Print ID Card'}
          </button>
        </div>
      </div>

      {selectedEmp && (
        <div style={{ display: 'flex', gap: 24, justifyContent: 'center', flexWrap: 'wrap' }}>
          {/* Front of Card */}
          <div
            className="card"
            style={{
              width: 380,
              minHeight: 220,
              padding: 18,
              borderRadius: 14,
              border: '2px solid #4f46e5',
              background: 'linear-gradient(135deg, #ffffff 0%, #f8fafc 100%)',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
            }}
          >
            <div style={{ textAlign: 'center', borderBottom: '1px solid #e2e8f0', paddingBottom: 8, marginBottom: 10 }}>
              <div style={{ fontSize: 15, fontWeight: 800, color: '#4f46e5' }}>
                {isAr ? 'بطاقة هوية موظف' : 'EMPLOYEE ID CARD'}
              </div>
              <div className="text-xs text-muted">{selectedEmp.emp_code}</div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 14 }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13.5, flex: 1 }}>
                <div><strong>{isAr ? 'الاسم:' : 'Name:'}</strong> {selectedEmp.full_name}</div>
                <div><strong>{isAr ? 'الوظيفة:' : 'Job:'}</strong> {selectedEmp.job_title || '-'}</div>
                <div><strong>{isAr ? 'القسم:' : 'Dept:'}</strong> {selectedEmp.department_name || '-'}</div>
                <div><strong>{isAr ? 'العام الدراسي:' : 'Academic Year:'}</strong> {academicYear}</div>
              </div>

              <div
                style={{
                  width: 86,
                  height: 104,
                  borderRadius: 10,
                  border: '1.5px solid #cbd5e1',
                  background: '#f1f5f9',
                  overflow: 'hidden',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                {empPhoto ? (
                  <img src={empPhoto} alt={selectedEmp.full_name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                ) : (
                  <span className="text-xs text-muted" style={{ textAlign: 'center', padding: 4 }}>
                    {isAr ? 'صورة الموظف' : 'Photo'}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Back of Card */}
          <div
            className="card"
            style={{
              width: 380,
              minHeight: 220,
              padding: 18,
              borderRadius: 14,
              border: '2px solid #4f46e5',
              background: 'linear-gradient(135deg, #eef2ff 0%, #ffffff 100%)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 12,
              textAlign: 'center',
            }}
          >
            {companyLogo ? (
              <img src={companyLogo} alt={companyName} style={{ maxWidth: 110, maxHeight: 90, objectFit: 'contain' }} />
            ) : (
              <div
                style={{
                  width: 72,
                  height: 72,
                  borderRadius: '50%',
                  background: '#4f46e5',
                  color: '#fff',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: 24,
                  fontWeight: 800,
                }}
              >
                {companyName.trim().charAt(0) || 'H'}
              </div>
            )}
            <div style={{ fontSize: 18, fontWeight: 800, color: '#1e293b' }}>{companyName}</div>
            <div className="text-xs text-muted">{isAr ? 'العام الدراسي:' : 'Academic Year:'} {academicYear}</div>
          </div>
        </div>
      )}
    </div>
  );
}
