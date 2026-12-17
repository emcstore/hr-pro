import React, { useEffect, useRef, useState } from 'react';
import { apiFetch, downloadFile } from '../api';
import { Icons } from '../components/Icons';

const DEFAULT_TYPES = [
  { key: 'cv', label_ar: 'السيرة الذاتية (CV)', label_en: 'Resume / CV', required: true },
  { key: 'graduation_certificate', label_ar: 'شهادة التخرج', label_en: 'Graduation Certificate', required: true },
  { key: 'birth_certificate', label_ar: 'شهادة الميلاد', label_en: 'Birth Certificate', required: true },
  { key: 'national_id_card', label_ar: 'بطاقة الرقم القومي', label_en: 'National ID Card', required: true },
  { key: 'personal_photo', label_ar: 'صور شخصية', label_en: 'Personal Photos', required: true },
  { key: 'criminal_record', label_ar: 'الفيش والتشبيه', label_en: 'Criminal Record Check', required: true },
  { key: 'medical_exam', label_ar: 'الكشف الطبي', label_en: 'Medical Examination', required: true },
  { key: 'experience_certificates', label_ar: 'شهادات الخبرة', label_en: 'Experience Certificates', required: true },
  { key: 'postgraduate_certificates', label_ar: 'شهادات الدراسات العليا', label_en: 'Postgraduate Certificates', required: true },
  { key: 'other', label_ar: 'مرفق آخر', label_en: 'Other Document', required: false },
];

function formatBytes(bytes) {
  const b = Number(bytes || 0);
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / (1024 * 1024)).toFixed(2)} MB`;
}

export default function AttachmentsPage({ view = 'manage', lang, user, notify, onNavigate }) {
  const isAr = lang === 'ar';
  const canManage = user?.role === 'admin' || user?.permissions?.includes('employees.manage');

  const [employees, setEmployees] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [docTypes, setDocTypes] = useState(DEFAULT_TYPES);

  // Manage View State
  const [selectedEmpId, setSelectedEmpId] = useState('');
  const [filterDocType, setFilterDocType] = useState('');
  const [searchManage, setSearchManage] = useState('');
  const [attachments, setAttachments] = useState([]);
  const [empSummary, setEmpSummary] = useState(null);
  const [loadingManage, setLoadingManage] = useState(false);

  // Upload Form State
  const [uploadEmpId, setUploadEmpId] = useState('');
  const [uploadDocType, setUploadDocType] = useState('cv');
  const [uploadDocTitle, setUploadDocTitle] = useState('');
  const [uploadNotes, setUploadNotes] = useState('');
  const [uploadFile, setUploadFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef(null);

  // Report View State
  const [reportDeptId, setReportDeptId] = useState('');
  const [reportStatus, setReportStatus] = useState(''); // '' | 'complete' | 'incomplete'
  const [reportSearch, setReportSearch] = useState('');
  const [reportData, setReportData] = useState({ rows: [], summary: {} });
  const [loadingReport, setLoadingReport] = useState(false);

  // Preview Modal
  const [previewItem, setPreviewItem] = useState(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [previewLoading, setPreviewLoading] = useState(false);

  useEffect(() => {
    apiFetch('/api/employees')
      .then((emps) => {
        const activeEmps = (emps || []).filter((e) => e.status !== 'terminated');
        setEmployees(activeEmps);
        if (activeEmps.length > 0 && !uploadEmpId) {
          setUploadEmpId(String(activeEmps[0].id));
        }
      })
      .catch(() => {});
    apiFetch('/api/departments').then(setDepartments).catch(() => {});
    apiFetch('/api/attachments/types').then((t) => Array.isArray(t) && t.length && setDocTypes(t)).catch(() => {});
  }, []);

  const loadAttachments = async (empIdOverride) => {
    setLoadingManage(true);
    try {
      const targetEmp = empIdOverride !== undefined ? empIdOverride : selectedEmpId;
      const qs = new URLSearchParams();
      if (targetEmp) qs.set('employee_id', targetEmp);
      if (filterDocType) qs.set('doc_type', filterDocType);
      if (searchManage.trim()) qs.set('search', searchManage.trim());
      const data = await apiFetch(`/api/attachments?${qs.toString()}`);
      setAttachments(data.items || []);
      setEmpSummary(data.employeeSummary || null);
      if (Array.isArray(data.types) && data.types.length) setDocTypes(data.types);
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setLoadingManage(false);
    }
  };

  const loadReport = async () => {
    setLoadingReport(true);
    try {
      const qs = new URLSearchParams();
      if (reportDeptId) qs.set('department_id', reportDeptId);
      if (reportStatus) qs.set('status', reportStatus);
      if (reportSearch.trim()) qs.set('search', reportSearch.trim());
      const data = await apiFetch(`/api/attachments/report?${qs.toString()}`);
      setReportData(data);
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setLoadingReport(false);
    }
  };

  useEffect(() => {
    if (view === 'manage') {
      loadAttachments();
    }
  }, [view, selectedEmpId, filterDocType, searchManage]);

  useEffect(() => {
    if (view === 'report') {
      loadReport();
    }
  }, [view, reportDeptId, reportStatus, reportSearch]);

  // Keep checklist synced to uploadEmpId even when table shows all employees
  useEffect(() => {
    if (view === 'manage' && uploadEmpId && !selectedEmpId) {
      apiFetch(`/api/attachments?employee_id=${uploadEmpId}`)
        .then((d) => setEmpSummary(d.employeeSummary || null))
        .catch(() => {});
    }
  }, [view, uploadEmpId, selectedEmpId]);

  const handleUpload = async (e) => {
    e.preventDefault();
    if (!uploadEmpId) {
      notify(isAr ? 'يرجى اختيار الموظف أولاً' : 'Please select an employee', 'error');
      return;
    }
    if (!uploadFile) {
      notify(isAr ? 'يرجى اختيار الملف المراد رفعه' : 'Please select a file', 'error');
      return;
    }

    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('employee_id', uploadEmpId);
      fd.append('doc_type', uploadDocType);
      if (uploadDocTitle.trim()) fd.append('doc_title', uploadDocTitle.trim());
      if (uploadNotes.trim()) fd.append('notes', uploadNotes.trim());
      fd.append('file', uploadFile);

      await apiFetch('/api/attachments', {
        method: 'POST',
        body: fd,
      });

      const dtMeta = docTypes.find((t) => t.key === uploadDocType);
      notify(
        isAr
          ? `تم رفع "${dtMeta?.label_ar || uploadDocType}" بنجاح`
          : `Uploaded "${dtMeta?.label_en || uploadDocType}" successfully`
      );
      setUploadDocTitle('');
      setUploadNotes('');
      setUploadFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      await loadAttachments();
      if (selectedEmpId !== uploadEmpId) {
        apiFetch(`/api/attachments?employee_id=${uploadEmpId}`)
          .then((d) => setEmpSummary(d.employeeSummary || null))
          .catch(() => {});
      }
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setUploading(false);
    }
  };

  const handleDelete = async (att) => {
    if (!window.confirm(isAr ? `هل تريد حذف المرفق "${att.file_name}"؟` : `Delete "${att.file_name}"?`)) return;
    try {
      await apiFetch(`/api/attachments/${att.id}`, { method: 'DELETE' });
      notify(isAr ? 'تم حذف المرفق بنجاح' : 'Attachment deleted');
      loadAttachments();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const fetchAttachmentBlob = async (att) => {
    const data = await apiFetch(`/api/attachments/${att.id}/file?format=json`);
    const binary = atob(data.data_base64 || '');
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new Blob([bytes], { type: data.file_mime || att.file_mime || 'application/octet-stream' });
  };

  const handleDownload = async (att) => {
    try {
      const blob = await fetchAttachmentBlob(att);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = att.file_name || 'attachment';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const openPreview = async (att) => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewItem(att);
    setPreviewUrl('');
    setPreviewLoading(true);
    try {
      const blob = await fetchAttachmentBlob(att);
      const url = URL.createObjectURL(blob);
      setPreviewUrl(url);
    } catch (err) {
      notify(err.message, 'error');
      setPreviewItem(null);
    } finally {
      setPreviewLoading(false);
    }
  };

  const closePreview = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl('');
    setPreviewItem(null);
  };

  const handleExportReport = () => {
    const qs = new URLSearchParams();
    if (reportDeptId) qs.set('department_id', reportDeptId);
    if (reportStatus) qs.set('status', reportStatus);
    if (reportSearch.trim()) qs.set('search', reportSearch.trim());
    downloadFile(`/api/attachments/report/export?${qs.toString()}`, 'employee_attachments_report.xlsx').catch((err) =>
      notify(err.message, 'error')
    );
  };

  const requiredTypes = docTypes.filter((t) => t.required);
  const uploadedKeysSet = new Set((empSummary?.uploaded_types || []).map((u) => u.key));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* ================= VIEW 1: MANAGE & UPLOAD ATTACHMENTS ================= */}
      {view === 'manage' && (
        <>
          <div className="card">
            <div className="card-header">
              <div>
                <h3 className="card-title">{isAr ? '📁 إضافة مرفقات العاملين' : 'Add Employee Attachments'}</h3>
                <div className="text-xs text-muted" style={{ marginTop: 3 }}>
                  {isAr
                    ? 'اختر الموظف وحدد نوع المستند المرفوع (السيرة الذاتية، شهادة التخرج، الميلاد، الرقم القومي، الصور، الفيش، الكشف الطبي، الخبرة، الدراسات العليا)'
                    : 'Select employee, specify document type, and upload file'}
                </div>
              </div>
              {onNavigate && (
                <button className="btn btn-outline btn-sm" onClick={() => onNavigate('attachments-report')}>
                  <Icons.FileText size={15} /> {isAr ? 'تقرير اكتمال المرفقات' : 'Completeness Report'}
                </button>
              )}
            </div>

            {canManage ? (
              <form onSubmit={handleUpload} className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div className="grid-3">
                  <div className="form-group">
                    <label className="form-label">{isAr ? 'الموظف *' : 'Employee *'}</label>
                    <select
                      className="form-control"
                      required
                      value={uploadEmpId}
                      onChange={(e) => {
                        setUploadEmpId(e.target.value);
                        setSelectedEmpId(e.target.value);
                      }}
                    >
                      <option value="">{isAr ? '-- اختر الموظف --' : '-- Select Employee --'}</option>
                      {employees.map((emp) => (
                        <option key={emp.id} value={emp.id}>
                          {emp.emp_code} — {emp.full_name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="form-group">
                    <label className="form-label">{isAr ? 'نوع الملف المرفوع *' : 'Document Type *'}</label>
                    <select
                      className="form-control"
                      required
                      value={uploadDocType}
                      onChange={(e) => setUploadDocType(e.target.value)}
                    >
                      {docTypes.map((dt) => (
                        <option key={dt.key} value={dt.key}>
                          {isAr ? dt.label_ar : dt.label_en}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="form-group">
                    <label className="form-label">{isAr ? 'اختر الملف (PDF / صورة / مستند) *' : 'Choose File *'}</label>
                    <input
                      ref={fileInputRef}
                      type="file"
                      className="form-control"
                      accept=".pdf,.jpg,.jpeg,.png,.webp,.doc,.docx"
                      required
                      onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
                    />
                  </div>
                </div>

                <div className="grid-3" style={{ alignItems: 'end' }}>
                  <div className="form-group">
                    <label className="form-label">{isAr ? 'وصف / مسمى إضافي (اختياري)' : 'Custom Title (Optional)'}</label>
                    <input
                      className="form-control"
                      placeholder={isAr ? 'مثال: شهادة خبرة شركة ... 2024' : 'Optional title'}
                      value={uploadDocTitle}
                      onChange={(e) => setUploadDocTitle(e.target.value)}
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">{isAr ? 'ملاحظات (اختياري)' : 'Notes (Optional)'}</label>
                    <input
                      className="form-control"
                      placeholder={isAr ? 'أي ملاحظات على المستند...' : 'Notes...'}
                      value={uploadNotes}
                      onChange={(e) => setUploadNotes(e.target.value)}
                    />
                  </div>
                  <div>
                    <button type="submit" className="btn btn-primary" style={{ width: '100%' }} disabled={uploading}>
                      <Icons.Upload size={16} /> {uploading ? '...' : isAr ? 'رفع وإضافة المرفق' : 'Upload Attachment'}
                    </button>
                  </div>
                </div>
              </form>
            ) : (
              <div className="card-body text-muted text-sm">
                {isAr ? 'وضع العرض فقط — لا تملك صلاحية رفع المرفقات.' : 'View only mode.'}
              </div>
            )}
          </div>

          {/* Checklist for currently focused employee */}
          {empSummary && (
            <div className="card">
              <div className="card-header">
                <div>
                  <h3 className="card-title">
                    {isAr
                      ? `حالة مرفقات الموظف: ${empSummary.full_name} (${empSummary.emp_code})`
                      : `Attachments Status: ${empSummary.full_name}`}
                  </h3>
                  <div className="text-xs text-muted" style={{ marginTop: 3 }}>
                    {isAr
                      ? `مرفوع ${empSummary.uploaded_count} من أصل ${empSummary.required_count} مستندات (${empSummary.completion_percent}%)`
                      : `Uploaded ${empSummary.uploaded_count} of ${empSummary.required_count}`}
                  </div>
                </div>
                <span className={`badge ${empSummary.is_complete ? 'badge-emerald' : 'badge-rose'}`} style={{ fontSize: 13, padding: '6px 12px' }}>
                  {empSummary.is_complete
                    ? isAr ? '✅ مرفقاته كاملة' : 'Complete'
                    : isAr ? `⚠️ ناقص (${empSummary.missing_types.length}) مستندات` : `Missing (${empSummary.missing_types.length})`}
                </span>
              </div>
              <div className="card-body">
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', gap: 10 }}>
                  {requiredTypes.map((dt) => {
                    const hasIt = uploadedKeysSet.has(dt.key);
                    return (
                      <div
                        key={dt.key}
                        onClick={() => {
                          if (!hasIt && canManage) {
                            setUploadDocType(dt.key);
                            if (empSummary.employee_id) setUploadEmpId(String(empSummary.employee_id));
                          }
                        }}
                        style={{
                          padding: '10px 12px',
                          borderRadius: 10,
                          border: `1px solid ${hasIt ? '#86efac' : '#fca5a5'}`,
                          background: hasIt ? '#f0fdf4' : '#fef2f2',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 8,
                          cursor: !hasIt && canManage ? 'pointer' : 'default',
                        }}
                        title={!hasIt && canManage ? (isAr ? 'اضغط لاختيار هذا النوع للرفع' : 'Click to select for upload') : ''}
                      >
                        <span style={{ fontWeight: 700, fontSize: 13, color: hasIt ? '#166534' : '#991b1b' }}>
                          {isAr ? dt.label_ar : dt.label_en}
                        </span>
                        <span className={`badge ${hasIt ? 'badge-emerald' : 'badge-rose'}`} style={{ fontSize: 11 }}>
                          {hasIt ? (isAr ? 'مرفوع ✓' : 'Uploaded') : (isAr ? 'ناقص ✕' : 'Missing')}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* Attachments List & Filters */}
          <div className="card">
            <div className="card-header" style={{ flexWrap: 'wrap', gap: 10 }}>
              <h3 className="card-title">
                {isAr ? `سجل المرفقات المرفوعة (${attachments.length})` : `Uploaded Attachments (${attachments.length})`}
              </h3>
              <div className="flex gap-2" style={{ flexWrap: 'wrap' }}>
                <select
                  className="form-control"
                  style={{ width: 210 }}
                  value={selectedEmpId}
                  onChange={(e) => setSelectedEmpId(e.target.value)}
                >
                  <option value="">{isAr ? 'كل الموظفين' : 'All Employees'}</option>
                  {employees.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.emp_code} — {emp.full_name}
                    </option>
                  ))}
                </select>
                <select
                  className="form-control"
                  style={{ width: 190 }}
                  value={filterDocType}
                  onChange={(e) => setFilterDocType(e.target.value)}
                >
                  <option value="">{isAr ? 'كل أنواع المرفقات' : 'All Types'}</option>
                  {docTypes.map((dt) => (
                    <option key={dt.key} value={dt.key}>
                      {isAr ? dt.label_ar : dt.label_en}
                    </option>
                  ))}
                </select>
                <input
                  className="form-control"
                  style={{ width: 210 }}
                  placeholder={isAr ? 'بحث باسم الملف أو الموظف...' : 'Search file or employee...'}
                  value={searchManage}
                  onChange={(e) => setSearchManage(e.target.value)}
                />
              </div>
            </div>

            <div className="table-wrap">
              {loadingManage ? (
                <div style={{ padding: 28, textAlign: 'center' }}>...</div>
              ) : attachments.length === 0 ? (
                <div style={{ padding: 36, textAlign: 'center' }} className="text-muted">
                  {isAr ? 'لا توجد مرفقات مرفوعة مطابقة للبحث' : 'No attachments found'}
                </div>
              ) : (
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>{isAr ? 'م' : '#'}</th>
                      <th>{isAr ? 'الموظف' : 'Employee'}</th>
                      <th>{isAr ? 'نوع المرفق' : 'Document Type'}</th>
                      <th>{isAr ? 'اسم الملف' : 'File Name'}</th>
                      <th>{isAr ? 'الحجم' : 'Size'}</th>
                      <th>{isAr ? 'ملاحظات' : 'Notes'}</th>
                      <th>{isAr ? 'تاريخ الرفع' : 'Uploaded At'}</th>
                      <th>{isAr ? 'إجراءات' : 'Actions'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {attachments.map((att, idx) => (
                      <tr key={att.id}>
                        <td>{idx + 1}</td>
                        <td>
                          <div className="font-bold">{att.full_name}</div>
                          <div className="text-xs text-muted">{att.emp_code} • {att.department_name_ar || '—'}</div>
                        </td>
                        <td>
                          <span className="badge badge-indigo">{isAr ? att.doc_label_ar : att.doc_label_en}</span>
                          {att.doc_title && att.doc_title !== att.doc_label_ar && (
                            <div className="text-xs text-muted" style={{ marginTop: 2 }}>{att.doc_title}</div>
                          )}
                        </td>
                        <td style={{ fontWeight: 600 }}>{att.file_name}</td>
                        <td className="text-xs text-muted">{formatBytes(att.file_size)}</td>
                        <td className="text-xs text-muted">{att.notes || '—'}</td>
                        <td className="text-xs text-muted">{att.created_at}</td>
                        <td>
                          <div className="flex gap-1">
                            {(String(att.file_mime).startsWith('image/') || String(att.file_mime).includes('pdf')) && (
                              <button
                                className="btn btn-outline btn-sm"
                                onClick={() => openPreview(att)}
                                title={isAr ? 'معاينة' : 'Preview'}
                              >
                                <Icons.Eye size={14} />
                              </button>
                            )}
                            <button
                              type="button"
                              className="btn btn-outline btn-sm"
                              onClick={() => handleDownload(att)}
                              title={isAr ? 'تنزيل' : 'Download'}
                            >
                              <Icons.Download size={14} />
                            </button>
                            {canManage && (
                              <button
                                className="btn btn-outline btn-sm"
                                style={{ color: 'var(--rose)' }}
                                onClick={() => handleDelete(att)}
                                title={isAr ? 'حذف' : 'Delete'}
                              >
                                <Icons.Trash size={14} />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </>
      )}

      {/* ================= VIEW 2: COMPLETENESS REPORT ================= */}
      {view === 'report' && (
        <>
          <div className="card no-print">
            <div className="card-header">
              <div>
                <h3 className="card-title">{isAr ? '📋 تقرير مرفقات العاملين (الاكتمال والنواقص)' : 'Employee Attachments Completeness Report'}</h3>
                <div className="text-xs text-muted" style={{ marginTop: 3 }}>
                  {isAr
                    ? 'يوضح حالة كل موظف: هل مرفقاته مكتملة أم ناقصة، مع تحديد أسماء المستندات الناقصة لكل موظف'
                    : 'Shows whether each employee has complete or missing required documents'}
                </div>
              </div>
              <div className="flex gap-2">
                <button className="btn btn-outline btn-sm" onClick={() => window.print()}>
                  <Icons.Printer size={15} /> {isAr ? 'طباعة التقرير' : 'Print'}
                </button>
                <button className="btn btn-emerald btn-sm" onClick={handleExportReport}>
                  <Icons.Download size={15} /> {isAr ? 'تصدير Excel' : 'Export Excel'}
                </button>
              </div>
            </div>

            <div className="card-body grid-3">
              <div className="form-group">
                <label className="form-label">{isAr ? 'بحث بالاسم أو الكود' : 'Search'}</label>
                <input
                  className="form-control"
                  placeholder={isAr ? 'اسم الموظف أو الكود أو الوظيفة...' : 'Name, code, job...'}
                  value={reportSearch}
                  onChange={(e) => setReportSearch(e.target.value)}
                />
              </div>

              <div className="form-group">
                <label className="form-label">{isAr ? 'القسم' : 'Department'}</label>
                <select className="form-control" value={reportDeptId} onChange={(e) => setReportDeptId(e.target.value)}>
                  <option value="">{isAr ? 'كل الأقسام' : 'All Departments'}</option>
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {isAr ? d.name_ar : d.name_en}
                    </option>
                  ))}
                </select>
              </div>

              <div className="form-group">
                <label className="form-label">{isAr ? 'حالة الاكتمال' : 'Status'}</label>
                <select className="form-control" value={reportStatus} onChange={(e) => setReportStatus(e.target.value)}>
                  <option value="">{isAr ? 'الكل (مكتمل + ناقص)' : 'All'}</option>
                  <option value="complete">{isAr ? 'مرفقات كاملة فقط ✅' : 'Complete Only'}</option>
                  <option value="incomplete">{isAr ? 'لديهم نواقص فقط ⚠️' : 'Incomplete Only'}</option>
                </select>
              </div>
            </div>
          </div>

          {/* KPI Summary Cards */}
          <div className="grid-kpi">
            <div className="kpi-card">
              <div>
                <div className="kpi-label">{isAr ? 'إجمالي الموظفين' : 'Total Employees'}</div>
                <div className="kpi-value">{reportData.summary?.total_employees ?? 0}</div>
              </div>
              <div className="kpi-icon" style={{ background: 'var(--primary-soft)', color: 'var(--primary)' }}>
                <Icons.Users size={18} />
              </div>
            </div>

            <div className="kpi-card">
              <div>
                <div className="kpi-label">{isAr ? 'ملفات كاملة' : 'Complete'}</div>
                <div className="kpi-value" style={{ color: 'var(--emerald)' }}>
                  {reportData.summary?.complete_count ?? 0}
                </div>
              </div>
              <div className="kpi-icon" style={{ background: 'var(--emerald-soft)', color: 'var(--emerald)' }}>
                <Icons.Check size={18} />
              </div>
            </div>

            <div className="kpi-card">
              <div>
                <div className="kpi-label">{isAr ? 'بها نواقص' : 'Incomplete'}</div>
                <div className="kpi-value" style={{ color: 'var(--rose)' }}>
                  {reportData.summary?.incomplete_count ?? 0}
                </div>
              </div>
              <div className="kpi-icon" style={{ background: 'var(--rose-soft)', color: 'var(--rose)' }}>
                <Icons.X size={18} />
              </div>
            </div>

            <div className="kpi-card">
              <div>
                <div className="kpi-label">{isAr ? 'إجمالي الملفات المرفوعة' : 'Total Files'}</div>
                <div className="kpi-value">{reportData.summary?.total_files ?? 0}</div>
              </div>
              <div className="kpi-icon" style={{ background: '#f1f5f9', color: '#0f172a' }}>
                <Icons.Folder size={18} />
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <h3 className="card-title">
                {isAr ? `كشف حالة مرفقات العاملين (${reportData.rows.length})` : `Attachments Status (${reportData.rows.length})`}
              </h3>
            </div>
            <div className="table-wrap">
              {loadingReport ? (
                <div style={{ padding: 28, textAlign: 'center' }}>...</div>
              ) : reportData.rows.length === 0 ? (
                <div style={{ padding: 32, textAlign: 'center' }} className="text-muted">
                  {isAr ? 'لا توجد نتائج مطابقة' : 'No matching employees'}
                </div>
              ) : (
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>{isAr ? 'م' : '#'}</th>
                      <th>{isAr ? 'الكود' : 'Code'}</th>
                      <th>{isAr ? 'اسم الموظف' : 'Employee'}</th>
                      <th>{isAr ? 'القسم' : 'Department'}</th>
                      <th>{isAr ? 'نسبة الاكتمال' : 'Progress'}</th>
                      <th>{isAr ? 'الحالة' : 'Status'}</th>
                      <th>{isAr ? 'المرفقات الموجودة' : 'Uploaded Docs'}</th>
                      <th>{isAr ? 'المرفقات الناقصة' : 'Missing Docs'}</th>
                      {onNavigate && <th className="no-print">{isAr ? 'استكمال' : 'Action'}</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {reportData.rows.map((r, idx) => (
                      <tr key={r.employee_id}>
                        <td>{idx + 1}</td>
                        <td><span className="badge badge-slate">{r.emp_code}</span></td>
                        <td>
                          <div className="font-bold">{r.full_name}</div>
                          <div className="text-xs text-muted">{r.job_title || '—'}</div>
                        </td>
                        <td>{r.department_name_ar || '—'}</td>
                        <td style={{ minWidth: 115 }}>
                          <div className="font-bold text-xs">
                            {r.uploaded_count} / {r.required_count} ({r.completion_percent}%)
                          </div>
                          <div style={{ width: '100%', height: 6, background: '#e2e8f0', borderRadius: 99, marginTop: 4, overflow: 'hidden' }}>
                            <div
                              style={{
                                width: `${r.completion_percent}%`,
                                height: '100%',
                                background: r.is_complete ? '#10b981' : r.uploaded_count > 0 ? '#f59e0b' : '#ef4444',
                              }}
                            />
                          </div>
                        </td>
                        <td>
                          {r.is_complete ? (
                            <span className="badge badge-emerald">{isAr ? 'مكتمل ✓' : 'Complete'}</span>
                          ) : (
                            <span className="badge badge-rose">
                              {isAr ? `ناقص ${r.missing_types.length}` : `Missing ${r.missing_types.length}`}
                            </span>
                          )}
                        </td>
                        <td style={{ maxWidth: 250 }}>
                          {r.uploaded_types.length === 0 ? (
                            <span className="text-xs text-muted">{isAr ? 'لا يوجد مرفقات' : 'None'}</span>
                          ) : (
                            <div className="flex gap-1" style={{ flexWrap: 'wrap' }}>
                              {r.uploaded_types.map((u) => (
                                <span key={u.key} className="badge badge-emerald" style={{ fontSize: 10.5 }}>
                                  {isAr ? u.label_ar : u.label_en}
                                </span>
                              ))}
                            </div>
                          )}
                        </td>
                        <td style={{ maxWidth: 280 }}>
                          {r.missing_types.length === 0 ? (
                            <span className="badge badge-emerald">{isAr ? 'كاملة — لا نواقص ✅' : 'None'}</span>
                          ) : (
                            <div className="flex gap-1" style={{ flexWrap: 'wrap' }}>
                              {r.missing_types.map((m) => (
                                <span key={m.key} className="badge badge-rose" style={{ fontSize: 10.5 }}>
                                  {isAr ? m.label_ar : m.label_en}
                                </span>
                              ))}
                            </div>
                          )}
                        </td>
                        {onNavigate && (
                          <td className="no-print">
                            <button
                              className="btn btn-outline btn-sm"
                              onClick={() => {
                                setSelectedEmpId(String(r.employee_id));
                                setUploadEmpId(String(r.employee_id));
                                if (r.missing_types[0]) setUploadDocType(r.missing_types[0].key);
                                onNavigate('attachments');
                              }}
                            >
                              <Icons.Upload size={13} /> {isAr ? 'إدارة / رفع' : 'Upload'}
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </>
      )}

      {/* Preview Modal */}
      {previewItem && (
        <div className="modal-backdrop">
          <div className="modal-box" style={{ maxWidth: 840, width: '92vw', height: '86vh', display: 'flex', flexDirection: 'column' }}>
            <div className="modal-header">
              <div>
                <h3 className="card-title">{previewItem.file_name}</h3>
                <div className="text-xs text-muted">
                  {previewItem.full_name} — {isAr ? previewItem.doc_label_ar : previewItem.doc_label_en}
                </div>
              </div>
              <button className="btn btn-ghost btn-sm" onClick={closePreview}>
                <Icons.X size={18} />
              </button>
            </div>
            <div className="modal-body" style={{ flex: 1, overflow: 'auto', display: 'flex', justifyContent: 'center', alignItems: 'center', background: '#f8fafc' }}>
              {previewLoading ? (
                <div>...</div>
              ) : String(previewItem.file_mime).startsWith('image/') ? (
                <img src={previewUrl} alt={previewItem.file_name} style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
              ) : (
                <iframe src={previewUrl} title={previewItem.file_name} style={{ width: '100%', height: '100%', border: 'none' }} />
              )}
            </div>
            <div className="modal-footer">
              {previewUrl && (
                <a
                  href={previewUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn-outline btn-sm"
                >
                  <Icons.Eye size={15} /> {isAr ? 'فتح في نافذة جديدة' : 'Open in New Tab'}
                </a>
              )}
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => handleDownload(previewItem)}
              >
                <Icons.Download size={15} /> {isAr ? 'تنزيل الملف' : 'Download'}
              </button>
              <button type="button" className="btn btn-outline btn-sm" onClick={closePreview}>
                {isAr ? 'إغلاق' : 'Close'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
